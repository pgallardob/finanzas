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
  const configured = await app.request('/api/community', 'PUT', { name: 'Employee review fixture', type: 'houses', unit_count: 1 }); assert.equal(configured.status, 200);
  const community = configured.body.data.community.id;
  const request = async (url: string, method = 'GET', data?: unknown) => {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': community }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async () => { await page.goto(app.base + '/pages/employees.html?community_id=' + community); await page.waitForLoadState('networkidle'); };
  return { database, app, community, request, context, page, goto, close: async () => { await context.close(); await app.close(); await database.close(); } };
}

test('employee metadata edits retain a zero salary in the form and do not overwrite newer salary, status or contract references', { skip: !chromePath }, async () => {
  const f = await fixture(); let payload: any;
  try {
    const rut = 'employee-review-zero';
    assert.equal((await f.request('/api/employees', 'POST', { rut, full_name: 'Isolated zero salary employee', position: 'Isolated role', salary: 0, phone: 'Original contact', start_date: '2026-01-01' })).status, 201);
    const contract = await f.request('/api/employees/' + rut + '/contracts', 'POST', { contract_type: 'indefinido', start_date: '2026-01-01' }); assert.equal(contract.status, 201);
    await f.goto(); await f.page.evaluate(rut => (window as any).editEmployee(rut), rut);
    assert.equal(await f.page.locator('#employeeSalary').inputValue(), '0', 'Zero is a saved amount, not a missing field');
    assert.equal((await f.request('/api/employees/' + rut, 'PUT', { salary: 9000, status: 'inactivo' })).status, 200);
    await f.page.route('**/api/employees/' + rut, async route => { if (route.request().method() === 'PUT') payload = route.request().postDataJSON(); await route.continue(); });
    await f.page.locator('#employeePhone').fill('Updated contact only');
    await f.page.locator('#employeeForm').evaluate((form: HTMLFormElement) => form.requestSubmit());
    await f.page.waitForFunction(() => document.getElementById('employeeModal')?.classList.contains('hidden'));
    const saved = (await f.request('/api/employees/' + rut)).body.data;
    assert.equal(saved.rut, rut); assert.equal(saved.salary, 9000); assert.equal(saved.status, 'inactivo'); assert.equal(saved.phone, 'Updated contact only');
    assert.deepEqual(Object.keys(payload), ['phone']); assert.equal(saved.employee_contracts[0].id, contract.body.data.id);
  } finally { await f.close(); }
});

test('employee creation locks the form for three submissions and records one natural-key employee and audit', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let posts = 0;
  try {
    await f.goto();
    await f.page.route('**/api/employees', async route => { if (route.request().method() === 'POST') { posts++; await held; } await route.continue(); });
    await f.page.evaluate(() => (window as any).openEmployeeModal());
    for (const [id, value] of Object.entries({ employeeRut: 'employee-review-new', employeeFullName: 'Isolated new employee', employeePosition: 'Isolated role', employeeSalary: '8000', employeeStartDate: '2026-01-01' })) await f.page.locator('#' + id).fill(value);
    await f.page.locator('#employeeStatus').selectOption('activo');
    await f.page.locator('#employeeForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    assert.equal(await f.page.locator('#employeeSalary').isDisabled(), true);
    assert.equal(await f.page.locator('#employeeForm button[type="submit"]').isDisabled(), true);
    await f.page.evaluate(() => (window as any).closeModal('employeeModal')); assert.equal(await f.page.locator('#employeeModal').evaluate(node => node.classList.contains('hidden')), false);
    release(); await f.page.waitForFunction(() => document.getElementById('employeeModal')?.classList.contains('hidden'));
    await f.page.waitForLoadState('networkidle'); assert.equal(posts, 1);
    assert.equal((await f.request('/api/employees')).body.data.length, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='employees' AND action='INSERT'"))[0].count, 1);
  } finally { release(); await f.close(); }
});

test('a failed initial employee read shows unknown totals, preserves filters on recovery and performs no writes', { skip: !chromePath }, async () => {
  const f = await fixture(); let fail = true; let writes = 0;
  try {
    assert.equal((await f.request('/api/employees', 'POST', { rut: 'employee-review-read', full_name: 'Isolated read employee', position: 'Isolated role', salary: 0 })).status, 201);
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.route('**/api/employees', async route => { if (fail && route.request().method() === 'GET') await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated employee read failure' }) }); else await route.continue(); });
    await f.goto(); assert.equal(await f.page.locator('#totalEmployees').innerText(), '—'); assert.equal(await f.page.locator('#newEmployeeBtn').isDisabled(), true);
    await f.page.locator('#filterText').fill('No matching employee');
    fail = false; await f.page.locator('#refreshEmployeesBtn').click();
    await f.page.waitForFunction(() => document.getElementById('employeeDataNotice')?.textContent?.includes('actualizados'));
    assert.equal(await f.page.locator('#filterText').inputValue(), 'No matching employee'); assert.equal(await f.page.locator('#paginationInfo').innerText(), 'Sin registros');
    assert.equal(await f.page.locator('#totalEmployees').innerText(), '1'); assert.equal(writes, 0);
  } finally { await f.close(); }
});

test('a confirmed employee save stays confirmed after refresh failure and cannot be submitted again before recovery', { skip: !chromePath }, async () => {
  const f = await fixture(); let committed = false; let posts = 0;
  try {
    await f.goto(); await f.page.route('**/api/employees', async route => {
      if (route.request().method() === 'POST') { posts++; const response = await route.fetch(); committed = true; await route.fulfill({ response }); }
      else if (committed) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated saved-list refresh failure' }) });
      else await route.continue();
    });
    await f.page.locator('#newEmployeeBtn').click();
    for (const [id, value] of Object.entries({ employeeRut: 'employee-review-confirmed', employeeFullName: 'Isolated saved employee', employeePosition: 'Isolated role', employeeSalary: '0', employeeStartDate: '2026-01-01' })) await f.page.locator('#' + id).fill(value);
    await f.page.locator('#employeeStatus').selectOption('activo');
    await f.page.locator('#employeeForm').evaluate((form: HTMLFormElement) => form.requestSubmit());
    await f.page.waitForFunction(() => document.getElementById('employeeOperationNotice')?.textContent?.includes('sin registrarlo otra vez'));
    assert.equal(await f.page.locator('#newEmployeeBtn').isDisabled(), true); assert.equal(await f.page.locator('#employeeModal').evaluate(node => node.classList.contains('hidden')), true);
    await f.page.evaluate(() => (window as any).openEmployeeModal()); assert.equal(await f.page.locator('#employeeModal').evaluate(node => node.classList.contains('hidden')), true);
    assert.equal(posts, 1); assert.equal((await f.request('/api/employees')).body.data.length, 1);
    committed = false; await f.page.locator('#refreshEmployeesBtn').click(); await f.page.waitForFunction(() => !(document.getElementById('newEmployeeBtn') as HTMLButtonElement).disabled);
    assert.equal(await f.page.locator('#totalEmployees').innerText(), '1'); assert.equal((await f.request('/api/employees')).body.data[0].salary, 0);
  } finally { await f.close(); }
});
