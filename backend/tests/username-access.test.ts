import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { TestDatabase, LegacyTestDatabase, startTestApp, TEST_ADMIN } from './helpers.js';
import { startSmtpInbox, emailToken } from './smtp-helper.js';
import { verifyPassword } from '../scr/auth/passwords.js';
import { randomUUID } from 'node:crypto';

const database = new TestDatabase();
let app: Awaited<ReturnType<typeof startTestApp>>;
let smtp: Awaited<ReturnType<typeof startSmtpInbox>>;
const password = 'Isolated-username-password-2026';
before(async () => { await database.setup(); });
beforeEach(async () => {
  await database.reset(); await database.engine.exec('TRUNCATE profiles CASCADE');
  smtp = await startSmtpInbox();
  app = await startTestApp(database, { admin: true, mailer: smtp.mailer });
});
afterEach(async () => { await app.close(); await smtp.close(); });
after(async () => { await database.close(); });

async function publicRequest(route: string, data: unknown) {
  const response = await fetch(app.base + '/api/auth/' + route, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
async function create(username: string, email = TEST_ADMIN.email) {
  const result = await app.request('/api/users', 'POST', { username, email, full_name: username,
    password, role: 'treasurer', community_ids: [] });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body.data;
}

test('explicit unique usernames allow different accounts sharing email without changing the original administrator', async () => {
  const before = await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]);
  const staff = await create('Treasury.One');
  assert.equal(staff.username, 'treasury.one');
  assert.notEqual(staff.id, app.adminId);
  assert.equal(staff.email, TEST_ADMIN.email);
  assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]), before);
  assert.equal((await app.request('/api/auth/me')).body.data.user.role, 'super_admin');
  assert.equal((await app.request('/api/auth/me')).body.data.user.username, 'u_' + app.adminId.replaceAll('-', ''));
});

test('login selects a username not a client-supplied role and never guesses an ambiguous email', async () => {
  const staff = await create('treasury.one');
  const login = await publicRequest('login', { username: '  TREASURY.ONE  ', password, role: 'super_admin' });
  assert.equal(login.status, 200);
  assert.equal(login.body.data.user.id, staff.id);
  assert.equal(login.body.data.user.role, 'treasurer');
  assert.equal(login.body.data.user.must_change_password, true);
  assert.equal((await publicRequest('login', { email: TEST_ADMIN.email, password: TEST_ADMIN.password })).status, 401);
  assert.equal((await publicRequest('login', { username: 'u_' + app.adminId.replaceAll('-', ''), password: TEST_ADMIN.password })).status, 200);
  assert.equal((await publicRequest('login', { username: 'treasury.one', password: 'Wrong-fixture-password-2026' })).status, 401);
  assert.equal((await publicRequest('login', { username: 'secretary', password })).status, 401);
});

test('public registration with a new username and shared email still requires verification and explicit staff approval', async () => {
  const before = await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]);
  const response = await publicRequest('register', { username: 'public.treasurer', full_name: 'Public fixture', email: TEST_ADMIN.email,
    password, requested_role: 'treasurer', role: 'super_admin', active: true });
  assert.equal(response.status, 202, JSON.stringify(response.body));
  await app.drainMail();
  assert.equal(smtp.messages.length, 1);
  assert.match(smtp.messages[0].text || '', /public\.treasurer/);
  const [pending] = await database.query("SELECT * FROM profiles WHERE username='public.treasurer'");
  assert.equal(pending.role, 'user'); assert.equal(pending.active, false);
  assert.equal((await publicRequest('verify-email', { token: emailToken(smtp.messages[0]) })).status, 200);
  const minimal = await publicRequest('login', { username: 'public.treasurer', password });
  assert.equal(minimal.status, 200); assert.equal(minimal.body.data.user.role, 'user');
  assert.equal((await app.request(`/api/users/${pending.id}/approve-role`, 'POST')).status, 200);
  const approved = await publicRequest('login', { username: 'public.treasurer', password });
  assert.equal(approved.body.data.user.role, 'treasurer');
  assert.equal((await fetch(app.base + '/api/auth/me', { headers: { Cookie: minimal.cookie! } })).status, 401);
  assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]), before);
});

