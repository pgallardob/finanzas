import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';
import type { Queryable, Row } from '../scr/config/database.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });
const initialPassword = 'Users-review-initial-password-2026';

async function fixture(database = new TestDatabase()) {
  await database.setup(); const app = await startTestApp(database, { admin: true });
  const first = await app.request('/api/community', 'PUT', { name: 'Isolated user community 2', type: 'houses', unit_count: 3 }); assert.equal(first.status, 200);
  const a = first.body.data.community.id;
  const other = await app.request('/api/communities', 'POST', { name: 'Isolated user community 10', type: 'houses', unit_count: 2 }); assert.equal(other.status, 201);
  const b = other.body.data.community.id; assert.equal((await app.request('/api/communities/' + b + '/prepare', 'POST')).status, 200);
  async function request(url: string, method = 'GET', data?: unknown, scope: string | null = a, key?: string) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(scope ? { 'X-Community-ID': scope } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json(), headers: response.headers };
  }
  const unitsA = (await request('/api/properties')).body.data; const unitsB = (await request('/api/properties', 'GET', undefined, b)).body.data;
  const data = { full_name: 'Isolated account', email: 'users-review-target@example.invalid', role: 'user', active: true, password: initialPassword, community_ids: [a, b], property_ids: [unitsA[0].id] };
  const created = await request('/api/users', 'POST', data); assert.equal(created.status, 201); const target = created.body.data;
  assert.equal((await request('/api/users/' + target.id, 'PUT', { property_ids: [unitsB[0].id] }, b)).status, 200);
  const close = async () => { await app.close(); await database.close(); };
  return { database, app, a, b, unitsA, unitsB, data, target, request, close };
}
async function uiFixture() {
  const f = await fixture(); const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async () => { await page.goto(f.app.base + '/pages/users.html?community_id=' + f.a); await page.waitForLoadState('networkidle'); };
  const edit = async () => { await page.locator('#managedUsersBody tr').filter({ hasText: f.data.email }).getByRole('button', { name: 'Editar', exact: true }).click(); await page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready'); };
  const reset = async () => { if (await page.locator('#managedUserId').inputValue() !== f.target.id) await edit(); await page.locator('#managedAccountActions').getByRole('button', { name: 'Restablecer contraseña', exact: true }).click(); };
  const fill = async (email = 'users-review-new@example.invalid') => {
    await page.locator('#managedName').fill('Isolated new account'); await page.locator('#managedEmail').fill(email);
    await page.locator('#managedRole').selectOption('user'); await page.locator('#managedPassword').fill(initialPassword);
    await page.locator(`#managedCommunities input[value="${f.a}"]`).check(); await page.locator(`#managedProperties input[value="${f.unitsA[0].id}"]`).check();
  };
  return { ...f, context, page, goto, edit, reset, fill, close: async () => { await page.unrouteAll({ behavior: 'wait' }); await context.close(); await f.close(); } };
}

test('refreshing Users preserves a new account draft and unsaved existing-account edits including assignment choices', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.fill(); await f.page.locator('#refreshManagedUsers').click(); await f.page.waitForLoadState('networkidle');
    assert.equal(await f.page.locator('#managedName').inputValue(), 'Isolated new account');
    assert.equal(await f.page.locator(`#managedCommunities input[value="${f.a}"]`).isChecked(), true);
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.unitsA[0].id}"]`).isChecked(), true);
    f.page.once('dialog', dialog => dialog.accept()); await f.edit(); await f.page.locator('#managedName').fill('Unsaved edited account');
    await f.page.locator('#refreshManagedUsers').click(); await f.page.waitForLoadState('networkidle');
    assert.equal(await f.page.locator('#managedName').inputValue(), 'Unsaved edited account');
    assert.equal((await f.request('/api/users')).body.data.find((user: any) => user.id === f.target.id).full_name, f.data.full_name);
  } finally { await f.close(); }
});

