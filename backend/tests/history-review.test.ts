import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });

async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const setup = await app.request('/api/community', 'PUT', { name: 'Isolated history community', type: 'houses', unit_count: 2 });
  assert.equal(setup.status, 200); const community = setup.body.data.community.id;
  async function request(url: string, method = 'GET', data?: unknown, scope = community) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope },
      body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  }
  async function create(url: string, data: unknown) { const result = await request(url, 'POST', data); assert.equal(result.status, 201, JSON.stringify(result.body)); return result.body.data; }
  const properties = (await request('/api/properties')).body.data;
  await create('/api/owners', { rut: 'history-owner', full_name: 'History owner <img src=x onerror="window.__historyXss=1">' });
  await database.query('UPDATE properties SET owner_rut=$1 WHERE id=$2', ['history-owner', properties[0].id]);
  const charge = await create('/api/charges', { property_id: properties[0].id, period: '2026-01', amount: 2000, interest: 100, late_fee: 50, due_date: '2026-01-31' });
  const payment = await create('/api/payments', { property_id: properties[0].id, amount: 1000, payment_date: '2026-01-01', details: [{ charge_id: charge.id, amount: 1000 }] });
  assert.equal((await request('/api/payments/' + payment.id + '/approve', 'POST')).status, 200);
  await create('/api/payments', { property_id: properties[0].id, amount: 300, payment_date: '2026-01-01' });
  await create('/api/providers', { rut: 'history-provider', name: 'History supplier' });
  const category = (await request('/api/expense-categories')).body.data[0].id;
  const expense = await create('/api/expenses', { provider_rut: 'history-provider', category_id: category, amount: 600, expense_date: '2026-01-01', description: 'History paid expense' });
  assert.equal((await request('/api/expenses/' + expense.id + '/approve', 'POST')).status, 200);
  assert.equal((await request('/api/expenses/' + expense.id + '/pay', 'POST')).status, 200);
  await create('/api/expenses', { provider_rut: 'history-provider', category_id: category, amount: 400, expense_date: '2026-01-01', description: 'History pending expense' });
  await create('/api/employees', { rut: 'history-staff', full_name: 'History employee <img src=x onerror="window.__historyXss=1">', position: 'Isolated role', salary: 0 });
  const payslip = await create('/api/payslips', { employee_rut: 'history-staff', period: '2026-01', base_salary: 1000, bonuses: 100, deductions: 100 });
  const ids: Record<string, string> = { payment: payment.id, expense: expense.id, owner: 'history-owner', property: properties[0].id, employee: 'history-staff', payslip: payslip.id, charge: charge.id };
  const resources = ['payments', 'expenses', 'owners', 'properties', 'employees', 'payslips', 'charges'];
  const snapshot = async () => Object.fromEntries(await Promise.all(resources.map(async name => [name, (await request('/api/' + name)).body.data])));
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async () => { await page.goto(app.base + '/pages/history.html?community_id=' + community); await page.waitForLoadState('networkidle'); };
  return { database, app, community, request, create, page, context, goto, snapshot, ids, close: async () => { await context.close(); await app.close(); await database.close(); } };
}

test('general history has no business writers or edit forms and every record routes management to its scoped owning module', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    const before = await f.snapshot();
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.goto();
    assert.equal(await f.page.locator('#editModal,#modalEditBtn,#modalDeleteBtn,input[type=file]').count(), 0);
    for (const name of ['saveEdit', 'deleteItem', 'openEditModal', 'editCurrentItem', 'deleteCurrentItem']) assert.equal(await f.page.evaluate(name => typeof (window as any)[name], name), 'undefined');
    const modules: Record<string, string> = { payment: 'payments', expense: 'egresos', owner: 'owners', property: 'properties', employee: 'employees', payslip: 'payslips', charge: 'charges' };
    for (const [kind, id] of Object.entries(f.ids)) {
      await f.page.evaluate(async ({ kind, id }) => { await (window as any).viewDetail(kind, id); }, { kind, id });
      const href = await f.page.locator('#historyManageLink').getAttribute('href'); const url = new URL(href!, f.app.base);
      assert.equal(url.pathname, '/pages/' + modules[kind] + '.html'); assert.equal(url.searchParams.get('community_id'), f.community);
      assert.equal(url.searchParams.has('edit'), false); assert.equal(await f.page.locator('#detailContent img').count(), 0);
      await f.page.keyboard.press('Escape');
    }
    assert.equal(await f.page.evaluate(() => (window as any).__historyXss), undefined); assert.equal(writes, 0);
    assert.deepEqual(await f.snapshot(), before);
  } finally { await f.close(); }
});

