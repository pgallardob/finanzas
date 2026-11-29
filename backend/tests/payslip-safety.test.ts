import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser; let uploads: string; const previousUploads = process.env.UPLOAD_DIR;
before(async () => {
  const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir();
  await mkdir(root, { recursive: true }); uploads = await mkdtemp(path.join(root, 'condominio-payslip-safety-')); process.env.UPLOAD_DIR = uploads;
  if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => {
  await browser?.close(); await rm(uploads, { recursive: true, force: true });
  if (previousUploads === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = previousUploads;
});

async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const setup = await app.request('/api/community', 'PUT', { name: 'Payroll safety fixture', type: 'houses', unit_count: 1 });
  assert.equal(setup.status, 200); const community = setup.body.data.community.id;
  async function request(url: string, method = 'GET', data?: unknown, key = randomUUID(), scope = community) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope, 'Idempotency-Key': key },
      body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json(), headers: response.headers };
  }
  const a = 'payslip-safety-a'; const b = 'payslip-safety-b';
  for (const [rut, full_name, salary] of [[a, 'Isolated staff A', 10000], [b, 'Isolated staff B', 8000]]) {
    assert.equal((await request('/api/employees', 'POST', { rut, full_name, salary, position: 'Isolated role' })).status, 201);
  }
  const data = { employee_rut: a, period: '2026-06', base_salary: 10000, bonuses: 100, deductions: 50 };
  return { database, app, community, request, a, b, data, close: async () => { await app.close(); await database.close(); } };
}
async function uiFixture() {
  const f = await fixture(); const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  await page.goto(f.app.base + '/pages/payslips.html?community_id=' + f.community);
  await page.waitForFunction(() => document.getElementById('payslipDataNotice')?.dataset.state === 'ready');
  return { ...f, page, context, close: async () => { await context.close(); await f.close(); } };
}
async function fill(f: Awaited<ReturnType<typeof uiFixture>>) {
  await f.page.evaluate(() => (window as any).openPayslipModal());
  await f.page.locator('#payslipEmployee').selectOption(f.a); await f.page.locator('#payslipPeriod').fill('2026-06');
  await f.page.locator('#payslipBonuses').fill('100'); await f.page.locator('#payslipDeductions').fill('50');
}
async function upload(f: Awaited<ReturnType<typeof fixture>>, key = randomUUID(), scope = f.community, content = '%PDF-1.7\nIsolated payroll fixture\n%%EOF', folder = 'payslips') {
  const body = new FormData(); body.append('folder', folder); body.append('file', new Blob([content], { type: 'application/pdf' }), 'payroll-fixture.pdf');
  const response = await f.app.fetch('/api/upload', { method: 'POST', headers: { 'X-Community-ID': scope, 'Idempotency-Key': key }, body });
  return { status: response.status, body: await response.json() };
}

test('payslip creation requires a key and replays one row while rejecting changed or archived attempts', async () => {
  const f = await fixture();
  try {
    const missing = await fetch(f.app.base + '/api/payslips', { method: 'POST', headers: { Cookie: f.app.cookie, 'X-CSRF-Token': f.app.csrfToken,
      'X-Community-ID': f.community, 'Content-Type': 'application/json' }, body: JSON.stringify(f.data) });
    assert.equal(missing.status, 400); assert.equal((await missing.json()).code, 'IDEMPOTENCY_KEY_REQUIRED');
    const key = randomUUID(); const results = await Promise.all(Array.from({ length: 3 }, () => f.request('/api/payslips', 'POST', { ...f.data, total: 1, id: randomUUID(), created_by: randomUUID() }, key)));
    for (const result of results) assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(new Set(results.map(result => result.body.data.id)).size, 1); const id = results[0].body.data.id;
    assert.equal(results[0].body.data.total, 10050); assert.equal(results[0].body.data.created_by, f.app.adminId);
    assert.equal((await f.request('/api/payslips', 'POST', { ...f.data, bonuses: 200 }, key)).body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await f.request('/api/payslips/' + id, 'DELETE')).status, 200);
    assert.equal((await f.request('/api/payslips', 'POST', f.data, key)).body.code, 'IDEMPOTENCY_ARCHIVED');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payslips'))[0].count, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payslips' AND action='INSERT'"))[0].count, 1);
  } finally { await f.close(); }
});

