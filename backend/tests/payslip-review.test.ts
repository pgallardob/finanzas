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
  const setup = await app.request('/api/community', 'PUT', { name: 'Payslip review fixture', type: 'houses', unit_count: 1 });
  assert.equal(setup.status, 200); const community = setup.body.data.community.id;
  async function request(url: string, method = 'GET', data?: unknown) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': community },
      body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  }
  for (const employee of [
    { rut: 'payslip-zero-fixture', full_name: 'Zeta 10 fixture', salary: 0, status: 'activo' },
    { rut: 'payslip-active-fixture', full_name: 'Álfa 2 fixture', salary: 10000, status: 'activo' },
    { rut: 'payslip-history-fixture', full_name: 'Historical fixture', salary: 20000, status: 'inactivo' },
  ]) assert.equal((await request('/api/employees', 'POST', { ...employee, position: 'Isolated role' })).status, 201);
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async (query = '') => { await page.goto(app.base + '/pages/payslips.html?community_id=' + community + query); await page.waitForLoadState('networkidle'); };
  const add = async (data = {}) => {
    const result = await request('/api/payslips', 'POST', { employee_rut: 'payslip-active-fixture', period: '2026-01', base_salary: 10000, bonuses: 0, deductions: 0, ...data });
    assert.equal(result.status, 201); return result.body.data;
  };
  return { database, app, community, request, context, page, goto, add, close: async () => { await context.close(); await app.close(); await database.close(); } };
}

test('payslip choices start unselected and naturally sorted, preserve zero salary, and retain historical filter references', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.add({ employee_rut: 'payslip-history-fixture' }); await f.goto();
    for (const id of ['filterEmployee', 'payslipEmployee']) {
      assert.equal(await f.page.locator('#' + id + ' option').first().innerText(), 'Seleccione una opción');
      const labels = await f.page.locator('#' + id + ' option').evaluateAll(nodes => nodes.slice(1).map(node => node.textContent!));
      assert.deepEqual(labels, [...labels].sort(new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' }).compare));
    }
    await f.page.evaluate(() => (window as any).openPayslipModal());
    await f.page.locator('#payslipEmployee').selectOption('payslip-zero-fixture');
    assert.equal(await f.page.locator('#payslipBase').inputValue(), '0');
    assert.notEqual(await f.page.locator('#infoSalary').innerText(), '-');
    assert.equal(await f.page.locator('#payslipEmployee option[value="payslip-history-fixture"]').count(), 0, 'Historical staff are not new-payroll choices');
    await f.page.evaluate(() => (window as any).closeModal('payslipModal'));
    await f.page.locator('#filterEmployee').selectOption('payslip-history-fixture');
    await f.page.locator('#filterPeriod').fill(''); await f.page.evaluate(() => (window as any).applyFilters());
    assert.match(await f.page.locator('#payslipsTableBody').innerText(), /Historical fixture/);
    await f.page.evaluate(() => (window as any).loadPayslips());
    assert.equal(await f.page.locator('#filterEmployee').inputValue(), 'payslip-history-fixture');
  } finally { await f.close(); }
});

test('editing only bonuses does not overwrite a newer saved base salary or the payslip identity and period', { skip: !chromePath }, async () => {
  const f = await fixture(); let payload: any;
  try {
    const slip = await f.add(); await f.goto('&edit=' + slip.id);
    assert.equal((await f.request('/api/payslips/' + slip.id, 'PUT', { base_salary: 20000 })).status, 200);
    await f.page.route('**/api/payslips/' + slip.id, async route => { if (route.request().method() === 'PUT') payload = route.request().postDataJSON(); await route.continue(); });
    await f.page.locator('#payslipBonuses').fill('500');
    await f.page.locator('#payslipForm').evaluate((form: HTMLFormElement) => form.requestSubmit());
    await f.page.waitForFunction(() => document.getElementById('payslipModal')?.classList.contains('hidden'));
    const saved = (await f.request('/api/payslips/' + slip.id)).body.data;
    assert.equal(saved.base_salary, 20000); assert.equal(saved.bonuses, 500); assert.equal(saved.total, 20500);
    assert.equal(saved.id, slip.id); assert.equal(saved.employee_rut, slip.employee_rut); assert.equal(saved.period, slip.period);
    assert.deepEqual(payload, { bonuses: 500 });
  } finally { await f.close(); }
});

