import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chrome) browser = await chromium.launch({ executablePath: chrome, headless: true }); });
after(async () => { await browser?.close(); });
async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Comunidad anterior', type: 'houses', unit_count: 2 });
  assert.equal(configured.status, 200); const a = configured.body.data.community.id, unitsA = configured.body.data.units;
  const request = async (url: string, method = 'GET', data?: unknown, scope = a) => {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  const added = await request('/api/communities', 'POST', { name: 'Comunidad buscada', type: 'houses', unit_count: 2 }); assert.equal(added.status, 201);
  const b = added.body.data.community.id; assert.equal((await request('/api/communities/' + b + '/prepare', 'POST')).status, 200);
  const unitsB = (await request('/api/properties', 'GET', undefined, b)).body.data;
  const create = async (username: string, scope: string, property: string) => {
    const response = await request('/api/users', 'POST', { username, full_name: username, email: username + '@example.invalid', password: 'Filter-identity-fixture-2026', role: 'user', community_ids: [scope], property_ids: [property] }, scope);
    assert.equal(response.status, 201); return response.body.data;
  };
  const previous = await create('cuenta.anterior', a, unitsA[0].id), target = await create('cuenta.buscada', b, unitsB[1].id);
  const context = await browser.newContext({ locale: 'es-CL' }); const [name, value] = app.cookie.split('=');
  await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]); await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const ready = async () => { await page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready'); };
  const goto = async (edit?: string) => { await page.goto(app.base + '/pages/users.html?community_id=' + a + (edit ? '&edit=' + edit : '')); await ready(); if (edit) await page.waitForFunction(id => (document.getElementById('managedUserId') as HTMLInputElement)?.value === id, edit); };
  const filter = async (search: string) => { await page.locator('#managedUsersSearch').fill(search); await page.locator('#managedUsersFilter').click(); await ready(); };
  return { database, app, request, a, b, unitsA, unitsB, previous, target, page, goto, ready, filter, close: async () => { await context.close(); await app.close(); await database.close(); } };
}
async function snapshot(database: TestDatabase) {
  return Promise.all(['profiles', 'profile_communities', 'profile_properties', 'properties', 'audit_logs'].map(table => database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));
}
test('a specific account filter replaces a restored editor and all previous community and unit selections', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    const before = await snapshot(f.database); await f.goto(f.previous.id);
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.unitsA[0].id}"]`).isChecked(), true);
    await f.filter('cuenta.buscada');
    assert.equal(await f.page.locator('#managedUserId').inputValue(), f.target.id);
    assert.equal(await f.page.locator('#managedUsername').inputValue(), 'cuenta.buscada');
    assert.equal(await f.page.locator('#managedEmail').inputValue(), 'cuenta.buscada@example.invalid');
    assert.equal(await f.page.locator(`#managedCommunities input[value="${f.b}"]`).isChecked(), true);
    assert.equal(await f.page.locator(`#managedCommunities input[value="${f.a}"]`).isChecked(), false);
    assert.equal(await f.page.locator('#managedProperties input:checked').count(), 0);
    assert.doesNotMatch(await f.page.locator('#managedUserEditor').innerText(), /cuenta\.anterior/);
    assert.equal(new URL(f.page.url()).searchParams.get('edit'), f.target.id);
    assert.equal(await f.page.locator('#workingCommunity').inputValue(), f.a, 'Searching does not silently switch operational scope');
    assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
