import { createHash } from 'node:crypto';
import type { Queryable } from './database.js';
import { usernameAccessReady } from '../auth/usernames.js';
import { HttpError } from '../http/errors.js';

const protectedTables = ['profiles', 'auth_sessions', 'auth_tokens', 'roles', 'role_permissions', 'profile_communities'];

export function usernameSchemaStatements(source: string): string[] {
  const block = /-- BEGIN USERNAME ACCESS UPGRADE\r?\n([\s\S]+?)-- END USERNAME ACCESS UPGRADE/.exec(source)?.[1];
  if (!block) throw new Error('Username schema block is missing');
  // Explicit reviewed boundaries keep procedural DO blocks intact in both pg
  // and the isolated SQL engine; no general-purpose SQL splitting is required.
  const statements = block.split('-- USERNAME STATEMENT').map(value => value.trim()).filter(Boolean);
  if (statements.length !== 6) throw new Error('Unexpected username migration statement inventory');
  return statements;
}

export async function usernameMigrationPlan(client: Queryable) {
  const version = Number((await client.query('SELECT max(version) AS version FROM public.schema_migrations'))[0]?.version);
  if (![8, 9, 10].includes(version)) throw new HttpError(409, 'La actualización de acceso requiere un esquema compatible entre 8 y 10.', 'USERNAME_MIGRATION_SOURCE');
  const ready = await usernameAccessReady(client);
  if (ready !== (version >= 9)) throw new HttpError(409, 'La versión y la estructura de acceso no coinciden.', 'USERNAME_UPGRADE_INCOMPLETE');
  const indexes = await client.query(`SELECT c.relname,pg_get_indexdef(i.indexrelid) AS definition,i.indisunique,i.indisvalid
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='public.profiles'::regclass
    AND c.relname IN ('profiles_email_unique','profiles_email_lookup','profiles_username_unique') ORDER BY c.relname`);
  const constraints = await client.query(`SELECT conname,convalidated,pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE conrelid='public.profiles'::regclass AND conname='profiles_username_check'`);
  if (ready) {
    const index = indexes.find(row => row.relname === 'profiles_username_unique');
    const expression = String(index?.definition || '').toLowerCase();
    if (!expression.includes('coalesce') || !expression.includes('username') || !expression.includes('replace')
      || !expression.includes('id') || constraints.length !== 1 || !constraints[0].convalidated) {
      throw new HttpError(409, 'La estructura de usuarios requiere revisión; no se aplicaron cambios.', 'USERNAME_UPGRADE_INCOMPLETE');
    }
  } else if (constraints.length) throw new HttpError(409, 'Hay una actualización parcial de usuarios.', 'USERNAME_UPGRADE_INCOMPLETE');
  const state: Array<{ table: string; count: number; digest: string }> = [];
  for (const table of protectedTables) {
    const [row] = await client.query<{ count: number; digest: string }>(`SELECT count(*)::int AS count,
      md5(coalesce(string_agg(md5((to_jsonb(t)${table === 'profiles' ? "-'username'" : ''})::text),',' ORDER BY (to_jsonb(t)${table === 'profiles' ? "-'username'" : ''})::text),'')) AS digest
      FROM public.${table} t`);
    state.push({ table, ...row });
  }
  const protectedDigest = createHash('sha256').update(JSON.stringify(state)).digest('hex');
  const fingerprint = createHash('sha256').update(JSON.stringify({ version, indexes, constraints, state })).digest('hex');
  return { version, targetVersion: 9, alreadyApplied: ready, accounts: state[0].count as number, fingerprint, protectedDigest };
}

export async function applyUsernameMigration(client: Queryable, source: string, expectedFingerprint: string) {
  await client.query("SET LOCAL lock_timeout='5s'");
  await client.query('LOCK TABLE public.profiles IN ACCESS EXCLUSIVE MODE');
  await client.query('LOCK TABLE public.auth_sessions,public.auth_tokens,public.roles,public.role_permissions,public.profile_communities IN SHARE ROW EXCLUSIVE MODE');
  const before = await usernameMigrationPlan(client);
  if (before.alreadyApplied) return { ...before, changed: false };
  if (!/^[a-f0-9]{64}$/.test(expectedFingerprint) || expectedFingerprint !== before.fingerprint) {
    throw new HttpError(409, 'El estado cambió desde la vista previa. Obtenga una nueva confirmación.', 'MIGRATION_STATE_CHANGED');
  }
  for (const statement of usernameSchemaStatements(source)) await client.query(statement);
  const after = await usernameMigrationPlan(client);
  if (after.protectedDigest !== before.protectedDigest || !after.alreadyApplied) {
    throw new HttpError(409, 'No se pudo comprobar la conservación de cuentas y permisos; se revierte la actualización.', 'MIGRATION_INTEGRITY_FAILED');
  }
  return { ...after, changed: true };
}