test('payslip submission synchronously locks three submits and closing until one save and its refresh finish', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let posts = 0;
  try {
    await f.goto(); await f.page.route('**/api/payslips', async route => { if (route.request().method() === 'POST') { posts++; await held; } await route.continue(); });
    await f.page.evaluate(() => (window as any).openPayslipModal());
    await f.page.locator('#payslipEmployee').selectOption('payslip-active-fixture'); await f.page.locator('#payslipPeriod').fill('2026-02');
    await f.page.locator('#payslipForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    assert.equal(await f.page.locator('#payslipBase').isDisabled(), true);
    assert.equal(await f.page.locator('#payslipForm button[type=submit]').isDisabled(), true);
    await f.page.evaluate(() => (window as any).closeModal('payslipModal'));
    assert.equal(await f.page.locator('#payslipModal').evaluate(node => node.classList.contains('hidden')), false);
    release(); await f.page.waitForFunction(() => document.getElementById('payslipModal')?.classList.contains('hidden'));
    await f.page.waitForLoadState('networkidle'); assert.equal(posts, 1);
    assert.equal((await f.request('/api/payslips')).body.data.length, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payslips' AND action='INSERT'"))[0].count, 1);
  } finally { release(); await f.close(); }
});

test('unavailable payroll data is unknown rather than zero, and refresh preserves the selected filters without writes', { skip: !chromePath }, async () => {
  const f = await fixture(); let fail = true; let writes = 0;
  try {
    await f.add();
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.route('**/api/payslips', async route => { if (fail && route.request().method() === 'GET') await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated payroll read failure' }) }); else await route.continue(); });
    await f.goto(); assert.equal(await f.page.locator('#totalPayslips').innerText(), '—');
    assert.equal(await f.page.locator('#newPayslipBtn').isDisabled(), true);
    await f.page.evaluate(() => (window as any).clearFilters());
    assert.match(await f.page.locator('#payslipsTableBody').innerText(), /Información no disponible/);
    await f.page.locator('#filterPeriod').fill('2026-01'); await f.page.locator('#filterEmployee').selectOption('payslip-active-fixture');
    fail = false; await f.page.locator('#refreshPayslipsBtn').click();
    await f.page.waitForFunction(() => document.getElementById('payslipDataNotice')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#filterPeriod').inputValue(), '2026-01'); assert.equal(await f.page.locator('#filterEmployee').inputValue(), 'payslip-active-fixture');
    assert.equal(await f.page.locator('#payslipsTableBody tr').count(), 1); assert.equal(writes, 0);
  } finally { await f.close(); }
});

test('a confirmed payslip save survives a failed list refresh and blocks another creation until recovery', { skip: !chromePath }, async () => {
  const f = await fixture(); let committed = false; let posts = 0;
  try {
    await f.goto(); await f.page.route('**/api/payslips', async route => {
      if (route.request().method() === 'POST') { posts++; const response = await route.fetch(); committed = true; await route.fulfill({ response }); }
      else if (committed) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated saved payroll refresh failure' }) });
      else await route.continue();
    });
    await f.page.evaluate(() => (window as any).openPayslipModal());
    await f.page.locator('#payslipEmployee').selectOption('payslip-active-fixture'); await f.page.locator('#payslipPeriod').fill('2026-03');
    await f.page.locator('#payslipForm').evaluate((form: HTMLFormElement) => form.requestSubmit());
    await f.page.waitForFunction(() => Boolean(document.getElementById('payslipOperationNotice')?.textContent));
    const message = await f.page.evaluate(() => document.getElementById('payslipOperationNotice')?.textContent || '');
    assert.match(message, /guardada.*sin registrarla otra vez/i);
    assert.equal(await f.page.locator('#newPayslipBtn').isDisabled(), true);
    await f.page.evaluate(() => (window as any).openPayslipModal()); assert.equal(await f.page.locator('#payslipModal').evaluate(node => node.classList.contains('hidden')), true);
    assert.equal(posts, 1); assert.equal((await f.request('/api/payslips')).body.data.length, 1);
    committed = false; await f.page.locator('#refreshPayslipsBtn').click();
    await f.page.waitForFunction(() => !(document.getElementById('newPayslipBtn') as HTMLButtonElement).disabled);
  } finally { await f.close(); }
});

test('initial payroll rows match the visible month filter and clearing it shows historical periods without writes', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    await f.add({ period: '2020-01' });
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.goto(); assert.notEqual(await f.page.locator('#filterPeriod').inputValue(), '2020-01');
    assert.doesNotMatch(await f.page.locator('#payslipsTableBody').innerText(), /Álfa 2 fixture/);
    await f.page.evaluate(() => (window as any).clearFilters());
    assert.match(await f.page.locator('#payslipsTableBody').innerText(), /Álfa 2 fixture/);
    assert.equal(writes, 0); assert.equal((await f.request('/api/payslips')).body.data.length, 1);
  } finally { await f.close(); }
});

test('monthly generation locks repeated submissions and a later deliberate repeat leaves the same rows and totals', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let posts = 0;
  try {
    await f.goto(); f.page.on('dialog', dialog => dialog.accept());
    await f.page.route('**/api/payslips/generate', async route => { if (route.request().method() === 'POST') { posts++; await held; } await route.continue(); });
    await f.page.evaluate(() => (window as any).openGenerateModal()); await f.page.locator('#genPeriod').fill('2026-04');
    await f.page.evaluate(() => { void (window as any).generatePayslips(); void (window as any).generatePayslips(); void (window as any).generatePayslips(); });
    assert.equal(await f.page.locator('#genPeriod').isDisabled(), true); assert.equal(await f.page.locator('#confirmGenerateBtn').isDisabled(), true);
    await f.page.evaluate(() => (window as any).closeModal('generateModal'));
    assert.equal(await f.page.locator('#generateModal').evaluate(node => node.classList.contains('hidden')), false);
    release(); await f.page.waitForFunction(() => document.getElementById('payslipOperationNotice')?.textContent?.startsWith('2 liquidaciones'));
    assert.equal(posts, 1); const before = (await f.request('/api/payslips')).body.data;
    assert.equal(before.length, 2); assert.equal(before.reduce((sum: number, row: any) => sum + row.total, 0), 10000);
    await f.page.evaluate(async () => { (window as any).openGenerateModal(); await (window as any).generatePayslips(); });
    assert.equal(posts, 2); assert.deepEqual((await f.request('/api/payslips')).body.data, before);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payslips' AND action='INSERT'"))[0].count, 2);
  } finally { release(); await f.close(); }
});

test('failed payslip creation retains the draft and visible error, unlocks controls and retries without changing the entered amounts', { skip: !chromePath }, async () => {
  const f = await fixture(); let fail = true; let posts = 0;
  try {
    await f.goto(); await f.page.route('**/api/payslips', async route => {
      if (route.request().method() === 'POST') {
        posts++; if (fail) { await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated payroll save failure' }) }); return; }
      }
      await route.continue();
    });
    await f.page.evaluate(() => (window as any).openPayslipModal());
    await f.page.locator('#payslipEmployee').selectOption('payslip-active-fixture'); await f.page.locator('#payslipPeriod').fill('2026-05');
    await f.page.locator('#payslipBonuses').fill('300'); await f.page.locator('#payslipDeductions').fill('100');
    await f.page.evaluate(async () => { await (window as any).handlePayslipSubmit({ preventDefault() {} }); });
    assert.match(await f.page.locator('#payslipFormError').innerText(), /Isolated payroll save failure/);
    assert.equal(await f.page.locator('#payslipBase').inputValue(), '10000'); assert.equal(await f.page.locator('#payslipBonuses').inputValue(), '300');
    assert.equal(await f.page.locator('#payslipBase').isDisabled(), false); assert.equal(posts, 1); assert.equal((await f.request('/api/payslips')).body.data.length, 0);
    fail = false; await f.page.evaluate(async () => { await (window as any).handlePayslipSubmit({ preventDefault() {} }); });
    const saved = (await f.request('/api/payslips')).body.data; assert.equal(saved.length, 1); assert.equal(saved[0].total, 10200); assert.equal(posts, 2);
  } finally { await f.close(); }
});
