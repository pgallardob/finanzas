import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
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
  const configured = await app.request('/api/community', 'PUT', { name: 'Isolated report community', type: 'houses', unit_count: 2 }); assert.equal(configured.status, 200);
  const community = configured.body.data.community.id;
  async function request(url: string, method = 'GET', data?: unknown, scope = community) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  }
  async function create(url: string, data: unknown) { const result = await request(url, 'POST', data); assert.equal(result.status, 201, JSON.stringify(result.body)); return result.body.data; }
  const property = (await request('/api/properties')).body.data[0];
  await create('/api/owners', { rut: 'reports-owner', full_name: '=SUM(1;2) <img src=x onerror="window.__reportXss=1">' });
  await database.query('UPDATE properties SET owner_rut=$1 WHERE id=$2', ['reports-owner', property.id]);
  const charge = await create('/api/charges', { property_id: property.id, period: '2000-01', amount: 2000, interest: 100, late_fee: 50, due_date: '2000-01-31' });
  await create('/api/charges', { property_id: property.id, period: '2099-01', amount: 5000, due_date: '2099-01-31' });
  const payment = await create('/api/payments', { property_id: property.id, amount: 1000, payment_date: '2026-01-10', details: [{ charge_id: charge.id, amount: 1000 }] });
  assert.equal((await request('/api/payments/' + payment.id + '/approve', 'POST')).status, 200);
  await create('/api/payments', { property_id: property.id, amount: 300, payment_date: '2026-01-11' });
  const rejected = await create('/api/payments', { property_id: property.id, amount: 100, payment_date: '2026-01-12' });
  assert.equal((await request('/api/payments/' + rejected.id + '/reject', 'POST', { reason: 'Isolated rejected payment' })).status, 200);
  await create('/api/providers', { rut: 'reports-provider', name: 'Isolated report supplier' });
  const category = (await request('/api/expense-categories')).body.data[0].id;
  for (const [amount, status] of [[400, 'pending'], [500, 'approved'], [600, 'paid']] as const) {
    const expense = await create('/api/expenses', { provider_rut: 'reports-provider', category_id: category, amount, expense_date: '2026-01-13', description: 'Isolated ' + status });
    if (status !== 'pending') assert.equal((await request('/api/expenses/' + expense.id + '/approve', 'POST')).status, 200);
    if (status === 'paid') assert.equal((await request('/api/expenses/' + expense.id + '/pay', 'POST')).status, 200);
  }
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async () => { await page.goto(app.base + '/pages/reports.html?community_id=' + community); await page.waitForLoadState('networkidle'); };
  const generate = async (type: string, from = '2026-01-01', to = '2026-01-31') => page.evaluate(async ({ type, from, to }) => {
    (document.getElementById('reportType') as HTMLSelectElement).value = type;
    (document.getElementById('dateFrom') as HTMLInputElement).value = from;
    (document.getElementById('dateTo') as HTMLInputElement).value = to;
    await (window as any).generateReport();
  }, { type, from, to });
  const snapshot = async () => Promise.all(['payments', 'expenses', 'charges', 'owners', 'properties'].map(async resource => (await request('/api/' + resource)).body.data));
  return { database, app, community, request, create, context, page, goto, generate, snapshot, close: async () => { await context.close(); await app.close(); await database.close(); } };
}

test('report type starts unselected and sorted without presenting an unqueried zero or enabling exports', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); assert.equal(await f.page.locator('#reportType option').first().innerText(), 'Seleccione una opción');
    const labels = await f.page.locator('#reportType option').allTextContents();
    assert.deepEqual(labels.slice(1), [...labels.slice(1)].sort(new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true }).compare));
    assert.equal(await f.page.locator('#reportTotal').innerText(), '—'); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
  } finally { await f.close(); }
});

