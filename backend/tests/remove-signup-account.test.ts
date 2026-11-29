import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Database, Row } from '../scr/config/database.js';
import { applySignupRemoval, previewSignupRemoval } from '../scripts/remove-signup-account-data.js';
import { TestDatabase, startTestApp, TEST_ADMIN } from './helpers.js';
import { startSmtpInbox, emailToken } from './smtp-helper.js';

async function fixture() {
  const database = new TestDatabase(); await database.setup();
  const smtp = await startSmtpInbox(); const app = await startTestApp(database, { admin: true, mailer: smtp.mailer });
  const community = await app.request('/api/community', 'PUT', { name: 'Removal fixture', type: 'houses', unit_count: 1 });
  assert.equal(community.status, 200);
  const treasury = await app.request('/api/users', 'POST', { username: 'treasury.keep', email: TEST_ADMIN.email,
    full_name: 'Retained treasury', role: 'treasurer', password: 'Retained-fixture-password-2026', community_ids: [community.body.data.community.id] });
  assert.equal(treasury.status, 201);
  const request = async (route: string, data: unknown) => {
    const response = await fetch(app.base + '/api/auth/' + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  assert.equal((await request('register', { username: 'pending.remove', email: TEST_ADMIN.email, full_name: 'Pending fixture',
    password: 'Pending-fixture-password-2026', requested_role: 'treasurer' })).status, 202);
  await app.drainMail(); assert.equal((await request('verify-email', { token: emailToken(smtp.messages[0]) })).status, 200);
  const login = await request('login', { username: 'pending.remove', password: 'Pending-fixture-password-2026' }); assert.equal(login.status, 200);
  const target = { id: login.body.data.user.id as string, username: 'pending.remove' };
  return { database, app, target, targetCookie: login.cookie!, property: community.body.data.units[0].id,
    close: async () => { await app.close(); await smtp.close(); await database.close(); } };
}
async function rows(database: TestDatabase) {
  return database.query(`SELECT * FROM (SELECT 'profiles' AS kind,to_jsonb(t) AS value FROM profiles t UNION ALL
    SELECT 'sessions',to_jsonb(t) FROM auth_sessions t UNION ALL SELECT 'tokens',to_jsonb(t) FROM auth_tokens t
    UNION ALL SELECT 'audit',to_jsonb(t) FROM audit_logs t) snapshot ORDER BY kind,value::text`);
}

test('pending-signup preview is read-only and removes only exact identity despite shared email', async () => {
  const f = await fixture();
  try {
    const before = await rows(f.database); const plan = await previewSignupRemoval(f.database, f.target);
    assert.equal(plan.accountsBefore, 3); assert.match(plan.confirmation, /^[a-f0-9]{64}$/);
    assert.deepEqual(await rows(f.database), before);
    const retained = await f.database.query('SELECT * FROM profiles WHERE id<>$1 ORDER BY id', [f.target.id]);
    const policy = await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code');
    const result = await applySignupRemoval(f.database, f.target, plan.confirmation);
    assert.equal(result.applied, true); assert.equal(result.remainingAccounts, 2); assert.equal(result.removed.profiles, 1);
    assert.deepEqual(await f.database.query('SELECT * FROM profiles ORDER BY id'), retained);
    assert.deepEqual(await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'), policy);
    assert.equal((await f.app.request('/api/auth/me')).status, 200);
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: f.targetCookie } })).status, 401);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM audit_logs WHERE record_id=$1 OR user_id=$1::uuid', [f.target.id]))[0].count, 0);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM auth_tokens WHERE profile_id=$1', [f.target.id]))[0].count, 0);
  } finally { await f.close(); }
});

test('stale confirmations and mismatched identity refuse before any deletion', async () => {
  const f = await fixture();
  try {
    const plan = await previewSignupRemoval(f.database, f.target);
    await f.database.query("UPDATE profiles SET full_name='Later fixture edit' WHERE id=$1", [f.target.id]);
    const before = await rows(f.database);
    await assert.rejects(applySignupRemoval(f.database, f.target, plan.confirmation), /state changed/);
    await assert.rejects(previewSignupRemoval(f.database, { id: f.app.adminId, username: f.target.username }), /exact pending/);
    assert.deepEqual(await rows(f.database), before);
  } finally { await f.close(); }
});

test('business references and unexpected cascading relations block the removal', async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO files(path,filename,mime_type,size_bytes,uploaded_by) VALUES('general/fixture.pdf','fixture.pdf','application/pdf',1,$1)", [f.target.id]);
    await assert.rejects(previewSignupRemoval(f.database, f.target), /business or unreviewed/);
    await f.database.query('DELETE FROM files WHERE uploaded_by=$1', [f.target.id]);
    // File metadata has no audit trigger; model retained business history explicitly.
    await f.database.query(`INSERT INTO audit_logs(action,table_name,record_id,new_data)
      VALUES('INSERT','files','isolated-file-history',jsonb_build_object('uploaded_by',$1::text))`, [f.target.id]);
    await assert.rejects(previewSignupRemoval(f.database, f.target), /business audit/);
    await f.database.query('CREATE TABLE public.unreviewed_relation(profile_id uuid REFERENCES profiles(id) ON DELETE CASCADE)');
    await f.database.query('INSERT INTO public.unreviewed_relation VALUES($1)', [f.target.id]);
    await assert.rejects(previewSignupRemoval(f.database, f.target), /business or unreviewed/);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM profiles'))[0].count, 3);
  } finally { await f.close(); }
});

test('late deletion failure rolls back profile tokens sessions and targeted audit cleanup together', async () => {
  const f = await fixture();
  try {
    const plan = await previewSignupRemoval(f.database, f.target); const before = await rows(f.database);
    const failing: Database = { query: f.database.query.bind(f.database), close: async () => {},
      transaction: work => f.database.transaction(client => work({ query: async <T extends Row>(sql: string, values?: unknown[]) => {
        const result = await client.query<T>(sql, values);
        if (sql.startsWith('DELETE FROM public.profiles')) throw new Error('Isolated late removal failure');
        return result;
      } })) };
    await assert.rejects(applySignupRemoval(failing, f.target, plan.confirmation), /Isolated late removal failure/);
    assert.deepEqual(await rows(f.database), before);
  } finally { await f.close(); }
});