test('verification resend and recovery identify one exact username even when mailboxes are shared', async () => {
  const staff = await create('treasury.recovery');
  const rootBefore = await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]);
  const ambiguous = await publicRequest('forgot-password', { email: TEST_ADMIN.email });
  await app.drainMail(); assert.equal(smtp.messages.length, 0);
  const missing = await publicRequest('forgot-password', { username: 'missing.fixture' });
  assert.deepEqual(missing.body, ambiguous.body);
  const known = await publicRequest('forgot-password', { username: 'treasury.recovery' });
  assert.deepEqual(known.body, ambiguous.body);
  await app.drainMail(); assert.equal(smtp.messages.length, 1);
  const changed = 'Isolated-recovered-password-2026';
  assert.equal((await publicRequest('reset-password', { token: emailToken(smtp.messages[0]), newPassword: changed })).status, 200);
  const [after] = await database.query('SELECT password_hash FROM profiles WHERE id=$1', [staff.id]);
  assert.equal(await verifyPassword(changed, after.password_hash), true);
  assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]), rootBefore);
});

test('username collisions and duplicate attempts cannot replace a different profile or its credentials', async () => {
  const staff = await create('unique.fixture', 'same-mail@example.invalid');
  const before = await database.query('SELECT * FROM profiles WHERE id=$1', [staff.id]);
  const duplicate = await app.request('/api/users', 'POST', { username: 'UNIQUE.FIXTURE', email: 'other@example.invalid',
    full_name: 'Other fixture', password, role: 'secretary' });
  assert.equal(duplicate.status, 409);
  const publicDuplicate = await publicRequest('register', { username: 'unique.fixture', email: 'intruder@example.invalid',
    full_name: 'Not the holder', password, requested_role: 'secretary' });
  assert.equal(publicDuplicate.status, 202);
  await app.drainMail(); assert.equal(smtp.messages.length, 0);
  assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [staff.id]), before);
  for (const username of ['ab', 'not valid', 'contains@domain', 'áccount', 'x'.repeat(49)]) {
    assert.equal((await app.request('/api/users', 'POST', { username, email: 'validation@example.invalid', full_name: 'Validation', password, role: 'user' })).status, 400);
  }
});

test('schema nine can be reapplied with shared mailboxes without recreating the old unique email index', async () => {
  await create('repeatable.one');
  await database.setup();
    assert.equal((await database.query('SELECT max(version) AS version FROM schema_migrations'))[0].version, 10);
  assert.equal((await database.query('SELECT count(*)::int AS count FROM profiles WHERE lower(email)=lower($1)', [TEST_ADMIN.email]))[0].count, 2);
});

test('renaming a username closes only its own sessions and keeps password role email and original administrator intact', async () => {
  const staff = await create('rename.before', 'rename@example.invalid');
  const login = await publicRequest('login', { username: 'rename.before', password });
  assert.equal(login.status, 200);
  const root = await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]);
  const [before] = await database.query('SELECT password_hash,role,email FROM profiles WHERE id=$1', [staff.id]);
  assert.equal((await app.request(`/api/users/${staff.id}`, 'PUT', { username: 'rename.after' })).status, 200);
  assert.equal((await fetch(app.base + '/api/auth/me', { headers: { Cookie: login.cookie! } })).status, 401);
  assert.equal((await publicRequest('login', { username: 'rename.before', password })).status, 401);
  assert.equal((await publicRequest('login', { username: 'rename.after', password })).status, 200);
  assert.deepEqual((await database.query('SELECT password_hash,role,email FROM profiles WHERE id=$1', [staff.id]))[0], before);
  assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]), root);
});

