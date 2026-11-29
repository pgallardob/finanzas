import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, LegacyTestDatabase, startTestApp } from './helpers.js';
import { schema8 } from './helpers.js';
import { applyLaborSchema, laborMigrationPlan } from '../scr/config/laborSchema.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((v): v is string => !!v && existsSync(v));
let browser: Browser; let uploads: string; const oldUploads = process.env.UPLOAD_DIR;
before(async () => {
  const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir(); await mkdir(root, { recursive: true });
  uploads = await mkdtemp(path.join(root, 'employee-labor-')); process.env.UPLOAD_DIR = uploads;
  if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => { await browser?.close(); await rm(uploads, { recursive: true, force: true }); if (oldUploads === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = oldUploads; });

async function fixture(legacy = false) {
  const database = legacy ? new LegacyTestDatabase() : new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Isolated labor fixture', type: 'houses', unit_count: 1 }); assert.equal(configured.status, 200);
  const community = configured.body.data.community.id;
  async function request(url: string, method = 'GET', data?: unknown, key = randomUUID(), scope = community) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope, 'Idempotency-Key': key }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json(), headers: response.headers };
  }
  const a = '11.111.111-1'; const b = '22.222.222-2'; const c = '33.333.333-3';
  for (const [rut, name, position] of [[a, 'Isolated concierge', 'Conserje'], [b, 'Isolated gardener', 'Jardinero'], [c, 'Isolated part-time colleague', 'Apoyo']]) {
    assert.equal((await request('/api/employees', 'POST', { rut, full_name: name, position, salary: 0, start_date: '2026-01-01' })).status, 201);
  }
  return { database, app, community, request, a, b, c, close: async () => { await app.close(); await database.close(); } };
}
function draft() {
  return { contract_type: 'indefinido', terms: { employer_name: 'Isolated employer', employer_rut: '77.777.777-7', employer_address: 'Isolated employer address', representative_name: 'Isolated representative', representative_rut: '22.222.222-2',
    worker_nationality: 'Chilena', worker_birth_date: '1990-01-01', worker_address: 'Isolated worker address', city: 'Isolated city', document_date: '2026-11-16', employment_start_date: '2026-01-01', start_date: '2026-11-16',
    functions: 'Isolated concierge services', workplace: 'Isolated workplace', amount: 600000, payment_terms: 'Monthly payment by agreement', schedule_kind: 'ordinary', weekly_hours: 42, schedule_description: 'Agreed distribution, to be reviewed before signature', additional_terms: '<img src=x onerror="window.__laborXss=1">' } };
}
async function upload(f: Awaited<ReturnType<typeof fixture>>, key = randomUUID(), scope = f.community) {
  const body = new FormData(); body.append('folder', 'licenses'); body.append('file', new Blob(['%PDF-1.7\nIsolated prepared license\n%%EOF'], { type: 'application/pdf' }), 'prepared-license.pdf');
  const response = await f.app.fetch('/api/upload', { method: 'POST', headers: { 'X-Community-ID': scope, 'Idempotency-Key': key }, body }); return { status: response.status, body: await response.json() };
}
async function pageFor(f: Awaited<ReturnType<typeof fixture>>) {
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' }); const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage(); await page.goto(f.app.base + '/pages/employees.html?community_id=' + f.community);
  await page.waitForFunction(() => document.getElementById('employeeDataNotice')?.textContent?.includes('actualizados')); return { context, page };
}

