import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTestApp, LegacyTestDatabase as TestDatabase, TEST_ADMIN } from './helpers.js';
import { startSmtpInbox, emailToken, actionLink } from './smtp-helper.js';
import { createSmtpMailer } from '../scr/auth/mailer.js';
import { verifyPassword } from '../scr/auth/passwords.js';
import { tokenHash } from '../scr/auth/sessions.js';

const database = new TestDatabase();
let app: Awaited<ReturnType<typeof startTestApp>>;
let smtp: Awaited<ReturnType<typeof startSmtpInbox>>;
const password = 'Self-registration-password-2026';
const replacement = 'Recovered-test-password-2026';
const email = 'self-registration@example.invalid';
before(async () => { await database.setup(); });
beforeEach(async () => {
  await database.reset(); await database.engine.exec('TRUNCATE profiles CASCADE');
  smtp = await startSmtpInbox(); app = await startTestApp(database, { admin: true, mailer: smtp.mailer });
});
afterEach(async () => { await app?.close(); await smtp?.close(); });
after(async () => { await database.close(); });
async function publicRequest(route: string, data: unknown) {
  const response = await fetch(app.base + '/api/auth/' + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  return { status: response.status, body: await response.json(), headers: response.headers };
}
async function register(role = 'user', extras = {}) {
  return publicRequest('register', { full_name: 'Self registered account', email, password, requested_role: role, ...extras });
}
async function verifyRegistration() {
  await app.drainMail(); const token = emailToken(smtp.messages.find(message => message.subject?.startsWith('Verifique'))!);
  const result = await publicRequest('verify-email', { token }); assert.equal(result.status, 200, JSON.stringify(result.body)); return token;
}
async function login(address = email, secret = password) {
  const result = await publicRequest('login', { email: address, password: secret });
  return { ...result, cookie: result.headers.get('set-cookie')?.split(';')[0] || '', csrf: result.body.data?.csrfToken };
}

test('registration sends real SMTP verification and cannot assign client-selected privileges or properties', async () => {
  const result = await register('treasurer', { role: 'super_admin', active: true, permissions: ['users.manage'], property_ids: ['11111111-1111-4111-8111-111111111111'], registration_source: 'admin' });
  assert.equal(result.status, 202); assert.equal(result.headers.get('set-cookie'), null); assert.equal(result.body.data.token, undefined);
  await app.drainMail(); assert.equal(smtp.messages.length, 1);
  assert.equal(smtp.messages[0].from?.value[0]?.name, 'Administrador Condominio');
  assert.equal(smtp.messages[0].subject, 'Verifique su correo - Administrador Condominio');
  assert.ok(smtp.messages[0].text?.includes('Administrador Condominio'));
  const [profile] = await database.query('SELECT * FROM profiles WHERE email = $1', [email]);
  assert.equal(profile.role, 'user'); assert.equal(profile.active, false); assert.equal(profile.registration_source, 'self');
  assert.equal(profile.requested_role, 'treasurer'); assert.equal(profile.role_request_status, 'pending');
  assert.equal((await database.query('SELECT count(*)::int AS count FROM profile_properties WHERE profile_id = $1', [profile.id]))[0].count, 0);
  const token = emailToken(smtp.messages[0]); const [stored] = await database.query('SELECT * FROM auth_tokens WHERE profile_id = $1', [profile.id]);
  assert.equal(stored.token_hash, tokenHash(token)); assert.notEqual(stored.token_hash, token);
  assert.ok(!JSON.stringify(result.body).includes(token)); assert.ok(!JSON.stringify(await database.query('SELECT * FROM audit_logs')).includes(token));
  assert.equal((await login()).status, 401);
});

test('public options offer the three predefined roles but never super admin; invalid roles fail', async () => {
  const options = await (await fetch(app.base + '/api/auth/registration-options')).json();
  assert.deepEqual(options.data.map((row: any) => row.code).sort(), ['secretary', 'treasurer', 'user']);
  assert.ok(options.data.every((row: any) => row.privileges.length > 0));
  assert.equal((await register('super_admin')).status, 400); assert.equal((await register('anything')).status, 400);
});

test('public signup cannot occupy accounts before the trusted first-admin setup exists', async () => {
  await database.engine.exec('TRUNCATE profiles CASCADE');
  assert.equal((await register()).status, 503);
  await app.drainMail(); assert.equal(smtp.messages.length, 0);
  assert.equal((await database.query('SELECT count(*)::int AS count FROM profiles'))[0].count, 0);
});

test('verification is single-use, never logs in automatically and does not grant the requested staff role', async () => {
  await register('secretary'); const token = await verifyRegistration();
  assert.equal((await publicRequest('verify-email', { token })).status, 400);
  const current = await login(); assert.equal(current.status, 200); assert.equal(current.body.data.user.role, 'user');
  assert.equal(current.body.data.user.must_change_password, false); assert.equal(current.body.data.user.role_request_status, 'pending');
  assert.equal((await fetch(app.base + '/api/expenses', { headers: { Cookie: current.cookie } })).status, 403);
});

test('super admin approval activates the predefined staff permissions and invalidates the minimal session', async () => {
  await register('treasurer'); await verifyRegistration(); const minimal = await login();
  const [user] = await database.query('SELECT id FROM profiles WHERE email = $1', [email]);
  const metadataEdit = await app.request(`/api/users/${user.id}`, 'PUT', { full_name: 'Reviewed applicant', role: 'user', active: true, property_ids: [] });
  assert.equal(metadataEdit.status, 200); assert.equal(metadataEdit.body.data.role_request_status, 'pending', 'Editing an unchanged current role must not reject a staff request');
  const approval = await app.request(`/api/users/${user.id}/approve-role`, 'POST', { role: 'super_admin' });
  assert.equal(approval.status, 200); assert.equal(approval.body.data.role, 'treasurer');
  assert.equal((await fetch(app.base + '/api/auth/me', { headers: { Cookie: minimal.cookie } })).status, 401);
  const authorized = await login(); assert.equal(authorized.body.data.user.role, 'treasurer');
  assert.ok(authorized.body.data.user.permissions.includes('finance.write')); assert.ok(!authorized.body.data.user.permissions.includes('users.manage'));
  assert.equal((await fetch(app.base + '/api/expenses', { headers: { Cookie: authorized.cookie } })).status, 200);
});

test('a verified ordinary user cannot approve their own role and rejection preserves only minimum access', async () => {
  await register('secretary'); await verifyRegistration(); const current = await login();
  const [user] = await database.query('SELECT id FROM profiles WHERE email = $1', [email]);
  const denied = await fetch(`${app.base}/api/users/${user.id}/approve-role`, { method: 'POST', headers: { Cookie: current.cookie, 'X-CSRF-Token': current.csrf } });
  assert.equal(denied.status, 403);
  assert.equal((await app.request(`/api/users/${user.id}/reject-role`, 'POST')).status, 200);
  const limited = await login(); assert.equal(limited.body.data.user.role, 'user'); assert.equal(limited.body.data.user.role_request_status, 'rejected');
});

test('unverified requests cannot be promoted and a suspension cannot be bypassed with a verification link', async () => {
  await register('treasurer'); await app.drainMail(); const token = emailToken(smtp.messages[0]);
  const [user] = await database.query('SELECT id FROM profiles WHERE email = $1', [email]);
  assert.equal((await app.request(`/api/users/${user.id}/approve-role`, 'POST')).status, 409);
  assert.equal((await app.request(`/api/users/${user.id}`, 'PUT', { active: true, role: 'treasurer' })).status, 409);
  assert.equal((await app.request(`/api/users/${user.id}`, 'PUT', { active: false })).status, 200);
  assert.equal((await publicRequest('verify-email', { token })).status, 400);
  assert.equal((await login()).status, 401);
  const resumed = await app.request(`/api/users/${user.id}/allow-verification`, 'POST');
  assert.equal(resumed.status, 200); assert.equal(resumed.body.data.active, false);
  assert.equal((await publicRequest('verify-email', { token })).status, 400, 'A resumed account must not revive an old link');
  await publicRequest('resend-verification', { email }); await app.drainMail();
  const renewed = emailToken(smtp.messages.at(-1)!);
  assert.equal((await publicRequest('verify-email', { token: renewed })).status, 200);
  assert.equal((await login()).body.data.user.role, 'user');
});

test('duplicate signup never replaces a password, and resend requests are throttled per account', async () => {
  const first = await register(); await app.drainMail();
  const duplicate = await register('treasurer', { password: replacement }); await app.drainMail();
  assert.deepEqual(duplicate.body, first.body); assert.equal(smtp.messages.length, 1);
  const [profile] = await database.query('SELECT * FROM profiles WHERE email = $1', [email]);
  assert.equal(await verifyPassword(password, profile.password_hash), true); assert.equal(profile.requested_role, 'user');
  await publicRequest('resend-verification', { email }); await app.drainMail(); assert.equal(smtp.messages.length, 1);
  await database.query("UPDATE auth_tokens SET created_at = now() - interval '2 minutes' WHERE profile_id = $1", [profile.id]);
  await publicRequest('resend-verification', { email }); await app.drainMail(); assert.equal(smtp.messages.length, 2);
  assert.equal((await publicRequest('verify-email', { token: emailToken(smtp.messages[0]) })).status, 400);
  assert.equal((await publicRequest('verify-email', { token: emailToken(smtp.messages[1]) })).status, 200);
});

test('staff signup with the original administrator email preserves its account and never sends a new verification', async () => {
  const before = await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]);
  const sessions = await database.query('SELECT * FROM auth_sessions WHERE profile_id=$1 ORDER BY id', [app.adminId]);
  const duplicate = await register('treasurer', { email: TEST_ADMIN.email, password: replacement });
  assert.equal(duplicate.status, 202);
  await app.drainMail();
  assert.equal(smtp.messages.length, 0);
  assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]), before);
  assert.deepEqual(await database.query('SELECT * FROM auth_sessions WHERE profile_id=$1 ORDER BY id', [app.adminId]), sessions);
  assert.equal((await database.query('SELECT count(*)::int AS count FROM auth_tokens WHERE profile_id=$1', [app.adminId]))[0].count, 0);
  assert.equal((await app.request('/api/auth/me')).body.data.user.role, 'super_admin');
  const fresh = await register('treasurer');
  assert.deepEqual(fresh.body, duplicate.body, 'Public responses must not identify whether the address already belongs to an administrator');
  await app.drainMail();
  assert.equal(smtp.messages.length, 1);
});