test('account save synchronously locks fields cancellation and repeated submits until the same operation completes', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let posts = 0;
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/users', async route => { if (route.request().method() === 'POST') { posts++; await held; } await route.continue(); });
    await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).click();
    assert.equal(await f.page.locator('#managedName').isDisabled(), true); assert.equal(await f.page.locator('#cancelUserEdit').isDisabled(), true);
    await f.page.evaluate(() => {
      const form = document.getElementById('userForm')!; const submitter = form.querySelector('button[type="submit"]') as HTMLButtonElement;
      form.dispatchEvent(new SubmitEvent('submit', { cancelable: true, submitter })); form.dispatchEvent(new SubmitEvent('submit', { cancelable: true, submitter }));
    });
    release(); await f.page.waitForFunction(() => document.getElementById('managedUsersBody')?.textContent?.includes('users-review-new@example.invalid'));
    assert.equal(posts, 1); assert.equal(await f.page.locator('#managedPassword').inputValue(), '');
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM profiles WHERE email='users-review-new@example.invalid'"))[0].count, 1);
  } finally { release(); await f.close(); }
});

test('name-only user editing does not overwrite a newer role activation or grants from another administrator', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const payloads: any[] = [];
  try {
    await f.goto(); await f.edit();
    assert.equal((await f.request('/api/users/' + f.target.id, 'PUT', { role: 'secretary', active: false, community_ids: [f.b], property_ids: [f.unitsB[1].id] }, f.b)).status, 200);
    f.page.on('request', request => { if (request.method() === 'PUT' && request.url().endsWith('/api/users/' + f.target.id)) payloads.push(request.postDataJSON()); });
    await f.page.locator('#managedName').fill('Only the name changed'); await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('userActionNotice')?.dataset.state === 'success');
    assert.deepEqual(payloads, [{ full_name: 'Only the name changed' }]);
    const user = (await f.request('/api/users')).body.data.find((user: any) => user.id === f.target.id);
    assert.equal(user.full_name, 'Only the name changed'); assert.equal(user.role, 'secretary'); assert.equal(user.active, false);
    assert.deepEqual(user.communities.map((community: any) => community.id), [f.b]);
    assert.deepEqual((await f.request('/api/users', 'GET', undefined, f.b)).body.data.find((user: any) => user.id === f.target.id).properties.map((property: any) => property.id), [f.unitsB[1].id]);
  } finally { await f.close(); }
});

test('failed account loading is explicit blocks writes and recovers without displaying an invented empty directory', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let fail = true;
  try {
    await f.page.route('**/api/users/roles', route => fail ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated roles unavailable' }) }) : route.continue());
    await f.goto(); assert.equal(await f.page.locator('#usersDataNotice').count(), 1);
    assert.equal(await f.page.locator('#usersDataNotice').getAttribute('data-state'), 'error');
    assert.equal(await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).isDisabled(), true);
    fail = false; await f.page.locator('#refreshManagedUsers').click(); await f.page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#usersDataNotice').getAttribute('data-state'), 'ready');
    assert.match(await f.page.locator('#managedUsersBody').innerText(), /users-review-target/);
  } finally { await f.close(); }
});

test('existing inactive unit assignments remain visible for their account without becoming choices for a new account', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.database.query('UPDATE properties SET active=false WHERE id=$1', [f.unitsA[0].id]); await f.goto(); await f.edit();
    const assigned = f.page.locator(`#managedProperties input[value="${f.unitsA[0].id}"]`); assert.equal(await assigned.count(), 1); assert.equal(await assigned.isChecked(), true);
    await f.page.locator('#managedName').fill('Preserved inactive assignment'); await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('userActionNotice')?.dataset.state === 'success');
    assert.equal((await f.request('/api/users')).body.data.find((user: any) => user.id === f.target.id).properties[0].id, f.unitsA[0].id);
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.unitsA[0].id}"]`).count(), 1);
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.unitsA[0].id}"]`).isDisabled(), true, 'Inactive unit remains informative but cannot be newly assigned');
  } finally { await f.close(); }
});

