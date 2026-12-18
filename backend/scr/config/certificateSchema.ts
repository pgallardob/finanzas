import { controlDb, type Queryable } from './database.js';
import { communityScope, trustedSchema } from './communityScope.js';
import { HttpError } from '../http/errors.js';

export const CERTIFICATE_TABLES = ['certificate_issuers', 'certificate_people', 'certificate_residences'];
export async function certificateReady(client: Queryable = controlDb) {
  const [migration] = await client.query('SELECT max(version) AS version FROM public.schema_migrations');
  if (Number(migration.version) < 8) return false;
  const schema = communityScope()?.schema || 'public'; trustedSchema(schema);
  const [row] = await client.query('SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AND to_regclass($3) IS NOT NULL AS ready', CERTIFICATE_TABLES.map(table => schema + '.' + table));
  return row.ready === true;
}
export async function requireCertificateSchema(client: Queryable) {
  if (!await certificateReady(client)) throw new HttpError(503, 'Falta activar la estructura de emisión de certificados. No se modificaron datos.', 'CERTIFICATE_UPGRADE_REQUIRED');
}
export function certificateSchemaSql(source: string, schema: string) {
  const block = /-- BEGIN CERTIFICATE ISSUANCE UPGRADE\r?\n([\s\S]+?)-- END CERTIFICATE ISSUANCE UPGRADE/.exec(source)?.[1];
  if (!block) throw new Error('Certificate issuance schema block is missing');
  const quoted = trustedSchema(schema);
  let sql = block.replace(/INSERT INTO public\.schema_migrations\(version\) VALUES \(8\) ON CONFLICT DO NOTHING;/, '');
  for (const table of CERTIFICATE_TABLES) sql = sql.replaceAll(`CREATE TABLE IF NOT EXISTS ${table}`, `CREATE TABLE IF NOT EXISTS ${quoted}."${table}"`)
    .replace(new RegExp(`ON ${table}(?=[(\\s])`, 'g'), `ON ${quoted}."${table}"`)
    .replaceAll(`REFERENCES ${table}(`, `REFERENCES ${quoted}."${table}"(`);
  sql = sql.replaceAll('REFERENCES properties(', `REFERENCES ${quoted}.properties(`).replaceAll('REFERENCES files(', `REFERENCES ${quoted}.files(`);
  if (schema !== 'public') sql = sql.replaceAll('public.set_updated_at()', 'public.set_community_updated_at()').replaceAll('public.record_audit_change()', 'public.record_community_audit_change()');
  return sql;
}
export async function applyCertificateSchema(client: Queryable, source: string, schema: string) {
  for (const statement of certificateSchemaSql(source, schema).split(';').map(value => value.trim()).filter(Boolean)) await client.query(statement);
}
export async function certificateMigrationPlan(client: Queryable) {
  const version = Number((await client.query('SELECT max(version) AS version FROM public.schema_migrations'))[0]?.version);
  if (![7, 8, 9, 10].includes(version)) throw new Error('Certificate issuance upgrade requires a compatible schema from 7 to 10');
  const rows = await client.query('SELECT DISTINCT data_schema FROM public.communities WHERE isolation_ready AND data_schema IS NOT NULL ORDER BY data_schema');
  const namespaces = [...new Set<string>(['public', ...rows.map(row => row.data_schema)])];
  for (const schema of namespaces) {
    trustedSchema(schema);
    for (const required of ['properties', 'profile_properties', 'owners', 'tenants', 'tenant_history', 'files', 'audit_logs', 'employee_contract_drafts', 'employee_vacations', 'charge_balances']) {
      const [row] = await client.query('SELECT to_regclass($1) IS NOT NULL AS present', [schema + '.' + required]);
      if (!row.present) throw new Error('An existing namespace is incomplete; certificate upgrade stopped without replacement tables');
    }
    for (const table of CERTIFICATE_TABLES) {
      const [row] = await client.query('SELECT to_regclass($1) IS NOT NULL AS present', [schema + '.' + table]);
      if ((version === 7 && row.present) || (version >= 8 && !row.present)) throw new Error('Certificate structure is partial; reviewed migration required');
    }
  }
  return { version, namespaces, alreadyApplied: version >= 8 };
}
