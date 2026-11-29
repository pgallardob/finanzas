import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import vm from 'node:vm';
import { chromium, type Browser, type Page } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser; let database: TestDatabase; let app: Awaited<ReturnType<typeof startTestApp>>;
let community: string; let otherCommunity: string; let treasuryCookie: string; let residentCookie: string;
const modules = ['dashboard', 'payments', 'egresos', 'morosidad', 'reports', 'properties', 'owners', 'charges', 'expenses',
  'employees', 'payslips', 'history', 'users', 'community', 'certificates', 'certificate-archive', 'certificate-settings', 'portal'];
before(async () => {
  if (!chromePath) return;
  database = new TestDatabase(); await database.setup(); app = await startTestApp(database, { admin: true });
  const first = await app.request('/api/community', 'PUT', { name: 'Navigation A', type: 'houses', unit_count: 2 });
  assert.equal(first.status, 200); community = first.body.data.community.id;
  const second = await app.request('/api/communities', 'POST', { name: 'Navigation B', type: 'houses', unit_count: 1 });
  assert.equal(second.status, 201); otherCommunity = second.body.data.community.id;
  assert.equal((await app.request(`/api/communities/${otherCommunity}/prepare`, 'POST')).status, 200);
  await database.query("INSERT INTO charges(property_id,period,amount,due_date) VALUES($1,'2025-01-01',31000,'2025-01-31')", [first.body.data.units[0].id]);
  const account = async (username: string, role: string) => {
    const initial = 'Navigation-initial-fixture-2026'; const next = 'Navigation-changed-fixture-2026';
    const created = await app.request('/api/users', 'POST', { username, role, email: username + '@example.invalid',
      full_name: username, password: initial, community_ids: [community] }); assert.equal(created.status, 201);
    const login = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: initial }) });
    assert.equal(login.status, 200); const session = await login.json();
    const changed = await fetch(app.base + '/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json',
      Cookie: login.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': session.data.csrfToken }, body: JSON.stringify({ currentPassword: initial, newPassword: next }) });
    assert.equal(changed.status, 200); return changed.headers.get('set-cookie')!.split(';')[0];
  };
  treasuryCookie = await account('navigation.treasury', 'treasurer'); residentCookie = await account('navigation.resident', 'user');
  browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => { await browser?.close(); await app?.close(); await database?.close(); });
async function open(path: string, cookie = app.cookie) {
  const context = await browser.newContext(); const [name, value] = cookie.split('=');
  await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  await page.goto(app.base + path); await page.waitForLoadState('networkidle');
  return { page, context };
}
const dashboard = () => '/pages/dashboard.html?community_id=' + community + '&year=2024';
async function waitDashboard(page: Page) { await page.waitForFunction(() => document.getElementById('dashboardStatus')?.dataset.state === 'ready'); }
async function snapshot() {
  const rows = [];
  for (const table of ['profiles', 'auth_sessions', 'profile_communities', 'role_permissions', 'charges', 'payments', 'payment_details', 'expenses', 'properties', 'audit_logs']) {
    rows.push({ table, rows: await database.query(`SELECT to_jsonb(t) AS row FROM public.${table} t ORDER BY to_jsonb(t)::text`) });
  }
  return rows;
}

test('all module Back anchors explicitly opt into origin-aware navigation', async () => {
  const root = new URL('../../frontend/pages/', import.meta.url); let count = 0;
  for (const file of (await readdir(root)).filter(file => file.endsWith('.html'))) {
    const source = await readFile(new URL(file, root), 'utf8');
    for (const anchor of source.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)) {
      const text = anchor[0].replace(/<[^>]*>/g, '').trim();
      if (text !== 'Volver') continue;
      assert.ok(anchor[0].includes('data-module-back'), `${file}: Back must use the shared origin context`); count++;
    }
  }
  assert.equal(count, 19);
});