test('confirmed account creation retains a persistent success notice when refreshing the directory fails', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let saved = false;
  try {
    await f.goto(); await f.fill();
    await f.page.route(/\/api\/users(?:\?.*|\/directory(?:\?.*)?)?$/, async route => {
      if (route.request().method() === 'POST') { const response = await route.fetch(); saved = true; await route.fulfill({ response }); }
      else if (saved) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated refresh failure' }) });
      else await route.continue();
    });
    await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'error');
    assert.equal(await f.page.locator('#userActionNotice').count(), 1); assert.match(await f.page.locator('#userActionNotice').innerText(), /Cuenta guardada/);
    assert.equal(await f.page.locator('#managedPassword').inputValue(), '');
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM profiles WHERE email='users-review-new@example.invalid'"))[0].count, 1);
  } finally { await f.close(); }
});

test('keyed account creation confirms one original account and rejects another payload under the same attempt', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const data = { ...f.data, email: 'users-keyed@example.invalid' };
    const first = await f.request('/api/users', 'POST', data, f.a, key); assert.equal(first.status, 201);
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const again = await f.request('/api/users', 'POST', data, f.a, key); assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.equal(again.body.data.id, first.body.data.id); assert.equal(again.body.idempotencyReplayed, true);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
    const conflict = await f.request('/api/users', 'POST', { ...data, role: 'treasurer' }, f.a, key); assert.equal(conflict.status, 409); assert.equal(conflict.body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM profiles WHERE email='users-keyed@example.invalid'"))[0].count, 1);
  } finally { await f.close(); }
});

test('identical account and assignment updates preserve audit history and assignment creation dates', async () => {
  const f = await fixture();
  try {
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const assignments = await f.database.query('SELECT * FROM profile_properties WHERE profile_id=$1 ORDER BY property_id', [f.target.id]);
    for (let i = 0; i < 2; i++) assert.equal((await f.request('/api/users/' + f.target.id, 'PUT', { full_name: f.data.full_name, role: f.data.role, active: true, community_ids: [f.b, f.a], property_ids: [f.unitsA[0].id] })).status, 200);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
    assert.deepEqual(await f.database.query('SELECT * FROM profile_properties WHERE profile_id=$1 ORDER BY property_id', [f.target.id]), assignments);
  } finally { await f.close(); }
});

test('repeating the same temporary-password reset has no second credential or session invalidation effect', async () => {
  const f = await fixture(); const password = 'Users-review-reset-password-2026';
  try {
    assert.equal((await f.request('/api/users/' + f.target.id + '/reset-password', 'POST', { password })).status, 200);
    const before = await f.database.query('SELECT * FROM profiles WHERE id=$1', [f.target.id]); const audits = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const logged = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.data.email, password }) }); assert.equal(logged.status, 200);
    const cookie = logged.headers.get('set-cookie')!.split(';')[0];
    assert.equal((await f.request('/api/users/' + f.target.id + '/reset-password', 'POST', { password })).status, 200);
    const [current] = await f.database.query('SELECT password_hash,password_changed_at FROM profiles WHERE id=$1', [f.target.id]);
    assert.ok(current.password_hash === before[0].password_hash, 'An identical temporary reset must retain its existing verifier'); assert.equal(String(current.password_changed_at), String(before[0].password_changed_at));
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM audit_logs'))[0].count, audits.length + 1, 'Only the real login changes last-login metadata');
  } finally { await f.close(); }
});

async function login(f: Awaited<ReturnType<typeof fixture>>, email: string, password: string) {
  const response = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(response.status, 200); const body = await response.json(); const cookie = response.headers.get('set-cookie')!.split(';')[0];
  return { cookie, csrf: body.data.csrfToken };
}
async function changePassword(f: Awaited<ReturnType<typeof fixture>>, password: string, replacement: string) {
  const session = await login(f, f.data.email, password);
  const response = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: session.cookie, 'X-CSRF-Token': session.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: password, newPassword: replacement }) });
  assert.equal(response.status, 200); return response.headers.get('set-cookie')!.split(';')[0];
}

