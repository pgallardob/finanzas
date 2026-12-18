import { HttpError } from '../http/errors.js';
import { controlDb, type Queryable } from './database.js';
import { communityScope, trustedSchema } from './communityScope.js';

export const LABOR_TABLES = ['employee_contract_drafts', 'employee_vacations'];
export async function laborReady(client: Queryable = controlDb) {
  if (Number((await client.query('SELECT max(version) AS version FROM public.schema_migrations'))[0]?.version || 0) < 7) return false;
  const namespace = communityScope()?.schema || 'public'; trustedSchema(namespace);
  const [tables] = await client.query('SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AS ready', [namespace + '.employee_contract_drafts', namespace + '.employee_vacations']);
  return tables.ready === true;
}
export async function requireLabor(client: Queryable) {
  if (!await laborReady(client)) throw new HttpError(503, 'Falta activar la estructura laboral. No se guardó esta operación.', 'LABOR_UPGRADE_REQUIRED');
}

// Reuse the canonical source, never a live community's customized definitions.
export function laborSchemaSql(source: string, schema: string) {
  const block = /-- BEGIN EMPLOYEE LABOR UPGRADE\r?\n([\s\S]+?)-- END EMPLOYEE LABOR UPGRADE/.exec(source)?.[1];
  if (!block) throw new Error('Employee labor upgrade block is missing');
  const quoted = trustedSchema(schema);
  let sql = block.replace(/INSERT INTO public\.schema_migrations\(version\) VALUES \(7\) ON CONFLICT DO NOTHING;/, '');
  for (const table of LABOR_TABLES) {
    sql = sql.replaceAll(`CREATE TABLE IF NOT EXISTS ${table}`, `CREATE TABLE IF NOT EXISTS ${quoted}."${table}"`)
      .replace(new RegExp(`ON ${table}(?=[(\\s])`, 'g'), `ON ${quoted}."${table}"`);
  }
  sql = sql.replace(/REFERENCES employees\(/g, `REFERENCES ${quoted}.employees(`);
  if (schema !== 'public') sql = sql.replaceAll('public.set_updated_at()', 'public.set_community_updated_at()').replaceAll('public.record_audit_change()', 'public.record_community_audit_change()');
  return sql;
}
export async function applyLaborSchema(client: Queryable, source: string, schema: string) {
  // The versioned block contains table/index/trigger DDL, not procedural bodies.
  for (const statement of laborSchemaSql(source, schema).split(';').map(value => value.trim()).filter(Boolean)) await client.query(statement);
}
export async function laborMigrationPlan(client: Queryable) {
  const version = Number((await client.query('SELECT max(version) AS version FROM public.schema_migrations'))[0]?.version);
  if (![6, 7, 8, 9, 10].includes(version)) throw new Error('Employee labor upgrade requires a compatible schema');
  const rows = await client.query('SELECT DISTINCT data_schema FROM public.communities WHERE isolation_ready AND data_schema IS NOT NULL ORDER BY data_schema');
  const namespaces = [...new Set<string>(['public', ...rows.map(row => row.data_schema)])];
  for (const namespace of namespaces) {
    trustedSchema(namespace);
    const [present] = await client.query('SELECT to_regclass($1) IS NOT NULL AS drafts,to_regclass($2) IS NOT NULL AS vacations', [namespace + '.employee_contract_drafts', namespace + '.employee_vacations']);
    if (version === 6 && (present.drafts || present.vacations)) throw new Error('Existing labor tables require a reviewed migration; no data was overwritten');
    if (version >= 7 && (!present.drafts || !present.vacations)) throw new Error('Incomplete labor structure requires review; no empty replacement was created');
  }
  return { version, namespaces, alreadyApplied: version >= 7 };
}
