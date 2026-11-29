import { createHash, randomBytes } from 'node:crypto';
import { controlDb as db, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { hashPassword, validatePassword, verifyPassword } from './passwords.js';
import { currentUser, getIdentity, type AuthUser, type Identity } from './context.js';
import { lookupAccount, usernameSelection } from './usernames.js';
export { emailAddress } from './usernames.js';

export const SESSION_COOKIE = 'condominio_session';
export const SESSION_MILLISECONDS = 8 * 60 * 60 * 1000;
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const userSelection = `SELECT p.id, p.full_name, p.email, p.role, p.must_change_password, r.name AS role_name,
  ${usernameSelection()} AS username,
  p.registration_source, p.requested_role, p.role_request_status, p.email_verified_at,
  coalesce((SELECT jsonb_agg(rp.permission_code ORDER BY rp.permission_code)
    FROM role_permissions rp WHERE rp.role_code = p.role), '[]'::jsonb) AS permissions
  FROM profiles p JOIN roles r ON r.code = p.role`;

export const getUser = async (id: string, client: Queryable = db): Promise<AuthUser> => {
  const [user] = await client.query(`${userSelection} WHERE p.id = $1 AND p.active AND p.disabled_at IS NULL`, [id]);
  if (!user) throw new HttpError(401, 'La cuenta no está disponible');
  return user as AuthUser;
};
export async function createSession(id: string, client: Queryable = db) {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_MILLISECONDS);
  const [session] = await client.query(`INSERT INTO auth_sessions(profile_id, token_hash, csrf_token, expires_at)
    VALUES ($1, $2, $3, $4) RETURNING id`, [id, tokenHash(token), csrfToken, expires.toISOString()]);
  return { token, csrfToken, expires, sessionId: session.id, user: await getUser(id, client) };
}
export async function identityForToken(token?: string): Promise<Identity | undefined> {
  if (!token || !/^[\w-]{43}$/.test(token)) return undefined;
  const [row] = await db.query(`SELECT s.id AS session_id, s.csrf_token, u.* FROM auth_sessions s
    JOIN (${userSelection} WHERE p.active AND p.disabled_at IS NULL) u ON u.id=s.profile_id
    WHERE s.token_hash = $1 AND s.expires_at > now()`, [tokenHash(token)]);
  if (!row) return undefined;
  const { session_id, csrf_token, ...user } = row;
  return { user: user as AuthUser, sessionId: session_id, csrfToken: csrf_token };
}
export async function login(input: Row) {
  const invalidCredentials = () => new HttpError(401, input?.username !== undefined ? 'Usuario o contraseña incorrectos' : 'Correo o contraseña incorrectos');
  // Invalid and unknown addresses share the same outward credentials error.
  let profile: Row | undefined;
  try { profile = await lookupAccount(input); }
  catch (error) { if (!(error instanceof HttpError) || error.status !== 400) throw error; /* Verify the dummy hash below. */ }
  const valid = await verifyPassword(input?.password, profile?.password_hash);
  if (!valid || !profile?.active || profile.disabled_at) throw invalidCredentials();
  return db.transaction(async client => {
    const [locked] = await client.query('SELECT active, password_hash, disabled_at FROM profiles WHERE id = $1 FOR UPDATE', [profile.id]);
    if (!locked?.active || locked.disabled_at || locked.password_hash !== profile.password_hash) throw invalidCredentials();
    await client.query("SELECT set_config('app.user_id', $1, true)", [profile.id]);
    if (getIdentity()) await client.query('DELETE FROM auth_sessions WHERE id = $1', [getIdentity()!.sessionId]);
    await client.query('DELETE FROM auth_sessions WHERE profile_id = $1 AND expires_at <= now()', [profile.id]);
    await client.query('UPDATE profiles SET last_login_at = now() WHERE id = $1', [profile.id]);
    return createSession(profile.id, client);
  });
}
export const logout = async () => {
  await db.query('DELETE FROM auth_sessions WHERE id = $1', [getIdentity()!.sessionId]);
  return true;
};
export async function changePassword(input: Row) {
  const user = currentUser();
  const password = validatePassword(input?.newPassword);
  const [profile] = await db.query('SELECT password_hash FROM profiles WHERE id = $1 AND active', [user.id]);
  if (!profile || !await verifyPassword(input?.currentPassword, profile.password_hash)) throw new HttpError(401, 'La contraseña actual no es correcta');
  if (input.currentPassword === password) throw new HttpError(400, 'La nueva contraseña debe ser diferente');
  const hash = await hashPassword(password);
  return db.transaction(async client => {
    const [locked] = await client.query('SELECT password_hash FROM profiles WHERE id = $1 AND active FOR UPDATE', [user.id]);
    if (!locked || locked.password_hash !== profile.password_hash) throw new HttpError(409, 'La cuenta cambió; vuelva a iniciar sesión');
    await client.query('UPDATE profiles SET password_hash = $1, must_change_password = false, password_changed_at = now() WHERE id = $2', [hash, user.id]);
    await client.query('DELETE FROM auth_sessions WHERE profile_id = $1', [user.id]);
    await client.query('DELETE FROM auth_tokens WHERE profile_id = $1', [user.id]);
    return createSession(user.id, client);
  });
}
export const isInitialized = async () => (await db.query("SELECT id FROM profiles WHERE role = 'super_admin' AND active LIMIT 1")).length > 0;