test('forgot-password has the same public response for existing and missing accounts and never exposes links', async () => {
  // PostgreSQL has microseconds; JS Date only retains milliseconds. The mail
  // job must keep an exact text snapshot rather than compare truncated dates.
  await database.query("UPDATE profiles SET password_changed_at = date_trunc('second', now()) - interval '1 second' + interval '123456 microseconds' WHERE id = $1", [app.adminId]);
  const known = await publicRequest('forgot-password', { email: TEST_ADMIN.email });
  const unknown = await publicRequest('forgot-password', { email: 'missing@example.invalid' });
  assert.equal(known.status, 200); assert.deepEqual(unknown.body, known.body); await app.drainMail();
  assert.equal(smtp.messages.length, 1); const token = emailToken(smtp.messages[0]);
  assert.ok(!JSON.stringify(known.body).includes(token)); assert.ok(!JSON.stringify(known.body).includes(TEST_ADMIN.email));
  const url = actionLink(smtp.messages[0]); assert.equal(url.origin, 'http://127.0.0.1:3001'); assert.equal(url.search, '');
});

test('a reset link is email-bound, one-use, revokes sessions and changes only the intended password', async () => {
  await publicRequest('forgot-password', { email: TEST_ADMIN.email }); await app.drainMail(); const token = emailToken(smtp.messages[0]);
  const response = await publicRequest('reset-password', { token, newPassword: replacement });
  assert.equal(response.status, 200); assert.equal(response.body.data.user, undefined);
  assert.equal((await app.request('/api/auth/me')).status, 401);
  assert.equal((await publicRequest('reset-password', { token, newPassword: password })).status, 400);
  assert.equal((await login(TEST_ADMIN.email, TEST_ADMIN.password)).status, 401);
  assert.equal((await login(TEST_ADMIN.email, replacement)).status, 200);
  await app.drainMail(); assert.ok(smtp.messages.some(message => message.subject?.startsWith('Contraseña cambiada')));
  assert.ok(!smtp.messages.some(message => message.text?.includes(replacement)));
});