test('a failed history source is unknown rather than zero or empty and refresh preserves the draft filters without writes', { skip: !chromePath }, async () => {
  const f = await fixture(); let fail = true; let writes = 0;
  try {
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.route('**/api/payslips', async route => { if (fail) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated history source outage' }) }); else await route.continue(); });
    await f.goto(); assert.equal(await f.page.locator('#totalIncome').innerText(), '—');
    await f.page.evaluate(() => (window as any).clearFilters()); assert.match(await f.page.locator('#historyTableBody').innerText(), /Información no disponible/);
    assert.equal(await f.page.locator('#printHistoryBtn').isDisabled(), true);
    await f.page.locator('#filterSearch').fill('History owner'); fail = false;
    await f.page.locator('#refreshHistoryBtn').click(); await f.page.waitForFunction(() => document.getElementById('historyDataNotice')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#filterSearch').inputValue(), 'History owner'); assert.equal(writes, 0);
    assert.equal(await f.page.locator('#filterType option').first().innerText(), 'Seleccione una opción');
    const options = await f.page.locator('#filterType option').allTextContents();
    assert.deepEqual(options.slice(1), [...options.slice(1)].sort(new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' }).compare));
  } finally { await f.close(); }
});

test('history refresh preserves the selected tab and valid page, coalesces reads and retains the last snapshot on failure', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); const reads = new Map<string, number>(); let fail = false;
  try {
    for (let month = 2; month <= 6; month++) await f.create('/api/payslips', { employee_rut: 'history-staff', period: '2026-' + String(month).padStart(2, '0'), base_salary: 1000 });
    await f.goto(); await f.page.evaluate(() => { (window as any).switchTab('payslips'); (window as any).changePage(2); });
    await f.page.evaluate(async () => { await (window as any).loadHistoryData(); });
    assert.match(await f.page.locator('#paginationInfo').innerText(), /6-6 de 6/);
    await f.page.route('**/api/*', async route => {
      const resource = new URL(route.request().url()).pathname;
      if (['/api/payments', '/api/expenses', '/api/owners', '/api/properties', '/api/employees', '/api/payslips', '/api/charges'].includes(resource)) {
        reads.set(resource, (reads.get(resource) || 0) + 1); await held;
        if (fail && resource === '/api/payslips') { await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated refresh outage' }) }); return; }
      }
      await route.continue();
    });
    await f.page.evaluate(() => { (window as any).__historyLoads = Promise.all([(window as any).loadHistoryData(), (window as any).loadHistoryData(), (window as any).loadHistoryData()]); });
    release(); await f.page.evaluate(async () => { await (window as any).__historyLoads; });
    assert.equal(reads.size, 7); for (const count of reads.values()) assert.equal(count, 1);
    const visible = await f.page.locator('#historyTableBody').innerText(); fail = true;
    await f.page.evaluate(async () => { await (window as any).loadHistoryData(); });
    assert.equal(await f.page.locator('#historyTableBody').innerText(), visible); assert.equal(await f.page.locator('#printHistoryBtn').isDisabled(), true);
  } finally { release(); await f.close(); }
});

test('history displays date-only values without shifting a day and retains the original financial summary rules', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.page.evaluate(() => (window as any).switchTab('payments'));
    const dates = await f.page.locator('#historyTableBody tr td:first-child').allTextContents(); assert.ok(dates.every(value => value.trim() === '01-01-2026'));
    await f.page.evaluate(() => (window as any).switchTab('all'));
    assert.equal(await f.page.locator('#totalIncome').innerText(), '$1.000'); assert.equal(await f.page.locator('#totalExpenses').innerText(), '$600');
    assert.equal(await f.page.locator('#balance').innerText(), '$400'); assert.equal(await f.page.locator('#totalCharges').innerText(), '$2.150');
    await f.page.evaluate(() => (window as any).switchTab('charges')); assert.match(await f.page.locator('#historyTableBody').innerText(), /\$2\.150/);
  } finally { await f.close(); }
});

test('history printing uses every filtered result rather than the visible page and handles blocked popups safely', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); const blocked = await f.page.evaluate(() => { window.open = () => null; try { (window as any).printHistoryResults(); return false; } catch { return true; } });
    assert.equal(blocked, false);
    const html = await f.page.evaluate<string>(`(() => { let html='';window.open=()=>({document:{write:value=>{html+=value;},close(){}},print(){},focus(){},close(){}}); printHistoryResults();return html; })()`);
    assert.match(html, /10 resultados filtrados/); assert.doesNotMatch(html, /<img|onclick=|Acciones/);
    assert.equal(await f.page.locator('#historyTableBody tr').count(), 5);
  } finally { await f.close(); }
});