test('a failed report request retains the previous verified title period and data while blocking export', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.generate('income'); const title = await f.page.locator('#reportTitle').innerText(); const period = await f.page.locator('#reportPeriod').innerText();
    assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.000');
    await f.page.route('**/api/expenses', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated report outage' }) }));
    await f.generate('balance', '2026-02-01', '2026-02-28');
    assert.equal(await f.page.locator('#reportTitle').innerText(), title); assert.equal(await f.page.locator('#reportPeriod').innerText(), period);
    assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true); assert.equal(await f.page.locator('#printReportBtn').isDisabled(), true);
    assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.000');
  } finally { await f.close(); }
});

test('a delayed report response never replaces a newer selected report or mixes headers with another dataset', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  try {
    await f.goto(); await f.generate('income');
    await f.page.route('**/api/payments', async route => { await held; await route.continue(); });
    const started = f.page.waitForRequest('**/api/payments');
    await f.page.evaluate(() => { (document.getElementById('reportType') as HTMLSelectElement).value = 'income'; (window as any).__slowReport = (window as any).generateReport(); }); await started;
    await f.generate('expenses'); release(); await f.page.evaluate(async () => { await (window as any).__slowReport; });
    assert.match(await f.page.locator('#reportHeaders').innerText(), /Proveedor/); assert.match(await f.page.locator('#reportTitle').innerText(), /Egresos/);
    assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.500'); assert.equal(await f.page.locator('#reportBody tr').count(), 3);
  } finally { release(); await f.close(); }
});

test('reports preserve existing approved paid and registered totals while morosidad excludes future balances using the server date', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    const before = await f.snapshot(); await f.goto();
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    for (const [type, expected] of [['income', '$1.000'], ['payments', '$1.000'], ['expenses', '$1.500'], ['balance', '$400']]) {
      await f.generate(type); assert.equal(await f.page.locator('#reportTotal').innerText(), expected);
    }
    await f.generate('charges', '1900-01-01', '2199-12-31'); assert.equal(await f.page.locator('#reportTotal').innerText(), '$7.150');
    await f.generate('debt', '1900-01-01', '2199-12-31'); assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.150');
    assert.doesNotMatch(await f.page.locator('#reportBody').innerText(), /2099/);
    assert.equal(writes, 0); assert.deepEqual(await f.snapshot(), before); assert.equal(await f.page.locator('#reportBody img').count(), 0);
  } finally { await f.close(); }
});

test('missing verified arrears as-of date produces unavailable debt data rather than a debt-free report', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.page.route('**/api/arrears?**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { arrears: [] } }) }));
    await f.generate('debt', '1900-01-01', '2199-12-31');
    assert.equal(await f.page.evaluate(() => document.getElementById('reportStatus')?.dataset.state), 'error');
    assert.equal(await f.page.locator('#reportTotal').innerText(), '—'); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
  } finally { await f.close(); }
});

test('real CSV export uses the verified report snapshot and protects spreadsheet text', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.generate('income'); assert.equal(await f.page.locator('#exportReportBtn').count(), 1);
    const pending = f.page.waitForEvent('download'); await f.page.locator('#exportReportBtn').click(); const download = await pending;
    const csv = await readFile((await download.path())!, 'utf8'); assert.equal(csv.codePointAt(0), 0xfeff); assert.match(csv, /"'=SUM/);
    assert.match(download.suggestedFilename(), /ingresos_2026-01-01_2026-01-31/);
    await f.generate('balance'); assert.equal(await f.page.locator('#reportHeaders th').count(), 2);
    await f.page.locator('#dateFrom').fill('2026-02-01'); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
  } finally { await f.close(); }
});

test('the actual Generate button and overlapping report calls share reads and never issue business writes', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let reads = 0; let writes = 0;
  try {
    await f.goto(); await f.generate('income');
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.route('**/api/payments', async route => { reads++; await held; await route.continue(); });
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click();
    assert.equal(await f.page.locator('#generateReportBtn').isDisabled(), true); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
    await f.page.evaluate(() => { void (window as any).generateReport(); void (window as any).generateReport(); });
    release(); await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.equal(reads, 1); assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.000'); assert.equal(writes, 0);
  } finally { release(); await f.close(); }
});

