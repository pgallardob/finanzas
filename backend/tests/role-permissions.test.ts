import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';
import type { Queryable } from '../scr/config/database.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });
const initial = 'Role-policy-initial-password-2026';
const personal = 'Role-policy-personal-password-2026';

async function fixture(database = new TestDatabase()) {
  await database.setup(); const app = await startTestApp(database, { admin: true });
  const first = await app.request('/api/community', 'PUT', { name: 'Isolated role community A', type: 'houses', unit_count: 2 }); assert.equal(first.status, 200);
  const a = first.body.data.community.id;
  const next = await app.request('/api/communities', 'POST', { name: 'Isolated role community B', type: 'houses', unit_count: 2 }); assert.equal(next.status, 201);
  const b = next.body.data.community.id; assert.equal((await app.request('/api/communities/' + b + '/prepare', 'POST')).status, 200);
  async function request(url: string, method = 'GET', body?: unknown, scope: string | null = a) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(scope ? { 'X-Community-ID': scope } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  async function create(role: string, email: string, communities = [a, b]) {
    const result = await request('/api/users', 'POST', { full_name: 'Isolated ' + role, email, password: initial, role, community_ids: communities });
    assert.equal(result.status, 201); return result.body.data;
  }
  const treasuryA = await create('treasurer', 'policy-treasury-a@example.invalid');
  const treasuryB = await create('treasurer', 'policy-treasury-b@example.invalid', [b]);
  const resident = await create('user', 'policy-resident@example.invalid', [a]);
  const catalog = async (scope: string | null = a) => { const result = await request('/api/users/role-permissions', 'GET', undefined, scope); assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body.data; };
  const put = (role: string, permissions: string[], version: string, scope: string | null = a) => request('/api/users/roles/' + role + '/permissions', 'PUT', { permissions, expected_version: version }, scope);
  return { database, app, a, b, request, catalog, put, create, treasuryA, treasuryB, resident, close: async () => { await app.close(); await database.close(); } };
}
async function accountSession(f: Awaited<ReturnType<typeof fixture>>, email: string, password = initial, change = true) {
  const logged = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); assert.equal(logged.status, 200);
  const result = await logged.json(); let cookie = logged.headers.get('set-cookie')!.split(';')[0]; let csrf = result.data.csrfToken;
  if (change) {
    const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: password, newPassword: personal }) }); assert.equal(changed.status, 200);
    cookie = changed.headers.get('set-cookie')!.split(';')[0]; csrf = (await changed.json()).data.csrfToken;
  }
  const request = async (url: string, scope = f.a, method = 'GET', data?: unknown) => {
    const response = await fetch(f.app.base + url, { method, headers: { Cookie: cookie, 'X-CSRF-Token': csrf, 'X-Community-ID': scope, 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  return { cookie, request };
}

test('the role privilege catalog is global Spanish metadata and never writes policy or assignments on read', async () => {
  const f = await fixture();
  try {
    const before = await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'); const audit = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const first = await f.catalog(); const other = await f.catalog(f.b); const central = await f.catalog(null);
    assert.equal(first.scope, 'global'); assert.deepEqual(first, other); assert.deepEqual(first, central);
    assert.equal(first.permissions.length, 19); assert.equal(first.roles.length, 5);
    assert.equal(first.roles.find((role: any) => role.code === 'super_admin').editable, false);
    assert.ok(first.roles.every((role: any) => /^[a-f0-9]{64}$/.test(role.version)));
    assert.ok(first.permissions.every((permission: any) => typeof permission.label === 'string' && Array.isArray(permission.allowed_roles) && Array.isArray(permission.requires)));
    assert.deepEqual(await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'), before);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
  } finally { await f.close(); }
});

test('saving global privileges changes every affected account session but no roles community grants units or credentials', async () => {
  const f = await fixture();
  try {
    const a = await accountSession(f, f.treasuryA.email); const b = await accountSession(f, f.treasuryB.email); const resident = await accountSession(f, f.resident.email);
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    const desired = policy.permissions.filter((code: string) => !code.startsWith('finance.'));
    const profiles = await f.database.query('SELECT id,role,active,password_changed_at FROM profiles ORDER BY id');
    const grants = await f.database.query('SELECT * FROM profile_communities ORDER BY profile_id,community_id');
    const saved = await f.put('treasurer', desired, policy.version); assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.data.scope, 'global'); assert.equal(saved.body.data.changed, true); assert.equal(saved.body.data.revoked_sessions, 2);
    assert.deepEqual((await f.catalog(f.b)).roles.find((role: any) => role.code === 'treasurer').permissions, [...desired].sort());
    assert.equal((await a.request('/api/auth/me')).status, 401); assert.equal((await b.request('/api/auth/me', f.b)).status, 401);
    assert.equal((await resident.request('/api/auth/me')).status, 200); assert.equal((await f.app.request('/api/auth/me')).status, 200);
    assert.deepEqual(await f.database.query('SELECT id,role,active,password_changed_at FROM profiles ORDER BY id'), profiles);
    assert.deepEqual(await f.database.query('SELECT * FROM profile_communities ORDER BY profile_id,community_id'), grants);
    const again = await accountSession(f, f.treasuryA.email, personal, false);
    assert.equal((await again.request('/api/payments')).status, 403); assert.equal((await again.request('/api/payments', f.b)).status, 403);
  } finally { await f.close(); }
});

test('role privilege saves are repeatable and reject stale or ABA changes instead of overwriting another administrator', async () => {
  const f = await fixture();
  try {
    const original = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    const desired = original.permissions.filter((code: string) => code !== 'finance.write');
    const first = await f.put('treasurer', desired, original.version); assert.equal(first.status, 200);
    const audit = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const replay = await f.put('treasurer', desired, original.version); assert.equal(replay.status, 200); assert.equal(replay.body.data.changed, false);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
    const restored = await f.put('treasurer', original.permissions, first.body.data.role.version); assert.equal(restored.status, 200);
    assert.notEqual(restored.body.data.role.version, original.version);
    const stale = await f.put('treasurer', desired, original.version); assert.equal(stale.status, 409); assert.equal(stale.body.code, 'ROLE_PERMISSIONS_CHANGED');
    assert.deepEqual((await f.catalog()).roles.find((role: any) => role.code === 'treasurer').permissions, original.permissions);
  } finally { await f.close(); }
});

test('privilege changes protect superadmin exclusive management resident scope and permission dependencies', async () => {
  const f = await fixture();
  try {
    const catalog = await f.catalog(); const treasury = catalog.roles.find((role: any) => role.code === 'treasurer'); const user = catalog.roles.find((role: any) => role.code === 'user');
    const before = await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code');
    assert.equal((await f.put('super_admin', [], catalog.roles.find((role: any) => role.code === 'super_admin').version)).status, 403);
    assert.equal((await f.put('treasurer', [...treasury.permissions, 'users.manage'], treasury.version)).status, 403);
    assert.equal((await f.put('user', [...user.permissions, 'finance.read'], user.version)).status, 403);
    assert.equal((await f.put('treasurer', ['finance.write'], treasury.version)).status, 400);
    assert.equal((await f.put('treasurer', ['unknown.permission'], treasury.version)).status, 400);
    assert.equal((await f.request('/api/users/roles/treasurer/permissions', 'PUT', { permissions: [], expected_version: treasury.version, community_id: f.b })).status, 400);
    assert.deepEqual(await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'), before);
  } finally { await f.close(); }
});

test('rerunning canonical initialization preserves explicitly configured role privileges instead of restoring defaults', async () => {
  const f = await fixture();
  try {
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'community_admin');
    const desired = policy.permissions.filter((code: string) => !code.startsWith('staff.'));
    assert.equal((await f.put('community_admin', desired, policy.version)).status, 200);
    await f.database.setup();
    assert.deepEqual((await f.catalog()).roles.find((role: any) => role.code === 'community_admin').permissions, [...desired].sort());
    assert.equal((await f.database.query('SELECT max(version) AS version FROM schema_migrations'))[0].version, 10);
  } finally { await f.close(); }
});

test('only a live superadministrator with CSRF can read or change global role privileges', async () => {
  const f = await fixture();
  try {
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    assert.equal((await fetch(f.app.base + '/api/users/role-permissions')).status, 401);
    const other = await accountSession(f, f.treasuryA.email);
    assert.equal((await other.request('/api/users/role-permissions')).status, 403);
    assert.equal((await other.request('/api/users/roles/treasurer/permissions', f.a, 'PUT', { permissions: [], expected_version: policy.version })).status, 403);
    const response = await fetch(f.app.base + '/api/users/roles/treasurer/permissions', { method: 'PUT', headers: { Cookie: f.app.cookie, 'X-Community-ID': f.a, 'Content-Type': 'application/json' }, body: JSON.stringify({ permissions: [], expected_version: policy.version }) });
    assert.equal(response.status, 403);
    assert.equal((await f.request('/api/users/roles/treasurer/permissions', 'PUT', { permissions: [], expected_version: '' })).status, 400);
    assert.equal((await f.request('/api/users/roles/unknown/permissions', 'PUT', { permissions: [], expected_version: policy.version })).status, 404);
    assert.deepEqual((await f.catalog()).roles.find((role: any) => role.code === 'treasurer').permissions, policy.permissions);
  } finally { await f.close(); }
});

test('revoking staff access also removes private employee data from both audit routes', async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO employees(rut,full_name,salary) VALUES('policy-private-staff','Private staff marker',87654321)");
    await f.database.query("INSERT INTO employee_licenses(employee_rut,license_type,start_date,end_date,notes) VALUES('policy-private-staff','Reference','2020-01-01','2020-01-02','Clinical private marker')");
    const first = await accountSession(f, f.treasuryA.email);
    assert.match(JSON.stringify((await first.request('/api/audit')).body.data), /87654321/);
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    assert.equal((await f.put('treasurer', policy.permissions.filter((code: string) => !code.startsWith('staff.')), policy.version)).status, 200);
    const reader = await accountSession(f, f.treasuryA.email, personal, false);
    assert.equal((await reader.request('/api/employees')).status, 403);
    const raw = await reader.request('/api/audit'); assert.equal(raw.status, 200); assert.doesNotMatch(JSON.stringify(raw.body.data), /87654321|Clinical private marker|Private staff marker/);
    const report = await reader.request('/api/reports/records/audit'); assert.equal(report.status, 200);
    assert.ok(!JSON.stringify(report.body.data.rows).includes('Empleado'));
  } finally { await f.close(); }
});

test('optimistic role versions detect transitions through an empty privilege set and survive default initialization', async () => {
  const f = await fixture();
  try {
    const original = (await f.catalog()).roles.find((role: any) => role.code === 'secretary');
    const empty = await f.put('secretary', [], original.version); assert.equal(empty.status, 200);
    const one = await f.put('secretary', ['owners.read'], empty.body.data.role.version); assert.equal(one.status, 200);
    const again = await f.put('secretary', [], one.body.data.role.version); assert.equal(again.status, 200); assert.notEqual(again.body.data.role.version, empty.body.data.role.version);
    assert.equal((await f.put('secretary', ['properties.read'], empty.body.data.role.version)).status, 409);
    await f.database.setup(); assert.deepEqual((await f.catalog()).roles.find((role: any) => role.code === 'secretary').permissions, []);
  } finally { await f.close(); }
});

test('simultaneous different global policies have one winner and never merge silently', async () => {
  const f = await fixture();
  try {
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    const a = policy.permissions.filter((code: string) => code !== 'finance.write'); const b = policy.permissions.filter((code: string) => code !== 'staff.write');
    const results = await Promise.all([f.put('treasurer', a, policy.version), f.put('treasurer', b, policy.version, f.b)]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
    assert.equal((await f.database.query("SELECT count(*)::integer AS count FROM audit_logs WHERE action='ROLE_PERMISSIONS_UPDATE'"))[0].count, 1);
  } finally { await f.close(); }
});

class FailingPolicyDatabase extends TestDatabase {
  fail = false;
  override transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T> {
    return super.transaction(client => work({ query: async (sql, values = []) => {
      if (this.fail && sql.startsWith('INSERT INTO public.audit_logs') && sql.includes("'ROLE_PERMISSIONS_UPDATE'")) { this.fail = false; throw new Error('Isolated policy audit failure'); }
      return client.query(sql, values);
    } }));
  }
}
test('a late policy audit failure rolls back privileges role revision and revoked sessions atomically', async () => {
  const database = new FailingPolicyDatabase(); const f = await fixture(database);
  try {
    const reader = await accountSession(f, f.treasuryA.email); const policy = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    const desired = policy.permissions.filter((code: string) => code !== 'finance.write');
    const audit = await database.query('SELECT * FROM audit_logs ORDER BY id'); database.fail = true;
    assert.equal((await f.put('treasurer', desired, policy.version)).status, 500);
    assert.equal((await f.catalog()).roles.find((role: any) => role.code === 'treasurer').version, policy.version);
    assert.deepEqual(await database.query('SELECT * FROM audit_logs ORDER BY id'), audit); assert.equal((await reader.request('/api/auth/me')).status, 200);
    assert.equal((await f.put('treasurer', desired, policy.version)).status, 200); assert.equal((await reader.request('/api/auth/me')).status, 401);
  } finally { await f.close(); }
});

async function uiFixture() {
  const f = await fixture(); const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async () => { await page.goto(f.app.base + '/pages/users.html?community_id=' + f.a); await page.waitForLoadState('networkidle'); await page.locator('header a[href="#rolePrivilegesPanel"]').click(); };
  const select = async (role: string) => { if (!await page.locator('#rolePrivilegesPanel').evaluate((node: HTMLDetailsElement) => node.open)) await page.locator('header a[href="#rolePrivilegesPanel"]').click(); await page.locator('#privilegeRole').selectOption(role); };
  const choice = (code: string) => page.locator(`#privilegeOptions input[value="${code}"]`);
  return { ...f, page, context, goto, select, choice, close: async () => { await page.unrouteAll({ behavior: 'wait' }); await context.close(); await f.close(); } };
}
test('the visible global privilege panel starts unselected sorted and never saves on role or checkbox changes', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let writes = 0;
  try {
    await f.goto(); assert.equal(await f.page.locator('#rolePrivilegesPanel').count(), 1);
    assert.equal(await f.page.locator('#privilegeRole').inputValue(), ''); assert.equal(await f.page.locator('#privilegeRole option').first().innerText(), 'Seleccione una opción');
    const labels = await f.page.locator('#privilegeRole option').allTextContents(); assert.deepEqual(labels.slice(1), [...labels.slice(1)].sort(new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true }).compare));
    f.page.on('request', request => { if (request.method() === 'PUT' && request.url().includes('/permissions')) writes++; });
    await f.select('treasurer'); await f.choice('finance.write').uncheck(); await f.page.waitForLoadState('networkidle');
    assert.equal(writes, 0); assert.equal(await f.page.locator('#saveRolePrivilegesBtn').isEnabled(), true);
    assert.match(await f.page.locator('#privilegeDiff').innerText(), /Se quitará.*pagos/i);
    assert.doesNotMatch(await f.page.locator('#privilegeOptions').innerText(), /finance\.write|staff\.read|users\.manage/);
  } finally { await f.close(); }
});

