import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp, TEST_ADMIN } from './helpers.js';

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chrome) browser = await chromium.launch({ executablePath: chrome, headless: true }); });
after(async () => { await browser?.close(); });
async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Directorio de escala', type: 'building', building_name: 'Torre A', floor_counts: Array(50).fill(20) });
  assert.equal(configured.status, 200); const community = configured.body.data.community.id;
  await database.query(`INSERT INTO profiles(username,full_name,email,password_hash,role,active,must_change_password)
    SELECT 'scale.'||lpad(n::text,4,'0'),'Cuenta '||lpad(n::text,4,'0'),'scale.'||n||'@example.invalid',p.password_hash,'user',n%5<>0,false
    FROM generate_series(1,500) n CROSS JOIN profiles p WHERE p.id=$1`, [app.adminId]);
  const request = async (url: string, scope: string | null = community) => {
    const response = await app.fetch(url, { headers: scope ? { 'X-Community-ID': scope } : {} });
    return { status: response.status, body: await response.json() };
  };
  const context = browser ? await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-CL' }) : null;
  if (context) { const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]); await context.route('https://**/*', route => route.abort()); }
  const page = context ? await context.newPage() : null;
  const ready = async () => { await page!.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready'); };
  const goto = async () => { await page!.goto(app.base + '/pages/users.html?community_id=' + community); await ready(); };
  return { database, app, community, request, page: page!, goto, ready, close: async () => { await context?.close(); await app.close(); await database.close(); } };
}
async function snapshot(database: TestDatabase) {
  return database.query(`SELECT table_name,row FROM (
    SELECT 'profiles' AS table_name,to_jsonb(p) AS row FROM profiles p
    UNION ALL SELECT 'grants',to_jsonb(g) FROM profile_communities g
    UNION ALL SELECT 'units',to_jsonb(u) FROM properties u
    UNION ALL SELECT 'links',to_jsonb(l) FROM profile_properties l
    UNION ALL SELECT 'audit',to_jsonb(a) FROM audit_logs a) s ORDER BY table_name,row::text`);
}
test('bounded account directory filters 500 accounts on the server and keeps the legacy list compatible', async () => {
  const f = await fixture(); try {
    const before = await snapshot(f.database);
    const first = await f.request('/api/users/directory?page=1&page_size=20'); assert.equal(first.status, 200);
    assert.equal(first.body.data.total, 501); assert.equal(first.body.data.items.length, 20); assert.equal(first.body.data.active_total, 401);
    const second = await f.request('/api/users/directory?page=2&page_size=20');
    assert.equal(second.body.data.items.length, 20); assert.equal(first.body.data.items.some((row: any) => second.body.data.items.some((other: any) => row.id === other.id)), false);
    const one = await f.request('/api/users/directory?search=SCALE.0499&status=active'); assert.equal(one.body.data.total, 1); assert.equal(one.body.data.items[0].username, 'scale.0499');
    const detail = await f.request('/api/users/' + one.body.data.items[0].id); assert.equal(detail.status, 200); assert.equal(detail.body.data.username, 'scale.0499');
    assert.equal('password_hash' in detail.body.data, false); assert.equal((await f.request('/api/users/directory?search=%25_')).body.data.total, 0);
    assert.equal((await f.request('/api/users/directory?status=inactive')).body.data.total, 100);
    for (const query of ['page=0', 'page=1&page=2', 'page_size=51', 'page_size=1.5', 'status=anything', 'search[x]=y', 'unexpected=true'])
      assert.equal((await f.request('/api/users/directory?' + query)).status, 400, query);
    assert.equal((await f.request('/api/users')).body.data.length, 501); assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
test('unit lookup returns bounded scoped pages and filters a thousand departments by building and floor without writes', async () => {
  const f = await fixture(); try {
    const before = await snapshot(f.database);
    const first = await f.request('/api/users/assignment-options?page_size=12'); assert.equal(first.status, 200);
    assert.equal(first.body.data.total, 1000); assert.equal(first.body.data.items.length, 12);
    const floor = await f.request('/api/users/assignment-options?tower=Torre%20A&floor=37&search=Departamento%2020');
    assert.equal(floor.status, 200); assert.equal(floor.body.data.total, 1); assert.equal(floor.body.data.items[0].floor, 37);
    assert.equal(floor.body.data.items[0].other_account_count, 0);
    assert.equal((await f.request('/api/users/assignment-options', null)).status, 409);
    assert.equal((await f.request('/api/users/assignment-options?floor=37&floor=38')).status, 400);
    assert.equal((await f.request('/api/users/assignment-options?page_size=100000')).status, 400);
    assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
test('resident and community administrator cannot use paginated management reads or account mutations', async () => {
  const f = await fixture(); try {
    const target = (await f.database.query("SELECT id FROM profiles WHERE username='scale.0001'"))[0].id;
    for (const role of ['user', 'community_admin']) {
      await f.database.query('UPDATE profiles SET role=$1 WHERE id=$2', [role, target]);
      await f.database.query(`INSERT INTO profile_communities(profile_id,community_id,assigned_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [target, f.community, f.app.adminId]);
      const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'scale.0001', password: TEST_ADMIN.password }) });
      assert.equal(login.status, 200); const body = await login.json(); const cookie = login.headers.get('set-cookie')!.split(';')[0];
      for (const route of ['/api/users/directory', '/api/users/assignment-options', '/api/users/' + target])
        assert.equal((await fetch(f.app.base + route, { headers: { Cookie: cookie, 'X-Community-ID': f.community } })).status, 403, role + route);
      assert.equal((await fetch(f.app.base + '/api/users/' + target, { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': body.data.csrfToken, 'X-Community-ID': f.community }, body: JSON.stringify({ active: false }) })).status, 403);
    }
  } finally { await f.close(); }
});
test('Users applies Filtrar or Enter explicitly and renders compact bounded pages instead of downloading full directories', { skip: !chrome }, async () => {
  const f = await fixture(); const reads: string[] = []; try {
    f.page.on('request', request => { if (request.method() === 'GET') reads.push(new URL(request.url()).pathname + new URL(request.url()).search); });
    await f.goto(); assert.equal(await f.page.locator('#managedUsersBody tr[data-user-id]').count(), 20);
    assert.equal(await f.page.locator('#managedProperties [data-property-id]').count(), 12);
    assert.equal(reads.some(url => url === '/api/users' || url.startsWith('/api/properties')), false);
    assert.equal(await f.page.getByRole('link', { name: 'Ver usuarios', exact: true }).count(), 0);
    for (const row of await f.page.locator('#managedUsersBody tr[data-user-id]').all()) assert.equal(await row.getByRole('button').count(), 1);
    assert.equal(await f.page.locator('#managedUsersBody').getByRole('button', { name: /Asignar accesos|Desactivar cuenta|Restablecer/ }).count(), 0);
    const before = await snapshot(f.database); const count = reads.length;
    await f.page.locator('#managedUsersSearch').fill('scale.0499'); assert.equal(reads.length, count); assert.equal(await f.page.locator('#managedUsersBody tr[data-user-id]').count(), 20);
    await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click(); await f.ready();
    assert.equal(await f.page.locator('#managedUsersBody tr[data-user-id]').count(), 1); assert.match(await f.page.locator('#managedUsersBody').innerText(), /scale\.0499/);
    await f.page.locator('#managedUsersSearch').fill('scale.0500'); await f.page.locator('#managedUsersSearch').press('Enter'); await f.ready();
    assert.match(await f.page.locator('#managedUsersBody').innerText(), /scale\.0500/); assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
test('unit selections survive paging and location filters without saving or silently replacing off-screen assignments', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    await f.goto(); const before = await snapshot(f.database);
    await f.page.locator('#managedUsersBody tr').filter({ hasText: 'scale.0001' }).getByRole('button', { name: 'Editar', exact: true }).click();
    await f.page.locator(`#managedCommunities input[value="${f.community}"]`).check();
    const first = f.page.locator('#managedProperties input').first(); const firstId = await first.inputValue(); await first.check();
    await f.page.locator('#managedUnitsNext').click(); await f.ready();
    const second = f.page.locator('#managedProperties input').first(); const secondId = await second.inputValue(); assert.notEqual(secondId, firstId); await second.check();
    await f.page.locator('#managedUnitFloor').fill('37'); await f.page.locator('#managedUnitsFilter').click(); await f.ready();
    assert.ok((await f.page.locator('#managedProperties').innerText()).includes('Piso 37'));
    assert.match(await f.page.locator('#managedUnitSelectionSummary').innerText(), /2 unidad/);
    assert.deepEqual(await snapshot(f.database), before); let payload: any;
    await f.page.route('**/api/users/*', async route => { if (route.request().method() === 'PUT') payload = route.request().postDataJSON(); await route.continue(); });
    await f.page.locator('#saveManagedUserBtn').click(); await f.page.waitForFunction(() => document.getElementById('userActionNotice')?.dataset.state === 'success');
    assert.deepEqual(payload.property_ids.sort(), [firstId, secondId].sort());
  } finally { await f.close(); }
});

test('changing account filters never carries the previous draft or historical off-page unit into the new target', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    const [target] = await f.database.query("SELECT id FROM profiles WHERE username='scale.0001'");
    const [unit] = await f.database.query('SELECT id FROM properties WHERE floor=50 ORDER BY catalog_order DESC LIMIT 1');
    await f.database.query('INSERT INTO profile_communities(profile_id,community_id,assigned_by) VALUES($1,$2,$3)', [target.id, f.community, f.app.adminId]);
    await f.database.query('INSERT INTO profile_properties(profile_id,property_id,assigned_by) VALUES($1,$2,$3)', [target.id, unit.id, f.app.adminId]);
    await f.goto(); await f.page.locator(`tr[data-user-id="${target.id}"]`).getByRole('button', { name: 'Editar', exact: true }).click();
    await f.page.locator('#managedName').fill('Edited account outside filtered directory');
    f.page.once('dialog', dialog => dialog.accept());
    await f.page.locator('#managedUsersSearch').fill('scale.0499'); await f.page.locator('#managedUsersFilter').click(); await f.ready();
    const [selected] = await f.database.query("SELECT id FROM profiles WHERE username='scale.0499'");
    assert.equal(await f.page.locator('#managedUserId').inputValue(), selected.id);
    assert.equal(await f.page.locator(`#managedProperties input[value="${unit.id}"]`).count(), 0);
    assert.match(await f.page.locator('#managedUnitSelectionSummary').innerText(), /0 unidad/); let payload: any;
    await f.page.route('**/api/users/' + selected.id, async route => { if (route.request().method() === 'PUT') payload = route.request().postDataJSON(); await route.continue(); });
    await f.page.locator('#managedName').fill('Only the searched account changes');
    await f.page.locator('#saveManagedUserBtn').click(); await f.page.waitForFunction(() => document.getElementById('userActionNotice')?.dataset.state === 'success');
    assert.deepEqual(payload, { full_name: 'Only the searched account changes' });
    assert.equal((await f.database.query('SELECT full_name FROM profiles WHERE id=$1', [target.id]))[0].full_name, 'Cuenta 0001');
    assert.equal((await f.database.query('SELECT property_id FROM profile_properties WHERE profile_id=$1', [target.id]))[0].property_id, unit.id);
    await f.page.goto(f.app.base + '/pages/users.html?community_id=' + f.community + '&edit=' + target.id);
    await f.ready(); await f.page.waitForFunction(id => (document.getElementById('managedUserId') as HTMLInputElement)?.value === id, target.id);
    assert.equal(await f.page.locator('#managedUserId').inputValue(), target.id);
  } finally { await f.close(); }
});

test('a hundred community summaries are searchable and page-bounded without changing the working scope or dropping checked grants', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    // Only the selector's large catalog is simulated; no synthetic grant is saved.
    await f.page.route('**/api/community-access', async route => {
      const response = await route.fetch(); const body = await response.json();
      body.data.communities.push(...Array.from({ length: 99 }, (_, index) => ({ id: '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'), name: 'Comunidad ' + String(index + 1).padStart(3, '0'), type: 'houses', unit_count: 400 })));
      await route.fulfill({ response, json: body });
    });
    const before = await snapshot(f.database); await f.goto();
    assert.ok(await f.page.locator('#workingCommunity option').count() <= 23); assert.equal(await f.page.locator('#managedCommunities input').count(), 10);
    assert.equal(await f.page.locator('#managedCommunitiesPrev').isDisabled(), true);
    for (const width of [320, 390, 1280]) { await f.page.setViewportSize({ width, height: 900 }); assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); }
    const first = f.page.locator('#managedCommunities input').first(); const id = await first.inputValue(); await first.check();
    await f.page.locator('#managedCommunitiesNext').click(); assert.equal(await f.page.locator('#managedCommunities input').count(), 10);
    await f.page.locator('#managedCommunitySearch').fill('Comunidad 099'); await f.page.locator('#managedCommunitiesFilter').click();
    assert.equal(await f.page.locator('#managedCommunities input').count(), 1); await f.page.locator('#managedCommunities input').check();
    await f.page.locator('#managedCommunitySearch').fill('Comunidad 001'); await f.page.locator('#managedCommunitiesFilter').click();
    assert.equal(await f.page.locator(`#managedCommunities input[value="${id}"]`).isChecked(), true);
    await f.page.locator('#workingCommunitySearch').fill('Comunidad 099'); await f.page.getByRole('button', { name: 'Buscar comunidad', exact: true }).click();
    assert.ok(await f.page.locator('#workingCommunity option').count() <= 3); assert.equal(await f.page.locator('#workingCommunity').inputValue(), f.community);
    assert.equal(new URL(f.page.url()).searchParams.get('community_id'), f.community); assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});

test('bounded directory and assignment controls remain usable on mobile and desktop', { skip: !chrome }, async () => {
  const f = await fixture(); try {
    const before = await snapshot(f.database); await f.goto();
    const screenshotDir = process.env.USERS_VISUAL_DIR;
    if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });
    for (const width of [320, 390, 1280]) {
      await f.page.setViewportSize({ width, height: 900 }); await f.page.locator('#managedAccountsPanel').scrollIntoViewIfNeeded();
      assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      for (const id of ['managedUsersFilter', 'managedUsersClear']) { const box = await f.page.locator('#' + id).boundingBox(); assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= width); }
      if (screenshotDir) await f.page.screenshot({ path: path.join(screenshotDir, 'directory-' + width + '.png') });
    }
    await f.page.locator('#managedUsersBody tr').filter({ hasText: 'scale.0001' }).getByRole('button', { name: 'Editar', exact: true }).click();
    await f.page.locator(`#managedCommunities input[value="${f.community}"]`).check();
    for (const width of [320, 390, 1280]) {
      await f.page.setViewportSize({ width, height: 900 }); await f.page.locator('#managedPropertiesGroup').scrollIntoViewIfNeeded();
      assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (screenshotDir) await f.page.screenshot({ path: path.join(screenshotDir, 'units-' + width + '.png') });
    }
    assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