test('report snapshots and draft validation remain independent between two authorized community tabs', { skip: !chromePath }, async () => {
  const f = await fixture(); const page = await f.context.newPage();
  try {
    const registered = await f.request('/api/communities', 'POST', { name: 'Other isolated report community', type: 'houses', unit_count: 2 }); assert.equal(registered.status, 201);
    const other = registered.body.data.community.id; assert.equal((await f.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    const property = (await f.request('/api/properties', 'GET', undefined, other)).body.data[0];
    const payment = await f.request('/api/payments', 'POST', { property_id: property.id, amount: 2000, payment_date: '2026-01-15' }, other); assert.equal(payment.status, 201);
    assert.equal((await f.request('/api/payments/' + payment.body.data.id + '/approve', 'POST', undefined, other)).status, 200);
    await f.goto(); await f.generate('income');
    await page.goto(f.app.base + '/pages/reports.html?community_id=' + other); await page.waitForLoadState('networkidle');
    await page.evaluate(async () => {
      (document.getElementById('reportType') as HTMLSelectElement).value = 'income';
      (document.getElementById('dateFrom') as HTMLInputElement).value = '2026-01-01'; (document.getElementById('dateTo') as HTMLInputElement).value = '2026-01-31';
      await (window as any).generateReport();
    });
    assert.equal(await page.locator('#reportTotal').innerText(), '$2.000'); assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.000');
    assert.doesNotMatch(await page.locator('#reportBody').innerText(), /=SUM/);
    assert.equal(await page.evaluate(() => (window as any).AppAuth.communityId), other);
    assert.equal(await f.page.evaluate(() => (window as any).AppAuth.communityId), f.community);
    await f.generate('income', '2026-02-01', '2026-01-31');
    assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.000'); assert.equal(await f.page.locator('#reportStatus').getAttribute('data-state'), 'invalid');
    assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true); assert.equal(await page.locator('#exportReportBtn').isDisabled(), false);
  } finally { await page.close(); await f.close(); }
});

test('printing uses only the verified report snapshot, escapes text and handles blocked or repeated requests', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.generate('income');
    const threw = await f.page.evaluate(() => { window.open = () => null; try { (window as any).printReport(); return false; } catch { return true; } });
    assert.equal(threw, false);
    const printed = await f.page.evaluate<{ html: string; windows: number }>(`(() => { let html='',windows=0;window.open=()=>{windows++;return {document:{write:value=>{html+=value;},close(){}},print(){},close(){}}};printReport();printReport();printReport();return {html,windows};})()`);
    assert.equal(printed.windows, 1); assert.match(printed.html, /&lt;img/); assert.doesNotMatch(printed.html, /<img|onclick=/);
    assert.match(printed.html, /01-01-2026.*31-01-2026/);
    const opened = await f.page.evaluate<number>(`(() => {let windows=0;window.open=()=>{windows++;return null;};document.getElementById('reportType').value='expenses';printReport();exportReport();return windows;})()`);
    assert.equal(opened, 0, 'A draft mismatch cannot export the previous snapshot even without an input event');
  } finally { await f.close(); }
});

test('a denied report refresh clears the previously visible sensitive snapshot instead of retaining exportable data', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.generate('income'); assert.match(await f.page.locator('#reportBody').innerText(), /=SUM/);
    await f.page.route('**/api/payments', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated report access revoked' }) }));
    await f.generate('income'); assert.equal(await f.page.locator('#reportTotal').innerText(), '—');
    assert.doesNotMatch(await f.page.locator('#reportBody').innerText(), /=SUM/);
    assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true); assert.equal(await f.page.locator('#printReportBtn').isDisabled(), true);
  } finally { await f.close(); }
});

