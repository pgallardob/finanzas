import { controlDb as db, type Queryable, type Row } from '../config/database.js';
import { communityScope, dataAccess, dataTable } from '../config/communityScope.js';
import { isolationVersion } from './communityAccessService.js';
import { demand, getIdentity } from '../auth/context.js';
import { emailAddress } from '../auth/sessions.js';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { creationOperationId, requestOperation } from '../http/operation.js';
import { HttpError } from '../http/errors.js';
import { requireRecord, text } from '../http/handlers.js';
import { optionalUsername, requireUsernameUpgrade, storedUsername, usernameAccessReady, usernameSelection } from '../auth/usernames.js';
import { accountUuid, readPageQuery, searchSql, searchValue } from './usersReadOptions.js';

const roles = ['super_admin', 'community_admin', 'treasurer', 'secretary', 'user'];
export function requireUsersManager() {
  const actor = demand('users.manage');
  if (actor.role !== 'super_admin') throw new HttpError(403, 'Solo el superadministrador administra cuentas y comunidades autorizadas');
  return actor;
}
export async function lockUsersManager(client: Queryable, actorId: string, serialize = true) {
  // All account mutations use the same lock order, including password resets.
  if (serialize) await client.query('LOCK TABLE profiles IN SHARE ROW EXCLUSIVE MODE');
  const identity = getIdentity();
  const [actor] = await client.query(`SELECT p.id FROM public.profiles p JOIN public.auth_sessions s ON s.profile_id=p.id
    WHERE p.id=$1 AND s.id=$2 AND s.expires_at>now() AND p.role='super_admin' AND p.active
      AND p.disabled_at IS NULL AND NOT p.must_change_password FOR SHARE OF p,s`, [actorId, identity?.sessionId || null]);
  if (!actor) throw new HttpError(401, 'La sesión o sus permisos cambiaron; vuelva a ingresar');
}
const sameIds = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const operationConflict = () => new HttpError(409, 'Este intento corresponde a otros datos o a una cuenta modificada. Revise la cuenta antes de iniciar otro intento.', 'IDEMPOTENCY_CONFLICT');
function selection() {
  const scoped = dataAccess()?.mode !== 'control' || !!communityScope();
  const properties = scoped ? `(SELECT jsonb_agg(jsonb_build_object('id',pr.id,'unit_number',pr.unit_number) ORDER BY pr.unit_number)
    FROM ${dataTable('profile_properties')} pp JOIN ${dataTable('properties')} pr ON pr.id=pp.property_id WHERE pp.profile_id=p.id)` : "'[]'::jsonb";
  return `SELECT p.id, p.full_name, p.email, ${usernameSelection()} AS username, p.role, r.name AS role_name, p.active, p.must_change_password,
  p.registration_source, p.requested_role, p.role_request_status, p.email_verified_at, p.disabled_at,
  p.last_login_at, p.created_at, p.password_changed_at::text AS credential_version, coalesce(${properties}, '[]'::jsonb) AS properties
  FROM profiles p JOIN roles r ON r.code = p.role`;
}
async function withAssignments(rows: Row[], client: Queryable = db) {
  if (await isolationVersion(client) < 6) return rows;
  const grants = await client.query(`SELECT pc.profile_id,c.id,c.name FROM public.profile_communities pc
    JOIN public.communities c ON c.id=pc.community_id WHERE pc.active AND pc.profile_id=ANY($1::uuid[]) ORDER BY lower(c.name),c.id`, [rows.map(row => row.id)]);
  return rows.map(row => ({ ...row, communities: grants.filter(grant => grant.profile_id === row.id).map(({ id, name }) => ({ id, name })) }));
}
function communityIds(input: unknown): string[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input) || input.length > 500 || input.some(id => typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))) throw new HttpError(400, 'Asignación de comunidades no válida');
  return [...new Set(input.map(id => id.toLowerCase()))];
}
async function assignCommunities(client: Queryable, id: string, ids: string[] | undefined, actorId: string, role: string, active: boolean) {
  const version = await isolationVersion(client);
  if (version < 6) {
    if (ids !== undefined || role === 'community_admin') throw new HttpError(503, 'Falta aplicar la actualización de aislamiento');
    return;
  }
  if (!(await client.query("SELECT id FROM public.profiles WHERE id=$1 AND role='super_admin' AND active AND disabled_at IS NULL FOR SHARE", [actorId])).length) {
    throw new HttpError(403, 'Solo un superadministrador activo puede otorgar comunidades');
  }
  if (ids !== undefined) {
    if (role === 'super_admin' && ids.length) throw new HttpError(400, 'El superadministrador tiene acceso global y no necesita asignaciones de comunidad');
    const ready = ids.length ? await client.query('SELECT id FROM public.communities WHERE id=ANY($1::uuid[]) AND isolation_ready AND data_schema IS NOT NULL FOR KEY SHARE', [ids]) : [];
    if (ready.length !== ids.length) throw new HttpError(400, 'Una o más comunidades no están preparadas para operar');
    await client.query('UPDATE public.profile_communities SET active=false WHERE profile_id=$1 AND NOT(community_id=ANY($2::uuid[])) AND active', [id, ids]);
    for (const community of ids) await client.query(`INSERT INTO public.profile_communities(profile_id,community_id,assigned_by) VALUES ($1,$2,$3)
      ON CONFLICT(profile_id,community_id) DO UPDATE SET active=true,assigned_by=excluded.assigned_by
      WHERE NOT profile_communities.active`, [id, community, actorId]);
  }
  if (role === 'community_admin' && active && !(await client.query('SELECT community_id FROM public.profile_communities WHERE profile_id=$1 AND active LIMIT 1', [id])).length) {
    throw new HttpError(400, 'Asigne al menos una comunidad preparada o desactive el administrador para quitar todas');
  }
}
function roleCode(value: unknown) {
  if (typeof value !== 'string' || !roles.includes(value)) throw new HttpError(400, 'Rol no válido');
  return value;
}
function fullName(value: unknown) {
  const name = text(value, 'Nombre');
  if (name.length > 200) throw new HttpError(400, 'El nombre no puede superar 200 caracteres');
  return name;
}
function propertyIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 500 || value.some(id => typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))) {
    throw new HttpError(400, 'La asignación de propiedades no es válida');
  }
  return [...new Set(value.map(id => id.toLowerCase()))];
}
async function assignProperties(client: Queryable, id: string, input: unknown, actorId: string) {
  const ids = propertyIds(input);
  if (await isolationVersion(client) >= 6) {
    const scope = communityScope();
    if (!scope) throw new HttpError(409, 'Seleccione la comunidad para asignar unidades', 'COMMUNITY_SELECTION_REQUIRED');
    const [target] = await client.query('SELECT role FROM profiles WHERE id=$1', [id]);
    if (target.role !== 'super_admin' && !(await client.query('SELECT 1 FROM public.profile_communities WHERE profile_id=$1 AND community_id=$2 AND active', [id, scope.id])).length) {
      throw new HttpError(409, 'Asigne primero esta comunidad a la cuenta antes de elegir sus unidades');
    }
  }
  const properties = dataTable('properties'); const assignments = dataTable('profile_properties');
  const existing = await client.query(`SELECT property_id FROM ${assignments} WHERE profile_id=$1 FOR UPDATE`, [id]);
  const added = ids.filter(property => !existing.some(row => row.property_id === property));
  if (added.length) {
    const rows = await client.query(`SELECT id FROM ${properties} WHERE id = ANY($1::uuid[]) AND active AND deleted_at IS NULL FOR KEY SHARE`, [added]);
    if (rows.length !== added.length) throw new HttpError(400, 'Una o más propiedades no están activas o no existen');
  }
  await client.query(`DELETE FROM ${assignments} WHERE profile_id=$1 AND NOT(property_id=ANY($2::uuid[]))`, [id, ids]);
  for (const property of added) await client.query(`INSERT INTO ${assignments}(profile_id,property_id,assigned_by) VALUES($1,$2,$3)`, [id, property, actorId]);
}
export async function bootstrapAdmin(input: Row) {
  const username = optionalUsername(input?.username);
  const email = emailAddress(input?.email);
  const name = fullName(input?.full_name);
  const hash = await hashPassword(input?.password);
  return db.transaction(async client => {
    await client.query('LOCK TABLE profiles IN SHARE ROW EXCLUSIVE MODE');
    if ((await client.query("SELECT id FROM profiles WHERE role = 'super_admin' AND active LIMIT 1")).length) {
      throw new HttpError(409, 'Ya existe un super admin; use la administración de usuarios');
    }
    const ready = await usernameAccessReady(client); requireUsernameUpgrade(ready, username);
    const [user] = await client.query(`INSERT INTO profiles(full_name, email, password_hash, role, must_change_password${ready ? ',username' : ''})
      VALUES ($1, $2, $3, 'super_admin', false${ready ? ',$4' : ''}) RETURNING id, email, role, ${usernameSelection('profiles')} AS username`,
    ready ? [name, email, hash, username ?? null] : [name, email, hash]);
    return user;
  });
}
export const getUsers = async () => { requireUsersManager(); return withAssignments(await db.query(`${selection()} ORDER BY p.full_name, p.id`)); };
export async function getUsersPage(query: Record<string, unknown>) {
  requireUsersManager();
  const options = readPageQuery(query, ['status'], 20), status = options.string('status', 16);
  if (!['', 'active', 'inactive', 'pending'].includes(status)) throw new HttpError(400, 'Estado de cuenta no válido');
  const [result] = await db.query(`WITH matching AS (
    SELECT p.id FROM profiles p WHERE ($1='' OR position($1 IN ${searchSql(`concat_ws(' ',${usernameSelection()},p.full_name,p.email)`)})>0)
      AND ($2='' OR $2='active' AND p.active AND p.disabled_at IS NULL
        OR $2='inactive' AND (NOT p.active OR p.disabled_at IS NOT NULL)
        OR $2='pending' AND p.registration_source='self' AND p.email_verified_at IS NULL)
  ), page AS (${selection()} WHERE p.id IN(SELECT id FROM matching) ORDER BY lower(p.full_name),p.id LIMIT $3 OFFSET $4)
  SELECT (SELECT count(*)::integer FROM matching) AS total,
    (SELECT count(*)::integer FROM profiles WHERE active AND disabled_at IS NULL) AS active_total,
    coalesce(jsonb_agg(to_jsonb(page) ORDER BY lower(full_name),id) FILTER(WHERE id IS NOT NULL),'[]'::jsonb) AS items FROM page`,
  [searchValue(options.search), status, options.page_size, (options.page - 1) * options.page_size]);
  return { ...result, items: await withAssignments(result.items), page: options.page, page_size: options.page_size };
}
export async function getUser(id: string) {
  requireUsersManager();
  if (!accountUuid(id)) throw new HttpError(400, 'Cuenta no válida');
  return requireRecord((await withAssignments(await db.query(`${selection()} WHERE p.id=$1`, [id])))[0], 'Cuenta');
}
export const getRoles = () => {
  requireUsersManager();
  return db.query(`SELECT r.*, coalesce(jsonb_agg(rp.permission_code ORDER BY rp.permission_code)
    FILTER (WHERE rp.permission_code IS NOT NULL), '[]'::jsonb) AS permissions
    FROM roles r LEFT JOIN role_permissions rp ON rp.role_code = r.code GROUP BY r.code ORDER BY r.code`);
};
export async function createUser(input: Row) {
  const actor = requireUsersManager();
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Se requiere un objeto JSON');
  if (input?.active !== undefined && typeof input.active !== 'boolean') throw new HttpError(400, 'Estado de cuenta no válido');
  const username = optionalUsername(input.username);
  const email = emailAddress(input?.email);
  const name = fullName(input?.full_name);
  const role = roleCode(input?.role);
  if (role === 'community_admin' && await isolationVersion() < 6) throw new HttpError(503, 'Falta aplicar la actualización de aislamiento');
  const communities = communityIds(input?.community_ids);
  const hash = await hashPassword(input?.password);
  const ids = propertyIds(input?.property_ids ?? []);
  const operationId = creationOperationId('users');
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id);
    const ready = await usernameAccessReady(client); requireUsernameUpgrade(ready, username);
    if (ready && username === undefined && (await client.query('SELECT id FROM profiles WHERE lower(email)=$1 AND id IS DISTINCT FROM $2::uuid LIMIT 1', [email, operationId ?? null])).length) {
      throw new HttpError(409, 'Para compartir un correo entre cuentas debe indicar un usuario de acceso distinto');
    }
    const values = [name, email, hash, role, input.active ?? true, operationId ?? null];
    if (ready) values.push(username ?? null);
    const [user] = await client.query(`INSERT INTO profiles(id,full_name,email,password_hash,role,must_change_password,active${ready ? ',username' : ''})
      VALUES(coalesce($6::uuid,gen_random_uuid()),$1,$2,$3,$4,true,$5${ready ? ',$7' : ''}) ON CONFLICT(id) DO NOTHING RETURNING id`, values);
    if (!user) {
      const current = requireRecord((await client.query('SELECT * FROM profiles WHERE id=$1 FOR UPDATE', [operationId]))[0], 'Cuenta');
      if (current.disabled_at) throw new HttpError(409, 'La cuenta de este intento fue suspendida; no se reactivó.', 'IDEMPOTENCY_ARCHIVED');
      const grants = await isolationVersion(client) >= 6 ? await client.query('SELECT community_id FROM public.profile_communities WHERE profile_id=$1 AND active', [current.id]) : [];
      const scoped = dataAccess()?.mode !== 'control' || !!communityScope();
      const assignments = scoped ? await client.query(`SELECT property_id FROM ${dataTable('profile_properties')} WHERE profile_id=$1`, [current.id]) : [];
      if (ready && current.username !== (username ?? null) || current.full_name !== name || current.email !== email || current.role !== role || current.active !== (input.active ?? true)
        || current.registration_source !== 'admin' || !current.must_change_password
        || !sameIds(grants.map(row => row.community_id), communities || []) || !sameIds(assignments.map(row => row.property_id), ids)
        || !await verifyPassword(input.password, current.password_hash)) throw operationConflict();
      requestOperation()!.replayed = true;
      return (await withAssignments(await client.query(`${selection()} WHERE p.id=$1`, [current.id]), client))[0];
    }
    await assignCommunities(client, user.id, communities, actor.id, role, input.active ?? true);
    if (input.property_ids !== undefined || ids.length) await assignProperties(client, user.id, ids, actor.id);
    return (await withAssignments(await client.query(`${selection()} WHERE p.id = $1`, [user.id]), client))[0];
  });
}
export async function updateUser(id: string, input: Row) {
  const actor = requireUsersManager();
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Se requiere un objeto JSON');
  if (input.active !== undefined && typeof input.active !== 'boolean') throw new HttpError(400, 'Estado de cuenta no válido');
  const name = input.full_name === undefined ? undefined : fullName(input.full_name);
  const role = input.role === undefined ? undefined : roleCode(input.role);
  const email = input.email === undefined ? undefined : emailAddress(input.email);
  const username = optionalUsername(input.username);
  const ids = input.property_ids === undefined ? undefined : propertyIds(input.property_ids);
  const communities = communityIds(input.community_ids);
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id);
    const ready = await usernameAccessReady(client); requireUsernameUpgrade(ready, username);
    const current = requireRecord((await client.query('SELECT * FROM profiles WHERE id = $1 FOR UPDATE', [id]))[0], 'Usuario');
    const usernameChanged = ready && username !== undefined && username !== storedUsername(current);
    const nextRole = role ?? current.role;
    const active = input.active ?? current.active;
    if (nextRole === 'community_admin' && await isolationVersion(client) < 6) throw new HttpError(503, 'Falta aplicar la actualización de aislamiento');
    if (nextRole === 'community_admin' && active && (current.role !== 'community_admin' || !current.active) && communities === undefined) throw new HttpError(400, 'Confirme explícitamente las comunidades autorizadas al habilitar un administrador');
    if (current.registration_source === 'self' && !current.email_verified_at && (active || nextRole !== 'user')) {
      throw new HttpError(409, 'La cuenta debe verificar su correo antes de activarse o recibir un cargo');
    }
    if (current.registration_source === 'self' && email !== undefined && email !== current.email) {
      throw new HttpError(409, 'No cambie un correo de autorregistro sin verificar la nueva dirección; desactive y vuelva a registrar la cuenta si corresponde');
    }
    if (current.role === 'super_admin' && current.active && !current.disabled_at && (nextRole !== 'super_admin' || !active)) {
      const admins = await client.query("SELECT id FROM profiles WHERE role='super_admin' AND active AND disabled_at IS NULL");
      if (admins.length <= 1) throw new HttpError(409, 'Debe conservar al menos un superadministrador habilitado');
    }
    const stateChanged = input.active !== undefined && (input.active ? !!current.disabled_at : !current.disabled_at);
    const changed = usernameChanged || name !== undefined && name !== current.full_name || email !== undefined && email !== current.email
      || nextRole !== current.role || active !== current.active || stateChanged;
    if (changed) await client.query(`UPDATE profiles SET full_name = coalesce($1, full_name), email = coalesce($2, email), role = $3, active = $4,
      disabled_at = CASE WHEN $6::boolean IS NULL THEN disabled_at WHEN $6 THEN NULL ELSE now() END,
      email_verified_at = CASE WHEN $2::text IS NOT NULL AND lower(email) <> $2 THEN NULL ELSE email_verified_at END,
      role_request_status = CASE WHEN registration_source = 'self' AND email_verified_at IS NOT NULL AND $7::boolean
        THEN CASE WHEN $3 = 'user' AND requested_role <> 'user' THEN 'rejected' ELSE 'approved' END ELSE role_request_status END
      ${ready ? ',username=coalesce($8::text,username)' : ''}
      WHERE id = $5`, [name ?? null, email ?? null, nextRole, active, id, input.active ?? null, role !== undefined && role !== current.role,
      ...(ready ? [usernameChanged ? username! : null] : [])]);
    await assignCommunities(client, id, communities, actor.id, nextRole, active);
    if (ids !== undefined) await assignProperties(client, id, ids, actor.id);
    if (usernameChanged || nextRole !== current.role || active !== current.active || stateChanged || (email !== undefined && email !== current.email)) {
      await client.query('DELETE FROM auth_sessions WHERE profile_id = $1', [id]);
      await client.query('DELETE FROM auth_tokens WHERE profile_id = $1', [id]);
    }
    return (await withAssignments(await client.query(`${selection()} WHERE p.id = $1`, [id]), client))[0];
  });
}
export async function resetPassword(id: string, input: Row) {
  const actor = requireUsersManager();
  const hash = await hashPassword(input?.password);
  if (input.expected_credential_version !== undefined && typeof input.expected_credential_version !== 'string') throw new HttpError(400, 'Versión de credenciales no válida');
  const operationId = creationOperationId('user-password-resets');
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id);
    const current = requireRecord((await client.query('SELECT *,password_changed_at::text AS credential_version FROM profiles WHERE id=$1 FOR UPDATE', [id]))[0], 'Usuario');
    const marker = operationId ? (await client.query("SELECT new_data FROM public.audit_logs WHERE id=$1 AND table_name='profiles' AND action='RESET_PASSWORD'", [operationId]))[0] : null;
    const sameTemporaryPassword = current.must_change_password && await verifyPassword(input.password, current.password_hash);
    if (marker) {
      if (marker.new_data?.target_id !== id || marker.new_data?.result_version !== current.credential_version || !sameTemporaryPassword) throw operationConflict();
      requestOperation()!.replayed = true; return true;
    }
    if (input.expected_credential_version !== undefined && input.expected_credential_version !== current.credential_version) {
      throw new HttpError(409, 'La contraseña cambió desde que abrió el diálogo. Actualice la cuenta y revise antes de restablecerla.', 'ACCOUNT_CREDENTIALS_CHANGED');
    }
    let version = current.credential_version;
    // A new keyed command deliberately closes sessions even if the temporary
    // value matches. Only that command's replay skips the effect above.
    if (!sameTemporaryPassword || operationId) {
      const [updated] = await client.query(`UPDATE profiles SET password_hash=$1,must_change_password=true,
        password_changed_at=now() WHERE id=$2 RETURNING password_changed_at::text AS credential_version`, [hash, id]);
      version = updated.credential_version;
      await client.query('DELETE FROM auth_sessions WHERE profile_id=$1', [id]);
      await client.query('DELETE FROM auth_tokens WHERE profile_id=$1', [id]);
    }
    if (operationId) await client.query(`INSERT INTO public.audit_logs(id,user_id,action,table_name,record_id,new_data)
      VALUES($1,$2,'RESET_PASSWORD','profiles',$3,$4)`, [operationId, actor.id, id, JSON.stringify({ target_id: id, result_version: version })]);
    return true;
  });
}