test('expired, wrong-purpose and concurrent reset tokens cannot be consumed more than once', async () => {
  await register(); await app.drainMail();
  assert.equal((await publicRequest('reset-password', { token: emailToken(smtp.messages[0]), newPassword: replacement })).status, 400);
  await publicRequest('forgot-password', { email: TEST_ADMIN.email }); await app.drainMail();
  const reset = smtp.messages.find(message => message.subject?.startsWith('Restablecer'))!; const token = emailToken(reset);
  const concurrent = await Promise.all([1, 2].map(() => publicRequest('reset-password', { token, newPassword: replacement })));
  assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 400]);
});

test('reset links expire and changing the account email or password invalidates old links', async () => {
  await publicRequest('forgot-password', { email: TEST_ADMIN.email }); await app.drainMail(); const token = emailToken(smtp.messages[0]);
  await database.query("UPDATE auth_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE token_hash = $1", [tokenHash(token)]);
  assert.equal((await publicRequest('reset-password', { token, newPassword: replacement })).status, 400);
  await app.request(`/api/users/${app.adminId}`, 'PUT', { email: 'changed@example.invalid' });
  assert.equal((await publicRequest('reset-password', { token, newPassword: replacement })).status, 400);
});

test('missing mail configuration fails explicitly without creating a phantom account or exposing recovery tokens', async () => {
  const noMail = await startTestApp(database, { mailer: createSmtpMailer({ NODE_ENV: 'test' }) });
  try {
    for (const route of ['register', 'forgot-password']) {
      const response = await fetch(`${noMail.base}/api/auth/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ full_name: 'No mail', email, password, requested_role: 'user' }) });
      assert.equal(response.status, 503);
    }
    assert.equal((await database.query('SELECT count(*)::int AS count FROM profiles WHERE email = $1', [email]))[0].count, 0);
  } finally { await noMail.close(); }
});

test('SMTP recipient failure leaves credentials unchanged and does not leak SMTP details or raw links', async () => {
  const rejected = await startSmtpInbox({ reject: true });
  const failing = await startTestApp(database, { mailer: rejected.mailer });
  try {
    const response = await failing.request('/api/auth/forgot-password', 'POST', { email: TEST_ADMIN.email });
    assert.equal(response.status, 200); await failing.drainMail();
    const rows = await database.query('SELECT consumed_at FROM auth_tokens WHERE profile_id = $1', [app.adminId]);
    assert.equal(rows.length, 1); assert.ok(rows[0].consumed_at);
    assert.equal((await login(TEST_ADMIN.email, TEST_ADMIN.password)).status, 200);
    assert.ok(!JSON.stringify(response.body).includes('recipient'));
  } finally { await failing.close(); await rejected.close(); }
});

test('unreachable SMTP keeps the public response generic without changing a password or issuing a token', async () => {
  const closed = await startSmtpInbox(); await closed.close();
  const offline = await startTestApp(database, { mailer: closed.mailer });
  try {
    const result = await offline.request('/api/auth/forgot-password', 'POST', { email: TEST_ADMIN.email });
    assert.equal(result.status, 200); await offline.drainMail();
    assert.equal((await database.query('SELECT count(*)::int AS count FROM auth_tokens'))[0].count, 0);
    assert.equal((await login(TEST_ADMIN.email, TEST_ADMIN.password)).status, 200);
    assert.ok(!JSON.stringify(result.body).includes('ECONNREFUSED'));
  } finally { await offline.close(); }
});

test('a hanging SMTP greeting times out independently of the public HTTP response', async () => {
  const hanging = await startSmtpInbox({ hang: true });
  const slow = await startTestApp(database, { mailer: hanging.mailer });
  try {
    const started = Date.now();
    const result = await slow.request('/api/auth/forgot-password', 'POST', { email: TEST_ADMIN.email });
    assert.equal(result.status, 200); assert.ok(Date.now() - started < 3000, 'HTTP must not wait for the five-second SMTP greeting timeout');
    await slow.drainMail(); assert.ok(hanging.connections > 0); assert.equal(hanging.messages.length, 0);
    assert.equal((await database.query('SELECT count(*)::int AS count FROM auth_tokens'))[0].count, 0);
  } finally { await slow.close(); await hanging.close(); }
});

test('SMTP checks stay local, redact credentials on failure and never send email', async () => {
  const mailEnv = { NODE_ENV: 'test', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_SECURE: 'false',
    SMTP_USER: '', SMTP_PASS: '', MAIL_FROM: 'fixture@example.invalid', APP_BASE_URL: 'http://127.0.0.1:3001' };
  const previous = Object.fromEntries(Object.keys(mailEnv).map(key => [key, process.env[key]]));
  try {
    Object.assign(process.env, mailEnv);
    const isolated = await startTestApp(database);
    try {
      const status = await isolated.request('/api/auth/status');
      assert.equal(status.body.data.emailConfigured, false, 'Default test apps must ignore configured SMTP credentials');
    } finally { await isolated.close(); }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
  const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir();
  await mkdir(root, { recursive: true });
  const cwd = await mkdtemp(path.join(root, 'condominio-smtp-cli-'));
  const sentinel = 'fixture-secret-that-must-never-be-printed';
  const run = (override: NodeJS.ProcessEnv = {}) => new Promise<{ code: number; output: string }>(resolve => {
    execFile(process.execPath, [fileURLToPath(new URL('../node_modules/tsx/dist/cli.mjs', import.meta.url)),
      fileURLToPath(new URL('../scripts/check-mail.ts', import.meta.url))], {
      cwd, env: { ...process.env, ...mailEnv, DATABASE_URL: '', DIRECT_DATABASE_URL: '', ...override }, timeout: 20000,
    }, (error, stdout, stderr) => resolve({ code: error ? (typeof error.code === 'number' ? error.code : -1) : 0, output: stdout + stderr }));
  });
  try {
    const valid = await run(); assert.equal(valid.code, 0, valid.output);
    assert.match(valid.output, /SMTP connection, TLS and authentication verified/);
    assert.ok(smtp.connections > 0); assert.equal(smtp.messages.length, 0);
    const invalid = await run({ SMTP_HOST: '', SMTP_USER: 'private-fixture-login', SMTP_PASS: sentinel });
    assert.equal(invalid.code, 1); assert.match(invalid.output, /configurationAccepted: false/);
    const closed = await startSmtpInbox(); await closed.close();
    const offline = await run({ SMTP_PORT: String(closed.port), SMTP_USER: 'private-fixture-login', SMTP_PASS: sentinel });
    assert.equal(offline.code, 1); assert.match(offline.output, /configurationAccepted: true/);
    assert.match(offline.output, /code: '[A-Z][A-Z0-9_]{1,40}'/);
    assert.ok(!offline.output.includes("code: 'UNKNOWN'"));
    for (const result of [invalid, offline]) {
      assert.ok(!result.output.includes(sentinel)); assert.ok(!result.output.includes('private-fixture-login'));
    }
    assert.equal(smtp.messages.length, 0, 'SMTP verification must not submit a message');
  } finally { await rm(cwd, { recursive: true, force: true }); }
});