test('monthly operation replay retains its original rows including a zero-result batch after the staff catalog changes', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const emptyKey = randomUUID(); const target = { period: '2026-07' };
    const first = await f.request('/api/payslips/generate', 'POST', target, key); assert.equal(first.status, 200); assert.equal(first.body.data.count, 2);
    assert.equal((await f.request('/api/payslips/generate', 'POST', target, emptyKey)).body.data.count, 0);
    await f.request('/api/employees', 'POST', { rut: 'payslip-safety-later', full_name: 'Later isolated staff', salary: 7000 });
    const replay = await f.request('/api/payslips/generate', 'POST', target, key); assert.equal(replay.body.data.count, 2); assert.equal(replay.body.idempotencyReplayed, true);
    assert.deepEqual(replay.body.data.payslips.map((row: any) => row.id), first.body.data.payslips.map((row: any) => row.id));
    const empty = await f.request('/api/payslips/generate', 'POST', target, emptyKey); assert.equal(empty.body.data.count, 0); assert.equal(empty.body.idempotencyReplayed, true);
    assert.equal((await f.request('/api/payslips/generate', 'POST', { period: '2026-08' }, emptyKey)).body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await f.request('/api/payslips')).body.data.length, 2);
  } finally { await f.close(); }
});

test('keyed payroll PDF upload has one private file and identical attachment PUT has one update effect', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const files = await Promise.all(Array.from({ length: 3 }, () => upload(f, key)));
    for (const file of files) assert.equal(file.status, 201); assert.equal(new Set(files.map(file => file.body.fileId)).size, 1);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
    assert.equal((await upload(f, key, f.community, '%PDF-1.7\nDifferent fixture\n%%EOF')).status, 409);
    const created = await f.request('/api/payslips', 'POST', f.data); const id = created.body.data.id;
    for (let i = 0; i < 3; i++) assert.equal((await f.request('/api/payslips/' + id, 'PUT', { pdf_url: files[0].body.fileUrl })).status, 200);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payslips' AND action='UPDATE'"))[0].count, 1);
    assert.equal((await f.request('/api/payslips/' + id, 'PUT', { pdf_url: 'https://example.invalid/forged.pdf' })).status, 400);
    const response = await f.app.fetch(files[0].body.fileUrl, { headers: { 'X-Community-ID': f.community } }); assert.equal(response.status, 200); assert.match(response.headers.get('Cache-Control')!, /no-store/);
  } finally { await f.close(); }
});

test('payroll identity and period are immutable and repeated updates or logical deletion have one audit effect', async () => {
  const f = await fixture();
  try {
    const id = (await f.request('/api/payslips', 'POST', f.data)).body.data.id;
    assert.equal((await f.request('/api/payslips/' + id, 'PUT', { employee_rut: f.b })).status, 409);
    assert.equal((await f.request('/api/payslips/' + id, 'PUT', { period: '2026-08' })).status, 409);
    for (const result of await Promise.all(Array.from({ length: 3 }, () => f.request('/api/payslips/' + id, 'PUT', { bonuses: 300 })))) assert.equal(result.status, 200);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payslips' AND action='UPDATE'"))[0].count, 1);
    for (const result of await Promise.all(Array.from({ length: 3 }, () => f.request('/api/payslips/' + id, 'DELETE')))) assert.equal(result.status, 200);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payslips' AND action='UPDATE'"))[0].count, 2);
    assert.equal((await f.request('/api/payslips')).body.data.length, 0); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payslips'))[0].count, 1);
  } finally { await f.close(); }
});

test('a lost payroll creation response survives reload and confirms the same operation without another row', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const keys: string[] = [];
  try {
    await f.page.route('**/api/payslips', async route => {
      if (route.request().method() === 'POST') { keys.push(route.request().headers()['idempotency-key']); if (keys.length === 1) { await route.fetch(); await route.abort('failed'); return; } }
      await route.continue();
    });
    await fill(f); await f.page.evaluate(async () => { await (window as any).handlePayslipSubmit({ preventDefault() {} }); });
    assert.equal((await f.request('/api/payslips')).body.data.length, 1);
    await f.page.reload(); await f.page.waitForFunction(() => document.getElementById('payslipDataNotice')?.dataset.state === 'ready');
    await fill(f); await f.page.evaluate(async () => { await (window as any).handlePayslipSubmit({ preventDefault() {} }); });
    assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
    assert.match(await f.page.locator('#payslipOperationNotice').innerText(), /guardada|registrado/i);
    assert.equal((await f.request('/api/payslips')).body.data.length, 1);
  } finally { await f.close(); }
});

