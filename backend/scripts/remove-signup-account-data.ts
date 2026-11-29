import { createHash } from 'node:crypto';
import type { Database, Queryable } from '../scr/config/database.js';
import { usernameValue } from '../scr/auth/usernames.js';

export interface SignupTarget { id: string; username: string }
const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const auditIdentityKeys = ['id', 'profile_id', 'target_id', 'user_id', 'created_by', 'uploaded_by', 'assigned_by', 'updated_by', 'verified_by', 'revoked_by'];
const accountAudit = (alias = 't') => `coalesce((${alias}.user_id=$1::uuid OR ${alias}.record_id=$1::text OR `
  + auditIdentityKeys.flatMap(key => ['old_data', 'new_data'].map(field => `${alias}.${field}->>'${key}'=$1::text`)).join(' OR ') + '),false)';
const metadataTables = ['profiles', 'profile_properties', 'profile_communities', 'auth_sessions', 'auth_tokens'];
const refuse = (message: string): never => { throw new Error('Signup removal refused: ' + message); };

async function namespaces(client: Queryable) {
  const rows = await client.query('SELECT DISTINCT data_schema FROM public.communities WHERE isolation_ready AND data_schema IS NOT NULL ORDER BY data_schema');
  const result = [...new Set<string>(['public', ...rows.map(row => row.data_schema)])];
  if (result.some(value => value !== 'public' && !/^community_[a-f0-9]{32}$/.test(value))) refuse('unreviewed community schema');
  return result;
}
function removableColumn(schema: string, table: string, column: string, schemas: string[]) {
  return schemas.includes(schema) && column === 'profile_id' && (table === 'profile_properties'
    || schema === 'public' && ['auth_sessions', 'auth_tokens', 'profile_communities'].includes(table));
}
async function protectedState(client: Queryable, target: SignupTarget, schemas: string[]) {
  const tables = await client.query(`SELECT n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind='r' AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY n.nspname,c.relname`);
  const state = [];
  for (const table of tables) {
    let where = 'true';
    if (table.schema === 'public' && table.name === 'profiles') where = 't.id<>$1::uuid';
    else if (schemas.includes(table.schema) && table.name === 'audit_logs') where = 'NOT ' + accountAudit();
    else if (removableColumn(table.schema, table.name, 'profile_id', schemas)) where = 't.profile_id<>$1::uuid';
    const [row] = await client.query(`SELECT count(*)::int AS count,
      md5(coalesce(string_agg(md5(to_jsonb(t)::text),',' ORDER BY md5(to_jsonb(t)::text)),'')) AS digest
      FROM ${quote(table.schema)}.${quote(table.name)} t WHERE ${where}`, where === 'true' ? [] : [target.id]);
    state.push({ ...table, ...row });
  }
  return state;
}

export async function signupRemovalPlan(client: Queryable, target: SignupTarget) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(target.id) || usernameValue(target.username) !== target.username) refuse('invalid exact identity');
  const [profile] = await client.query(`SELECT id,username,role,registration_source,role_request_status,
    md5(to_jsonb(p)::text) AS signature FROM public.profiles p WHERE id=$1 AND username=$2`, [target.id, target.username]);
  if (!profile || profile.role !== 'user' || profile.registration_source !== 'self' || profile.role_request_status !== 'pending') {
    refuse('target is not the exact pending self-registration account');
  }
  if (!(await client.query("SELECT id FROM public.profiles WHERE role='super_admin' AND active AND disabled_at IS NULL LIMIT 1")).length) refuse('no usable superadministrator');
  const schemas = await namespaces(client);
  const relations = await client.query(`SELECT n.nspname AS schema,c.relname AS table,a.attname AS column,cardinality(k.conkey) AS columns
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.conkey[1]
    WHERE k.contype='f' AND k.confrelid='public.profiles'::regclass ORDER BY n.nspname,c.relname,a.attname`);
  const references = [];
  for (const relation of relations) {
    if (relation.columns !== 1) refuse('composite account relation requires review');
    const [row] = await client.query(`SELECT count(*)::int AS count FROM ${quote(relation.schema)}.${quote(relation.table)} WHERE ${quote(relation.column)}=$1`, [target.id]);
    if (row.count && !removableColumn(relation.schema, relation.table, relation.column, schemas)
      && !(schemas.includes(relation.schema) && relation.table === 'audit_logs' && relation.column === 'user_id')) {
      refuse('business or unreviewed records reference this account');
    }
    references.push({ ...relation, count: row.count });
  }
  const audits = [];
  for (const schema of schemas) {
    const rows = await client.query(`SELECT table_name,count(*)::int AS count FROM ${quote(schema)}.audit_logs t WHERE ${accountAudit()}
      GROUP BY table_name ORDER BY table_name`, [target.id]);
    if (rows.some(row => !metadataTables.includes(row.table_name))) refuse('business audit history requires review');
    audits.push({ schema, rows });
  }
  const protectedRows = await protectedState(client, target, schemas);
  const confirmation = hash({ target, signature: profile.signature, references, audits, protectedRows });
  return { target, schemas, references, audits, confirmation, protectedRows,
    accountsBefore: (await client.query('SELECT count(*)::int AS count FROM public.profiles'))[0].count as number };
}
export async function previewSignupRemoval(database: Database, target: SignupTarget) {
  return database.transaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    return signupRemovalPlan(client, target);
  });
}
export async function applySignupRemoval(database: Database, target: SignupTarget, expected: string) {
  return database.transaction(async client => {
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query('LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE');
    await client.query('SELECT id FROM public.profiles WHERE id=$1 AND username=$2 FOR UPDATE', [target.id, target.username]);
    const plan = await signupRemovalPlan(client, target);
    if (!/^[a-f0-9]{64}$/.test(expected) || plan.confirmation !== expected) refuse('state changed since preview');
    await client.query("SELECT set_config('app.user_id','',true)");
    const removed: Record<string, number> = {};
    for (const table of ['auth_sessions', 'auth_tokens', 'profile_communities']) {
      removed[table] = (await client.query(`DELETE FROM public.${table} WHERE profile_id=$1 RETURNING 1`, [target.id])).length;
    }
    for (const schema of plan.schemas) removed[schema + '.profile_properties'] = (await client.query(`DELETE FROM ${quote(schema)}.profile_properties WHERE profile_id=$1 RETURNING 1`, [target.id])).length;
    const clearAudits = async () => {
      for (const schema of plan.schemas) {
        const key = schema + '.audit_logs';
        removed[key] = (removed[key] || 0) + (await client.query(`DELETE FROM ${quote(schema)}.audit_logs t WHERE ${accountAudit()} RETURNING 1`, [target.id])).length;
      }
    };
    await clearAudits();
    removed.profiles = (await client.query('DELETE FROM public.profiles WHERE id=$1 AND username=$2 RETURNING 1', [target.id, target.username])).length;
    if (removed.profiles !== 1) refuse('exact account deletion not confirmed');
    await clearAudits(); // Remove only this account's deletion-trigger record too.
    if (JSON.stringify(await protectedState(client, target, plan.schemas)) !== JSON.stringify(plan.protectedRows)) refuse('protected account or business state changed');
    return { applied: true, target: target.username, removed, remainingAccounts: plan.accountsBefore - 1,
      otherAccountsAndDataUnchanged: true, backupCreated: false };
  });
}
