import { controlDb, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';

export function usernameValue(value: unknown): string {
  if (typeof value !== 'string') throw new HttpError(400, 'Ingrese un usuario de acceso válido');
  const username = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,47}$/.test(username)) {
    throw new HttpError(400, 'El usuario debe tener entre 3 y 48 letras sin acentos, números, puntos, guiones o guiones bajos');
  }
  return username;
}

export const optionalUsername = (value: unknown) => value === undefined ? undefined : usernameValue(value);

export function emailAddress(value: unknown): string {
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
    throw new HttpError(400, 'El correo electrónico no es válido');
  }
  return value.trim().toLowerCase();
}

export const storedUsername = (row: Row) => row.username ?? 'u_' + String(row.id).replaceAll('-', '');

// JSON projection preserves read compatibility with installations before schema 9.
// Existing accounts get a stable login without rewriting their rows or credentials.
export const usernameSelection = (alias = 'p') => `CASE WHEN to_jsonb(${alias}) ? 'username'
  THEN coalesce(to_jsonb(${alias})->>'username', 'u_' || replace(${alias}.id::text, '-', '')) ELSE NULL END`;

export async function usernameAccessReady(client: Queryable = controlDb): Promise<boolean> {
  const [result] = await client.query(`SELECT
    EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='username' AND NOT attisdropped) AS has_column,
    EXISTS(SELECT 1 FROM public.schema_migrations WHERE version=9) AS has_version,
    EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.profiles_username_unique') AND indisunique AND indisvalid) AS has_index,
    EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.profiles_email_unique') AND indisunique AND indisvalid) AS legacy_index`);
  if (result.has_column && result.has_version && result.has_index && !result.legacy_index) return true;
  if (!result.has_column && !result.has_version && !result.has_index && result.legacy_index) return false;
  throw new HttpError(503, 'La actualización de usuarios está incompleta. No se modificaron cuentas.', 'USERNAME_UPGRADE_INCOMPLETE');
}

export function requireUsernameUpgrade(ready: boolean, username: string | undefined) {
  if (username !== undefined && !ready) throw new HttpError(503,
    'Esta instalación todavía no tiene habilitado el acceso por usuario. Solicite la actualización de acceso.', 'USERNAME_UPGRADE_REQUIRED');
}

// Read at most two rows: shared email must never select an arbitrary account,
// even if only one of the matching accounts is currently active.
export async function lookupAccount(input: Row, client: Queryable = controlDb): Promise<Row | undefined> {
  let where: string; let values: unknown[];
  if (input?.username !== undefined && typeof input.username === 'string' && !input.username.includes('@')) {
    const username = usernameValue(input.username);
    if (!await usernameAccessReady(client)) return undefined;
    where = "lower(coalesce(p.username, 'u_' || replace(p.id::text, '-', '')))=$1";
    values = [username];
    if (input.email !== undefined) { where += ' AND lower(p.email)=$2'; values.push(emailAddress(input.email)); }
  } else {
    const email = emailAddress(input?.username ?? input?.email);
    if (input?.username !== undefined && input?.email !== undefined && emailAddress(input.email) !== email) return undefined;
    where = 'lower(p.email)=$1'; values = [email];
  }
  const rows = await client.query(`SELECT p.*,p.password_changed_at::text AS credential_stamp,
    ${usernameSelection()} AS login_username FROM public.profiles p WHERE ${where} ORDER BY p.id LIMIT 2`, values);
  return rows.length === 1 ? rows[0] : undefined;
}