test('the real global save confirms its impact and leaves an unrelated account draft intact', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.page.locator('#managedName').fill('Unrelated account draft'); await f.select('treasurer'); await f.choice('finance.write').uncheck();
    f.page.once('dialog', dialog => { assert.match(dialog.message(), /todas las cuentas actuales y futuras/); return dialog.accept(); });
    await f.page.getByRole('button', { name: 'Guardar privilegios', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('privilegeStatus')?.dataset.state === 'success');
    assert.equal(await f.page.locator('#managedName').inputValue(), 'Unrelated account draft');
    assert.equal((await f.catalog(f.b)).roles.find((role: any) => role.code === 'treasurer').permissions.includes('finance.write'), false);
  } finally { await f.close(); }
});

test('the policy editor protects superadmin and resident scope and keeps account actions locked during a pending save', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let puts = 0;
  try {
    await f.goto(); await f.select('super_admin'); assert.equal(await f.page.locator('#saveRolePrivilegesBtn').isDisabled(), true); assert.equal(await f.choice('users.manage').isDisabled(), true);
    await f.select('user'); assert.equal(await f.choice('finance.read').isDisabled(), true); assert.equal(await f.choice('portal.payments').isEnabled(), true);
    await f.select('treasurer'); await f.choice('finance.write').uncheck();
    await f.page.route('**/api/users/roles/*/permissions', async route => { puts++; await held; await route.continue(); });
    f.page.once('dialog', dialog => dialog.accept()); await f.page.getByRole('button', { name: 'Guardar privilegios', exact: true }).click();
    assert.equal(await f.page.locator('#privilegeRole').isDisabled(), true); assert.equal(await f.page.locator('#managedName').isDisabled(), true); assert.equal(await f.page.locator('#cancelUserEdit').isDisabled(), true);
    await f.page.evaluate(() => { document.getElementById('rolePrivilegeForm')!.dispatchEvent(new Event('submit', { cancelable: true })); });
    release(); await f.page.waitForFunction(() => document.getElementById('privilegeStatus')?.dataset.state === 'success'); assert.equal(puts, 1);
  } finally { release(); await f.close(); }
});