test('payroll detail is an escaped accessible read-only dialog rather than an alert', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let writes = 0; let alerts = 0;
  try {
    await f.request('/api/employees/' + f.a, 'PUT', { full_name: '<img src=x onerror="window.__payrollXss=1"> Isolated employee' });
    const id = (await f.request('/api/payslips', 'POST', f.data)).body.data.id;
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    f.page.on('dialog', async dialog => { alerts++; await dialog.dismiss(); });
    await f.page.evaluate(async id => { await (window as any).viewPayslip(id); }, id);
    assert.equal(alerts, 0); assert.equal(await f.page.locator('#payslipDetailModal[role=dialog]').count(), 1);
    assert.match(await f.page.locator('#payslipDetailBody').innerText(), /<img src=x/); assert.equal(await f.page.locator('#payslipDetailBody img').count(), 0);
    await f.page.keyboard.press('Escape'); assert.equal(await f.page.locator('#payslipDetailModal').evaluate(node => node.classList.contains('hidden')), true);
    assert.equal(writes, 0);
  } finally { await f.close(); }
});

test('payroll report printing handles a blocked popup without throwing and omits interactive action cells', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.request('/api/payslips', 'POST', f.data); await f.page.evaluate(async () => { await (window as any).loadPayslips(); (window as any).clearFilters(); });
    const blocked = await f.page.evaluate(() => { window.open = () => null; try { (window as any).printData(); return false; } catch { return true; } });
    assert.equal(blocked, false);
    const html = await f.page.evaluate<string>(`(() => {
      let html = ''; window.open = () => ({ document: { write: value => { html += value; }, close() {} }, focus() {}, print() {}, addEventListener() {}, close() {} });
      printData(); return html;
    })()`);
    assert.ok(html); assert.doesNotMatch(html, /onclick=|Subir PDF|Acciones/);
  } finally { await f.close(); }
});

test('monthly audit reservation and rows roll back together and same-key concurrent replays survive a fresh app', async () => {
  const f = await fixture(); let next: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await f.database.engine.exec(`CREATE FUNCTION fail_payroll_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.employee_rut='payslip-safety-b' THEN RAISE EXCEPTION 'Isolated late payroll failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fail_payroll_fixture BEFORE INSERT ON payslips FOR EACH ROW EXECUTE FUNCTION fail_payroll_fixture();`);
    const key = randomUUID(); const body = { period: '2026-09' };
    assert.equal((await f.request('/api/payslips/generate', 'POST', body, key)).status, 500);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payslips'))[0].count, 0);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payslips'"))[0].count, 0);
    await f.database.engine.exec('DROP TRIGGER fail_payroll_fixture ON payslips; DROP FUNCTION fail_payroll_fixture();');
    const results = await Promise.all(Array.from({ length: 3 }, () => f.request('/api/payslips/generate', 'POST', body, key)));
    for (const result of results) { assert.equal(result.status, 200); assert.equal(result.body.data.count, 2); }
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE action='GENERATE'"))[0].count, 1);
    next = await startTestApp(f.database);
    const response = await fetch(next.base + '/api/payslips/generate', { method: 'POST', headers: { Cookie: f.app.cookie, 'X-CSRF-Token': f.app.csrfToken,
      'X-Community-ID': f.community, 'Content-Type': 'application/json', 'Idempotency-Key': key.toUpperCase() }, body: JSON.stringify(body) });
    assert.equal(response.status, 200); assert.equal((await response.json()).idempotencyReplayed, true);
    const id = results[0].body.data.payslips[0].id; await f.request('/api/payslips/' + id, 'DELETE');
    assert.equal((await f.request('/api/payslips/generate', 'POST', body, key)).body.code, 'IDEMPOTENCY_ARCHIVED');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payslips'))[0].count, 2);
  } finally { await next?.close(); await f.close(); }
});