test('vacation replacements allow a different role, remain repeatable and cannot overlap or replace themselves', async () => {
  const f = await fixture();
  try {
    const data = { replacement_rut: f.b, start_date: '2027-01-04', end_date: '2027-01-08', notes: 'Isolated cover' }; const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 3 }, () => f.request('/api/employees/' + f.a + '/vacations', 'POST', data, key)));
    for (const r of results) assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(new Set(results.map(r => r.body.data.id)).size, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='employee_vacations' AND action='INSERT'"))[0].count, 1);
    assert.equal((await f.request('/api/employees/' + f.a + '/vacations', 'POST', { ...data, replacement_rut: f.a })).status, 400);
    assert.equal((await f.request('/api/employees/' + f.c + '/vacations', 'POST', data)).status, 409, 'One colleague cannot cover two simultaneous absences');
    assert.equal((await f.request('/api/employees/' + f.b + '/vacations', 'POST', { ...data, replacement_rut: f.c })).status, 409);
    assert.equal((await f.request('/api/employees/' + f.b + '/vacations', 'POST', { replacement_rut: f.a, start_date: '2027-02-01', end_date: '2027-02-05' })).status, 201, 'Different roles can replace each other in different periods');
    const id = results[0].body.data.id; for (const r of await Promise.all([f.request('/api/employees/vacations/' + id, 'DELETE'), f.request('/api/employees/vacations/' + id, 'DELETE')])) assert.equal(r.status, 200);
    const archived = await f.request('/api/employees/' + f.a + '/vacations', 'POST', data, key); assert.equal(archived.status, 409); assert.equal(archived.body.code, 'IDEMPOTENCY_ARCHIVED');
    assert.equal((await f.request('/api/employees/' + f.a)).body.data.salary, 0); assert.equal((await f.request('/api/payslips')).body.data.length, 0);
  } finally { await f.close(); }
});

test('contract drafts use Chilean fields, retain immutable snapshots and never activate a contract or change salary', async () => {
  const f = await fixture();
  try {
    const body = draft(); const key = randomUUID();
    const created = await f.request('/api/employees/' + f.a + '/contract-drafts', 'POST', body, key); assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.data.status, 'draft'); assert.equal(created.body.data.created_by, f.app.adminId);
    const replay = await f.request('/api/employees/' + f.a + '/contract-drafts', 'POST', body, key); assert.equal(replay.body.data.id, created.body.data.id); assert.equal(replay.body.idempotencyReplayed, true);
    assert.equal((await f.request('/api/employees/' + f.a)).body.data.salary, 0); assert.equal((await f.request('/api/employees/' + f.a + '/contracts')).body.data.length, 0);
    const doc = await f.app.fetch('/api/employees/contract-drafts/' + created.body.data.id + '/document', { headers: { 'X-Community-ID': f.community } }); assert.equal(doc.status, 200);
    const html = await doc.text(); assert.match(html, /BORRADOR/); assert.match(html, /Indefinido/i); assert.match(html, /&lt;img/); assert.doesNotMatch(html, /<img src=x/); assert.match(doc.headers.get('Cache-Control')!, /no-store/);
    assert.equal((await f.request('/api/employees/' + f.a + '/contract-drafts', 'POST', { ...body, terms: { ...body.terms, amount: 700000 } }, key)).status, 409);
    assert.equal((await f.request('/api/employees/' + f.a + '/contract-drafts', 'POST', { ...body, terms: { ...body.terms, weekly_hours: 43 } })).status, 400);
    assert.equal((await f.request('/api/employees/' + f.a + '/contract-drafts', 'POST', { contract_type: 'honorarios', terms: body.terms })).status, 400);
    const independent = await f.request('/api/employees/' + f.a + '/contract-drafts', 'POST', { contract_type: 'honorarios', terms: { ...body.terms, independent_acknowledgement: true } }); assert.equal(independent.status, 201);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 0, 'Drafts are generated documents, not fabricated uploaded originals');
  } finally { await f.close(); }
});

test('prepared medical licenses reuse one upload and record and make later conflicting vacation plans unavailable', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const files = await Promise.all([upload(f, key), upload(f, key)]); for (const file of files) assert.equal(file.status, 201); assert.equal(files[0].body.fileId, files[1].body.fileId);
    const data = { license_type: 'Prepared license', start_date: '2027-03-01', end_date: '2027-03-05', file_url: files[0].body.fileUrl };
    const operation = randomUUID(); const records = await Promise.all([f.request('/api/employees/' + f.b + '/licenses', 'POST', data, operation), f.request('/api/employees/' + f.b + '/licenses', 'POST', data, operation)]);
    for (const row of records) assert.equal(row.status, 201, JSON.stringify(row.body)); assert.equal(records[0].body.data.id, records[1].body.data.id); assert.equal(records[0].body.data.days_count, 5);
    assert.equal((await f.request('/api/employees/' + f.a + '/vacations', 'POST', { replacement_rut: f.b, start_date: data.start_date, end_date: data.end_date })).status, 409);
    const candidates = await f.request('/api/employees/' + f.a + '/replacements?start_date=2027-03-01&end_date=2027-03-05'); assert.equal(candidates.status, 200); assert.equal(candidates.body.data.find((e: any) => e.rut === f.b).eligible, false);
    assert.equal((await f.request('/api/employees/' + f.c + '/licenses', 'POST', { license_type: 'Missing prepared file', start_date: data.start_date, end_date: data.end_date })).status, 400);
  } finally { await f.close(); }
});