test('an invalid history date range cannot turn known results into a zero total or printable empty history', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); const before = await f.page.locator('#totalIncome').innerText();
    await f.page.locator('#filterStart').fill('2026-02-01'); await f.page.locator('#filterEnd').fill('2026-01-01');
    await f.page.evaluate(() => (window as any).applyFilters());
    assert.equal(await f.page.locator('#totalIncome').innerText(), before);
    assert.match(await f.page.locator('#historyFilterError').innerText(), /posterior/); assert.equal(await f.page.locator('#printHistoryBtn').isDisabled(), true);
  } finally { await f.close(); }
});

test('two history tabs retain independent communities, identical unit labels and scoped management links', { skip: !chromePath }, async () => {
  const f = await fixture(); const otherPage = await f.context.newPage();
  try {
    const registered = await f.request('/api/communities', 'POST', { name: 'Other isolated history community', type: 'houses', unit_count: 2 });
    assert.equal(registered.status, 201); const other = registered.body.data.community.id;
    assert.equal((await f.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    assert.equal((await f.request('/api/owners', 'POST', { rut: 'history-owner', full_name: 'Other isolated owner' }, other)).status, 201);
    await f.goto(); await otherPage.goto(f.app.base + '/pages/history.html?community_id=' + other); await otherPage.waitForLoadState('networkidle');
    for (const [page, community, expected, forbidden] of [
      [f.page, f.community, 'History owner', 'Other isolated owner'], [otherPage, other, 'Other isolated owner', 'History owner']
    ] as const) {
      await page.evaluate(() => (window as any).switchTab('owners'));
      assert.match(await page.locator('#historyTableBody').innerText(), new RegExp(expected));
      assert.doesNotMatch(await page.locator('#historyTableBody').innerText(), new RegExp(forbidden));
      const href = await page.locator('[data-history-module]').first().getAttribute('href');
      assert.equal(new URL(href!, f.app.base).searchParams.get('community_id'), community);
      assert.equal(await page.evaluate(() => (window as any).AppAuth.communityId), community);
    }
    await f.page.locator('#filterSearch').fill('local-only-filter'); await f.page.evaluate(() => (window as any).applyFilters());
    assert.equal(await otherPage.locator('#filterSearch').inputValue(), '');
    assert.deepEqual((await f.request('/api/properties')).body.data.map((row: any) => row.unit_number), (await f.request('/api/properties', 'GET', undefined, other)).body.data.map((row: any) => row.unit_number));
  } finally { await otherPage.close(); await f.close(); }
});

test('history document links are private and scoped while external, foreign and ambiguous references remain inert', { skip: !chromePath }, async () => {
  const f = await fixture(); let fileRequests = 0;
  try {
    const before = await f.snapshot(); await f.goto();
    f.page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/uploads/')) fileRequests++; });
    const path = '/uploads/receipts/00000000-0000-4000-8000-000000000001.pdf';
    const href = await f.page.evaluate(({ id, path }) => {
      const rows = (0, eval)('allPayments'); rows.find((row: any) => row.id === id).receipt_url = path;
      (window as any).viewDetail('payment', id); return document.querySelector<HTMLAnchorElement>('#detailContent a')?.href;
    }, { id: f.ids.payment, path });
    assert.equal(new URL(href!).searchParams.get('community_id'), f.community);
    for (const url of ['javascript:alert(1)', 'https://example.invalid/document.pdf', path + '?community_id=00000000-0000-4000-8000-000000000002', path + '?community_id=' + f.community + '&community_id=' + f.community]) {
      await f.page.evaluate(({ id, url }) => { const rows = (0, eval)('allPayments'); rows.find((row: any) => row.id === id).receipt_url = url; (window as any).viewDetail('payment', id); }, { id: f.ids.payment, url });
      assert.equal(await f.page.locator('#detailContent a').count(), 0);
    }
    assert.equal(fileRequests, 0); assert.deepEqual(await f.snapshot(), before);
  } finally { await f.close(); }
});

test('history hides a denied snapshot, keeps search values out of console logs and retains accessible read-only details', { skip: !chromePath }, async () => {
  const f = await fixture(); const logs: string[] = []; let writes = 0;
  try {
    await f.goto(); f.page.on('console', message => logs.push(message.text()));
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.locator('#filterSearch').fill('secret-review-identifier'); await f.page.evaluate(() => (window as any).applyFilters());
    assert.ok(logs.every(message => !message.includes('secret-review-identifier')));
    await f.page.evaluate(() => (window as any).clearFilters()); await f.page.locator('#historyTableBody button').first().focus();
    await f.page.evaluate(id => (window as any).viewDetail('employee', id), f.ids.employee);
    assert.equal(await f.page.locator('#detailModal').getAttribute('role'), 'dialog');
    await f.page.keyboard.press('Escape'); assert.equal(await f.page.locator('#detailModal').evaluate(node => node.classList.contains('hidden')), true);
    assert.equal(await f.page.locator('#historyTableBody button').first().evaluate(node => node === document.activeElement), true);
    await f.page.evaluate(id => (window as any).viewDetail('employee', id), f.ids.employee);
    await f.page.route('**/api/employees', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated revoked access' }) }));
    await f.page.evaluate(async () => { await (window as any).loadHistoryData(); });
    assert.equal(await f.page.locator('#totalIncome').innerText(), '—'); assert.match(await f.page.locator('#historyTableBody').innerText(), /Información no disponible/);
    assert.equal(await f.page.locator('#detailContent').innerText(), ''); assert.equal(await f.page.locator('#historyManageLink').getAttribute('href'), null);
    assert.equal(await f.page.locator('#printHistoryBtn').isDisabled(), true); assert.equal(writes, 0);
  } finally { await f.close(); }
});

test('the actual history Filter button applies type, text and dates without business writes', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    const before = await f.snapshot(); await f.goto();
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.locator('#filterType').selectOption('expense'); await f.page.locator('#filterSearch').fill('  HISTORY   PENDING  ');
    await f.page.locator('#filterStart').fill('2026-01-01'); await f.page.locator('#filterEnd').fill('2026-01-01');
    await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await f.page.locator('#historyTableBody tr').count(), 1); assert.match(await f.page.locator('#historyTableBody').innerText(), /History pending expense/);
    assert.doesNotMatch(await f.page.locator('#historyTableBody').innerText(), /History paid expense/);
    assert.equal(writes, 0); assert.deepEqual(await f.snapshot(), before);
  } finally { await f.close(); }
});