export async function decideRoleRequest(id: string, approve: boolean) {
  const actor = requireUsersManager();
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id);
    const profile = requireRecord((await client.query('SELECT * FROM profiles WHERE id = $1 FOR UPDATE', [id]))[0], 'Usuario');
    if (profile.registration_source === 'self' && ['treasurer', 'secretary'].includes(profile.requested_role)
      && profile.role_request_status === (approve ? 'approved' : 'rejected') && profile.role === (approve ? profile.requested_role : 'user')) {
      return (await withAssignments(await client.query(`${selection()} WHERE p.id=$1`, [id]), client))[0];
    }
    if (profile.registration_source !== 'self' || profile.role !== 'user' || profile.role_request_status !== 'pending'
      || !['treasurer', 'secretary'].includes(profile.requested_role)) throw new HttpError(409, 'No hay una solicitud de cargo pendiente');
    if (approve && (!profile.email_verified_at || !profile.active || profile.disabled_at)) throw new HttpError(409, 'Debe verificar el correo y habilitar la cuenta antes de aprobar el cargo');
    await client.query(`UPDATE profiles SET role = $1, role_request_status = $2 WHERE id = $3`,
      [approve ? profile.requested_role : 'user', approve ? 'approved' : 'rejected', id]);
    await client.query('DELETE FROM auth_sessions WHERE profile_id = $1', [id]);
    await client.query('DELETE FROM auth_tokens WHERE profile_id = $1', [id]);
    return (await withAssignments(await client.query(`${selection()} WHERE p.id = $1`, [id]), client))[0];
  });
}

export async function allowEmailVerification(id: string) {
  const actor = requireUsersManager();
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id);
    const profile = requireRecord((await client.query('SELECT * FROM profiles WHERE id = $1 FOR UPDATE', [id]))[0], 'Usuario');
    if (profile.registration_source !== 'self' || profile.email_verified_at || profile.role !== 'user') {
      throw new HttpError(409, 'Esta cuenta no tiene una verificación de registro pendiente');
    }
    if (!profile.disabled_at && !profile.active) return (await withAssignments(await client.query(`${selection()} WHERE p.id=$1`, [id]), client))[0];
    // Resume the verification process, not the account or a privileged role.
    await client.query('UPDATE profiles SET disabled_at = NULL, active = false WHERE id = $1', [id]);
    await client.query('DELETE FROM auth_tokens WHERE profile_id = $1', [id]);
    await client.query('DELETE FROM auth_sessions WHERE profile_id = $1', [id]);
    return (await withAssignments(await client.query(`${selection()} WHERE p.id = $1`, [id]), client))[0];
  });
}