test('labor data and generated documents never cross a selected community even for the same staff RUT', async () => {
  const f = await fixture();
  try {
    const created = await f.request('/api/employees/' + f.a + '/contract-drafts', 'POST', draft()); assert.equal(created.status, 201);
    const other = await f.request('/api/communities', 'POST', { name: 'Other isolated labor fixture', type: 'houses', unit_count: 1 }); assert.equal(other.status, 201); const id = other.body.data.community.id;
    assert.equal((await f.request('/api/communities/' + id + '/prepare', 'POST')).status, 200);
    assert.equal((await f.request('/api/employees', 'POST', { rut: f.a, full_name: 'Other scoped worker' }, randomUUID(), id)).status, 201);
    assert.equal((await f.app.fetch('/api/employees/contract-drafts/' + created.body.data.id + '/document', { headers: { 'X-Community-ID': id } })).status, 404);
    assert.equal((await f.request('/api/employees/' + f.a + '/vacations', 'POST', { replacement_rut: f.b, start_date: '2027-04-01', end_date: '2027-04-05' }, randomUUID(), id)).status, 404);
    assert.equal((await f.request('/api/employees/' + f.a + '/contract-drafts', 'GET', undefined, randomUUID(), id)).body.data.length, 0);
  } finally { await f.close(); }
});

test('employee payroll history is read-only and only licenses expose a prepared-file upload', { skip: !chromePath }, async () => {
  const f = await fixture(); const ui = await pageFor(f); let writes = 0;
  try {
    ui.page.on('request', req => { if (req.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) writes++; });
    await ui.page.evaluate(async rut => { await (window as any).viewHistory(rut); }, f.a);
    assert.equal(await ui.page.locator('#contractsModal button[onclick="openPayrollModal()"],#payrollModal').count(), 0);
    const link = await ui.page.locator('#manageEmployeePayslips').getAttribute('href'); assert.ok(link); assert.equal(new URL(link, f.app.base).searchParams.get('community_id'), f.community);
    assert.equal(await ui.page.locator('#newContractForm input[type=file]').count(), 0); assert.equal(await ui.page.locator('#newLicenseForm input[type=file]').count(), 1);
    assert.equal(await ui.page.getByRole('button', { name: 'Vacaciones', exact: true }).count(), 1); assert.equal(writes, 0);
  } finally { await ui.context.close(); await f.close(); }
});

test('older schemas keep prior employee history but fail closed for unprepared labor persistence', async () => {
  const f = await fixture(true);
  try {
    const capability = await f.request('/api/employees/labor-capabilities'); assert.equal(capability.status, 200); assert.equal(capability.body.data.ready, false);
    const response = await f.request('/api/employees/' + f.a + '/vacations', 'POST', { replacement_rut: f.b, start_date: '2027-05-01', end_date: '2027-05-05' }); assert.equal(response.status, 503); assert.equal(response.body.code, 'LABOR_UPGRADE_REQUIRED');
    assert.equal((await f.request('/api/employees/' + f.a + '/contracts')).status, 200);
  } finally { await f.close(); }
});

