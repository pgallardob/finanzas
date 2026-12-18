import { createHash } from 'node:crypto';
import { controlDb as db, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { requireRecord } from '../http/handlers.js';
import { lockUsersManager, requireUsersManager } from './usersService.js';

const roleLabels: Record<string, string> = { super_admin: 'Superadministrador', community_admin: 'Administrador de comunidad', treasurer: 'Tesorero', secretary: 'Secretario', user: 'Usuario' };
const staffRoles = ['community_admin', 'treasurer', 'secretary'];
const requires: Record<string, string[]> = {
  'owners.write': ['owners.read'], 'properties.write': ['properties.read'], 'tenants.write': ['tenants.read'],
  'finance.write': ['finance.read', 'properties.read'], 'staff.write': ['staff.read'], 'certificates.manage': ['certificates.read'],
  'certificates.financial': ['certificates.read'], 'portal.payments': ['portal.read'], 'portal.certificates': ['portal.read']
};
const groups: Record<string, string> = { users: 'Administración del sistema', owners: 'Propietarios', properties: 'Unidades', tenants: 'Arrendatarios', finance: 'Finanzas', staff: 'Personal', certificates: 'Certificados', portal: 'Portal de sus unidades', files: 'Documentos', audit: 'Auditoría' };
function allowedRoles(code: string) {
  if (code === 'users.manage') return ['super_admin'];
  return ['super_admin', ...staffRoles, ...(code.startsWith('portal.') || code === 'files.upload' ? ['user'] : [])];
}
async function permissions(client: Queryable) {
  const rows = await client.query('SELECT code,description FROM public.permissions ORDER BY code');
  return rows.map(row => ({ code: row.code as string, label: row.code === 'finance.write' ? 'Gestionar pagos, egresos y proveedores' : row.description as string,
    group: groups[row.code.split('.')[0]] || 'Otros privilegios', requires: requires[row.code] || [], allowed_roles: allowedRoles(row.code),
    note: row.code === 'users.manage' ? 'Exclusivo del superadministrador: cuentas, cargos, comunidades y privilegios.'
      : row.code === 'finance.write' ? 'Los valores de Gastos Comunes siguen siendo exclusivos del superadministrador.'
      : row.code === 'finance.read' ? 'Incluye movimientos y datos asociados de unidades y contactos.'
      : row.code === 'audit.read' ? 'Solo operaciones del alcance de auditoría de su cargo y de los recursos que puede consultar.'
      : row.code.startsWith('portal.') ? 'Únicamente sus unidades asignadas, dentro de comunidades autorizadas.' : '' }));
}
async function roleRows(client: Queryable, code?: string) {
  return client.query(`SELECT r.code,r.description,r.xmin::text AS role_revision,
    coalesce((SELECT jsonb_agg(jsonb_build_object('code',p.permission_code,'revision',p.xmin::text) ORDER BY p.permission_code)
      FROM public.role_permissions p WHERE p.role_code=r.code),'[]'::jsonb) AS grants,
    (SELECT count(*)::integer FROM public.profiles p WHERE p.role=r.code) AS accounts,
    (SELECT count(*)::integer FROM public.profiles p WHERE p.role=r.code AND p.active AND p.disabled_at IS NULL) AS active_accounts
    FROM public.roles r ${code === undefined ? '' : 'WHERE r.code=$1'} ORDER BY r.code`, code === undefined ? [] : [code]);
}
function model(row: Row, catalog: Awaited<ReturnType<typeof permissions>>) {
  const stored = row.grants.map((grant: Row) => grant.code);
  const version = createHash('sha256').update(JSON.stringify([row.code, row.role_revision, row.grants.map((grant: Row) => [grant.code, grant.revision])])).digest('hex');
  return { code: row.code as string, label: roleLabels[row.code] || 'Cargo registrado', description: row.description,
    permissions: row.code === 'super_admin' ? catalog.map(permission => permission.code).sort() : stored,
    version, editable: row.code !== 'super_admin', accounts: row.accounts as number, active_accounts: row.active_accounts as number };
}
export async function getRolePermissions() {
  const actor = requireUsersManager();
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id, false);
    const catalog = await permissions(client); const rows = await roleRows(client);
    return { scope: 'global', permissions: catalog, roles: rows.map(row => model(row, catalog)) };
  });
}
export async function updateRolePermissions(code: string, input: Row) {
  const actor = requireUsersManager();
  if (code === 'super_admin') throw new HttpError(403, 'El acceso total del superadministrador está protegido y no se puede modificar.', 'ROLE_PERMISSIONS_PROTECTED');
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['permissions', 'expected_version'].includes(key))) throw new HttpError(400, 'La configuración global contiene campos no admitidos');
  if (!Array.isArray(input.permissions) || input.permissions.length > 100 || input.permissions.some((value: unknown) => typeof value !== 'string')
    || new Set(input.permissions).size !== input.permissions.length || typeof input.expected_version !== 'string' || !/^[a-f0-9]{64}$/.test(input.expected_version)) throw new HttpError(400, 'Seleccione privilegios válidos y una versión verificada');
  const desired = [...input.permissions].sort() as string[];
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id);
    requireRecord((await client.query('SELECT code FROM public.roles WHERE code=$1 FOR UPDATE', [code]))[0], 'Rol');
    const catalog = await permissions(client);
    for (const permission of desired) {
      const item = catalog.find(row => row.code === permission);
      if (!item) throw new HttpError(400, 'Uno de los privilegios no existe en el catálogo autorizado');
      if (!item.allowed_roles.includes(code)) throw new HttpError(403, 'Este privilegio está reservado y no puede concederse a este rol.', 'ROLE_PERMISSION_RESERVED');
      if (item.requires.some(required => !desired.includes(required))) throw new HttpError(400, 'Para habilitar «' + item.label + '» seleccione también sus permisos de consulta requeridos.');
    }
    const current = model((await roleRows(client, code))[0], catalog);
    const unchanged = JSON.stringify(current.permissions) === JSON.stringify(desired);
    if (unchanged) return { scope: 'global', changed: false, role: current, affected_accounts: current.accounts, revoked_sessions: 0 };
    if (input.expected_version !== current.version) throw new HttpError(409, 'Los privilegios de este rol cambiaron desde su consulta. Actualice y revise el borrador antes de guardar.', 'ROLE_PERMISSIONS_CHANGED');
    await client.query('DELETE FROM public.role_permissions WHERE role_code=$1 AND NOT(permission_code=ANY($2::text[]))', [code, desired]);
    for (const permission of desired.filter(value => !current.permissions.includes(value))) {
      await client.query('INSERT INTO public.role_permissions(role_code,permission_code) VALUES($1,$2)', [code, permission]);
    }
    // Bump the existing role's MVCC version without changing its identity or
    // description. This also detects ABA transitions through an empty grant set.
    await client.query('UPDATE public.roles SET name=name WHERE code=$1', [code]);
    const [revoked] = await client.query(`WITH removed AS (DELETE FROM public.auth_sessions s USING public.profiles p
      WHERE s.profile_id=p.id AND p.role=$1 RETURNING s.id) SELECT count(*)::integer AS count FROM removed`, [code]);
    const saved = model((await roleRows(client, code))[0], catalog);
    await client.query(`INSERT INTO public.audit_logs(user_id,action,table_name,record_id,old_data,new_data)
      VALUES($1,'ROLE_PERMISSIONS_UPDATE','role_permissions',$2,$3,$4)`, [actor.id, code,
      JSON.stringify({ scope: 'global', permissions: current.permissions }), JSON.stringify({ scope: 'global', permissions: saved.permissions, affected_accounts: saved.accounts, revoked_sessions: revoked.count })]);
    return { scope: 'global', changed: true, role: saved, affected_accounts: saved.accounts, revoked_sessions: revoked.count as number };
  });
}