test('payroll keys, PDFs and printed documents stay scoped and stale attachment expectations never replace a newer PDF', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const first = await f.request('/api/payslips', 'POST', f.data, key); assert.equal(first.status, 201);
    const aFile = await upload(f); const another = await upload(f);
    const id = first.body.data.id;
    assert.equal((await f.request('/api/payslips/' + id, 'PUT', { pdf_url: aFile.body.fileUrl, expected_pdf_url: null })).status, 200);
    assert.equal((await f.request('/api/payslips/' + id, 'PUT', { pdf_url: aFile.body.fileUrl, expected_pdf_url: null })).status, 200);
    const stale = await f.request('/api/payslips/' + id, 'PUT', { pdf_url: another.body.fileUrl, expected_pdf_url: null });
    assert.equal(stale.status, 409); assert.equal(stale.body.code, 'PAYSLIP_DOCUMENT_CHANGED');
    assert.equal((await f.request('/api/payslips/' + id)).body.data.pdf_url, aFile.body.fileUrl);
    const registered = await f.request('/api/communities', 'POST', { name: 'Other isolated payroll community', type: 'houses', unit_count: 1 });
    const other = registered.body.data.community.id; assert.equal((await f.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    await f.request('/api/employees', 'POST', { rut: f.a, full_name: 'Other community employee', salary: 2000 }, randomUUID(), other);
    const second = await f.request('/api/payslips', 'POST', { ...f.data, base_salary: 2000 }, key, other); assert.equal(second.status, 201); assert.notEqual(second.body.data.id, id);
    for (const method of ['GET', 'PUT', 'DELETE']) assert.equal((await f.request('/api/payslips/' + id, method, method === 'PUT' ? { bonuses: 200 } : undefined, randomUUID(), other)).status, 404);
    assert.equal((await f.request('/api/payslips/' + second.body.data.id, 'PUT', { pdf_url: aFile.body.fileUrl }, randomUUID(), other)).status, 400);
    assert.equal((await f.app.fetch(aFile.body.fileUrl, { headers: { 'X-Community-ID': other } })).status, 404);
    assert.equal((await f.app.fetch('/api/employees/payrolls/' + id + '/print?community_id=' + other)).status, 404);
  } finally { await f.close(); }
});

test('lost PDF upload and attachment responses recover after reload with one file and one attachment audit', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const keys: string[] = []; let puts = 0;
  try {
    const id = (await f.request('/api/payslips', 'POST', f.data)).body.data.id;
    await f.page.route('**/api/upload', async route => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await f.page.route('**/api/payslips/' + id, async route => {
      if (route.request().method() === 'PUT' && ++puts === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) { await f.page.reload(); await f.page.waitForFunction(() => document.getElementById('payslipDataNotice')?.dataset.state === 'ready'); }
      await f.page.evaluate(async id => {
        await (window as any).uploadPayslipPdf(id, new File(['%PDF-1.7\nIsolated lost payroll response\n%%EOF'], 'same-payroll.pdf', { type: 'application/pdf' }));
      }, id);
    }
    assert.equal(keys.length, 3); assert.equal(new Set(keys).size, 1); assert.equal(puts, 2);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payslips' AND action='UPDATE'"))[0].count, 1);
    assert.ok((await f.request('/api/payslips/' + id)).body.data.pdf_url); assert.match(await f.page.locator('#payslipOperationNotice').innerText(), /PDF guardado/);
  } finally { await f.close(); }
});

test('a lost monthly generation response reuses its key after reload without adding later staff', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const keys: string[] = [];
  try {
    f.page.on('dialog', dialog => dialog.accept());
    await f.page.route('**/api/payslips/generate', async route => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await f.page.evaluate(() => (window as any).openGenerateModal()); await f.page.locator('#genPeriod').fill('2026-10');
    await f.page.evaluate(async () => { await (window as any).generatePayslips(); });
    await f.request('/api/employees', 'POST', { rut: 'payslip-ui-later', full_name: 'Later isolated staff member', salary: 6000 });
    await f.page.reload(); await f.page.waitForFunction(() => document.getElementById('payslipDataNotice')?.dataset.state === 'ready');
    await f.page.evaluate(() => (window as any).openGenerateModal()); await f.page.locator('#genPeriod').fill('2026-10');
    await f.page.evaluate(async () => { await (window as any).generatePayslips(); });
    assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]); assert.equal((await f.request('/api/payslips')).body.data.length, 2);
    assert.match(await f.page.locator('#payslipOperationNotice').innerText(), /ya estaba registrado/);
  } finally { await f.close(); }
});

test('a changed payroll draft after an uncertain save retains its operation until explicit review without changing the saved payroll', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const keys: string[] = [];
  try {
    f.page.on('dialog', dialog => dialog.accept());
    await f.page.route('**/api/payslips', async route => {
      if (route.request().method() === 'POST') { keys.push(route.request().headers()['idempotency-key']); if (keys.length === 1) { await route.fetch(); await route.abort('failed'); return; } }
      await route.continue();
    });
    await fill(f); await f.page.evaluate(async () => { await (window as any).handlePayslipSubmit({ preventDefault() {} }); });
    await f.page.locator('#payslipBonuses').fill('200');
    await f.page.evaluate(async () => { await (window as any).handlePayslipSubmit({ preventDefault() {} }); });
    assert.equal(keys[0], keys[1]); assert.equal(await f.page.locator('#reviewPayslipAttemptBtn').isVisible(), true);
    assert.equal((await f.request('/api/payslips')).body.data[0].bonuses, 100);
    await f.page.evaluate(async () => { await (window as any).reviewPayslipAttempt('create'); });
    assert.equal(await f.page.locator('#reviewPayslipAttemptBtn').isVisible(), false); assert.equal((await f.request('/api/payslips')).body.data.length, 1);
    await f.page.locator('#payslipPeriod').fill('2026-11');
    await f.page.evaluate(async () => { await (window as any).handlePayslipSubmit({ preventDefault() {} }); });
    assert.notEqual(keys[0], keys[2]); assert.equal((await f.request('/api/payslips')).body.data.length, 2);
  } finally { await f.close(); }
});