test('clicking history Filter after a failed source retries the reads and applies the entered criteria rather than silently returning', { skip: !chromePath }, async () => {
  const f = await fixture(); let fail = true; let reads = 0;
  try {
    await f.page.route('**/api/payslips', async route => { reads++; if (fail) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated filter recovery outage' }) }); else await route.continue(); });
    await f.goto(); fail = false;
    await f.page.locator('#filterType').selectOption('owner'); await f.page.locator('#filterSearch').fill('History owner');
    await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click(); await f.page.waitForLoadState('networkidle');
    assert.equal(reads, 2); assert.match(await f.page.locator('#historyTableBody').innerText(), /History owner/);
    assert.equal(await f.page.locator('#historyDataNotice').getAttribute('data-state'), 'ready');
    assert.match(await f.page.locator('#historyFilterNotice').innerText(), /1 resultado/);
  } finally { await f.close(); }
});

test('Enter in the history search field submits the same filter as clicking the button', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.page.locator('#filterType').selectOption('expense'); await f.page.locator('#filterSearch').fill('History pending expense');
    await f.page.locator('#filterSearch').press('Enter');
    assert.equal(await f.page.locator('#historyTableBody tr').count(), 1); assert.match(await f.page.locator('#historyTableBody').innerText(), /History pending expense/);
  } finally { await f.close(); }
});

test('history Filter reports an unavailable query explicitly instead of accepting an enabled no-op', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    await f.page.route('**/api/payslips', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated persistent filter outage' }) }));
    await f.goto(); f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.locator('#filterSearch').fill('History owner'); await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await f.page.waitForLoadState('networkidle');
    assert.match(await f.page.locator('#historyFilterError').innerText(), /No se.*aplicar/);
    assert.equal(await f.page.locator('#totalIncome').innerText(), '—'); assert.equal(await f.page.locator('#printHistoryBtn').isDisabled(), true);
    assert.equal(writes, 0);
  } finally { await f.close(); }
});

test('Filter clicked during the initial history read waits for the same requests and applies the latest criteria once ready', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let reads = 0;
  try {
    await f.page.route('**/api/payslips', async route => { reads++; await held; await route.continue(); });
    const pending = f.page.waitForRequest('**/api/payslips');
    await f.page.goto(f.app.base + '/pages/history.html?community_id=' + f.community); await pending;
    await f.page.locator('#filterType').selectOption('owner'); await f.page.locator('#filterSearch').fill('History owner');
    await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await f.page.locator('#filterHistoryBtn').isDisabled(), true);
    release(); await f.page.waitForFunction(() => document.getElementById('historyFilterNotice')?.textContent?.includes('1 resultado'));
    assert.equal(reads, 1); assert.equal(await f.page.locator('#historyTableBody tr').count(), 1);
    assert.equal(await f.page.locator('#filterHistoryBtn').isDisabled(), false);
  } finally { release(); await f.close(); }
});