test('a lost privilege-save response can confirm the original state without another audit or session invalidation', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.select('treasurer'); await f.choice('finance.write').uncheck();
    await f.page.route('**/api/users/roles/*/permissions', async route => { const response = await route.fetch(); assert.equal(response.status(), 200); await route.abort('connectionfailed'); });
    f.page.once('dialog', dialog => dialog.accept()); await f.page.getByRole('button', { name: 'Guardar privilegios', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('privilegeStatus')?.dataset.state === 'error');
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id'); await f.page.unrouteAll({ behavior: 'wait' });
    f.page.once('dialog', dialog => dialog.accept()); await f.page.getByRole('button', { name: 'Guardar privilegios', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('privilegeStatus')?.dataset.state === 'success');
    assert.match(await f.page.locator('#privilegeStatus').innerText(), /No se repitieron/);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
  } finally { await f.close(); }
});

test('refresh preserves a global privilege draft but will not rebase it over a newer saved policy', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.select('treasurer'); await f.choice('finance.write').uncheck();
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    assert.equal((await f.put('treasurer', policy.permissions.filter((code: string) => code !== 'staff.write'), policy.version)).status, 200);
    await f.page.locator('#reloadRolePrivilegesBtn').click(); await f.page.waitForFunction(() => document.getElementById('privilegeStatus')?.dataset.state === 'warning');
    assert.equal(await f.choice('finance.write').isChecked(), false); assert.equal(await f.page.locator('#saveRolePrivilegesBtn').isDisabled(), true);
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('#discardRolePrivilegesBtn').click();
    assert.equal(await f.choice('finance.write').isChecked(), true); assert.equal(await f.choice('staff.write').isChecked(), false);
  } finally { await f.close(); }
});