for (const order of ['type-first', 'dates-first']) {
  test(`choosing report criteria ${order} never queries or generates until explicit confirmation`, { skip: !chromePath }, async () => {
    const f = await fixture(); let reads = 0; let writes = 0;
    try {
      await f.goto();
      f.page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (['/api/payments', '/api/expenses', '/api/charges', '/api/arrears'].includes(path)) reads++;
        if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++;
      });
      for (const type of ['income', 'expenses', 'debt', 'charges', 'payments', 'balance']) {
        if (order === 'type-first') await f.page.locator('#reportType').selectOption(type);
        await f.page.locator('#dateFrom').fill('2026-01-01'); await f.page.locator('#dateTo').fill('2026-01-31');
        if (order === 'dates-first') await f.page.locator('#reportType').selectOption(type);
        await f.page.getByRole('heading', { name: 'Reportes', exact: true }).click(); await f.page.waitForLoadState('networkidle');
        assert.equal(reads, 0, `${type}: selecting or blurring criteria must not query report data`);
        assert.equal(await f.page.locator('#reportTotal').innerText(), '—'); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
      }
      await f.page.getByRole('button', { name: 'Generar', exact: true }).click();
      await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
      assert.equal(reads, 2, 'The final selected Balance requires only payments and expenses');
      assert.equal(await f.page.locator('#reportTotal').innerText(), '$400'); assert.equal(writes, 0);
    } finally { await f.close(); }
  });
}

test('changing criteria after a verified report only marks a draft and waits for a new Generate click', { skip: !chromePath }, async () => {
  const f = await fixture(); let reads = 0;
  try {
    await f.goto(); await f.generate('income'); const title = await f.page.locator('#reportTitle').innerText(); const period = await f.page.locator('#reportPeriod').innerText();
    f.page.on('request', request => { if (['/api/payments', '/api/expenses', '/api/charges', '/api/arrears'].includes(new URL(request.url()).pathname)) reads++; });
    await f.page.locator('#reportType').selectOption('expenses'); await f.page.locator('#dateFrom').fill('2026-01-02');
    await f.page.locator('#dateTo').fill('2026-01-31'); await f.page.getByRole('heading', { name: 'Reportes', exact: true }).click();
    await f.page.waitForLoadState('networkidle');
    assert.equal(reads, 0); assert.equal(await f.page.locator('#reportTitle').innerText(), title); assert.equal(await f.page.locator('#reportPeriod').innerText(), period);
    assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.000'); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
    assert.equal(await f.page.locator('#printReportBtn').isDisabled(), true);
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.equal(reads, 1); assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.500');
    assert.match(await f.page.locator('#reportPeriod').innerText(), /02-01-2026/);
  } finally { await f.close(); }
});

test('editing criteria during a pending report neither starts another query nor publishes the abandoned result', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let expenseReads = 0;
  try {
    await f.goto(); await f.generate('income'); const title = await f.page.locator('#reportTitle').innerText();
    await f.page.route('**/api/payments', async route => { await held; await route.continue(); });
    f.page.on('request', request => { if (new URL(request.url()).pathname === '/api/expenses') expenseReads++; });
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click();
    assert.equal(await f.page.locator('#reportType').isEnabled(), true); assert.equal(await f.page.locator('#dateFrom').isEnabled(), true);
    await f.page.locator('#reportType').selectOption('expenses'); await f.page.locator('#dateFrom').fill('2026-01-02');
    await f.page.locator('#dateTo').fill('2026-01-31'); await f.page.getByRole('heading', { name: 'Reportes', exact: true }).click();
    release(); await f.page.waitForLoadState('networkidle');
    assert.equal(expenseReads, 0); assert.equal(await f.page.locator('#reportStatus').getAttribute('data-state'), 'draft');
    assert.equal(await f.page.locator('#reportTitle').innerText(), title); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.equal(expenseReads, 1); assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.500');
  } finally { release(); await f.close(); }
});