test('payroll creation and generation stop before POST if their operation cannot survive reload', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let posts = 0;
  try {
    f.page.on('dialog', dialog => dialog.accept());
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/payslips') && request.method() === 'POST') posts++; });
    await f.page.evaluate(`(() => { const original=Storage.prototype.setItem; Storage.prototype.setItem=function(key,value) { if(key.startsWith('condominio:payslip')) throw new Error('Isolated blocked storage'); return original.call(this,key,value); }; })()`);
    await fill(f); await f.page.evaluate(async () => { await (window as any).handlePayslipSubmit({ preventDefault() {} }); });
    assert.match(await f.page.locator('#payslipFormError').innerText(), /Habilite el almacenamiento/);
    await f.page.evaluate(() => { (window as any).closeModal('payslipModal'); (window as any).openGenerateModal(); });
    await f.page.locator('#genPeriod').fill('2026-12'); await f.page.evaluate(async () => { await (window as any).generatePayslips(); });
    assert.match(await f.page.locator('#generationError').innerText(), /Habilite el almacenamiento/);
    assert.equal(posts, 0); assert.equal((await f.request('/api/payslips')).body.data.length, 0);
  } finally { await f.close(); }
});

test('late payroll details cannot overwrite the currently selected record or reopen a closed dialog', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  try {
    const a = (await f.request('/api/payslips', 'POST', f.data)).body.data.id;
    const b = (await f.request('/api/payslips', 'POST', { ...f.data, employee_rut: f.b })).body.data.id;
    await f.page.route('**/api/payslips/' + a, async route => { await held; await route.continue(); });
    await f.page.evaluate(id => { void (window as any).viewPayslip(id); }, a);
    await f.page.evaluate(async id => { await (window as any).viewPayslip(id); }, b);
    assert.match(await f.page.locator('#payslipDetailBody').innerText(), /Isolated staff B/);
    await f.page.keyboard.press('Escape'); release(); await f.page.waitForLoadState('networkidle');
    assert.equal(await f.page.locator('#payslipDetailModal').evaluate(node => node.classList.contains('hidden')), true);
    assert.doesNotMatch(await f.page.locator('#payslipDetailBody').innerText(), /Isolated staff A/);
  } finally { release(); await f.close(); }
});

test('CSV and printed payroll reports include all filtered rows safely and unavailable data cannot be reported', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.request('/api/employees/' + f.a, 'PUT', { full_name: '=SUM(1;2) <img src=x onerror="window.__reportXss=1">' });
    for (let month = 1; month <= 6; month++) assert.equal((await f.request('/api/payslips', 'POST', { ...f.data, period: '2026-' + String(month).padStart(2, '0') })).status, 201);
    await f.page.evaluate(async () => { await (window as any).loadPayslips(); (window as any).clearFilters(); });
    const pending = f.page.waitForEvent('download'); await f.page.locator('#exportPayslipsBtn').click(); const download = await pending;
    const csv = await readFile((await download.path())!, 'utf8'); assert.equal(csv.split('\n').filter(Boolean).length, 7); assert.match(csv, /"'=SUM/);
    const html = await f.page.evaluate<string>(`(() => { let html='';window.open=()=>({document:{write:value=>{html+=value;},close(){}},print(){},focus(){},close(){}});printData();return html;})()`);
    assert.match(html, /6 resultados filtrados/); assert.doesNotMatch(html, /<img|onclick=|Acciones/);
    await f.page.route('**/api/payslips', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated report outage' }) }));
    await f.page.evaluate(async () => { await (window as any).loadPayslips(); });
    assert.equal(await f.page.locator('#exportPayslipsBtn').isDisabled(), true); assert.equal(await f.page.locator('#printPayslipsBtn').isDisabled(), true);
    assert.equal((await f.request('/api/payslips')).body.data.length, 6);
  } finally { await f.close(); }
});
