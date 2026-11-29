import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startTestApp, LegacyTestDatabase as TestDatabase, TEST_ADMIN, legacySchema as schema } from './helpers.js';
import { withDatabase } from '../scr/config/database.js';
import { bootstrapAdmin } from '../scr/services/usersService.js';
import { tokenHash } from '../scr/auth/sessions.js';
import { hashPassword, verifyPassword } from '../scr/auth/passwords.js';

const database = new TestDatabase();
let app: Awaited<ReturnType<typeof startTestApp>>;
let uploadDir: string;
let sequence = 0;
const previousUploadDir = process.env.UPLOAD_DIR;
const initialPassword = 'Initial-test-password-2026';
const changedPassword = 'Changed-test-password-2026';
before(async () => {
  const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir();
  await mkdir(root, { recursive: true });
  uploadDir = await mkdtemp(path.join(root, 'condominio-auth-test-'));
  process.env.UPLOAD_DIR = uploadDir;
  await database.setup();
});
beforeEach(async () => {
  await database.reset();
  await database.engine.exec('TRUNCATE profiles CASCADE');
  app = await startTestApp(database, { admin: true });
});
afterEach(async () => { await app?.close(); });
after(async () => {
  await database.close(); await rm(uploadDir, { recursive: true, force: true });
  if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = previousUploadDir;
});

async function ok(url: string, method = 'GET', input?: unknown, status = 200) {
  const response = await app.request(url, method, input);
  assert.equal(response.status, status, JSON.stringify(response.body));
  return response.body.data;
}
async function loginAs(email: string, password: string) {
  const response = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  let cookie = response.headers.get('set-cookie')!.split(';')[0];
  let csrfToken = result.data.csrfToken;
  const client = {
    user: result.data.user,
    get cookie() { return cookie; }, get csrfToken() { return csrfToken; },
    fetch: (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers); headers.set('Cookie', cookie);
      if (!['GET', 'HEAD', 'OPTIONS'].includes((init.method ?? 'GET').toUpperCase())) headers.set('X-CSRF-Token', csrfToken);
      return fetch(url.startsWith('http') ? url : app.base + url, { ...init, headers });
    },
    async request(url: string, method = 'GET', input?: unknown) {
      const response = await client.fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: input === undefined ? undefined : JSON.stringify(input) });
      const body = await response.json();
      if (response.ok && url === '/api/auth/change-password') {
        cookie = response.headers.get('set-cookie')!.split(';')[0]; csrfToken = body.data.csrfToken; client.user = body.data.user;
      }
      return { status: response.status, body };
    },
  };
  return client;
}
async function account(role: string, property_ids: string[] = [], ready = true) {
  const email = `${role}-${++sequence}@example.invalid`;
  const user = await ok('/api/users', 'POST', { email, full_name: `Test ${role}`, password: initialPassword, role, property_ids }, 201);
  const client = await loginAs(email, initialPassword);
  if (ready) assert.equal((await client.request('/api/auth/change-password', 'POST', { currentPassword: initialPassword, newPassword: changedPassword })).status, 200);
  return { user, client, email };
}
async function property(unit: string) {
  return (await ok('/api/properties', 'POST', { unit_number: unit }, 201))[0];
}
async function charge(propertyId: string) {
  return ok('/api/charges', 'POST', { property_id: propertyId, period: '2026-01-01', due_date: '2026-01-31', amount: 100000 }, 201);
}
async function upload(client: { fetch: (url: string, init?: RequestInit) => Promise<Response> }, folder = 'certificates') {
  const data = new FormData(); data.append('folder', folder); data.append('file', new Blob(['%PDF-1.7\nTest document\n%%EOF'], { type: 'application/pdf' }), 'test.pdf');
  const response = await client.fetch('/api/upload', { method: 'POST', body: data });
  return { status: response.status, body: await response.json() };
}