test('keyed account creation survives simultaneous requests another server instance and later archived or modified account conflicts', async () => {
  const f = await fixture(); let second: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const key = randomUUID(); const data = { ...f.data, email: 'users-review-replayed@example.invalid' };
    const results = await Promise.all([1, 2, 3].map(() => f.request('/api/users', 'POST', data, f.a, key)));
    for (const result of results) assert.equal(result.status, 201, JSON.stringify(result.body));
    const id = results[0].body.data.id; assert.equal(new Set(results.map(result => result.body.data.id)).size, 1);
    second = await startTestApp(f.database);
    const replay = await fetch(second.base + '/api/users', { method: 'POST', headers: { Cookie: f.app.cookie, 'X-CSRF-Token': f.app.csrfToken, 'X-Community-ID': f.a, 'Idempotency-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    assert.equal(replay.status, 201); assert.equal((await replay.json()).data.id, id);
    assert.equal((await f.request('/api/users', 'POST', { ...data, password: 'Another-valid-password-2026' }, f.a, key)).body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await f.request('/api/users/' + id, 'PUT', { full_name: 'Edited after creation' })).status, 200);
    assert.equal((await f.request('/api/users', 'POST', data, f.a, key)).body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await f.request('/api/users/' + id, 'PUT', { active: false })).status, 200);
    assert.equal((await f.request('/api/users', 'POST', data, f.a, key)).body.code, 'IDEMPOTENCY_ARCHIVED');
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='profiles' AND action='INSERT' AND record_id=$1", [id]))[0].count, 1);
  } finally { await second?.close(); await f.close(); }
});

test('failed account assignment rolls back the account and audit and cannot copy a foreign community unit', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const data = { ...f.data, email: 'users-review-rollback@example.invalid', property_ids: [f.unitsB[0].id] };
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    assert.equal((await f.request('/api/users', 'POST', data, f.a, key)).status, 400);
    assert.equal((await f.database.query('SELECT id FROM profiles WHERE email=$1', [data.email])).length, 0);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
    assert.equal((await f.request('/api/users', 'POST', { ...data, property_ids: [f.unitsA[1].id] }, f.a, key)).status, 201);
    const assignments = await f.database.query('SELECT * FROM profile_properties WHERE profile_id=$1 ORDER BY property_id', [f.target.id]);
    assert.equal((await f.request('/api/users/' + f.target.id, 'PUT', { property_ids: [f.unitsB[1].id] })).status, 400);
    assert.deepEqual(await f.database.query('SELECT * FROM profile_properties WHERE profile_id=$1 ORDER BY property_id', [f.target.id]), assignments);
  } finally { await f.close(); }
});

test('keyed password resets replay once and never restore an old temporary password after the user changes it', async () => {
  const f = await fixture(); const password = 'Users-review-keyed-reset-2026'; const personal = 'Users-review-personal-password-2026';
  try {
    const key = randomUUID(); const url = '/api/users/' + f.target.id + '/reset-password';
    const data = { password, expected_credential_version: f.target.credential_version };
    const first = await f.request(url, 'POST', data, f.a, key); assert.equal(first.status, 200);
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const replay = await f.request(url, 'POST', data, f.a, key); assert.equal(replay.status, 200); assert.equal(replay.body.idempotencyReplayed, true);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
    const markers = await f.database.query("SELECT new_data FROM audit_logs WHERE action='RESET_PASSWORD' AND record_id=$1", [f.target.id]);
    assert.equal(markers.length, 1); assert.doesNotMatch(JSON.stringify(markers), /scrypt|password_hash|Users-review-keyed-reset/);
    const cookie = await changePassword(f, password, personal);
    assert.equal((await f.request(url, 'POST', data, f.a, key)).body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: cookie } })).status, 200);
    const stale = await f.request(url, 'POST', data, f.a, randomUUID()); assert.equal(stale.status, 409); assert.equal(stale.body.code, 'ACCOUNT_CREDENTIALS_CHANGED');
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE action='RESET_PASSWORD' AND record_id=$1", [f.target.id]))[0].count, 1);
  } finally { await f.close(); }
});

