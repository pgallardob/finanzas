import { createHash, randomBytes } from 'node:crypto';
import type { Database, Queryable } from './database.js';
import { unitStateUpgradePlan } from './unitStateSchema.js';

export const RUNTIME_ROLE = 'condominio_runtime';
const identifier = (value: string) => '"' + value.replaceAll('"', '""') + '"';
const qualified = (row: { schema: string; name: string }) => identifier(row.schema) + '.' + identifier(row.name);
const fail = (code: string): never => { throw Object.assign(new Error('Runtime SQL account provisioning blocked.'), { code }); };

export async function runtimeRolePlan(client: Queryable, source: string) {
  const state = await unitStateUpgradePlan(client);
  if (state.version !== 10) fail('RUNTIME_ROLE_SCHEMA_REQUIRED');
  const [operator] = await client.query(`SELECT r.rolsuper,r.rolcreaterole,d.oid AS database_oid,d.datname AS database_name
    FROM pg_roles r CROSS JOIN pg_database d WHERE r.rolname=current_user AND d.datname=current_database()`);
  if (!operator?.rolsuper && !operator?.rolcreaterole) fail('RUNTIME_ROLE_OPERATOR_REQUIRED');
  if ((await client.query('SELECT oid FROM pg_roles WHERE rolname=$1', [RUNTIME_ROLE])).length) fail('RUNTIME_ROLE_ALREADY_EXISTS');
  const tables = new Set([...source.matchAll(/CREATE TABLE IF NOT EXISTS (?:public\.)?([a-z_]+)\s*\(/gi)].map(match => match[1]));
  const views = new Set([...source.matchAll(/CREATE OR REPLACE VIEW (?:public\.)?([a-z_]+)\s+AS/gi)].map(match => match[1]));
  const functionNames = [...source.matchAll(/CREATE OR REPLACE FUNCTION (?:public\.)?([a-z_]+)\(\) RETURNS trigger/gi)].map(match => match[1]);
  const relations = await client.query<{ schema: string; name: string; kind: string; row_security: boolean }>(`SELECT n.nspname AS schema,c.relname AS name,c.relkind AS kind,c.relrowsecurity AS row_security
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1::text[])
    AND c.relkind IN('r','p','v','m','S') ORDER BY n.nspname,c.relname`, [state.schemas]);
  if (relations.some(row => row.row_security || !(['r','p'].includes(row.kind) ? tables.has(row.name) : ['v','m'].includes(row.kind) ? views.has(row.name) : row.kind === 'S'))) fail('RUNTIME_ROLE_OBJECT_REVIEW_REQUIRED');
  if (relations.filter(row => ['r','p'].includes(row.kind)).length !== state.tables) fail('RUNTIME_ROLE_TABLE_INVENTORY_REQUIRED');
  const functions = await client.query<{ schema: string; name: string; arguments: string; security_definer: boolean }>(`SELECT n.nspname AS schema,p.proname AS name,
    pg_get_function_identity_arguments(p.oid) AS arguments,p.prosecdef AS security_definer FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=ANY($1::text[]) AND p.proname=ANY($2::text[])
    ORDER BY n.nspname,p.proname,p.oid`, [state.schemas, functionNames]);
  if (functions.some(row => row.arguments !== '' || row.security_definer)
    || functionNames.some(name => !functions.some(row => row.schema === 'public' && row.name === name))) fail('RUNTIME_ROLE_FUNCTION_REVIEW_REQUIRED');
  const confirmation = createHash('sha256').update(JSON.stringify({ state, operator, relations, functions, role: RUNTIME_ROLE })).digest('hex');
  return { role: RUNTIME_ROLE, state, databaseName: String(operator.database_name), databaseOid: Number(operator.database_oid), relations, functions, confirmation };
}

export function publicRuntimeRolePlan(plan: Awaited<ReturnType<typeof runtimeRolePlan>>) {
  return { role: plan.role, schemaVersion: plan.state.version, managedSchemas: plan.state.schemas.length,
    protectedTables: plan.state.tables, protectedDigest: plan.state.protectedDigest,
    views: plan.relations.filter(row => ['v','m'].includes(row.kind)).length, functions: plan.functions.length, confirmation: plan.confirmation };
}

export async function createRuntimeRole(database: Database, source: string, confirmation: string,
  savePrivateCredential: (password: string) => Promise<void>, existingPrivatePassword?: string) {
  if (!/^[a-f0-9]{64}$/.test(confirmation)) fail('RUNTIME_ROLE_CONFIRMATION_REQUIRED');
  const password = existingPrivatePassword ?? randomBytes(36).toString('base64url');
  if (!/^[A-Za-z0-9_-]{48}$/.test(password)) fail('RUNTIME_ROLE_PRIVATE_CREDENTIAL_INVALID');
  return database.transaction(async client => {
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('condominio-runtime-role'),hashtext(current_database()))");
    const plan = await runtimeRolePlan(client, source);
    if (plan.confirmation !== confirmation) fail('RUNTIME_ROLE_PREVIEW_CHANGED');
    // Neon requires the original password over verified TLS and rejects client-
    // encrypted verifiers at COMMIT. Encrypt on the server; never log this SQL.
    await client.query("SET LOCAL password_encryption='scram-sha-256'");
    const [command] = await client.query("SELECT format('CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10 PASSWORD %L',$1::text,$2::text) AS sql", [RUNTIME_ROLE, password]);
    await client.query(String(command.sql));
    const role = identifier(RUNTIME_ROLE);
    // CREATE is limited to this database so the app superadministrator can still
    // prepare independent community schemas; it is not the CREATEDB attribute.
    await client.query(`GRANT CONNECT,CREATE ON DATABASE ${identifier(plan.databaseName)} TO ${role}`);
    for (const schema of plan.state.schemas) await client.query(`GRANT USAGE ON SCHEMA ${identifier(schema)} TO ${role}`);
    for (const row of plan.relations) {
      if (row.kind === 'S') await client.query(`GRANT USAGE,SELECT ON SEQUENCE ${qualified(row)} TO ${role}`);
      else {
        const privileges = ['v','m'].includes(row.kind) || row.name === 'schema_migrations' ? 'SELECT' : 'SELECT,INSERT,UPDATE,DELETE,REFERENCES';
        await client.query(`GRANT ${privileges} ON TABLE ${qualified(row)} TO ${role}`);
      }
    }
    for (const row of plan.functions) await client.query(`GRANT EXECUTE ON FUNCTION ${qualified(row)}() TO ${role}`);
    const [created] = await client.query(`SELECT r.rolcanlogin,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.rolbypassrls,r.rolinherit,
      (SELECT count(*)::int FROM pg_auth_members m WHERE m.member=r.oid) AS memberships FROM pg_roles r WHERE r.rolname=$1`, [RUNTIME_ROLE]);
    if (!created?.rolcanlogin || created.rolsuper || created.rolcreatedb || created.rolcreaterole || created.rolreplication
      || created.rolbypassrls || created.rolinherit || created.memberships !== 0) fail('RUNTIME_ROLE_PRIVILEGES_UNSAFE');
    const after = await unitStateUpgradePlan(client);
    if (after.protectedDigest !== plan.state.protectedDigest) fail('RUNTIME_ROLE_PROTECTED_RECORDS_CHANGED');
    await savePrivateCredential(password);
    return { role: RUNTIME_ROLE, changed: true, managedSchemas: plan.state.schemas.length, protectedTables: after.tables,
      protectedRecordsUnchanged: true, protectedDigest: after.protectedDigest, noAdministratorMembership: true };
  });
}
