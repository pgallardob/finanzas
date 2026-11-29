import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TestDatabase, startTestApp, schema } from './helpers.js';
import { applyUsernameMigration, usernameMigrationPlan } from '../scr/config/usernameSchema.js';

const source = await schema();

async function fixture() {
  const database = new TestDatabase();
  await database.engine.exec((await schema()).replace(/-- BEGIN USERNAME ACCESS UPGRADE[\s\S]+?-- END USERNAME ACCESS UPGRADE/, ''));
  const app = await startTestApp(database, { admin: true });
  return { database, app, close: async () => { await app.close(); await database.close(); } };
}

test('read-only preview and reviewed upgrade retain account UUIDs hashes roles sessions grants and audit rows', async () => {
  const f = await fixture();
  try {
    const before = await f.database.query("SELECT to_jsonb(p)-'username' AS row FROM profiles p ORDER BY id");
    const audits = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const plan = await f.database.transaction(async client => {
      await client.query('SET TRANSACTION READ ONLY'); return usernameMigrationPlan(client);
    });
    assert.equal(plan.version, 8); assert.equal(plan.alreadyApplied, false);
    assert.deepEqual(await f.database.query("SELECT to_jsonb(p)-'username' AS row FROM profiles p ORDER BY id"), before);
    const result = await f.database.transaction(client => applyUsernameMigration(client, source, plan.fingerprint));
    assert.equal(result.changed, true); assert.equal(result.version, 9);
    assert.deepEqual(await f.database.query("SELECT to_jsonb(p)-'username' AS row FROM profiles p ORDER BY id"), before);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audits);
    assert.equal((await f.app.request('/api/auth/me')).status, 200, 'The original opaque session is still valid');
    const again = await f.database.transaction(client => applyUsernameMigration(client, source, plan.fingerprint));
    assert.equal(again.changed, false);
  } finally { await f.close(); }
});

test('stale preview refuses the upgrade without adding a username column or deleting old email uniqueness', async () => {
  const f = await fixture();
  try {
    const plan = await usernameMigrationPlan(f.database);
    await f.database.query("UPDATE profiles SET full_name='Changed fixture' WHERE id=$1", [f.app.adminId]);
    await assert.rejects(f.database.transaction(client => applyUsernameMigration(client, source, plan.fingerprint)), /estado cambió/);
    assert.equal((await usernameMigrationPlan(f.database)).version, 8);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='username' AND NOT attisdropped"))[0].count, 0);
  } finally { await f.close(); }
});

test('late DDL failure rolls back schema marker index changes and all account state', async () => {
  const f = await fixture();
  try {
    const plan = await usernameMigrationPlan(f.database);
    await assert.rejects(f.database.transaction(async client => {
      await applyUsernameMigration(client, source, plan.fingerprint);
      throw new Error('Isolated migration failure');
    }), /Isolated migration failure/);
    const after = await usernameMigrationPlan(f.database);
    assert.equal(after.version, 8); assert.equal(after.fingerprint, plan.fingerprint);
  } finally { await f.close(); }
});

test('partial schema fails closed instead of silently enabling username writes', async () => {
  const f = await fixture();
  try {
    await f.database.query('ALTER TABLE profiles ADD COLUMN username text');
    await assert.rejects(usernameMigrationPlan(f.database), /incompleta/);
    const response = await f.app.request('/api/users', 'POST', { username: 'blocked.fixture', email: 'blocked@example.invalid',
      full_name: 'Partial fixture', password: 'Partial-fixture-password-2026', role: 'user' });
    assert.equal(response.status, 503);
    assert.equal(response.body.code, 'USERNAME_UPGRADE_INCOMPLETE');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM profiles'))[0].count, 1);
  } finally { await f.close(); }
});
