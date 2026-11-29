import { randomBytes } from 'node:crypto';
import { controlDb as db, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { text } from '../http/handlers.js';
import { emailAddress, tokenHash } from './sessions.js';
import { hashPassword } from './passwords.js';
import { requireMail, type AuthMailer } from './mailer.js';
import type { AuthMailQueue } from './mailQueue.js';
import { lookupAccount, optionalUsername, requireUsernameUpgrade, usernameAccessReady, usernameSelection } from './usernames.js';

type Purpose = 'verify_email' | 'password_reset';
const genericRequest = { message: 'Si la cuenta permite esta operación, recibirá instrucciones por correo. Revise también la carpeta de spam y use el enlace más reciente.' };
const invalidLink = () => new HttpError(400, 'El enlace no es válido, ya fue usado o está vencido. Solicite uno nuevo.');
export const invalidateAuthTokens = (client: Queryable, id: string) => client.query('DELETE FROM auth_tokens WHERE profile_id = $1', [id]);

async function issueToken(profile: Row, purpose: Purpose) {
  const token = randomBytes(32).toString('base64url');
  return db.transaction(async client => {
    const [current] = await client.query(`SELECT * FROM profiles WHERE id = $1 AND lower(email) = $2
      AND password_changed_at = $3::timestamptz AND disabled_at IS NULL
      AND ($4::text IS NULL OR coalesce(to_jsonb(profiles)->>'username','u_' || replace(id::text,'-',''))=$4) FOR UPDATE`,
    [profile.id, profile.email, profile.credential_stamp, profile.login_username ?? null]);
    if (!current || (purpose === 'password_reset' && !current.active)
      || (purpose === 'verify_email' && (current.registration_source !== 'self' || current.email_verified_at))) return null;
    // A repeated request cannot flood the mailbox or invalidate a fresh link.
    if ((await client.query(`SELECT id FROM auth_tokens WHERE profile_id = $1 AND purpose = $2
      AND created_at > now() - interval '1 minute' LIMIT 1`, [profile.id, purpose])).length) return null;
    await client.query('UPDATE auth_tokens SET consumed_at = now() WHERE profile_id = $1 AND purpose = $2 AND consumed_at IS NULL', [profile.id, purpose]);
    const [issued] = await client.query(`INSERT INTO auth_tokens(profile_id, purpose, email, token_hash, expires_at)
      VALUES ($1, $2, $3, $4, now() + $5::integer * interval '1 minute') RETURNING id`,
    [profile.id, purpose, profile.email, tokenHash(token), purpose === 'verify_email' ? 1440 : 30]);
    return { id: issued.id, token };
  });
}

async function validToken(client: Queryable, raw: unknown, purpose: Purpose, lock = false) {
  if (typeof raw !== 'string' || !/^[\w-]{43}$/.test(raw)) throw invalidLink();
  const query = `SELECT t.id AS token_id, p.id, p.email, p.role, p.active, p.disabled_at,
    p.registration_source, p.requested_role, p.role_request_status, p.email_verified_at
    FROM auth_tokens t JOIN profiles p ON p.id = t.profile_id
    WHERE t.token_hash = $1 AND t.purpose = $2 AND t.consumed_at IS NULL AND t.expires_at > now()
      AND lower(p.email) = t.email AND t.created_at >= p.password_changed_at`;
  let [record] = await client.query(query, [tokenHash(raw), purpose]);
  if (record && lock) {
    // Match token issuing/admin updates: profile first, then token, and recheck
    // after acquiring the lock so concurrent consumption can succeed only once.
    await client.query('SELECT id FROM profiles WHERE id = $1 FOR UPDATE', [record.id]);
    [record] = await client.query(`${query} FOR UPDATE OF t`, [tokenHash(raw), purpose]);
  }
  if (!record || record.disabled_at || (purpose === 'password_reset' && !record.active)) throw invalidLink();
  return record;
}

export function createEmailActions(mailer: AuthMailer, queue: AuthMailQueue) {
  function prepare() { requireMail(mailer); queue.assertCapacity(); }
  function schedule(profile: Row | undefined, purpose: Purpose) {
    queue.enqueue(async () => {
      if (!profile) return;
      await mailer.verify();
      const issued = await issueToken(profile, purpose);
      if (!issued) return;
      const url = new URL(purpose === 'verify_email' ? '/verify-email.html' : '/reset-password.html', mailer.baseUrl);
      url.hash = new URLSearchParams({ token: issued.token }).toString();
      try {
        const account = profile.login_username ? `Cuenta: ${profile.login_username}\n\n` : '';
        await mailer.send({ to: profile.email,
          subject: purpose === 'verify_email' ? 'Verifique su correo - Administrador Condominio' : 'Restablecer contraseña - Administrador Condominio',
          text: account + (purpose === 'verify_email'
            ? `Confirme su correo para activar el acceso mínimo a Administrador Condominio. El rol de tesorero o secretario requiere aprobación del super admin.\n\n${url.href}\n\nEste enlace vence en 24 horas y se usa una sola vez. Si no solicitó el registro, ignore este mensaje.`
            : `Recibimos una solicitud para restablecer su contraseña de Administrador Condominio.\n\n${url.href}\n\nEl enlace vence en 30 minutos y se usa una sola vez. Si no realizó esta solicitud, ignore el mensaje; su contraseña no ha cambiado.`),
        });
      } catch (error) {
        await db.query('UPDATE auth_tokens SET consumed_at = now() WHERE id = $1', [issued.id]);
        throw error;
      }
    });
  }
  return {
    async options() {
      return db.query(`SELECT r.code, r.name, r.description, coalesce(jsonb_agg(p.description ORDER BY p.code), '[]'::jsonb) AS privileges
        FROM roles r JOIN role_permissions rp ON rp.role_code = r.code JOIN permissions p ON p.code = rp.permission_code
        WHERE r.code IN ('treasurer', 'secretary', 'user') GROUP BY r.code ORDER BY r.code`);
    },
    async register(input: Row) {
      prepare();
      if (!(await db.query("SELECT id FROM profiles WHERE role = 'super_admin' AND active AND disabled_at IS NULL LIMIT 1")).length) {
        throw new HttpError(503, 'El administrador debe completar la configuración inicial antes de habilitar el registro');
      }
      const email = emailAddress(input?.email);
      const name = text(input?.full_name, 'Nombre');
      if (name.length > 200) throw new HttpError(400, 'El nombre no puede superar 200 caracteres');
      const role = input?.requested_role;
      if (!['user', 'treasurer', 'secretary'].includes(role)) throw new HttpError(400, 'Seleccione un rol de registro válido');
      const username = optionalUsername(input?.username);
      const hash = await hashPassword(input?.password);
      const profile = await db.transaction(async client => {
        // Acquire the insert lock before reading capabilities so a concurrent
        // reviewed DDL transaction cannot change the uniqueness contract midway.
        await client.query('LOCK TABLE public.profiles IN ROW EXCLUSIVE MODE');
        const ready = await usernameAccessReady(client); requireUsernameUpgrade(ready, username);
        const pending = (row: Row | undefined) => row?.registration_source === 'self' && !row.email_verified_at && !row.disabled_at ? row : undefined;
        // Preserve old email-only request semantics. Shared mailboxes require an
        // explicitly chosen new username, never an accidental duplicate retry.
        if (ready && username === undefined) {
          const matches = await client.query(`SELECT p.*,p.password_changed_at::text AS credential_stamp,
            ${usernameSelection()} AS login_username FROM profiles p WHERE lower(p.email)=$1 ORDER BY p.id LIMIT 2`, [email]);
          if (matches.length) return matches.length === 1 ? pending(matches[0]) : undefined;
        }
        const [created] = await client.query(`INSERT INTO profiles(full_name, email, password_hash, role, active, must_change_password,
            registration_source, requested_role, role_request_status${ready ? ',username' : ''})
          VALUES ($1, $2, $3, 'user', false, false, 'self', $4, 'pending'${ready ? ',$5' : ''})
          ON CONFLICT DO NOTHING RETURNING id, email, password_changed_at::text AS credential_stamp,
            ${usernameSelection('profiles')} AS login_username`, ready ? [name, email, hash, role, username ?? null] : [name, email, hash, role]);
        if (created) return created;
        // Never overwrite existing credentials, even for an unverified address.
        return pending(await lookupAccount(username === undefined ? { email } : { username, email }, client));
      });
      schedule(profile, 'verify_email');
      return genericRequest;
    },
    async resend(input: Row, expectedProfileId?: string) {
      prepare(); const candidate = await lookupAccount(input);
      // Offline operators can pin the reviewed identity. HTTP callers do not
      // supply this argument and keep the existing non-enumerating response.
      if (expectedProfileId !== undefined && candidate?.id !== expectedProfileId) throw new HttpError(409, 'La cuenta cambió; no se solicitó otro envío.');
      const profile = candidate?.registration_source === 'self' && !candidate.email_verified_at && !candidate.disabled_at ? candidate : undefined;
      schedule(profile, 'verify_email'); return genericRequest;
    },
    async forgot(input: Row) {
      prepare(); const candidate = await lookupAccount(input);
      const profile = candidate?.active && !candidate.disabled_at ? candidate : undefined;
      schedule(profile, 'password_reset'); return genericRequest;
    },
    async verify(input: Row) {
      return db.transaction(async client => {
        const profile = await validToken(client, input?.token, 'verify_email', true);
        if (profile.registration_source !== 'self' || profile.email_verified_at) throw invalidLink();
        await client.query("SELECT set_config('app.user_id', $1, true)", [profile.id]);
        await client.query(`UPDATE profiles SET email_verified_at = now(), active = true,
          role_request_status = CASE WHEN requested_role = 'user' THEN 'approved'
            WHEN role_request_status = 'rejected' THEN 'rejected' ELSE 'pending' END WHERE id = $1`, [profile.id]);
        await client.query('UPDATE auth_tokens SET consumed_at = now() WHERE id = $1', [profile.token_id]);
        return { message: profile.requested_role === 'user' ? 'Correo confirmado. Ya puede iniciar sesión.'
          : profile.role_request_status === 'rejected' ? 'Correo confirmado. Puede ingresar como usuario; el cargo solicitado no fue aprobado.'
          : 'Correo confirmado. Puede ingresar como usuario; el cargo solicitado queda pendiente de aprobación del super admin.' };
      });
    },
    async reset(input: Row) {
      const initial = await validToken(db, input?.token, 'password_reset');
      const hash = await hashPassword(input?.newPassword);
      await db.transaction(async client => {
        const profile = await validToken(client, input?.token, 'password_reset', true);
        await client.query("SELECT set_config('app.user_id', $1, true)", [profile.id]);
        await client.query(`UPDATE profiles SET password_hash = $1, must_change_password = false,
          email_verified_at = coalesce(email_verified_at, now()), password_changed_at = now() WHERE id = $2`, [hash, profile.id]);
        await client.query('DELETE FROM auth_sessions WHERE profile_id = $1', [profile.id]);
        await invalidateAuthTokens(client, profile.id);
      });
      if (mailer.configured) {
        try { queue.enqueue(() => mailer.send({ to: initial.email, subject: 'Contraseña cambiada - Administrador Condominio',
          text: 'La contraseña de su cuenta fue cambiada y se cerraron las sesiones anteriores. Si no realizó este cambio, contacte de inmediato al super admin. Nunca le solicitaremos su contraseña por correo.' })); }
        catch { console.warn('Password-change notice could not be queued'); }
      }
      return { message: 'Contraseña actualizada. Inicie sesión con su nueva contraseña.' };
    },
  };
}