test('legacy schema 5 defines four least-privilege roles and never seeds real login credentials', async () => {
  const fresh = new TestDatabase();
  try {
    await fresh.setup(); await fresh.setup();
    assert.equal((await fresh.query('SELECT count(*)::int AS count FROM profiles'))[0].count, 0);
    assert.deepEqual((await fresh.query('SELECT code FROM roles ORDER BY code')).map(row => row.code), ['secretary', 'super_admin', 'treasurer', 'user']);
    assert.equal((await fresh.query("SELECT count(*)::int AS count FROM role_permissions WHERE role_code = 'super_admin'"))[0].count, 19);
    assert.equal((await fresh.query("SELECT count(*)::int AS count FROM role_permissions WHERE role_code = 'secretary' AND permission_code IN ('finance.read', 'staff.read', 'users.manage')"))[0].count, 0);
  } finally { await fresh.close(); }
});

test('schema upgrades legacy v1 profiles without inventing credentials or losing their IDs', async () => {
  const legacy = new TestDatabase();
  try {
    await legacy.engine.exec(`CREATE TABLE schema_migrations(version integer PRIMARY KEY, applied_at timestamptz DEFAULT now());
      INSERT INTO schema_migrations(version) VALUES (1);
      CREATE TABLE profiles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), full_name text,
        role text DEFAULT 'admin' CHECK (role IN ('admin', 'comite', 'contador')), active boolean DEFAULT true,
        created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      INSERT INTO profiles(id, full_name, role) VALUES ('11111111-1111-4111-8111-111111111111', 'Legacy identity', 'admin')`);
    await legacy.engine.exec(await schema());
    const [user] = await legacy.query('SELECT * FROM profiles');
    assert.equal(user.id, '11111111-1111-4111-8111-111111111111'); assert.equal(user.active, false);
    assert.equal(user.role, 'user'); assert.equal(user.password_hash, null);
    assert.equal((await legacy.query('SELECT max(version) AS version FROM schema_migrations'))[0].version, 5);
  } finally { await legacy.close(); }
});

test('password hashes are salted scrypt, verified safely and never returned in accounts or audits', async () => {
  const hash = await hashPassword(initialPassword);
  const other = await hashPassword(initialPassword);
  assert.notEqual(hash, other); assert.ok(hash.startsWith('scrypt$32768$8$3$'));
  assert.equal(await verifyPassword(initialPassword, hash), true); assert.equal(await verifyPassword('wrong-password', hash), false);
  assert.equal(await verifyPassword(initialPassword, 'malformed'), false);
  await account('secretary');
  const accounts = await ok('/api/users');
  assert.ok(!JSON.stringify(accounts).includes('password_hash'));
  assert.ok(!JSON.stringify(await database.query('SELECT old_data, new_data FROM audit_logs')).includes('scrypt$'));
});

test('login uses an HttpOnly session cookie and stores only the token hash with an eight-hour expiry', async () => {
  const response = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(TEST_ADMIN) });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/); assert.match(cookie, /Max-Age=28800/); assert.match(cookie, /Path=\//);
  const data = (await response.json()).data;
  assert.equal(data.token, undefined); assert.equal(data.user.role, 'super_admin');
  const token = cookie.split(';')[0].split('=')[1];
  const [session] = await database.query('SELECT * FROM auth_sessions WHERE token_hash = $1', [tokenHash(token)]);
  assert.ok(session); assert.notEqual(session.token_hash, token);
  assert.ok(new Date(session.expires_at).getTime() - Date.now() > 7 * 60 * 60 * 1000);
});

test('anonymous, spoofed-role and bad-credential requests cannot enter protected routes', async () => {
  for (const url of ['/api/owners', '/api/users', '/api/payments', '/api/portal/charges']) assert.equal((await fetch(app.base + url)).status, 401);
  const root = await fetch(app.base + '/', { redirect: 'manual' }); assert.equal(root.status, 302); assert.equal(root.headers.get('location'), '/login.html');
  const unknown = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'unknown@example.invalid', password: initialPassword, role: 'super_admin' }) });
  const wrong = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: TEST_ADMIN.email, password: initialPassword }) });
  assert.equal(unknown.status, 401); assert.equal(wrong.status, 401); assert.deepEqual(await unknown.json(), await wrong.json());
  const { client } = await account('user');
  assert.equal((await client.fetch('/api/users', { headers: { 'X-Role': 'super_admin' } })).status, 403);
  assert.equal((await client.request('/api/users', 'POST', { role: 'super_admin', password: initialPassword })).status, 403);
});