test('dashboard open and consultation links return to its community and selected year without writes', { skip: !chromePath }, async () => {
  const f = await open(dashboard()); let writes = 0;
  f.page.on('request', request => { if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
  try {
    await waitDashboard(f.page); const before = await snapshot();
    for (const selector of ['a:has(#monthlyIncome)', 'a:has(#monthlyExpenses)', 'a:has(#totalDebt)', 'a:has(#monthlyBalance)',
      'a:has(#totalProperties)', 'a:has(#pendingPaymentsCount)', '.dashboard-section-heading a']) {
      await f.page.locator(selector).click(); await f.page.waitForLoadState('networkidle');
      const url = new URL(f.page.url()); assert.equal(url.searchParams.get('community_id'), community);
      const origin = new URL(url.searchParams.get('return_to')!, app.base);
      assert.equal(origin.pathname, '/pages/dashboard.html'); assert.equal(origin.searchParams.get('year'), '2024');
      await f.page.locator('[data-module-back]').first().click(); await f.page.waitForURL(url => url.pathname === '/pages/dashboard.html'); await waitDashboard(f.page);
      assert.equal(await f.page.locator('#dashboardYear').inputValue(), '2024');
    }
    assert.equal(writes, 0); assert.deepEqual(await snapshot(), before);
  } finally { await f.context.close(); }
});

test('every destination module supports a trusted origin while direct opening keeps its normal fallback', { skip: !chromePath }, async () => {
  const f = await open(dashboard());
  try {
    for (const module of modules.filter(name => name !== 'dashboard')) {
      const from = dashboard(); const query = new URLSearchParams({ community_id: community, return_to: from });
      await f.page.goto(app.base + '/pages/' + module + '.html?' + query); await f.page.waitForLoadState('networkidle');
      const back = f.page.locator('[data-module-back]').first();
      assert.equal(new URL((await back.getAttribute('href'))!, app.base).pathname, '/pages/dashboard.html', module);
      await back.click(); await f.page.waitForURL(url => url.pathname === '/pages/dashboard.html');
    }
    await f.page.goto(app.base + '/pages/payments.html?community_id=' + community); await f.page.waitForLoadState('networkidle');
    await f.page.getByRole('link', { name: 'Volver', exact: true }).click(); await f.page.waitForURL(url => url.pathname === '/index.html');
  } finally { await f.context.close(); }
});

test('nested module links unwind one origin at a time instead of jumping home', { skip: !chromePath }, async () => {
  const f = await open(dashboard());
  try {
    await waitDashboard(f.page); await f.page.locator('a:has(#monthlyIncome)').click(); await f.page.waitForLoadState('networkidle');
    await f.page.evaluate(() => { const link = document.createElement('a'); link.id = 'nestedModuleFixture'; link.href = '/pages/egresos.html'; link.textContent = 'Nested module'; document.body.append(link); });
    await f.page.locator('#nestedModuleFixture').click(); await f.page.waitForLoadState('networkidle');
    await f.page.getByRole('link', { name: 'Volver', exact: true }).click(); await f.page.waitForURL(url => url.pathname === '/pages/payments.html');
    await f.page.getByRole('link', { name: 'Volver', exact: true }).click(); await f.page.waitForURL(url => url.pathname === '/pages/dashboard.html');
    assert.equal(new URL(f.page.url()).searchParams.get('community_id'), community);
  } finally { await f.context.close(); }
});

test('history links in a new no-opener no-referrer tab retain their own return origin', { skip: !chromePath }, async () => {
  const path = '/pages/history.html?community_id=' + community; const f = await open(path);
  try {
    const link = f.page.locator('[data-history-module]').first(); await link.waitFor();
    const next = f.context.waitForEvent('page'); await link.click(); const popup = await next; await popup.waitForLoadState('networkidle');
    assert.equal(await popup.evaluate(() => window.opener === null), true); assert.equal(await popup.evaluate(() => document.referrer), '');
    assert.equal(new URL(popup.url()).searchParams.get('return_to'), path);
    await popup.getByRole('link', { name: 'Volver', exact: true }).click(); await popup.waitForURL(url => url.pathname === '/pages/history.html');
    assert.equal(new URL(popup.url()).searchParams.get('community_id'), community); assert.equal(f.page.url(), app.base + path);
  } finally { await f.context.close(); }
});

test('external auth unknown and unauthorized return targets cannot replace safe role fallbacks', { skip: !chromePath }, async () => {
  const f = await open('/pages/payments.html?community_id=' + community, treasuryCookie);
  try {
    for (const origin of ['https://outside.example.invalid/pages/dashboard.html', 'javascript:alert(1)', '/login.html#token=fixture', '/api/users', '/pages/unknown.html', '/pages/users.html', '/pages/dashboard.html?community_id=' + otherCommunity]) {
      const query = new URLSearchParams({ community_id: community, return_to: origin });
      await f.page.goto(app.base + '/pages/payments.html?' + query); await f.page.waitForLoadState('networkidle');
      assert.equal(new URL((await f.page.locator('[data-module-back]').getAttribute('href'))!, app.base).pathname, '/index.html');
    }
    assert.equal((await f.page.request.get(app.base + '/pages/users.html')).status(), 403);
    assert.equal((await f.page.request.get(app.base + '/api/dashboard/kpis', { headers: { 'X-Community-ID': otherCommunity } })).status(), 403);
  } finally { await f.context.close(); }
});

test('resident portal only reveals Back when it has an authorized module origin', { skip: !chromePath }, async () => {
  const origin = '/pages/certificates.html?community_id=' + community;
  const f = await open('/pages/portal.html?' + new URLSearchParams({ community_id: community, return_to: origin }), residentCookie);
  try {
    await f.page.locator('#portalBackBtn').waitFor({ state: 'visible' }); await f.page.locator('#portalBackBtn').click();
    await f.page.waitForURL(url => url.pathname === '/pages/certificates.html');
    await f.page.goto(app.base + '/pages/portal.html?community_id=' + community); await f.page.waitForLoadState('networkidle');
    assert.equal(await f.page.locator('#portalBackBtn').isVisible(), false);
  } finally { await f.context.close(); }
});

test('charge alerts start collapsed keep count and consultation visible and retain disclosure state on refresh', { skip: !chromePath }, async () => {
  const f = await open(dashboard()); let writes = 0;
  f.page.on('request', request => { if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
  try {
    await waitDashboard(f.page); const before = await snapshot();
    const details = f.page.locator('#dashboardAlertsDisclosure');
    assert.equal(await details.getAttribute('open'), null); assert.equal(await f.page.locator('#alertsList').isVisible(), false);
    assert.match(await f.page.locator('#dashboardAlertsCount').innerText(), /1/); assert.equal(await f.page.getByRole('link', { name: 'Consultar morosidad', exact: true }).isVisible(), true);
    await details.locator('summary').press('Enter'); assert.equal(await f.page.locator('#alertsList').isVisible(), true);
    await f.page.locator('#refreshDashboard').click(); await waitDashboard(f.page);
    assert.equal(await f.page.locator('#alertsList').isVisible(), true);
    await details.locator('summary').press('Space'); assert.equal(await f.page.locator('#alertsList').isVisible(), false);
    assert.equal(writes, 0); assert.deepEqual(await snapshot(), before);
  } finally { await f.context.close(); }
});

test('return context strips credentials bounds nesting and survives same-module community changes without storage', async () => {
  const source = await readFile(new URL('../../frontend/js/shared.js', import.meta.url), 'utf8');
  const location = new URL('http://fixture.invalid/pages/dashboard.html?community_id=11111111-1111-4111-8111-111111111111&year=2024&token=PRIVATE_FIXTURE');
  const context = vm.createContext({ URL, URLSearchParams, window: { location }, location,
    document: { readyState: 'loading', addEventListener() {} } });
  vm.runInContext(source, context);
  const href = vm.runInContext("window.ModuleNavigation.href('/pages/payments.html')", context);
  assert.ok(!href.includes('PRIVATE_FIXTURE')); const url = new URL(href, location.origin);
  assert.equal(url.searchParams.get('community_id'), location.searchParams.get('community_id'));
  assert.equal(new URL(url.searchParams.get('return_to')!, location.origin).searchParams.get('year'), '2024');
  const nextLocation = new URL(href, location.origin); context.window.location = nextLocation;
  context.destination = new URL('/pages/payments.html?community_id=22222222-2222-4222-8222-222222222222', location.origin);
  vm.runInContext('window.ModuleNavigation.preserveReturn(destination)', context);
  assert.equal(context.destination.searchParams.get('return_to'), url.searchParams.get('return_to'));
  let nested = '/pages/dashboard.html';
  for (let count = 0; count < 20; count++) nested = '/pages/payments.html?' + new URLSearchParams({ return_to: nested });
  context.input = nested;
  assert.ok(String(vm.runInContext('window.ModuleNavigation.href(input)', context)).length <= 4096);
});

test('changing the destination community retains the original module and its separate community context', { skip: !chromePath }, async () => {
  const f = await open(dashboard()); let writes = 0;
  f.page.on('dialog', dialog => dialog.accept());
  f.page.on('request', request => { if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
  try {
    await waitDashboard(f.page); const before = await snapshot();
    await f.page.locator('a:has(#monthlyIncome)').click(); await f.page.waitForLoadState('networkidle');
    await f.page.locator('#workingCommunity').selectOption(otherCommunity);
    await f.page.waitForURL(url => url.searchParams.get('community_id') === otherCommunity); await f.page.waitForLoadState('networkidle');
    const origin = new URL(new URL(f.page.url()).searchParams.get('return_to')!, app.base);
    assert.equal(origin.searchParams.get('community_id'), community);
    await f.page.getByRole('link', { name: 'Volver', exact: true }).click(); await f.page.waitForURL(url => url.pathname === '/pages/dashboard.html'); await waitDashboard(f.page);
    assert.equal(new URL(f.page.url()).searchParams.get('community_id'), community);
    assert.equal(await f.page.locator('#dashboardYear').inputValue(), '2024'); assert.equal(writes, 0);
    assert.deepEqual(await snapshot(), before);
  } finally { await f.context.close(); }
});

test('origin-aware Back retains the existing community draft confirmation and never saves on navigation', { skip: !chromePath }, async () => {
  const query = new URLSearchParams({ community_id: community, return_to: dashboard() });
  const f = await open('/pages/community.html?' + query); let writes = 0;
  f.page.on('request', request => { if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
  try {
    const before = await snapshot(); await f.page.locator('#communityName').fill('Unsaved navigation fixture');
    f.page.once('dialog', dialog => dialog.dismiss()); await f.page.locator('[data-module-back]').first().click();
    assert.equal(new URL(f.page.url()).pathname, '/pages/community.html');
    assert.equal(await f.page.locator('#communityName').inputValue(), 'Unsaved navigation fixture');
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('[data-module-back]').first().click();
    await f.page.waitForURL(url => url.pathname === '/pages/dashboard.html'); assert.equal(writes, 0);
    assert.deepEqual(await snapshot(), before);
  } finally { await f.context.close(); }
});
