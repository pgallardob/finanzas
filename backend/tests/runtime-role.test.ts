import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TestDatabase, schema, startTestApp } from './helpers.js';
import { createRuntimeRole, publicRuntimeRolePlan, runtimeRolePlan, RUNTIME_ROLE } from '../scr/config/runtimeRole.js';
import { checkClientDatabase } from '../scr/config/clientInstallation.js';
import { unitStateUpgradePlan } from '../scr/config/unitStateSchema.js';

async function fixture() { const database = new TestDatabase(); await database.setup(); return database; }

test('runtime account preview is read-only and exposes no credential material', async () => {
  const database = await fixture();
  try {
    const source = await schema(); const before = await database.transaction(client => unitStateUpgradePlan(client));
    const plan = await database.transaction(async client => { await client.query('SET TRANSACTION READ ONLY'); return runtimeRolePlan(client, source); });
    const output = publicRuntimeRolePlan(plan);
    assert.equal(output.role, RUNTIME_ROLE); assert.equal(output.schemaVersion, 10);
    assert.equal(output.protectedDigest, before.protectedDigest); assert.match(output.confirmation, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(output), /password|verifier|postgresql:\/\//i);
    assert.deepEqual(await database.query('SELECT rolname FROM pg_roles WHERE rolname=$1', [RUNTIME_ROLE]), []);
  } finally { await database.close(); }
});

test('a limited runtime gets application grants without administrator membership or migration writes', async () => {
  const database = await fixture();
  try {
    const source = await schema(); const plan = await database.transaction(client => runtimeRolePlan(client, source));
    let password = '';
    const existing = 'T'.repeat(46) + '-9';
    const result = await createRuntimeRole(database, source, plan.confirmation, async value => { password = value; }, existing);
    assert.equal(result.protectedRecordsUnchanged, true); assert.equal(result.protectedDigest, plan.state.protectedDigest);
    assert.match(password, /^[a-zA-Z0-9_-]{48}$/); assert.ok(!JSON.stringify(result).includes(password));
    assert.equal(password, existing, 'A private credential from a rolled-back attempt must be reusable without rotation');
    const [stored] = await database.query('SELECT rolpassword FROM pg_authid WHERE rolname=$1', [RUNTIME_ROLE]);
    assert.match(stored.rolpassword, /^SCRAM-SHA-256\$4096:/); assert.ok(!stored.rolpassword.includes(password));
    const [attributes] = await database.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,rolinherit,rolcanlogin FROM pg_roles WHERE rolname=$1', [RUNTIME_ROLE]);
    assert.deepEqual(attributes, { rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolinherit: false, rolcanlogin: true });
    await database.engine.exec(`SET ROLE "${RUNTIME_ROLE}"`);
    const readiness = await checkClientDatabase({ query: database.query.bind(database), transaction: database.transaction.bind(database), close: async () => {} });
    assert.equal(readiness.restrictedDatabaseRole, true); assert.equal(readiness.schemaVersion, 10);
    const [privileges] = await database.query(`SELECT has_database_privilege(current_user,current_database(),'CREATE') AS can_prepare_schema,
      has_schema_privilege(current_user,'public','CREATE') AS can_create_public_objects,
      has_table_privilege(current_user,'public.profiles','INSERT') AS can_manage_application_accounts,
      has_table_privilege(current_user,'public.schema_migrations','INSERT') AS can_write_migrations`);
    assert.deepEqual(privileges, { can_prepare_schema: true, can_create_public_objects: false, can_manage_application_accounts: true, can_write_migrations: false });
  } finally { await database.close(); }
});

test('the application superadministrator can still prepare an independent community under the limited SQL role', async () => {
  const database = await fixture(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const source = await schema(); const plan = await database.transaction(client => runtimeRolePlan(client, source));
    await createRuntimeRole(database, source, plan.confirmation, async () => {});
    await database.engine.exec(`SET ROLE "${RUNTIME_ROLE}"`);
    app = await startTestApp(database, { admin: true });
    const current = await app.request('/api/community', 'PUT', { name: 'Comunidad actual del rol limitado', type: 'houses', unit_count: 1 });
    assert.equal(current.status, 200, JSON.stringify(current.body));
    const additional = await app.request('/api/communities', 'POST', { name: 'Comunidad independiente del rol limitado', type: 'houses', unit_count: 1 });
    assert.equal(additional.status, 201, JSON.stringify(additional.body));
    const prepared = await app.request('/api/communities/' + additional.body.data.community.id + '/prepare', 'POST');
    assert.equal(prepared.status, 200, JSON.stringify(prepared.body)); assert.equal(prepared.body.data.prepared, true);
    assert.equal((await database.query('SELECT max(version)::int AS version FROM public.schema_migrations'))[0].version, 10);
  } finally { await app?.close(); await database.close(); }
});

test('stale confirmations and private credential persistence failures roll back the new role', async () => {
  const database = await fixture();
  try {
    const source = await schema(); const plan = await database.transaction(client => runtimeRolePlan(client, source));
    await assert.rejects(createRuntimeRole(database, source, '0'.repeat(64), async () => {}), (error: any) => error.code === 'RUNTIME_ROLE_PREVIEW_CHANGED');
    await assert.rejects(createRuntimeRole(database, source, plan.confirmation, async () => { throw new Error('Synthetic private-output failure'); }), /Synthetic private-output failure/);
    assert.deepEqual(await database.query('SELECT rolname FROM pg_roles WHERE rolname=$1', [RUNTIME_ROLE]), []);
    assert.equal((await database.transaction(client => unitStateUpgradePlan(client))).protectedDigest, plan.state.protectedDigest);
  } finally { await database.close(); }
});

test('an existing SQL account is never reset or silently adopted', async () => {
  const database = await fixture();
  try {
    await database.engine.exec(`CREATE ROLE "${RUNTIME_ROLE}" NOLOGIN`);
    const before = await database.query('SELECT * FROM pg_roles WHERE rolname=$1', [RUNTIME_ROLE]);
    await assert.rejects(database.transaction(async client => runtimeRolePlan(client, await schema())), (error: any) => error.code === 'RUNTIME_ROLE_ALREADY_EXISTS');
    assert.deepEqual(await database.query('SELECT * FROM pg_roles WHERE rolname=$1', [RUNTIME_ROLE]), before);
  } finally { await database.close(); }
});