test('repeated role decisions and verification allowance preserve fresh sessions and verification tokens', async () => {
  const f = await fixture();
  try {
    await f.database.query("UPDATE profiles SET registration_source='self',requested_role='treasurer',role_request_status='pending',email_verified_at=now() WHERE id=$1", [f.target.id]);
    assert.equal((await f.request('/api/users/' + f.target.id + '/approve-role', 'POST')).status, 200);
    const session = await login(f, f.data.email, initialPassword); const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    assert.equal((await f.request('/api/users/' + f.target.id + '/approve-role', 'POST')).status, 200);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: session.cookie } })).status, 200);
    await f.database.query("UPDATE profiles SET role='user',role_request_status='pending',email_verified_at=NULL,active=false,disabled_at=now() WHERE id=$1", [f.target.id]);
    assert.equal((await f.request('/api/users/' + f.target.id + '/reject-role', 'POST')).status, 200);
    assert.equal((await f.request('/api/users/' + f.target.id + '/reject-role', 'POST')).status, 200);
    assert.equal((await f.request('/api/users/' + f.target.id + '/approve-role', 'POST')).status, 409);
    assert.equal((await f.request('/api/users/' + f.target.id + '/allow-verification', 'POST')).status, 200);
    await f.database.query("INSERT INTO auth_tokens(profile_id,purpose,email,token_hash,expires_at) VALUES($1,'verify_email',$2,$3,now()+interval '1 hour')", [f.target.id, f.data.email, 'a'.repeat(64)]);
    const allowed = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    assert.equal((await f.request('/api/users/' + f.target.id + '/allow-verification', 'POST')).status, 200);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), allowed);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM auth_tokens WHERE profile_id=$1', [f.target.id]))[0].count, 1);
    assert.equal((await f.database.query('SELECT active FROM profiles WHERE id=$1', [f.target.id]))[0].active, false);
  } finally { await f.close(); }
});

test('the last usable superadministrator remains protected even if another active flag belongs to a suspended administrator', async () => {
  const f = await fixture();
  try {
    const extra = await f.request('/api/users', 'POST', { full_name: 'Suspended isolated root', email: 'users-suspended-root@example.invalid', password: initialPassword, role: 'super_admin' }); assert.equal(extra.status, 201);
    await f.database.query('UPDATE profiles SET disabled_at=now() WHERE id=$1', [extra.body.data.id]);
    assert.equal((await f.request('/api/users/' + f.app.adminId, 'PUT', { active: false })).status, 409);
    assert.equal((await f.request('/api/users/' + f.app.adminId, 'PUT', { role: 'treasurer' })).status, 409);
    assert.equal((await f.app.request('/api/auth/me')).status, 200);
  } finally { await f.close(); }
});

class RevokedManagerDatabase extends TestDatabase {
  revoke = '';
  failResetMarker = false;
  override transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T> {
    return super.transaction(client => work({ query: async <R extends Row = Row>(sql: string, values: unknown[] = []) => {
      if (this.failResetMarker && sql.startsWith('INSERT INTO public.audit_logs') && sql.includes("'RESET_PASSWORD'")) {
        this.failResetMarker = false; throw new Error('Isolated reset-marker failure');
      }
      const rows = await client.query<R>(sql, values);
      if (this.revoke && sql.includes('AS permissions') && rows.some(row => row.id === this.revoke)) {
        const id = this.revoke; this.revoke = '';
        await client.query("UPDATE profiles SET role='treasurer' WHERE id=$1", [id]);
        await client.query('DELETE FROM auth_sessions WHERE profile_id=$1', [id]);
      }
      return rows;
    } }));
  }
}
test('account mutation rechecks the live manager session after its request identity was revoked', async () => {
  const database = new RevokedManagerDatabase(); const f = await fixture(database);
  try {
    const before = await database.query('SELECT password_changed_at FROM profiles WHERE id=$1', [f.target.id]); database.revoke = f.app.adminId;
    assert.equal((await f.request('/api/users/' + f.target.id + '/reset-password', 'POST', { password: 'Revoked-root-cannot-reset-2026' })).status, 401);
    assert.equal(database.revoke, '', 'The fixture must actually revoke the manager after reading its identity');
    assert.equal((await database.query('SELECT role FROM profiles WHERE id=$1', [f.app.adminId]))[0].role, 'treasurer');
    assert.equal(String((await database.query('SELECT password_changed_at FROM profiles WHERE id=$1', [f.target.id]))[0].password_changed_at), String(before[0].password_changed_at));
  } finally { await f.close(); }
});