test('ambiguous empty and cleared filters leave no previous account or assignment editor visible', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    const before = await snapshot(f.database); await f.goto(); await f.filter('cuenta.buscada');
    for (const search of ['cuenta.', 'no-account-matches']) {
      await f.filter(search); assert.equal(await f.page.locator('#managedUserEditor').isHidden(), true);
      assert.equal(await f.page.locator('#managedUserId').inputValue(), ''); assert.equal(await f.page.locator('#managedEmail').inputValue(), '');
      assert.equal(await f.page.locator('#managedCommunities input:checked').count(), 0); assert.equal(await f.page.locator('#managedProperties input:checked').count(), 0);
      assert.equal(new URL(f.page.url()).searchParams.has('edit'), false);
    }
    await f.page.locator('#managedUsersClear').click(); await f.ready(); assert.equal(await f.page.locator('#managedUserEditor').isHidden(), true);
    await f.page.locator('#openNewManagedUserBtn').click(); assert.equal(await f.page.locator('#managedUserEditor').isVisible(), true);
    assert.equal(await f.page.locator('#managedName').inputValue(), ''); assert.equal(await f.page.locator('#managedUserId').inputValue(), '');
    assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
test('changing the account query confirms a real draft discard and cancelling keeps both the original account and applied query', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    const before = await snapshot(f.database); await f.goto(f.previous.id); await f.page.locator('#managedName').fill('Unsaved original account');
    f.page.once('dialog', dialog => dialog.dismiss()); await f.filter('cuenta.buscada');
    assert.equal(await f.page.locator('#managedUserId').inputValue(), f.previous.id); assert.equal(await f.page.locator('#managedName').inputValue(), 'Unsaved original account');
    assert.equal(await f.page.locator('#managedUsersSearch').inputValue(), '');
    f.page.once('dialog', dialog => dialog.accept()); await f.filter('cuenta.buscada');
    assert.equal(await f.page.locator('#managedUserId').inputValue(), f.target.id); assert.equal(await f.page.locator('#managedName').inputValue(), 'cuenta.buscada');
    assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
test('pending or failed searches clear the old editor and a retry cannot restore another account from its former URL', { skip: !chrome }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let fail = true; try {
    const before = await snapshot(f.database); await f.goto(f.previous.id);
    await f.page.route('**/api/users/directory?*', async route => { await held; if (fail) await route.fulfill({ status: 503, json: { success: false, error: 'Isolated search failure' } }); else await route.continue(); });
    await f.page.locator('#managedUsersSearch').fill('cuenta.buscada'); await f.page.locator('#managedUsersFilter').click();
    assert.equal(await f.page.locator('#managedUserEditor').isHidden(), true); assert.equal(await f.page.locator('#managedUserId').inputValue(), '');
    assert.equal(await f.page.locator('#managedEmail').inputValue(), ''); assert.equal(new URL(f.page.url()).searchParams.has('edit'), false);
    release(); await f.page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'error');
    assert.equal(await f.page.locator('#managedUserEditor').isHidden(), true);
    fail = false; await f.page.locator('#managedUsersFilter').click(); await f.ready(); assert.equal(await f.page.locator('#managedUserId').inputValue(), f.target.id);
    assert.deepEqual(await snapshot(f.database), before);
  } finally { release(); await f.close(); }
});
test('saving after a specific search targets only that matching UUID and never reassigns the previous account', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    await f.goto(f.previous.id); await f.filter('cuenta.buscada');
    const original = await f.database.query('SELECT to_jsonb(p) AS row FROM profiles p WHERE id=$1', [f.previous.id]);
    const grants = await f.database.query('SELECT * FROM profile_communities WHERE profile_id=$1', [f.previous.id]);
    const links = await f.database.query('SELECT * FROM profile_properties WHERE profile_id=$1', [f.previous.id]);
    const writes: { url: string; payload: unknown }[] = [];
    f.page.on('request', request => { if (request.method() === 'PUT') writes.push({ url: new URL(request.url()).pathname, payload: request.postDataJSON() }); });
    await f.page.locator('#managedName').fill('Updated searched account'); await f.page.locator('#saveManagedUserBtn').click();
    await f.page.waitForFunction(() => document.getElementById('userActionNotice')?.dataset.state === 'success');
    assert.deepEqual(writes, [{ url: '/api/users/' + f.target.id, payload: { full_name: 'Updated searched account' } }]);
    assert.deepEqual(await f.database.query('SELECT to_jsonb(p) AS row FROM profiles p WHERE id=$1', [f.previous.id]), original);
    assert.deepEqual(await f.database.query('SELECT * FROM profile_communities WHERE profile_id=$1', [f.previous.id]), grants);
    assert.deepEqual(await f.database.query('SELECT * FROM profile_properties WHERE profile_id=$1', [f.previous.id]), links);
  } finally { await f.close(); }
});

test('two accounts in the same working community keep distinct unit selections and a new query clears previous assignment filters', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    assert.equal((await f.request('/api/users/' + f.target.id, 'PUT', { community_ids: [f.a, f.b], property_ids: [f.unitsA[1].id] })).status, 200);
    const before = await snapshot(f.database); await f.goto(f.previous.id);
    await f.page.locator('#managedUnitSearch').fill('1'); await f.page.locator('#managedUnitsFilter').click(); await f.ready();
    await f.filter('cuenta.buscada');
    assert.equal(await f.page.locator('#managedUserId').inputValue(), f.target.id);
    assert.equal(await f.page.locator('#managedUnitSearch').inputValue(), '');
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.unitsA[0].id}"]`).isChecked(), false);
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.unitsA[1].id}"]`).isChecked(), true);
    await f.filter('cuenta.anterior');
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.unitsA[0].id}"]`).isChecked(), true);
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.unitsA[1].id}"]`).isChecked(), false);
    assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