test('all thirty report types and their filters remain drafts until the user explicitly submits', { skip: !chromePath }, async () => {
  const f = await fixture(); let reads = 0;
  try {
    await f.goto(); assert.equal(await f.page.locator('#reportType option').count(), 31);
    f.page.on('request', request => { if (/\/api\/(reports\/records\/|payments|expenses|charges|arrears)/.test(request.url())) reads++; });
    const types = await f.page.locator('#reportType option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).filter(Boolean));
    for (const type of types) {
      await f.page.locator('#reportType').selectOption(type);
      await f.page.locator('#reportSearch').fill('Isolated');
      const states = await f.page.locator('#reportStatusFilter option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value));
      if (states.length > 1) await f.page.locator('#reportStatusFilter').selectOption(states[1]);
      if (await f.page.locator('#dateFrom').isEnabled()) {
        await f.page.locator('#dateFrom').fill('2026-01-01'); await f.page.locator('#dateTo').fill('2026-01-31');
      }
      assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
    }
    await f.page.waitForLoadState('networkidle'); assert.equal(reads, 0); assert.equal(await f.page.locator('#reportTotal').innerText(), '—');
    await f.page.locator('#reportType').selectOption('units');
    assert.equal(await f.page.locator('#dateFrom').inputValue(), '2026-01-01', 'Type changes preserve the chosen date draft');
  } finally { await f.close(); }
});

test('unit reports combine native state occupancy commercial and search filters with optional dates and a count instead of currency', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    await f.database.query("UPDATE properties SET occupancy_status='rented',commercial_status='for_sale' WHERE owner_rut='reports-owner'");
    await f.goto();
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.locator('#reportType').selectOption('units'); await f.page.locator('#dateFrom').fill(''); await f.page.locator('#dateTo').fill('');
    assert.equal(await f.page.locator('#dateFrom').getAttribute('required'), null);
    await f.page.locator('#reportStatusFilter').selectOption('active'); await f.page.locator('#reportOccupancy').selectOption('rented'); await f.page.locator('#reportCommercial').selectOption('for_sale');
    await f.page.locator('#reportSearch').fill('SUM'); await f.page.locator('#reportSearch').press('Enter');
    await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#reportBody tr').count(), 1); assert.match(await f.page.locator('#reportBody').innerText(), /Arrendada.*En venta/s);
    assert.equal(await f.page.locator('#reportTotal').innerText(), '1'); assert.equal(await f.page.locator('#reportTotalLabel').innerText(), 'Registros');
    assert.match(await f.page.locator('#reportPeriod').innerText(), /Sin límite de fechas/);
    assert.match(await f.page.locator('#reportAppliedFilters').innerText(), /Activo.*SUM.*Arrendada.*En venta/s);
    assert.equal(await f.page.locator('#reportBody img').count(), 0); assert.equal(writes, 0);
    const pending = f.page.waitForEvent('download'); await f.page.locator('#exportReportBtn').click(); const download = await pending;
    const csv = await readFile((await download.path())!, 'utf8'); assert.match(csv, /Registros";"1/); assert.match(csv, /Ocupación.*Arrendada/); assert.match(csv, /"'=SUM/);
    const printed = await f.page.evaluate<string>(`(() => {let html='';window.open=()=>({document:{write:value=>{html+=value;},close(){}},print(){}});printReport();return html;})()`);
    assert.match(printed, /Registros: 1/); assert.match(printed, /Ocupación: Arrendada/); assert.doesNotMatch(printed, /<img|\$1</);
  } finally { await f.close(); }
});

test('staff and license report cells distinguish money counts dates and private clinical content', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO employees(rut,full_name,salary,status) VALUES('report-staff','Isolated report employee',0,'licencia')");
    await f.database.query("INSERT INTO employee_licenses(employee_rut,license_type,start_date,end_date,notes) VALUES('report-staff','Isolated reference','2020-01-01','2020-01-03','Never expose clinical sentinel')");
    await f.goto(); await f.generate('employees', '', '');
    assert.match(await f.page.locator('#reportBody').innerText(), /\$0/); assert.equal(await f.page.locator('#reportTotal').innerText(), '1');
    await f.page.locator('#reportType').selectOption('licenses'); await f.page.getByRole('button', { name: 'Generar', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    const days = await f.page.locator('#reportHeaders th').allTextContents(); const index = days.indexOf('Días registrados'); assert.ok(index >= 0);
    assert.equal(await f.page.locator('#reportBody tr').first().locator('td').nth(index).innerText(), '3');
    assert.match(await f.page.locator('#reportBody').innerText(), /01-01-2020/); assert.doesNotMatch(await f.page.locator('#reportBody').innerText(), /clinical sentinel|\$3/);
    await f.page.locator('#reportType').selectOption('dashboard');
    assert.equal(await f.page.locator('#dateFrom').isDisabled(), true); assert.equal(await f.page.locator('#reportStatusFilter').isDisabled(), true);
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click(); await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.match(await f.page.locator('#reportPeriod').innerText(), /Estado actual/);
  } finally { await f.close(); }
});

test('financial state and text filters preserve the original approved income and paid balance rules', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.generate('expenses'); assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.500');
    await f.page.locator('#reportStatusFilter').selectOption('paid'); await f.page.locator('#reportSearch').fill('Isolated report supplier');
    assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.500'); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click(); await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#reportTotal').innerText(), '$600'); assert.equal(await f.page.locator('#reportBody tr').count(), 1);
    await f.page.locator('#reportType').selectOption('payments_all'); await f.page.locator('#reportStatusFilter').selectOption('pending'); await f.page.locator('#reportSearch').fill('');
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click(); await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#reportBody tr').count(), 1); assert.match(await f.page.locator('#reportBody').innerText(), /Pendiente/);
    await f.generate('income'); assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.000');
  } finally { await f.close(); }
});