test('a lost account creation response survives reload and confirms the same UUID without storing credentials', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let key = ''; let id = '';
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/users', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      key = route.request().headers()['idempotency-key']; const response = await route.fetch(); assert.equal(response.status(), 201); id = (await response.json()).data.id;
      await route.abort('connectionfailed');
    });
    await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).click(); await f.page.locator('#reviewUserAttemptBtn').waitFor({ state: 'visible' });
    const stored = await f.page.evaluate(() => Object.values(sessionStorage).join(' ')); assert.doesNotMatch(stored, /users-review-new|Isolated new account|Users-review-initial-password|scrypt/);
    assert.ok(stored.includes(key)); await f.page.unrouteAll({ behavior: 'wait' }); await f.goto(); await f.fill();
    const replay = f.page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/users'));
    await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).click(); const response = await replay;
    assert.equal(response.status(), 201); assert.equal((await response.json()).data.id, id); assert.equal(response.request().headers()['idempotency-key'], key);
    await f.page.waitForFunction(() => document.getElementById('userActionNotice')?.dataset.state === 'success');
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM profiles WHERE email='users-review-new@example.invalid'"))[0].count, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='profiles' AND action='INSERT' AND record_id=$1", [id]))[0].count, 1);
  } finally { await f.close(); }
});

test('blocked account-attempt storage prevents sending a create request and keeps the draft', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let posts = 0;
  try {
    await f.page.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) { if (key.startsWith('condominio:account-operation:')) throw new DOMException('Isolated storage denial', 'SecurityError'); original.call(this, key, value); };
    });
    await f.goto(); await f.fill(); f.page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/users')) posts++; });
    await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('userActionNotice')?.dataset.state === 'error');
    assert.equal(posts, 0); assert.equal(await f.page.locator('#managedEmail').inputValue(), 'users-review-new@example.invalid');
    assert.match(await f.page.locator('#userFormError').innerText(), /almacenamiento de sesión/);
  } finally { await f.close(); }
});

test('password reset locks the dialog against repeated submits and Escape and clears its secret after success', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let posts = 0;
  try {
    await f.goto(); await f.reset();
    await f.page.locator('#resetTemporaryPassword').fill('Dialog-reset-initial-password-2026');
    await f.page.route('**/api/users/*/reset-password', async route => { posts++; await held; await route.continue(); });
    await f.page.getByRole('button', { name: 'Restablecer', exact: true }).click();
    assert.equal(await f.page.locator('#resetTemporaryPassword').isDisabled(), true); assert.equal(await f.page.locator('#cancelPasswordReset').isDisabled(), true);
    await f.page.keyboard.press('Escape'); assert.equal(await f.page.locator('#resetPasswordDialog').isVisible(), true);
    await f.page.evaluate(() => { const form = document.getElementById('resetPasswordForm')!; const submitter = form.querySelector('button[type="submit"]') as HTMLButtonElement; form.dispatchEvent(new SubmitEvent('submit', { cancelable: true, submitter })); });
    release(); await f.page.waitForFunction(() => !(document.getElementById('resetPasswordDialog') as HTMLDialogElement).open);
    assert.equal(posts, 1); assert.equal(await f.page.locator('#resetTemporaryPassword').inputValue(), '');
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE action='RESET_PASSWORD' AND record_id=$1", [f.target.id]))[0].count, 1);
  } finally { release(); await f.close(); }
});

test('a lost password-reset response can be retried after reload with its original key and no second credential change', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const password = 'Dialog-lost-password-reset-2026'; let key = '';
  try {
    await f.goto();
    await f.reset(); await f.page.locator('#resetTemporaryPassword').fill(password);
    await f.page.route('**/api/users/*/reset-password', async route => { key = route.request().headers()['idempotency-key']; const response = await route.fetch(); assert.equal(response.status(), 200); await route.abort('connectionfailed'); });
    await f.page.getByRole('button', { name: 'Restablecer', exact: true }).click(); await f.page.locator('#reviewPasswordAttemptBtn').waitFor({ state: 'visible' });
    const before = (await f.database.query('SELECT password_changed_at FROM profiles WHERE id=$1', [f.target.id]))[0].password_changed_at;
    await f.page.unrouteAll({ behavior: 'wait' }); await f.goto(); await f.reset();
    await f.page.locator('#resetTemporaryPassword').fill(password);
    const replay = f.page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/reset-password'));
    await f.page.getByRole('button', { name: 'Restablecer', exact: true }).click(); const response = await replay;
    assert.equal(response.status(), 200); assert.equal(response.request().headers()['idempotency-key'], key); assert.equal((await response.json()).idempotencyReplayed, true);
    assert.equal(String((await f.database.query('SELECT password_changed_at FROM profiles WHERE id=$1', [f.target.id]))[0].password_changed_at), String(before));
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE action='RESET_PASSWORD' AND record_id=$1", [f.target.id]))[0].count, 1);
  } finally { await f.close(); }
});