test('private HTML aliases enforce login, role and password gates without static fallbacks', async () => {
  const aliases = (name: string) => [`/pages//${name}.html`, `//pages/${name}.html`,
    `/pages/%2f${name}.html`, `/pages/%2e%2f${name}.html`, `/pages/%5c${name}.html`,
    `/pages/..%2fpages/${name}.html`, `/%70ages//${name}.html`, `/PAGES/${name.toUpperCase()}.HTML`];
  for (const pathname of aliases('users')) {
    const response = await fetch(app.base + pathname, { redirect: 'manual' });
    assert.equal(response.status, 302, `${pathname}: anonymous access must require login`);
    assert.equal(response.headers.get('location'), '/login.html');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  const secretary = await account('secretary');
  for (const pathname of [...aliases('users'), ...aliases('payments')]) {
    assert.equal((await secretary.client.fetch(pathname, { redirect: 'manual' })).status, 403, `${pathname}: permission check must not be bypassed`);
  }
  const firstLogin = await account('treasurer', [], false);
  for (const pathname of aliases('payments')) {
    const response = await firstLogin.client.fetch(pathname, { redirect: 'manual' });
    assert.equal(response.status, 302); assert.equal(response.headers.get('location'), '/change-password.html');
  }
  const resident = await account('user');
  for (const pathname of ['//index.html', '/%69ndex.html']) {
    const response = await resident.client.fetch(pathname, { redirect: 'manual' });
    assert.equal(response.status, 302); assert.equal(response.headers.get('location'), '/pages/portal.html');
  }
  const query = '?source=review&filter=a%2Fb';
  for (const pathname of aliases('users')) {
    const response = await app.fetch(pathname + query, { redirect: 'manual' });
    assert.equal(response.status, 302); assert.equal(response.headers.get('location'), '/pages/users.html' + query);
  }
  assert.equal((await app.fetch('/pages/users.html')).status, 200);
  assert.equal((await app.fetch('/pages/users.html', { method: 'HEAD' })).status, 200);
  for (const pathname of ['//login.html', '/%6cogin.html', '//reset-password.html']) {
    const response = await fetch(app.base + pathname, { redirect: 'manual' });
    assert.equal(response.status, 302); assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  for (const pathname of ['/pages/not-registered.html', '/pages/USERS~1.HTM', '/register.htm']) {
    assert.equal((await app.fetch(pathname)).status, 404, `${pathname}: unregistered HTML must never use a static fallback`);
  }
  for (const pathname of ['/%ZZ', '/pages/%FF/users.html', '/pages/users.html%00']) {
    assert.equal((await fetch(app.base + pathname, { redirect: 'manual' })).status, 400, `${pathname}: malformed path must fail safely`);
  }
});

test('CSRF is required for writes including logout, with safe rejection of malformed Unicode tokens', async () => {
  for (const token of [undefined, 'wrong', 'á'.repeat(43)]) {
    const response = await fetch(app.base + '/api/owners', { method: 'POST', headers: { Cookie: app.cookie,
      'Content-Type': 'application/json', ...(token ? { 'X-CSRF-Token': token } : {}) }, body: JSON.stringify({ rut: 'test', full_name: 'Test' }) });
    assert.equal(response.status, 403);
  }
  assert.equal((await fetch(app.base + '/api/auth/logout', { method: 'POST', headers: { Cookie: app.cookie } })).status, 403);
  assert.equal((await app.request('/api/auth/me')).status, 200);
  const crossOrigin = await app.fetch('/api/owners', { method: 'POST', headers: { Origin: 'https://untrusted.invalid', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(crossOrigin.status, 403);
});

test('initial passwords gate every business module until an authenticated password change rotates the session', async () => {
  const { client } = await account('treasurer', [], false);
  const oldCookie = client.cookie;
  const forbidden = await client.request('/api/charges');
  assert.equal(forbidden.status, 403); assert.equal(forbidden.body.code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal((await client.request('/api/auth/change-password', 'POST', { currentPassword: 'incorrect', newPassword: changedPassword })).status, 401);
  assert.equal((await client.request('/api/auth/change-password', 'POST', { currentPassword: initialPassword, newPassword: 'short' })).status, 400);
  assert.equal((await client.request('/api/auth/change-password', 'POST', { currentPassword: initialPassword, newPassword: changedPassword })).status, 200);
  assert.notEqual(client.cookie, oldCookie);
  assert.equal((await fetch(app.base + '/api/auth/me', { headers: { Cookie: oldCookie } })).status, 401);
  assert.equal((await client.request('/api/charges')).status, 200);
});

test('treasurer has finance/payroll privileges but cannot manage accounts or rewrite administrative contacts', async () => {
  const propertyRecord = await property('001');
  const { client } = await account('treasurer');
  for (const route of ['/api/charges', '/api/payments', '/api/expenses', '/api/employees', '/api/owners', '/api/certificates']) assert.equal((await client.request(route)).status, 200);
  assert.equal((await client.request('/api/charges', 'POST', { property_id: propertyRecord.id, period: '2026-01', amount: 1000, due_date: '2026-01-31' })).status, 403, 'Only SuperAdmin enters common charge values');
  assert.equal((await client.request('/api/owners', 'POST', { rut: 'test', full_name: 'Test' })).status, 403);
  assert.equal((await client.request('/api/properties', 'POST', { unit_number: '002' })).status, 403);
  assert.equal((await client.request('/api/users')).status, 403);
});

test('secretary manages administrative records but cannot view finance, payroll or labor documents', async () => {
  const { client } = await account('secretary');
  assert.equal((await client.request('/api/owners', 'POST', { rut: 'secretary-test', full_name: 'Test owner' })).status, 201);
  assert.equal((await client.request('/api/properties', 'POST', { unit_number: '001' })).status, 201);
  for (const route of ['/api/charges', '/api/payments', '/api/expenses', '/api/employees', '/api/payslips', '/api/dashboard/kpis', '/api/audit', '/api/users']) assert.equal((await client.request(route)).status, 403);
  assert.equal((await upload(client, 'payslips')).status, 403);
  assert.equal((await client.fetch('/pages/payments.html', { redirect: 'manual' })).status, 403);
});

test('owner contact permission cannot be used to change unit assignments without properties.write', async () => {
  const unit = await property('permission-unit');
  const { client } = await account('secretary');
  await database.query("DELETE FROM role_permissions WHERE role_code = 'secretary' AND permission_code = 'properties.write'");
  try {
    assert.equal((await client.request('/api/owners', 'POST', { rut: 'contact', full_name: 'Contact', property_ids: [unit.id] })).status, 403);
    assert.equal((await client.request('/api/owners', 'POST', { rut: 'contact', full_name: 'Contact' })).status, 201);
    assert.equal((await client.request('/api/owners/contact', 'PUT', { full_name: 'Forbidden change', property_ids: [] })).status, 403);
    assert.equal((await ok('/api/owners/contact')).full_name, 'Contact');
    assert.equal((await ok(`/api/properties/${unit.id}`)).owner_rut, null);
  } finally {
    await database.query("INSERT INTO role_permissions(role_code, permission_code) VALUES ('secretary','properties.write') ON CONFLICT DO NOTHING");
  }
});

test('unit identifier changes cannot rewrite tenant contacts without tenants.write', async () => {
  const unit = await property('tenant-permission-unit');
  await database.query("INSERT INTO tenants(rut,full_name,property_number) VALUES ('protected-reference','Tenant','tenant-permission-unit')");
  const { client } = await account('secretary');
  await database.query("DELETE FROM role_permissions WHERE role_code = 'secretary' AND permission_code = 'tenants.write'");
  try {
    assert.equal((await client.request(`/api/properties/${unit.id}`, 'PUT', { unit_number: 'forbidden-rename' })).status, 403);
    assert.equal((await ok(`/api/properties/${unit.id}`)).unit_number, 'tenant-permission-unit');
    assert.equal((await ok('/api/tenants/protected-reference')).property_number, 'tenant-permission-unit');
    assert.equal((await client.request(`/api/properties/${unit.id}`, 'PUT', { occupancy_status: 'rented' })).status, 200);
  } finally {
    await database.query("INSERT INTO role_permissions(role_code,permission_code) VALUES ('secretary','tenants.write') ON CONFLICT DO NOTHING");
  }
});

test('residents see assigned-unit balances only and can submit only their own pending payments', async () => {
  const own = await property('001'); const foreign = await property('002');
  const ownCharge = await charge(own.id); const foreignCharge = await charge(foreign.id);
  const { client, user } = await account('user', [own.id]);
  const charges = await client.request('/api/portal/charges');
  assert.equal(charges.body.data.length, 1); assert.equal(charges.body.data[0].property_id, own.id);
  assert.equal(charges.body.data[0].owners, undefined);
  const rejected = await client.request('/api/portal/payments', 'POST', { property_id: foreign.id, amount: 1000 });
  assert.equal(rejected.status, 404);
  await ok(`/api/properties/${foreign.id}`, 'PUT', { active: false });
  assert.equal((await client.request('/api/portal/payments', 'POST', { property_id: foreign.id, amount: 1000 })).status, 404);
  await ok(`/api/properties/${foreign.id}`, 'PUT', { active: true });
  assert.equal((await client.request('/api/portal/payments', 'POST', { property_id: own.id, amount: 1000, details: [{ charge_id: foreignCharge.id, amount: 1000 }] })).status, 400);
  const accepted = await client.request('/api/portal/payments', 'POST', { property_id: own.id, amount: 1000, created_by: app.adminId, status: 'approved', details: [{ charge_id: ownCharge.id, amount: 1000 }] });
  assert.equal(accepted.status, 201); assert.equal(accepted.body.data.status, 'pending'); assert.equal(accepted.body.data.created_by, user.id);
  assert.equal((await ok(`/api/charges/${ownCharge.id}`)).balance, 100000);
  assert.equal((await client.request(`/api/payments/${accepted.body.data.id}/approve`, 'POST')).status, 403);
  const other = await account('user', [foreign.id]);
  assert.deepEqual((await other.client.request('/api/portal/payments')).body.data, []);
});

test('certificate creation follows administrative/financial roles and revoked or foreign documents stay private', async () => {
  const own = await property('001'); const other = await property('002');
  const resident = await account('user', [own.id]); const stranger = await account('user', [other.id]);
  const secretary = await account('secretary'); const treasurer = await account('treasurer');
  const uploaded = await upload(secretary.client);
  assert.equal(uploaded.status, 201);
  assert.equal((await secretary.client.request('/api/certificates', 'POST', { property_id: own.id, file_id: uploaded.body.fileId, title: 'Financial', certificate_type: 'debt_status' })).status, 403);
  const created = await secretary.client.request('/api/certificates', 'POST', { property_id: own.id, file_id: uploaded.body.fileId, title: 'Residency certificate', certificate_type: 'residency' });
  assert.equal(created.status, 201);
  const id = created.body.data.id;
  assert.equal((await resident.client.request('/api/portal/certificates')).body.data.length, 1);
  assert.equal((await stranger.client.request('/api/portal/certificates')).body.data.length, 0);
  const download = await resident.client.fetch(`/api/portal/certificates/${id}/download`);
  assert.equal(download.status, 200); assert.match(download.headers.get('content-disposition')!, /attachment/); await download.arrayBuffer();
  assert.equal((await stranger.client.fetch(`/api/portal/certificates/${id}/download`)).status, 404);
  assert.equal((await fetch(app.base + uploaded.body.fileUrl)).status, 401);
  assert.equal((await stranger.client.fetch(uploaded.body.fileUrl)).status, 404);
  assert.equal((await treasurer.client.request(`/api/certificates/${id}/revoke`, 'POST')).status, 403);
  assert.equal((await secretary.client.request(`/api/certificates/${id}/revoke`, 'POST')).status, 200);
  assert.equal((await resident.client.fetch(`/api/portal/certificates/${id}/download`)).status, 404);
  assert.equal((await resident.client.fetch(uploaded.body.fileUrl)).status, 404);
  const financeFile = await upload(treasurer.client);
  const financial = await treasurer.client.request('/api/certificates', 'POST', { property_id: own.id, file_id: financeFile.body.fileId, title: 'Debt status', certificate_type: 'debt_status' });
  assert.equal(financial.status, 201);
  assert.equal((await secretary.client.fetch(`/api/certificates/${financial.body.data.id}/download`)).status, 404);
  assert.equal((await secretary.client.fetch(financeFile.body.fileUrl)).status, 404);
  assert.ok(!(await secretary.client.request('/api/certificates')).body.data.some((row: any) => row.id === financial.body.data.id));
});

test('receipt ownership and current property assignment are checked even when the private URL is known', async () => {
  const own = await property('001'); const other = await property('002');
  const owner = await account('user', [own.id]); const stranger = await account('user', [other.id]);
  const receipt = await upload(owner.client, 'receipts'); assert.equal(receipt.status, 201);
  assert.equal((await upload(owner.client, 'certificates')).status, 403);
  const reported = await owner.client.request('/api/portal/payments', 'POST', { property_id: own.id, amount: 1000, receipt_url: receipt.body.fileUrl });
  assert.equal(reported.status, 201);
  assert.equal((await stranger.client.fetch(receipt.body.fileUrl)).status, 404);
  assert.equal((await stranger.client.request('/api/portal/payments', 'POST', { property_id: other.id, amount: 1000, receipt_url: receipt.body.fileUrl })).status, 400);
  const file = await owner.client.fetch(receipt.body.fileUrl); assert.equal(file.status, 200); await file.arrayBuffer();
  await ok(`/api/users/${owner.user.id}`, 'PUT', { property_ids: [] });
  assert.deepEqual((await owner.client.request('/api/portal/charges')).body.data, []);
  assert.equal((await owner.client.fetch(receipt.body.fileUrl)).status, 404);
});

test('role changes, deactivation and password resets invalidate prior sessions immediately', async () => {
  const { client, user, email } = await account('treasurer');
  await ok(`/api/users/${user.id}`, 'PUT', { role: 'user' });
  assert.equal((await client.request('/api/auth/me')).status, 401);
  const resident = await loginAs(email, changedPassword);
  assert.equal(resident.user.role, 'user'); assert.equal((await resident.request('/api/charges')).status, 403);
  await ok(`/api/users/${user.id}/reset-password`, 'POST', { password: initialPassword });
  assert.equal((await resident.request('/api/auth/me')).status, 401);
  const reset = await loginAs(email, initialPassword); assert.equal(reset.user.must_change_password, true);
  await ok(`/api/users/${user.id}`, 'PUT', { active: false });
  assert.equal((await reset.request('/api/auth/me')).status, 401);
});

test('last active super admin cannot be demoted or disabled and initial bootstrap cannot be repeated', async () => {
  assert.equal((await app.request(`/api/users/${app.adminId}`, 'PUT', { role: 'treasurer' })).status, 409);
  assert.equal((await app.request(`/api/users/${app.adminId}`, 'PUT', { active: false })).status, 409);
  assert.equal((await app.request('/api/auth/me')).body.data.user.role, 'super_admin');
  await assert.rejects(withDatabase(database, () => bootstrapAdmin({ ...TEST_ADMIN, email: 'second-bootstrap@example.invalid' })), (error: any) => error.status === 409);
  assert.equal((await fetch(app.base + '/api/auth/bootstrap', { method: 'POST' })).status, 401);
});

test('expired and logged-out session tokens cannot be reused', async () => {
  const { client } = await account('secretary');
  const oldCookie = client.cookie;
  assert.equal((await client.request('/api/auth/logout', 'POST')).status, 200);
  assert.equal((await fetch(app.base + '/api/auth/me', { headers: { Cookie: oldCookie } })).status, 401);
  const again = await loginAs((await ok('/api/users')).find((user: any) => user.role === 'secretary').email, changedPassword);
  const token = again.cookie.split('=')[1];
  await database.query("UPDATE auth_sessions SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE token_hash = $1", [tokenHash(token)]);
  assert.equal((await again.request('/api/auth/me')).status, 401);
});

test('login throttling returns 429 and Retry-After rather than permitting unlimited password work', async () => {
  let blocked: Response | undefined;
  for (let i = 0; i < 20; i++) {
    const response = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'unknown@example.invalid', password: initialPassword }) });
    if (response.status === 429) { blocked = response; break; }
    assert.equal(response.status, 401);
  }
  assert.ok(blocked); assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  const independent = await startTestApp(database);
  try {
    const response = await fetch(independent.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(TEST_ADMIN) });
    assert.equal(response.status, 200, 'A different app instance must not inherit the previous limiter state');
  } finally { await independent.close(); }
});