test('keyed account creation preserves the chosen username across a replay and rejects a changed identifier', async () => {
  const key = randomUUID();
  const body = { username: 'replay.username', email: TEST_ADMIN.email, full_name: 'Keyed fixture', password, role: 'treasurer', community_ids: [] };
  const send = (data: unknown) => app.fetch('/api/users', { method: 'POST', headers: {
    'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(data) });
  const first = await send(body); assert.equal(first.status, 201); const record = await first.json();
  const second = await send(body); assert.equal(second.status, 201); const replay = await second.json();
  assert.equal(record.data.id, replay.data.id); assert.equal(replay.data.username, body.username);
  assert.equal((await send({ ...body, username: 'changed.username' })).status, 409);
  assert.equal((await database.query("SELECT count(*)::int AS count FROM profiles WHERE username='replay.username'"))[0].count, 1);
});

test('an explicit username cannot take the generated login of an existing legacy account', async () => {
  const result = await app.request('/api/users', 'POST', { username: 'u_' + app.adminId.replaceAll('-', ''),
    email: 'collision@example.invalid', full_name: 'Not the owner', password, role: 'user' });
  assert.equal(result.status, 409);
  assert.equal((await app.request('/api/auth/me')).body.data.user.role, 'super_admin');
});

test('resend targets the exact pending username and repeated signup preserves its original password and role request', async () => {
  const body = { username: 'pending.exact', email: TEST_ADMIN.email, full_name: 'Pending fixture', password, requested_role: 'treasurer' };
  assert.equal((await publicRequest('register', body)).status, 202); await app.drainMail();
  const [before] = await database.query("SELECT * FROM profiles WHERE username='pending.exact'");
  assert.equal((await publicRequest('register', { ...body, password: 'Other-fixture-password-2026', requested_role: 'secretary' })).status, 202);
  await app.drainMail(); assert.equal(smtp.messages.length, 1);
  await database.query("UPDATE auth_tokens SET created_at=now()-interval '2 minutes' WHERE profile_id=$1", [before.id]);
  await publicRequest('resend-verification', { email: TEST_ADMIN.email }); await app.drainMail(); assert.equal(smtp.messages.length, 1);
  await publicRequest('resend-verification', { username: 'pending.exact', email: 'wrong@example.invalid' }); await app.drainMail(); assert.equal(smtp.messages.length, 1);
  await publicRequest('resend-verification', { username: 'pending.exact' }); await app.drainMail(); assert.equal(smtp.messages.length, 2);
  const [after] = await database.query("SELECT * FROM profiles WHERE username='pending.exact'");
  assert.equal(after.password_hash, before.password_hash); assert.equal(after.requested_role, 'treasurer');
});

test('a queued reset for an old username cannot issue a new token after that username was changed', async () => {
  const staff = await create('queued.before', 'queued@example.invalid');
  let release!: () => void; let started!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const waiting = new Promise<void>(resolve => { started = resolve; });
  const slow = await startTestApp(database, { mailer: { ...smtp.mailer, verify: async () => { started(); await held; await smtp.mailer.verify(); } } });
  try {
    const response = await fetch(slow.base + '/api/auth/forgot-password', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'queued.before' }) });
    assert.equal(response.status, 200); await waiting;
    assert.equal((await app.request(`/api/users/${staff.id}`, 'PUT', { username: 'queued.after' })).status, 200);
    release(); await slow.drainMail();
    assert.equal(smtp.messages.length, 0);
    assert.equal((await database.query('SELECT count(*)::int AS count FROM auth_tokens WHERE profile_id=$1', [staff.id]))[0].count, 0);
  } finally { release(); await slow.close(); }
});

test('legacy installations retain email login and reject explicit username writes without an upgrade', async () => {
  const legacy = new LegacyTestDatabase(); await legacy.setup();
  const local = await startTestApp(legacy, { admin: true });
  try {
    assert.equal((await local.request('/api/auth/me')).status, 200);
    const before = await legacy.query('SELECT count(*)::int AS count FROM profiles');
    const response = await local.request('/api/users', 'POST', { username: 'new.fixture', email: 'new@example.invalid', full_name: 'Legacy fixture', password, role: 'user' });
    assert.equal(response.status, 503);
    assert.equal(response.body.code, 'USERNAME_UPGRADE_REQUIRED');
    assert.deepEqual(await legacy.query('SELECT count(*)::int AS count FROM profiles'), before);
  } finally { await local.close(); await legacy.close(); }
});