test('concurrent directory refreshes coalesce their reads and keep text entered during the pending load', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let reads = 0;
  try {
    await f.page.route('**/api/users/roles', async route => { reads++; await held; await route.continue(); });
    const started = f.page.waitForRequest('**/api/users/roles'); await f.page.goto(f.app.base + '/pages/users.html?community_id=' + f.a, { waitUntil: 'domcontentloaded' }); await started;
    await f.page.locator('#managedName').fill('Draft during loading'); await f.page.evaluate(() => { void (window as any).loadManagedUsers(); void (window as any).loadManagedUsers(); });
    release(); await f.page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready');
    assert.equal(reads, 1); assert.equal(await f.page.locator('#managedName').inputValue(), 'Draft during loading');
  } finally { release(); await f.close(); }
});

test('a forbidden directory refresh clears account data drafts and credential dialogs rather than leaving stale writable accounts', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.edit(); await f.reset();
    await f.page.locator('#resetTemporaryPassword').fill('Never-retain-on-access-denial-2026');
    await f.page.route('**/api/users/directory?*', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated management permission revoked' }) }));
    await f.page.evaluate(async () => { await (window as any).loadManagedUsers(); });
    await f.page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'error' && !(document.getElementById('resetPasswordDialog') as HTMLDialogElement).open && !(document.getElementById('resetTemporaryPassword') as HTMLInputElement).value);
    assert.doesNotMatch(await f.page.locator('#managedUsersBody').innerText(), /users-review-target/);
    assert.equal(await f.page.locator('#managedName').inputValue(), ''); assert.equal(await f.page.locator('#managedEmail').inputValue(), '');
    assert.equal(await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).isDisabled(), true);
    assert.equal(await f.page.locator('#managedCommunities input').count(), 0);
  } finally { await f.close(); }
});

test('late password-reset marker failure rolls back credentials sessions and audit together before the same keyed retry', async () => {
  const database = new RevokedManagerDatabase(); const f = await fixture(database);
  try {
    const targetSession = await login(f, f.data.email, initialPassword); const key = randomUUID();
    const before = await database.query('SELECT password_changed_at FROM profiles WHERE id=$1', [f.target.id]);
    const audit = await database.query('SELECT * FROM audit_logs ORDER BY id'); database.failResetMarker = true;
    const url = '/api/users/' + f.target.id + '/reset-password'; const data = { password: 'Rollback-reset-password-2026' };
    assert.equal((await f.request(url, 'POST', data, f.a, key)).status, 500);
    assert.equal(String((await database.query('SELECT password_changed_at FROM profiles WHERE id=$1', [f.target.id]))[0].password_changed_at), String(before[0].password_changed_at));
    assert.deepEqual(await database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: targetSession.cookie } })).status, 200);
    assert.equal((await f.request(url, 'POST', data, f.a, key)).status, 200);
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: targetSession.cookie } })).status, 401);
    assert.equal((await database.query("SELECT count(*)::int AS count FROM audit_logs WHERE action='RESET_PASSWORD' AND record_id=$1", [f.target.id]))[0].count, 1);
  } finally { await f.close(); }
});