async function fillLicense(ui: Awaited<ReturnType<typeof pageFor>>, f: Awaited<ReturnType<typeof fixture>>) {
  await ui.page.evaluate(async rut => { await (window as any).viewHistory(rut); (window as any).switchTab('licenses'); (window as any).EmployeeLabor.openLicense(); }, f.a);
  await ui.page.locator('#licenseType').fill('Isolated prepared license'); await ui.page.locator('#licenseStart').fill('2027-06-01'); await ui.page.locator('#licenseEnd').fill('2027-06-05');
  await ui.page.locator('#licenseFile').setInputFiles({ name: 'prepared.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nIsolated browser license\n%%EOF') });
}
test('license upload and lost creation responses remain one file and one record after triple submit and reload', { skip: !chromePath }, async () => {
  const f = await fixture(); const ui = await pageFor(f); let files = 0; const keys: string[] = [];
  try {
    await ui.page.route('**/api/upload', async route => { files++; if (files === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue(); });
    await ui.page.route('**/api/employees/*/licenses', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      keys.push(route.request().headers()['idempotency-key']); if (keys.length === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await fillLicense(ui, f); await ui.page.locator('#newLicenseForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    await ui.page.waitForFunction(() => document.getElementById('licenseError')?.textContent?.includes('Reintente'));
    assert.equal(files, 1); assert.equal(keys.length, 0);
    await ui.page.locator('#newLicenseForm').evaluate((form: HTMLFormElement) => form.requestSubmit());
    await ui.page.waitForFunction(() => document.getElementById('licenseError')?.textContent?.includes('Reintente') && !(document.getElementById('saveLicenseBtn') as HTMLButtonElement).disabled);
    assert.equal(keys.length, 1);
    await ui.page.reload(); await ui.page.waitForLoadState('networkidle'); await fillLicense(ui, f);
    await ui.page.locator('#newLicenseForm').evaluate((form: HTMLFormElement) => form.requestSubmit());
    await ui.page.waitForFunction(() => document.getElementById('newLicenseForm')?.classList.contains('hidden'));
    assert.equal(keys[0], keys[1]); assert.equal((await f.request('/api/employees/' + f.a + '/licenses')).body.data.length, 1);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='employee_licenses' AND action='INSERT'"))[0].count, 1);
  } finally { await ui.context.close(); await f.close(); }
});

test('contract form creates one unsigned printable draft without uploading or emitting a payroll', { skip: !chromePath }, async () => {
  const f = await fixture(); const ui = await pageFor(f); let files = 0; let posts = 0;
  try {
    await ui.page.route('**/api/upload', async route => { files++; await route.continue(); });
    await ui.page.route('**/api/employees/*/contract-drafts', async route => { if (route.request().method() === 'POST') posts++; await route.continue(); });
    await ui.page.evaluate(async rut => { await (window as any).viewHistory(rut); (window as any).switchTab('contracts'); (window as any).EmployeeLabor.openContract(); }, f.a);
    await ui.page.locator('#contractType').selectOption('indefinido'); const data = draft().terms;
    const fields: Record<string, string> = { employer_name: 'contractEmployerName', employer_rut: 'contractEmployerRut', employer_address: 'contractEmployerAddress', representative_name: 'contractRepresentativeName', representative_rut: 'contractRepresentativeRut', worker_nationality: 'contractNationality', worker_birth_date: 'contractBirthDate', worker_address: 'contractWorkerAddress', city: 'contractCity', document_date: 'contractDocumentDate', employment_start_date: 'contractEmploymentStart', start_date: 'contractStart', functions: 'contractFunctions', workplace: 'contractWorkplace', payment_terms: 'contractPaymentTerms', schedule_description: 'contractScheduleDescription', additional_terms: 'contractAdditionalTerms' };
    for (const [key, id] of Object.entries(fields)) await ui.page.locator('#' + id).fill(String((data as any)[key]));
    await ui.page.locator('#contractAmount').fill(String(data.amount)); await ui.page.locator('#contractWeeklyHours').fill('42'); await ui.page.locator('#contractScheduleKind').selectOption('ordinary');
    await ui.page.locator('#newContractForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    await ui.page.waitForFunction(() => document.getElementById('newContractForm')?.classList.contains('hidden'));
    assert.equal(posts, 1); assert.equal(files, 0); assert.equal((await f.request('/api/payslips')).body.data.length, 0);
    assert.equal((await f.request('/api/employees/' + f.a)).body.data.salary, 0);
    const href = await ui.page.locator('#contractDraftsList a').getAttribute('href'); assert.ok(href);
    assert.equal(new URL(href, f.app.base).searchParams.get('community_id'), f.community);
    const response = await f.app.fetch(href, { headers: { 'X-Community-ID': f.community } }); assert.equal(response.status, 200); assert.match(await response.text(), /BORRADOR SIN FIRMA/);
  } finally { await ui.context.close(); await f.close(); }
});

test('vacation form verifies the selected period and accepts a colleague with a different role once', { skip: !chromePath }, async () => {
  const f = await fixture(); const ui = await pageFor(f); let posts = 0;
  try {
    await ui.page.route('**/api/employees/*/vacations', async route => { if (route.request().method() === 'POST') posts++; await route.continue(); });
    await ui.page.evaluate(async rut => { await (window as any).viewHistory(rut); (window as any).switchTab('vacations'); }, f.a);
    await ui.page.locator('#vacationStart').fill('2027-07-01'); await ui.page.locator('#vacationEnd').fill('2027-07-05');
    await ui.page.evaluate(async () => { await (window as any).EmployeeLabor.loadReplacements(); });
    await ui.page.locator('#vacationReplacement').selectOption(f.b);
    await ui.page.locator('#vacationForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    await ui.page.waitForFunction(() => document.getElementById('employeeLaborNotice')?.textContent?.includes('Vacaciones y reemplazo registrados'));
    assert.equal(posts, 1); assert.match(await ui.page.locator('#vacationsList').innerText(), /Isolated gardener/);
    assert.equal((await f.request('/api/employees/' + f.a + '/vacations')).body.data.length, 1);
  } finally { await ui.context.close(); await f.close(); }
});

test('late history responses cannot replace the newly selected employee context or its documents', { skip: !chromePath }, async () => {
  const f = await fixture(); const ui = await pageFor(f); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  try {
    await ui.page.route('**/api/employees/*/contracts', async route => { if (decodeURIComponent(new URL(route.request().url()).pathname).includes('/' + f.a + '/')) await held; await route.continue(); });
    await ui.page.evaluate(rut => { (window as any).__firstHistory = (window as any).viewHistory(rut); }, f.a);
    await ui.page.evaluate(async rut => { await (window as any).viewHistory(rut); }, f.b);
    release(); await ui.page.evaluate(async () => { await (window as any).__firstHistory; });
    assert.equal(await ui.page.locator('#historyEmployeeName').innerText(), 'Isolated gardener'); assert.match(await ui.page.locator('#manageEmployeePayslips').getAttribute('href') || '', /22/);
    assert.equal((await f.request('/api/employees/' + f.a)).body.data.salary, 0); assert.equal((await f.request('/api/employees/' + f.b)).body.data.salary, 0);
  } finally { release(); await ui.context.close(); await f.close(); }
});

test('labor migration is additive and atomic across existing independent namespaces and remains repeatable', async () => {
  const source = await schema8(); const database = new TestDatabase(); await database.engine.exec(source.replace(/-- BEGIN CERTIFICATE ISSUANCE UPGRADE[\s\S]+?-- END CERTIFICATE ISSUANCE UPGRADE/, '').replace(/-- BEGIN EMPLOYEE LABOR UPGRADE[\s\S]+?-- END EMPLOYEE LABOR UPGRADE/, ''));
  const app = await startTestApp(database, { admin: true });
  try {
    assert.equal((await app.request('/api/community', 'PUT', { name: 'Original migration fixture', type: 'houses', unit_count: 1 })).status, 200);
    const other = await app.request('/api/communities', 'POST', { name: 'Independent migration fixture', type: 'houses', unit_count: 1 }); assert.equal(other.status, 201);
    assert.equal((await app.request('/api/communities/' + other.body.data.community.id + '/prepare', 'POST')).status, 200);
    const namespace = (await database.query('SELECT data_schema FROM communities WHERE id=$1', [other.body.data.community.id]))[0].data_schema;
    const before = await database.query('SELECT id,unit_number,community_id FROM properties ORDER BY id');
    const plan = await laborMigrationPlan(database); assert.equal(plan.version, 6); assert.deepEqual(new Set(plan.namespaces), new Set(['public', namespace]));
    await assert.rejects(database.transaction(async client => { await applyLaborSchema(client, source, 'public'); await applyLaborSchema(client, source, namespace); throw new Error('Isolated late migration failure'); }));
    assert.equal((await database.query("SELECT to_regclass('public.employee_vacations') AS name"))[0].name, null); assert.equal((await database.query('SELECT max(version) AS version FROM schema_migrations'))[0].version, 6);
    for (let pass = 0; pass < 2; pass++) await database.transaction(async client => { await applyLaborSchema(client, source, 'public'); await applyLaborSchema(client, source, namespace); await client.query('INSERT INTO schema_migrations(version) VALUES(7) ON CONFLICT DO NOTHING'); });
    assert.deepEqual(await database.query('SELECT id,unit_number,community_id FROM properties ORDER BY id'), before);
    assert.equal((await laborMigrationPlan(database)).alreadyApplied, true);
    assert.equal((await database.query(`SELECT count(*)::int AS count FROM "${namespace}".employee_vacations`))[0].count, 0);
    const fk = await database.query(`SELECT ccu.table_schema FROM information_schema.referential_constraints rc JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=rc.unique_constraint_name AND ccu.constraint_schema=rc.unique_constraint_schema WHERE rc.constraint_schema=$1`, [namespace]);
    assert.ok(fk.every(row => [namespace, 'public'].includes(row.table_schema)));
  } finally { await app.close(); await database.close(); }
});

test('a later prepared license is retained and flags an existing vacation plan rather than silently cancelling it', async () => {
  const f = await fixture();
  try {
    const plan = await f.request('/api/employees/' + f.a + '/vacations', 'POST', { replacement_rut: f.b, start_date: '2027-08-01', end_date: '2027-08-05' }); assert.equal(plan.status, 201);
    const file = await upload(f); const leave = await f.request('/api/employees/' + f.b + '/licenses', 'POST', { license_type: 'Later issued document', start_date: '2027-08-02', end_date: '2027-08-03', file_url: file.body.fileUrl }); assert.equal(leave.status, 201);
    const saved = (await f.request('/api/employees/' + f.a + '/vacations')).body.data[0]; assert.equal(saved.id, plan.body.data.id); assert.equal(saved.status, 'scheduled'); assert.equal(saved.review_required, true);
    assert.equal((await f.request('/api/employees/' + f.b + '/licenses')).body.data.length, 1); assert.equal((await f.request('/api/payslips')).body.data.length, 0);
  } finally { await f.close(); }
});

test('attaching a file to a historical license preserves its UUID and repeated PUT has one update effect', async () => {
  const f = await fixture();
  try {
    const [old] = await f.database.query("INSERT INTO employee_licenses(employee_rut,license_type,start_date,end_date) VALUES($1,'Historical paper document','2027-09-01','2027-09-02') RETURNING id", [f.a]);
    const file = await upload(f); const body = { file_url: file.body.fileUrl, file_name: 'historical-prepared.pdf' };
    const first = await f.request('/api/employees/licenses/' + old.id, 'PUT', body); assert.equal(first.status, 200);
    const second = await f.request('/api/employees/licenses/' + old.id, 'PUT', body); assert.equal(second.status, 200); assert.equal(second.body.data.id, old.id);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM employee_licenses'))[0].count, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='employee_licenses' AND action='UPDATE'"))[0].count, 1);
  } finally { await f.close(); }
});

test('partial missing local labor structure fails closed without consulting another community', async () => {
  const f = await fixture();
  try {
    await f.database.query('DROP TABLE public.employee_vacations');
    assert.equal((await f.request('/api/employees/labor-capabilities')).body.data.ready, false);
    const result = await f.request('/api/employees/' + f.a + '/contract-drafts', 'POST', draft()); assert.equal(result.status, 503); assert.equal(result.body.code, 'LABOR_UPGRADE_REQUIRED');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM employee_contract_drafts'))[0].count, 0);
  } finally { await f.close(); }
});