test('failed policy loading is explicit and a retry restores the editor without changing predefined privileges', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let fail = true;
  try {
    const before = await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code');
    await f.page.route('**/api/users/role-permissions', route => fail ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated policy query unavailable' }) }) : route.continue());
    await f.goto(); assert.equal(await f.page.locator('#privilegeStatus').getAttribute('data-state'), 'error'); assert.equal(await f.page.locator('#saveRolePrivilegesBtn').isDisabled(), true);
    fail = false; await f.page.locator('#reloadRolePrivilegesBtn').click(); await f.page.waitForFunction(() => document.getElementById('privilegeStatus')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#privilegeRole option').count(), 6);
    assert.deepEqual(await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'), before);
  } finally { await f.close(); }
});

async function pageAs(f: Awaited<ReturnType<typeof fixture>>, cookie: string, path: string) {
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  await page.goto(f.app.base + path + '?community_id=' + f.a); await page.waitForLoadState('networkidle');
  return { page, close: () => context.close() };
}
test('disabling resident payments and certificates keeps the permitted portal consultation operational', { skip: !chromePath }, async () => {
  const f = await fixture(); let view: Awaited<ReturnType<typeof pageAs>> | undefined;
  try {
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'user');
    assert.equal((await f.put('user', ['portal.read'], policy.version)).status, 200);
    const session = await accountSession(f, f.resident.email); view = await pageAs(f, session.cookie, '/pages/portal.html');
    assert.match(await view.page.locator('#portalNotice').innerText(), /unidades asignadas/);
    assert.equal(await view.page.locator('#myBalance').innerText(), '$0');
    assert.equal(await view.page.locator('#portalPaymentForm').isVisible(), false); assert.equal(await view.page.locator('#myCertificates').isVisible(), false);
  } finally { await view?.close(); await f.close(); }
});

test('certificate consultation works without granting the property directory or publication actions', { skip: !chromePath }, async () => {
  const f = await fixture(); let view: Awaited<ReturnType<typeof pageAs>> | undefined;
  try {
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    assert.equal((await f.put('treasurer', ['certificates.read'], policy.version)).status, 200);
    const session = await accountSession(f, f.treasuryA.email); view = await pageAs(f, session.cookie, '/pages/certificate-archive.html');
    assert.match(await view.page.locator('#certificatesBody').innerText(), /no hay|no registrados/i);
    assert.equal(await view.page.locator('#certificateForm').isVisible(), false);
  } finally { await view?.close(); await f.close(); }
});

test('financial history remains queryable without requesting revoked staff or administrative directories', { skip: !chromePath }, async () => {
  const f = await fixture(); let view: Awaited<ReturnType<typeof pageAs>> | undefined;
  try {
    const policy = (await f.catalog()).roles.find((role: any) => role.code === 'treasurer');
    assert.equal((await f.put('treasurer', ['finance.read'], policy.version)).status, 200);
    const session = await accountSession(f, f.treasuryA.email); view = await pageAs(f, session.cookie, '/pages/history.html');
    assert.equal(await view.page.locator('#historyDataNotice').getAttribute('data-state'), 'ready');
    assert.equal(await view.page.locator('#tabEmployees').isVisible(), false); assert.equal(await view.page.locator('#tabOwners').isVisible(), false);
  } finally { await view?.close(); await f.close(); }
});

test('a malformed successful policy response cannot turn a preserved draft into a writable unverified configuration', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.select('treasurer'); await f.choice('finance.write').uncheck();
    const before = await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code');
    await f.page.route('**/api/users/role-permissions', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { scope: 'global', roles: [], permissions: [] } }) }));
    await f.page.locator('#reloadRolePrivilegesBtn').click(); await f.page.waitForFunction(() => document.getElementById('privilegeStatus')?.dataset.state === 'error');
    assert.equal(await f.choice('finance.write').isChecked(), false); assert.equal(await f.page.locator('#saveRolePrivilegesBtn').isDisabled(), true);
    assert.deepEqual(await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'), before);
  } finally { await f.close(); }
});

test('superadmin can reach global privileges without choosing a working community or inventing empty unit assignments', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.page.goto(f.app.base + '/pages/users.html'); await f.page.waitForLoadState('networkidle');
    assert.equal(await f.page.locator('#communitySelectionDialog').count(), 0);
    assert.equal(await f.page.locator('#privilegeStatus').getAttribute('data-state'), 'ready');
    assert.equal(await f.page.evaluate(() => (window as any).AppAuth.communityId), null);
    assert.match(await f.page.locator('#managedUsersBody').innerText(), /Seleccione una comunidad para consultar/);
    await f.select('treasurer'); assert.equal(await f.page.locator('#privilegeRole').inputValue(), 'treasurer');
  } finally { await f.close(); }
});