test('reactivating a community administrator requires reviewing and explicitly confirming its communities in the form', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const payloads: any[] = [];
  try {
    assert.equal((await f.request('/api/users/' + f.target.id, 'PUT', { role: 'community_admin', active: false, community_ids: [f.a, f.b] })).status, 200);
    await f.goto(); await f.edit(); await f.page.locator('#managedAccountActions').getByRole('button', { name: 'Activar cuenta', exact: true }).click();
    assert.equal(await f.page.locator('#managedActive').isChecked(), true);
    assert.equal((await f.database.query('SELECT active FROM profiles WHERE id=$1', [f.target.id]))[0].active, false, 'Opening an activation draft must not activate anything');
    f.page.on('request', request => { if (request.method() === 'PUT' && request.url().endsWith('/api/users/' + f.target.id)) payloads.push(request.postDataJSON()); });
    await f.page.getByRole('button', { name: 'Guardar cuenta', exact: true }).click(); await f.page.waitForFunction(() => document.getElementById('userActionNotice')?.dataset.state === 'success');
    assert.deepEqual(Object.keys(payloads[0]).sort(), ['active', 'community_ids']); assert.equal(payloads[0].active, true); assert.deepEqual(payloads[0].community_ids.sort(), [f.a, f.b].sort());
    assert.equal((await f.database.query('SELECT active FROM profiles WHERE id=$1', [f.target.id]))[0].active, true);
  } finally { await f.close(); }
});

test('a credential changed after opening the reset dialog is not overwritten by a stale confirmation', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.reset();
    const cookie = await changePassword(f, initialPassword, 'Newer-personal-secret-password-2026');
    await f.page.locator('#resetTemporaryPassword').fill('Stale-admin-temporary-password-2026'); await f.page.getByRole('button', { name: 'Restablecer', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('resetPasswordError')?.textContent?.includes('cambió'));
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE action='RESET_PASSWORD' AND record_id=$1", [f.target.id]))[0].count, 0);
  } finally { await f.close(); }
});

test('a new keyed reset closes sessions even for an identical temporary value while replay does not close later sessions', async () => {
  const f = await fixture();
  try {
    const firstSession = await login(f, f.data.email, initialPassword); const key = randomUUID(); const url = '/api/users/' + f.target.id + '/reset-password';
    const data = { password: initialPassword };
    assert.equal((await f.request(url, 'POST', data, f.a, key)).status, 200);
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: firstSession.cookie } })).status, 401);
    const laterSession = await login(f, f.data.email, initialPassword);
    assert.equal((await f.request(url, 'POST', data, f.a, key)).body.idempotencyReplayed, true);
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: laterSession.cookie } })).status, 200);
    assert.equal((await f.request(url, 'POST', data, f.a, randomUUID())).status, 200);
    assert.equal((await fetch(f.app.base + '/api/auth/me', { headers: { Cookie: laterSession.cookie } })).status, 401);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE action='RESET_PASSWORD' AND record_id=$1", [f.target.id]))[0].count, 2);
  } finally { await f.close(); }
});

test('Users header navigation has explicit accessible button styling without changing its navigation or logout semantics', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto();
    const back = f.page.getByRole('link', { name: 'Volver', exact: true }); const logout = f.page.getByRole('button', { name: 'Cerrar sesión', exact: true });
    assert.equal(await back.getAttribute('href'), '/index.html'); assert.equal(await logout.getAttribute('type'), 'button');
    for (const control of [back, logout]) {
      assert.match(await control.getAttribute('class') || '', /users-header-button/);
      const style = await control.evaluate(element => { const css = getComputedStyle(element); const box = element.getBoundingClientRect(); return { background: css.backgroundColor, border: css.borderTopWidth, radius: parseFloat(css.borderRadius), height: box.height, width: box.width }; });
      assert.notEqual(style.background, 'rgba(0, 0, 0, 0)'); assert.ok(parseFloat(style.border) >= 1); assert.ok(style.radius >= 4); assert.ok(style.height >= 44); assert.ok(style.width >= 96);
      await control.focus(); assert.equal(await control.evaluate(element => element === document.activeElement), true);
    }
    await back.click(); await f.page.waitForURL('**/index.html'); await f.goto();
    const response = f.page.waitForResponse(response => response.url().endsWith('/api/auth/logout') && response.request().method() === 'POST');
    await logout.click(); assert.equal((await response).status(), 200); await f.page.waitForURL('**/login.html');
  } finally { await f.close(); }
});