test('record query failures and oversized responses explain the failure without enabling partial exports', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await f.generate('units', '', ''); const title = await f.page.locator('#reportTitle').innerText();
    await f.page.route('**/api/reports/records/employees*', route => route.fulfill({ status: 413, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'El reporte supera 10.000 filas. Acote fechas, estado o búsqueda.' }) }));
    await f.generate('employees', '', ''); assert.equal(await f.page.locator('#reportTitle').innerText(), title);
    assert.match(await f.page.locator('#reportStatus').innerText(), /10.000.*Acote/); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
    await f.page.route('**/api/reports/records/units*', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Access revoked' }) }));
    await f.generate('units', '', ''); assert.equal(await f.page.locator('#reportTotal').innerText(), '—');
  } finally { await f.close(); }
});

test('catalog outage is explicit and retry restores available types without reading report records', { skip: !chromePath }, async () => {
  const f = await fixture(); let fail = true; let reads = 0;
  try {
    await f.page.route('**/api/reports/catalog', route => fail ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated catalog outage' }) }) : route.continue());
    f.page.on('request', request => { if (/\/api\/reports\/records\//.test(request.url())) reads++; });
    await f.goto(); assert.equal(await f.page.locator('#reportType option').count(), 1);
    assert.equal(await f.page.locator('#retryReportCatalogBtn').isVisible(), true); assert.match(await f.page.locator('#reportStatus').innerText(), /catálogo/);
    fail = false; await f.page.locator('#retryReportCatalogBtn').click(); await f.page.waitForLoadState('networkidle');
    assert.equal(await f.page.locator('#reportType option').count(), 31); assert.equal(reads, 0); assert.equal(await f.page.locator('#reportTotal').innerText(), '—');
  } finally { await f.close(); }
});

test('editing record-report filters abandons coalesced pending reads and leaves the verified snapshot unchanged until confirmation', { skip: !chromePath }, async () => {
  const f = await fixture(); let reads = 0; let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  try {
    await f.goto(); await f.generate('units', '', ''); const before = await f.page.locator('#reportBody').innerText();
    await f.page.route('**/api/reports/records/units*', async route => { reads++; await held; await route.continue(); });
    const started = f.page.waitForRequest('**/api/reports/records/units');
    await f.page.evaluate(() => { (window as any).__recordRead = Promise.all([(window as any).generateReport(), (window as any).generateReport()]); }); await started;
    await f.page.locator('#reportStatusFilter').selectOption('inactive'); await f.page.locator('#reportSearch').fill('not a registered name');
    release(); await f.page.evaluate(async () => { await (window as any).__recordRead; });
    assert.equal(reads, 1); assert.equal(await f.page.locator('#reportStatus').getAttribute('data-state'), 'draft');
    assert.equal(await f.page.locator('#reportBody').innerText(), before); assert.equal(await f.page.locator('#exportReportBtn').isDisabled(), true);
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click(); await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.equal(reads, 2); assert.equal(await f.page.locator('#reportTotal').innerText(), '0'); assert.match(await f.page.locator('#reportBody').innerText(), /No hay registros/);
  } finally { release(); await f.close(); }
});

test('configuration indicators and audit render and export readable Spanish values with abbreviated references', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    await f.goto(); f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.generate('configuration', '', '');
    assert.match(await f.page.locator('#reportBody').innerText(), /No aplica a comunidades de casas/);
    assert.doesNotMatch(await f.page.locator('#reportBody').innerText(), /\[\]|houses/);
    await f.generate('dashboard', '', '');
    assert.match(await f.page.locator('#reportBody').innerText(), /Pesos chilenos/); assert.doesNotMatch(await f.page.locator('#reportBody').innerText(), /\bCLP\b/);
    await f.page.locator('#reportType').selectOption('audit'); await f.page.locator('#reportSearch').fill('egreso');
    await f.page.getByRole('button', { name: 'Generar', exact: true }).click(); await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    const uuid = /[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i;
    const body = await f.page.locator('#reportBody').innerText(); assert.match(body, /Alta|Actualización/); assert.match(body, /Egresos/); assert.match(body, /Egreso · referencia [a-f0-9]{4}…[a-f0-9]{4}/i);
    assert.doesNotMatch(body, /\bINSERT\b|\bUPDATE\b|\bexpenses\b/); assert.doesNotMatch(body, uuid);
    const pending = f.page.waitForEvent('download'); await f.page.locator('#exportReportBtn').click(); const download = await pending;
    assert.match(download.suggestedFilename(), /reporte_auditoria_de_operaciones_/);
    const csv = await readFile((await download.path())!, 'utf8'); assert.match(csv, /Egresos/); assert.doesNotMatch(csv, uuid); assert.doesNotMatch(csv, /\bINSERT\b|\bexpenses\b/);
    const printed = await f.page.evaluate<string>(`(() => {let html='';window.open=()=>({document:{write:value=>{html+=value;},close(){}},print(){}});printReport();return html;})()`);
    assert.match(printed, /Egresos/); assert.doesNotMatch(printed, uuid); assert.doesNotMatch(printed, /\bINSERT\b|\bexpenses\b/);
    assert.equal(writes, 0); assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
  } finally { await f.close(); }
});

test('UUIDs embedded in financial report text and filter summaries are masked in screen CSV and print without altering source records', { skip: !chromePath }, async () => {
  const f = await fixture(); const id = '7bf79dd4-53b8-8ee7-9234-094b2edb89d6';
  try {
    const name = 'Referencia ' + id; await f.database.query('UPDATE owners SET full_name=$1 WHERE rut=$2', [name, 'reports-owner']);
    await f.goto(); await f.generate('income');
    await f.page.locator('#reportSearch').fill(id); await f.page.getByRole('button', { name: 'Generar', exact: true }).click();
    await f.page.waitForFunction(() => document.getElementById('reportStatus')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#reportTotal').innerText(), '$1.000');
    assert.match(await f.page.locator('#reportBody').innerText(), /Referencia 7bf7…89d6/);
    assert.match(await f.page.locator('#reportAppliedFilters').innerText(), /7bf7…89d6/);
    assert.doesNotMatch(await f.page.locator('#reportTable').innerText(), new RegExp(id));
    const pending = f.page.waitForEvent('download'); await f.page.locator('#exportReportBtn').click(); const download = await pending;
    assert.match(download.suggestedFilename(), /reporte_ingresos_/); const csv = await readFile((await download.path())!, 'utf8'); assert.doesNotMatch(csv, new RegExp(id)); assert.match(csv, /7bf7…89d6/);
    const printed = await f.page.evaluate<string>(`(() => {let html='';window.open=()=>({document:{write:value=>{html+=value;},close(){}},print(){}});printReport();return html;})()`);
    assert.doesNotMatch(printed, new RegExp(id)); assert.match(printed, /7bf7…89d6/);
    assert.equal((await f.database.query('SELECT full_name FROM owners WHERE rut=$1', ['reports-owner']))[0].full_name, name);
  } finally { await f.close(); }
});
