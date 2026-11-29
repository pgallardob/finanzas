import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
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
  await mkdir(root, { recursive: true }); uploads = await mkdtemp(path.join(root, 'condominio-expense-safety-')); process.env.UPLOAD_DIR = uploads;
  if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => {
  await browser?.close(); await rm(uploads, { recursive: true, force: true });
  if (previousUploads === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = previousUploads;
});

async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Expense safety fixture', type: 'houses', unit_count: 1 }); assert.equal(configured.status, 200);
  const community = configured.body.data.community.id;
  async function request(url: string, method = 'GET', body?: unknown, key?: string, scope = community) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope,
      ...(key ? { 'Idempotency-Key': key } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json(), headers: response.headers };
  }
  const provider = await request('/api/providers', 'POST', { rut: 'expense-fixture-provider', name: 'Isolated expense supplier' }); assert.equal(provider.status, 201);
  const category = (await request('/api/expense-categories')).body.data[0]; assert.ok(category?.id);
  const data = { provider_rut: provider.body.data.rut, category_id: category.id, amount: 12000, expense_date: '2026-01-15', description: 'Isolated invoice' };
  return { database, app, community, provider: provider.body.data, category, data, request, close: async () => { await app.close(); await database.close(); } };
}

async function uiFixture() {
  const f = await fixture(); const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  await page.goto(f.app.base + '/pages/egresos.html?community_id=' + f.community);
  await page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
  return { ...f, context, page, close: async () => { await context.close(); await f.close(); } };
}

async function fillExpense(f: Awaited<ReturnType<typeof uiFixture>>, amount = String(f.data.amount)) {
  await f.page.locator('#newExpenseBtn').click(); await f.page.locator('#expenseDate').fill(f.data.expense_date);
  await f.page.locator('#expenseAmount').fill(amount); await f.page.locator('#expenseProvider').selectOption(f.provider.rut);
  await f.page.locator('#expenseCategory').selectOption(f.category.id); await f.page.locator('#expenseDescription').fill(f.data.description);
}

async function upload(f: Awaited<ReturnType<typeof fixture>>, key?: string, scope = f.community, content = '%PDF-1.7\nExpense safety fixture\n%%EOF') {
  const form = new FormData(); form.append('folder', 'expenses'); form.append('file', new Blob([content], { type: 'application/pdf' }), 'invoice.pdf');
  const response = await f.app.fetch('/api/upload', { method: 'POST', headers: { 'X-Community-ID': scope, ...(key ? { 'Idempotency-Key': key } : {}) }, body: form });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

test('expense creation requires an operation key, ignores forged status/identity and rolls back invalid inputs', async () => {
  const f = await fixture();
  try {
    for (const key of [undefined, '', 'not-a-uuid']) {
      const response = await fetch(f.app.base + '/api/expenses', { method: 'POST', headers: { Cookie: f.app.cookie, 'X-CSRF-Token': f.app.csrfToken,
        'Content-Type': 'application/json', 'X-Community-ID': f.community, ...(key === undefined ? {} : { 'Idempotency-Key': key }) }, body: JSON.stringify(f.data) });
      assert.equal(response.status, 400); assert.equal((await response.json()).code, key === undefined ? 'IDEMPOTENCY_KEY_REQUIRED' : 'INVALID_IDEMPOTENCY_KEY');
    }
    const key = randomUUID();
    for (const invalid of [{ amount: 0 }, { amount: 1.5 }, { amount: '12000' }, { amount: Number.MAX_SAFE_INTEGER + 1 }, { expense_date: '2026-02-30' }, { receipt_url: 'https://example.invalid/invoice.pdf' }, { receipt_url: false }]) {
      assert.equal((await f.request('/api/expenses', 'POST', { ...f.data, ...invalid }, key)).status, 400);
    }
    assert.equal((await f.request('/api/expenses', 'POST', { ...f.data, category_id: randomUUID() }, key)).status, 409, 'Missing related records keep the existing 23503 conflict contract');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM expenses'))[0].count, 0);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='expenses'"))[0].count, 0);
    const created = await f.request('/api/expenses', 'POST', { ...f.data, status: 'paid', created_by: randomUUID(), id: randomUUID() }, key);
    assert.equal(created.status, 201, JSON.stringify(created.body)); assert.equal(created.body.data.status, 'pending'); assert.equal(created.body.data.created_by, f.app.adminId);
    const hash = createHash('sha256').update(JSON.stringify(['expenses.create.v1', f.app.adminId, f.community, key])).digest().subarray(0, 16);
    hash[6] = (hash[6] & 15) | 128; hash[8] = (hash[8] & 63) | 128;
    assert.equal(created.body.data.id.replaceAll('-', ''), hash.toString('hex'));
  } finally { await f.close(); }
});

test('expense replays survive a fresh server, reject changed data and never resurrect archived invoices', async () => {
  const f = await fixture(); let next: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const key = randomUUID(); const first = await f.request('/api/expenses', 'POST', f.data, key); assert.equal(first.status, 201); const id = first.body.data.id;
    for (const changed of [{ amount: 13000 }, { description: 'Different invoice' }, { expense_date: '2026-01-16' }, { provider_rut: null }, { category_id: null }]) {
      const conflict = await f.request('/api/expenses', 'POST', { ...f.data, ...changed }, key); assert.equal(conflict.status, 409); assert.equal(conflict.body.code, 'IDEMPOTENCY_CONFLICT');
    }
    next = await startTestApp(f.database);
    const replay = await fetch(next.base + '/api/expenses', { method: 'POST', headers: { Cookie: f.app.cookie, 'X-CSRF-Token': f.app.csrfToken,
      'Content-Type': 'application/json', 'X-Community-ID': f.community, 'Idempotency-Key': key.toUpperCase() }, body: JSON.stringify(f.data) });
    assert.equal(replay.status, 201); assert.equal(replay.headers.get('Idempotency-Replayed'), 'true'); assert.equal((await replay.json()).data.id, id);
    assert.equal((await f.request('/api/expenses/' + id, 'PUT', { description: 'Corrected invoice' })).status, 200);
    assert.equal((await f.request('/api/expenses', 'POST', f.data, key)).body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await f.request('/api/expenses/' + id, 'DELETE')).status, 200);
    const archived = await f.request('/api/expenses', 'POST', f.data, key); assert.equal(archived.status, 409); assert.equal(archived.body.code, 'IDEMPOTENCY_ARCHIVED');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM expenses'))[0].count, 1);
  } finally { await next?.close(); await f.close(); }
});

test('expense receipt uploads with one scoped key have one file and reject changed content without duplicate effects', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const results = await Promise.all(Array.from({ length: 3 }, () => upload(f, key)));
    for (const result of results) assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(new Set(results.map(result => result.body.fileId)).size, 1, 'Receipt retries must reuse the same file');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
    // Canonical schema 6 tracks files through uploader/time metadata, not an audit trigger.
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='files'"))[0].count, 0);
    assert.equal((await f.database.query('SELECT uploaded_by FROM files'))[0].uploaded_by, f.app.adminId);
    const conflict = await upload(f, key, f.community, '%PDF-1.7\nDifferent expense document\n%%EOF'); assert.equal(conflict.status, 409);
    const created = await f.request('/api/expenses', 'POST', { ...f.data, receipt_url: results[0].body.fileUrl }); assert.equal(created.status, 201);
    const document = await f.app.fetch(results[0].body.fileUrl, { headers: { 'X-Community-ID': f.community } }); assert.equal(document.status, 200);
    assert.match(document.headers.get('Cache-Control')!, /no-store/);
  } finally { await f.close(); }
});

test('an expense operation creates one row/audit under repeated requests and returns current state after approval and payment', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const results = await Promise.all(Array.from({ length: 3 }, () => f.request('/api/expenses', 'POST', f.data, key)));
    for (const result of results) assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(new Set(results.map(result => result.body.data.id)).size, 1, 'One operation must not create multiple invoices');
    const id = results[0].body.data.id;
    assert.equal(results.filter(result => result.body.idempotencyReplayed).length, 2);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='expenses' AND action='INSERT'"))[0].count, 1);
    assert.equal((await f.request('/api/expenses/' + id + '/approve', 'POST')).status, 200);
    assert.equal((await f.request('/api/expenses/' + id + '/pay', 'PUT')).status, 200);
    const replay = await f.request('/api/expenses', 'POST', f.data, key); assert.equal(replay.status, 201);
    assert.equal(replay.body.data.id, id); assert.equal(replay.body.data.status, 'paid'); assert.equal(replay.body.idempotencyReplayed, true);
    const independent = await f.request('/api/expenses', 'POST', f.data, randomUUID()); assert.equal(independent.status, 201); assert.notEqual(independent.body.data.id, id);
    assert.equal((await f.request('/api/expenses/summary')).body.data.count, 2);
  } finally { await f.close(); }
});

test('expense transitions cannot bypass approval or reverse paid state and repeated actions have one effect', async () => {
  const f = await fixture();
  try {
    const created = await f.request('/api/expenses', 'POST', f.data); assert.equal(created.status, 201); const id = created.body.data.id;
    assert.equal((await f.request('/api/expenses/' + id, 'PUT', { status: 'paid' })).status, 409);
    assert.equal((await f.request('/api/expenses/' + id + '/pay', 'POST')).status, 409);
    for (const result of await Promise.all(Array.from({ length: 3 }, () => f.request('/api/expenses/' + id + '/approve', 'PUT')))) assert.equal(result.status, 200);
    for (const result of await Promise.all(Array.from({ length: 3 }, () => f.request('/api/expenses/' + id + '/pay', 'POST')))) assert.equal(result.status, 200);
    assert.equal((await f.request('/api/expenses/' + id + '/approve', 'POST')).status, 409);
    assert.equal((await f.request('/api/expenses/' + id, 'PUT', { status: 'pending' })).status, 409);
    const history = await f.database.query("SELECT old_data,new_data FROM audit_logs WHERE table_name='expenses' AND action='UPDATE'");
    assert.equal(history.filter(row => row.old_data.status !== row.new_data.status).length, 2);
    const corrected = await f.request('/api/expenses/' + id, 'PUT', { description: 'Metadata correction' }); assert.equal(corrected.status, 200); assert.equal(corrected.body.data.status, 'paid');
    const deletions = await Promise.all(Array.from({ length: 3 }, () => f.request('/api/expenses/' + id, 'DELETE')));
    for (const result of deletions) { assert.equal(result.status, 200); assert.equal(result.body.data.id, id); assert.ok(result.body.data.deleted_at); }
    assert.equal(new Set(deletions.map(result => result.body.data.deleted_at)).size, 1);
    assert.equal((await f.request('/api/expenses/summary')).body.data.count, 0);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM expenses'))[0].count, 1, 'Deletion must remain logical');
  } finally { await f.close(); }
});

test('retrying an expense whose creation response was lost after commit never creates another row', { skip: !chromePath }, async () => {
  const f = await fixture(); const context = await browser.newContext({ locale: 'es-CL' });
  try {
    const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
    await context.route('https://**/*', route => route.abort()); const page = await context.newPage(); let posts = 0;
    await page.route('**/api/expenses', async route => {
      if (route.request().method() === 'POST' && ++posts === 1) { await route.fetch(); await route.abort('failed'); }
      else await route.continue();
    });
    await page.goto(f.app.base + '/pages/egresos.html?community_id=' + f.community);
    await page.waitForFunction(rut => [...(document.getElementById('expenseProvider') as HTMLSelectElement).options].some(option => option.value === rut), f.provider.rut);
    await page.getByRole('button', { name: 'Nuevo Egreso', exact: true }).click();
    await page.locator('#expenseDate').fill(f.data.expense_date); await page.locator('#expenseAmount').fill(String(f.data.amount));
    await page.locator('#expenseProvider').selectOption(f.provider.rut); await page.locator('#expenseCategory').selectOption(f.category.id); await page.locator('#expenseDescription').fill(f.data.description);
    await page.evaluate(async () => { await (window as any).saveExpense(); });
    assert.equal((await f.request('/api/expenses')).body.data.length, 1);
    await page.evaluate(async () => { await (window as any).saveExpense(); });
    assert.equal((await f.request('/api/expenses')).body.data.length, 1, 'A response-loss retry must confirm the original operation');
    assert.equal(posts, 2);
  } finally { await context.close(); await f.close(); }
});

test('expense keys, catalogs, documents and transitions remain independent across actors and communities', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const receipt = await upload(f, key); assert.equal(receipt.status, 201);
    const first = await f.request('/api/expenses', 'POST', { ...f.data, receipt_url: receipt.body.fileUrl }, key); assert.equal(first.status, 201);
    assert.notEqual(first.body.data.id, receipt.body.fileId, 'Expense and upload namespaces must remain distinct');
    const registered = await f.request('/api/communities', 'POST', { name: 'Independent expense fixture', type: 'houses', unit_count: 1 }); assert.equal(registered.status, 201);
    const other = registered.body.data.community.id; assert.equal((await f.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    assert.equal((await f.request('/api/providers', 'POST', { rut: f.provider.rut, name: 'Other community supplier' }, undefined, other)).status, 201);
    const category = (await f.request('/api/expense-categories', 'GET', undefined, undefined, other)).body.data[0].id;
    const foreign = { ...f.data, category_id: category };
    assert.equal((await f.request('/api/expenses', 'POST', { ...foreign, receipt_url: receipt.body.fileUrl }, undefined, other)).status, 400);
    assert.equal((await f.request('/api/expenses', 'POST', f.data, undefined, other)).status, 409, 'Category UUIDs must not cross schemas');
    const second = await f.request('/api/expenses', 'POST', foreign, key, other); assert.equal(second.status, 201); assert.notEqual(second.body.data.id, first.body.data.id);
    for (const [method, suffix] of [['GET', ''], ['PUT', '/approve'], ['POST', '/pay'], ['DELETE', '']]) {
      assert.equal((await f.request('/api/expenses/' + first.body.data.id + suffix, method, undefined, undefined, other)).status, 404);
    }
    assert.equal((await f.app.fetch(receipt.body.fileUrl, { headers: { 'X-Community-ID': other } })).status, 404);
    const email = `expense-admin-${randomUUID()}@example.invalid`; const password = 'Expense-initial-password-2026';
    const user = await f.request('/api/users', 'POST', { email, password, full_name: 'Assigned expense administrator', role: 'community_admin', community_ids: [f.community] }); assert.equal(user.status, 201);
    const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); assert.equal(login.status, 200);
    const initial = await login.json(); const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: login.headers.get('set-cookie')!.split(';')[0],
      'X-CSRF-Token': initial.data.csrfToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: password, newPassword: 'Expense-changed-password-2026' }) }); assert.equal(changed.status, 200);
    const session = await changed.json(); const headers = { Cookie: changed.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': session.data.csrfToken,
      'Content-Type': 'application/json', 'X-Community-ID': f.community, 'Idempotency-Key': key };
    const third = await fetch(f.app.base + '/api/expenses', { method: 'POST', headers, body: JSON.stringify(f.data) }); assert.equal(third.status, 201);
    assert.notEqual((await third.json()).data.id, first.body.data.id);
    assert.equal((await fetch(f.app.base + '/api/expenses', { headers: { ...headers, 'X-Community-ID': other } })).status, 403);
    // Active community administrators require at least one prepared assignment.
    // Reassign to B to revoke A without disabling the account or weakening that rule.
    const reassigned = await f.request('/api/users/' + user.body.data.id, 'PUT', { community_ids: [other] }); assert.equal(reassigned.status, 200, JSON.stringify(reassigned.body));
    assert.equal((await fetch(f.app.base + '/api/expenses', { method: 'POST', headers, body: JSON.stringify(f.data) })).status, 403, 'A replay must not bypass assignment revocation');
    assert.equal((await f.request('/api/expenses')).body.data.length, 2);
    assert.equal((await f.request('/api/expenses/summary', 'GET', undefined, undefined, other)).body.data.count, 1);
  } finally { await f.close(); }
});

test('expense and receipt failures roll back their rows/audits and permit the same operation to retry', async () => {
  const f = await fixture();
  try {
    await f.database.engine.exec(`CREATE FUNCTION public.fail_expense_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated expense failure'; END $$;
      CREATE TRIGGER fail_expense_fixture BEFORE INSERT ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.fail_expense_fixture();`);
    const key = randomUUID(); assert.equal((await f.request('/api/expenses', 'POST', f.data, key)).status, 500);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM expenses'))[0].count, 0);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='expenses'"))[0].count, 0);
    await f.database.engine.exec('DROP TRIGGER fail_expense_fixture ON public.expenses; DROP FUNCTION public.fail_expense_fixture();');
    const retried = await f.request('/api/expenses', 'POST', f.data, key); assert.equal(retried.status, 201); assert.equal(retried.body.idempotencyReplayed, undefined);
    await f.database.engine.exec(`CREATE FUNCTION public.fail_expense_update_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated approval failure'; END $$;
      CREATE TRIGGER fail_expense_update_fixture BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.fail_expense_update_fixture();`);
    assert.equal((await f.request('/api/expenses/' + retried.body.data.id + '/approve', 'PUT')).status, 500);
    assert.equal((await f.request('/api/expenses/' + retried.body.data.id)).body.data.status, 'pending');
    await f.database.engine.exec('DROP TRIGGER fail_expense_update_fixture ON public.expenses; DROP FUNCTION public.fail_expense_update_fixture();');
    assert.equal((await f.request('/api/expenses/' + retried.body.data.id + '/approve', 'POST')).status, 200);
    const receiptKey = randomUUID();
    await f.database.engine.exec(`CREATE FUNCTION public.fail_expense_file_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated file failure'; END $$;
      CREATE CONSTRAINT TRIGGER fail_expense_file_fixture AFTER INSERT ON public.files DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fail_expense_file_fixture();`);
    assert.equal((await upload(f, receiptKey)).status, 500); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 0);
    await f.database.engine.exec('DROP TRIGGER fail_expense_file_fixture ON public.files; DROP FUNCTION public.fail_expense_file_fixture();');
    assert.equal((await upload(f, receiptKey)).status, 201);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
  } finally { await f.close(); }
});

test('three expense submissions with a receipt stay locked and reuse the document after a lost creation response and reload', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  const keys: string[] = []; let uploads = 0;
  try {
    await f.page.route('**/api/upload', async route => { uploads++; await route.continue(); });
    await f.page.route('**/api/expenses', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) { await held; await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await fillExpense(f); const file = { name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nExpense UI fixture\n%%EOF') };
    await f.page.locator('#expenseReceipt').setInputFiles(file);
    await f.page.locator('#expenseForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    assert.equal(await f.page.locator('#expenseSaveBtn').isDisabled(), true); assert.equal(await f.page.locator('#expenseAmount').isDisabled(), true);
    assert.equal(await f.page.locator('#expenseModal button[data-expense-close]').first().isDisabled(), true);
    release(); await f.page.waitForFunction(() => document.getElementById('expenseFormError')?.textContent?.includes('pendiente de confirmar'));
    assert.equal(keys.length, 1); assert.equal(uploads, 1); assert.equal((await f.request('/api/expenses')).body.data.length, 1);
    await f.page.reload(); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
    await fillExpense(f); await f.page.locator('#expenseReceipt').setInputFiles(file); await f.page.locator('#expenseSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('expenseModal')?.classList.contains('hidden'));
    assert.equal(keys[0], keys[1]); assert.match(await f.page.locator('#expenseOperationNotice').innerText(), /ya estaba registrado/);
    assert.equal((await f.request('/api/expenses')).body.data.length, 1); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
    assert.equal(await f.page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('condominio:expense-operation:')).length), 0);
    await f.page.waitForFunction(() => !(document.getElementById('newExpenseBtn') as HTMLButtonElement).disabled);
    await fillExpense(f); await f.page.locator('#expenseSaveBtn').click(); await f.page.waitForFunction(() => document.getElementById('expenseModal')?.classList.contains('hidden'));
    assert.notEqual(keys[0], keys[2]); assert.equal((await f.request('/api/expenses')).body.data.length, 2, 'A deliberate next invoice must remain independent');
  } finally { release(); await f.close(); }
});

test('a lost expense upload response retries the same file and storage failure sends neither file nor invoice', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let files = 0; let invoices = 0;
  try {
    await f.page.route('**/api/upload', async route => { files++; if (files === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue(); });
    await f.page.route('**/api/expenses', async route => { if (route.request().method() === 'POST') invoices++; await route.continue(); });
    await fillExpense(f); await f.page.locator('#expenseReceipt').setInputFiles({ name: 'retry.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nUpload failure fixture\n%%EOF') });
    await f.page.evaluate(() => { const original = Storage.prototype.setItem; (window as any).__restoreExpenseStorage = () => { Storage.prototype.setItem = original; };
      Storage.prototype.setItem = function(key, value) { if (key.startsWith('condominio:expense-operation:')) throw new DOMException('Isolated storage failure', 'SecurityError'); return original.call(this, key, value); }; });
    await f.page.locator('#expenseSaveBtn').click(); await f.page.waitForFunction(() => document.getElementById('expenseFormError')?.textContent?.includes('No se envió esta solicitud'));
    assert.equal(files, 0); assert.equal(invoices, 0);
    await f.page.evaluate(() => (window as any).__restoreExpenseStorage());
    await f.page.locator('#expenseSaveBtn').click(); await f.page.waitForFunction(() => document.getElementById('expenseFormError')?.textContent?.includes('pendiente de confirmar'));
    assert.equal(files, 1); assert.equal(invoices, 0); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
    await f.page.locator('#expenseSaveBtn').click(); await f.page.waitForFunction(() => document.getElementById('expenseModal')?.classList.contains('hidden'));
    assert.equal(files, 2); assert.equal(invoices, 1); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
  } finally { await f.close(); }
});

test('expense providers register once, preserve the draft and selections and distinguish save from catalog refresh failure', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let posts = 0; let failRead = false;
  try {
    await f.page.route('**/api/providers', async route => {
      if (route.request().method() === 'POST') { posts++; await route.continue(); }
      else if (failRead) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated catalog refresh failure' }) });
      else await route.continue();
    });
    await fillExpense(f); await f.page.getByRole('button', { name: 'Nuevo proveedor', exact: true }).click();
    await f.page.locator('#newExpenseProviderRut').fill('new-expense-supplier'); await f.page.locator('#newExpenseProviderName').fill('Árbol 2 <img src=x onerror="window.__expenseXss=1">');
    failRead = true;
    await f.page.locator('#expenseProviderForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    await f.page.waitForFunction(() => document.getElementById('expenseProviderModal')?.classList.contains('hidden') && !(document.getElementById('expenseSaveBtn') as HTMLButtonElement).disabled);
    assert.equal(posts, 1); assert.match(await f.page.locator('#expenseOperationNotice').innerText(), /Proveedor registrado.*No se pudo refrescar/);
    assert.equal(await f.page.locator('#expenseProvider').inputValue(), 'new-expense-supplier'); assert.equal(await f.page.locator('#expenseAmount').inputValue(), String(f.data.amount));
    assert.equal(await f.page.locator('#expenseDescription').inputValue(), f.data.description); assert.equal(await f.page.evaluate(() => (window as any).__expenseXss), undefined);
    failRead = false; await f.page.locator('#refreshExpenseCatalogBtn').click(); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#expenseProvider').inputValue(), 'new-expense-supplier');
    const options = await f.page.locator('#expenseProvider option').allTextContents(); assert.equal(options[0], 'Seleccione una opción');
    assert.deepEqual(options.slice(1), options.slice(1).sort(new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' }).compare));
    assert.equal((await f.request('/api/expenses')).body.data.length, 0, 'Creating a provider must not submit the expense');
    await f.page.keyboard.press('Escape');
  } finally { await f.close(); }
});

test('expense metadata edits preserve historical catalogs, receipt, amount and a newer paid state while actions accept one in-flight request', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const calls: Record<string, number> = {}; let payload: any;
  try {
    const receipt = await upload(f); const created = await f.request('/api/expenses', 'POST', { ...f.data, receipt_url: receipt.body.fileUrl }); assert.equal(created.status, 201); const id = created.body.data.id;
    assert.equal((await f.request('/api/providers/' + f.provider.rut, 'PUT', { active: false })).status, 200);
    await f.page.reload(); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
    assert.equal(await f.page.locator(`#expenseProvider option[value="${f.provider.rut}"]`).count(), 0);
    await f.page.locator(`tr[data-expense-id="${id}"] button[title="Editar"]`).click();
    assert.equal(await f.page.locator('#expenseProvider').inputValue(), f.provider.rut); assert.equal(await f.page.locator('#expenseCategory').inputValue(), f.category.id);
    assert.equal(await f.page.locator('#expenseStatus').count(), 0); assert.equal(await f.page.locator('#expenseStatusText').innerText(), 'Pendiente');
    assert.match(await f.page.locator('#expenseSavedReceipt').innerText(), /Ver comprobante guardado/);
    assert.equal((await f.request('/api/expenses/' + id + '/approve', 'POST')).status, 200);
    assert.equal((await f.request('/api/expenses/' + id + '/pay', 'PUT')).status, 200);
    assert.equal((await f.request('/api/expenses/' + id, 'PUT', { amount: 13000 })).status, 200);
    await f.page.route('**/api/expenses/' + id, async route => { if (route.request().method() === 'PUT') payload = route.request().postDataJSON(); await route.continue(); });
    await f.page.locator('#expenseDescription').fill('Metadata only <img src=x onerror="window.__expenseXss=1">'); await f.page.locator('#expenseSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('expenseModal')?.classList.contains('hidden'));
    const saved = (await f.request('/api/expenses/' + id)).body.data; assert.equal(saved.status, 'paid'); assert.equal(saved.amount, 13000);
    assert.equal(saved.provider_rut, f.provider.rut); assert.equal(saved.category_id, f.category.id); assert.equal(saved.receipt_url, receipt.body.fileUrl);
    assert.deepEqual(Object.keys(payload), ['description']);
    await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
    await f.page.locator(`tr[data-expense-id="${id}"] button[title="Ver"]`).click();
    await f.page.locator('#detailModal').waitFor({ state: 'visible' });
    assert.match(await f.page.locator('#detailContent').innerText(), /<img src=x/); assert.equal(await f.page.evaluate(() => (window as any).__expenseXss), undefined);
    const href = await f.page.locator('#detailContent a').getAttribute('href'); assert.ok(href); assert.equal(new URL(href, f.app.base).searchParams.get('community_id'), f.community);
    assert.equal((await f.app.fetch(href, { headers: { 'X-Community-ID': f.community } })).status, 200); await f.page.keyboard.press('Escape');
    const actionExpense = await f.request('/api/expenses', 'POST', f.data); const actionId = actionExpense.body.data.id;
    await f.page.evaluate(async () => { await (window as any).loadExpenses(); }); f.page.on('dialog', dialog => dialog.accept());
    await f.page.route('**/api/expenses/**', async route => { if (route.request().method() !== 'GET') { const name = route.request().method() + ' ' + new URL(route.request().url()).pathname; calls[name] = (calls[name] || 0) + 1; } await route.continue(); });
    for (const action of ['approveExpense', 'payExpense', 'deleteExpense']) await f.page.evaluate(async ({ id, action }) => { await Promise.all(Array.from({ length: 3 }, () => (window as any)[action](id))); }, { id: actionId, action });
    assert.equal(calls['PUT /api/expenses/' + actionId + '/approve'], 1); assert.equal(calls['PUT /api/expenses/' + actionId + '/pay'], 1); assert.equal(calls['DELETE /api/expenses/' + actionId], 1);
    assert.equal((await f.request('/api/expenses/summary')).body.data.total, 13000);
  } finally { await f.close(); }
});

test('expense filters survive refresh and all filtered report rows are escaped and unavailable during read failures', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let failRead = false;
  try {
    for (let index = 0; index < 13; index++) assert.equal((await f.request('/api/expenses', 'POST', { ...f.data, description: 'Filtered invoice ' + index })).status, 201);
    const hidden = await f.request('/api/expenses', 'POST', { ...f.data, description: 'Excluded invoice' }); assert.equal((await f.request('/api/expenses/' + hidden.body.data.id + '/approve', 'POST')).status, 200);
    await f.page.evaluate(async () => { await (window as any).loadExpenses(); });
    await f.page.locator('#filterText').fill('Filtered invoice'); await f.page.locator('#filterStatus').selectOption('pending'); await f.page.locator('#filterDateFrom').fill('2026-01-01');
    await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await f.page.locator('tr[data-expense-id]').count(), 10); assert.match(await f.page.locator('#paginationInfo').innerText(), /de 13/);
    await f.page.evaluate(async () => { await (window as any).loadExpenses(); });
    assert.equal(await f.page.locator('#filterText').inputValue(), 'Filtered invoice'); assert.equal(await f.page.locator('#filterStatus').inputValue(), 'pending'); assert.equal(await f.page.locator('#filterDateFrom').inputValue(), '2026-01-01');
    const reports = await f.page.evaluate(`(() => {
      const results = { csv: [], print: [] }; window.__expenseReports = results;
      window.exportToExcel = rows => results.csv.push(rows);
      window.open = () => ({ opener: null, document: { write: html => results.print.push(html), close() {} }, print() {} });
      window.exportData(); window.exportData(); window.printData(); window.printData(); return results;
    })()`);
    assert.equal(reports.csv.length, 1); assert.equal(reports.csv[0].length, 13); assert.equal(reports.print.length, 1);
    assert.equal((reports.print[0].match(/<tr>/g) || []).length, 14); assert.doesNotMatch(reports.print[0], /Excluded invoice/);
    await f.page.route('**/api/expenses', async route => { if (failRead && route.request().method() === 'GET') await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated expense read failure' }) }); else await route.continue(); });
    failRead = true; await f.page.evaluate(async () => { await (window as any).loadExpenses(); });
    assert.equal(await f.page.locator('[data-expense-report="print"]').isDisabled(), true); assert.equal(await f.page.locator('#newExpenseBtn').isDisabled(), true);
    assert.match(await f.page.locator('#expensesStatus').innerText(), /desactualizados/); assert.equal(await f.page.locator('tr[data-expense-id]').count(), 10);
    await f.page.evaluate(() => { (window as any).exportData(); (window as any).printData(); });
    assert.equal(await f.page.evaluate(() => (window as any).__expenseReports.csv.length), 1);
    failRead = false; await f.page.locator('#refreshExpensesBtn').click(); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
    assert.equal((await f.request('/api/expenses/summary')).body.data.count, 14);
  } finally { await f.close(); }
});

test('a confirmed expense save followed by refresh failure stays confirmed without another creation', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let posts = 0; let committed = false;
  try {
    await f.page.route('**/api/expenses', async route => {
      if (route.request().method() === 'POST') { posts++; const response = await route.fetch(); committed = true; await route.fulfill({ response }); }
      else if (committed) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated refresh failure' }) });
      else await route.continue();
    });
    await fillExpense(f); await f.page.locator('#expenseSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('expenseOperationNotice')?.textContent?.includes('sin registrar otra vez'));
    assert.equal(await f.page.locator('#expenseModal').evaluate(node => node.classList.contains('hidden')), true);
    assert.match(await f.page.locator('#expenseOperationNotice').innerText(), /registrado pendiente/); assert.equal(posts, 1);
    await f.page.evaluate(async () => { (window as any).openExpenseModal(); await (window as any).saveExpense(); });
    assert.equal(posts, 1); assert.equal((await f.request('/api/expenses')).body.data.length, 1);
    await f.page.reload(); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'error');
    assert.equal(await f.page.locator('#totalExpenses').innerText(), '—'); assert.match(await f.page.locator('#expensesTableBody').innerText(), /no se conoce el total/);
  } finally { await f.close(); }
});

test('a changed draft after an uncertain expense response retains its key until explicit review without changing the saved invoice', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const keys: string[] = [];
  try {
    await f.page.route('**/api/expenses', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await fillExpense(f); await f.page.locator('#expenseSaveBtn').click(); await f.page.waitForFunction(() => document.getElementById('expenseFormError')?.textContent?.includes('pendiente de confirmar'));
    const invalid = await f.page.evaluate(async () => {
      try { await (0, eval)('api').createExpense({ amount: 0 }); } catch (error: any) { return error.responseStatus; }
    }); assert.equal(invalid, 400);
    await f.page.reload(); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
    await fillExpense(f, '13000'); await f.page.locator('#expenseSaveBtn').click(); await f.page.waitForFunction(() => document.getElementById('expenseFormError')?.textContent?.includes('otros datos'));
    assert.equal(new Set(keys).size, 1); assert.equal((await f.request('/api/expenses')).body.data.length, 1); assert.equal((await f.request('/api/expenses')).body.data[0].amount, f.data.amount);
    f.page.once('dialog', dialog => dialog.accept()); await f.page.getByRole('button', { name: 'Cerrar formulario de egreso' }).click();
    f.page.once('dialog', dialog => dialog.dismiss()); await f.page.locator('#expenseResolveBtn').click();
    assert.equal(await f.page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('condominio:expense-operation:')).length), 1);
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('#expenseResolveBtn').click(); await f.page.waitForFunction(() => document.getElementById('expenseResolveBtn')?.hidden);
    assert.equal(await f.page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('condominio:expense-operation:')).length), 0);
    assert.equal((await f.request('/api/expenses')).body.data.length, 1); assert.equal((await f.request('/api/expenses')).body.data[0].amount, f.data.amount);
  } finally { await f.close(); }
});

test('the legacy expense page also prevents triple saves and safely confirms a lost response', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let posts = 0;
  try {
    await f.page.goto(f.app.base + '/pages/expenses.html?community_id=' + f.community);
    await f.page.waitForFunction(rut => [...(document.getElementById('expenseProvider') as HTMLSelectElement).options].some(option => option.value === rut), f.provider.rut);
    await f.page.route('**/api/expenses', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      posts++; if (posts === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await f.page.evaluate(() => (window as any).openExpenseModal());
    await f.page.locator('#expenseProvider').selectOption(f.provider.rut); await f.page.locator('#expenseCategory').selectOption(f.category.id);
    await f.page.locator('#expenseDate').fill(f.data.expense_date); await f.page.locator('#expenseAmount').fill(String(f.data.amount)); await f.page.locator('#expenseDescription').fill(f.data.description);
    await f.page.locator('#expenseForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    await f.page.waitForFunction(() => !(document.querySelector('#expenseForm button[type="submit"]') as HTMLButtonElement).disabled);
    assert.equal(posts, 1); assert.equal((await f.request('/api/expenses')).body.data.length, 1);
    await f.page.locator('#expenseForm').evaluate((form: HTMLFormElement) => form.requestSubmit());
    await f.page.waitForFunction(() => document.getElementById('expenseModal')?.classList.contains('hidden'));
    assert.equal(posts, 2); assert.equal((await f.request('/api/expenses')).body.data.length, 1);
  } finally { await f.close(); }
});

test('expense status is informational in create and edit forms and is never submitted as a selectable field', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let payload: any;
  try {
    await f.page.route('**/api/expenses', async route => { if (route.request().method() === 'POST') payload = route.request().postDataJSON(); await route.continue(); });
    await fillExpense(f);
    assert.equal(await f.page.locator('#expenseForm select#expenseStatus').count(), 0, 'An informational state must not look like a disabled selection');
    assert.equal(await f.page.locator('#expenseStatusLabel').innerText(), 'Estado inicial:');
    assert.equal(await f.page.locator('#expenseStatusText').innerText(), 'Pendiente');
    await f.page.locator('#expenseSaveBtn').click(); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready' && document.getElementById('expenseModal')?.classList.contains('hidden'));
    const created = (await f.request('/api/expenses')).body.data[0]; assert.equal(created.status, 'pending'); assert.equal(Object.hasOwn(payload, 'status'), false);
    assert.equal((await f.request('/api/expenses/' + created.id + '/approve', 'POST')).status, 200);
    assert.equal((await f.request('/api/expenses/' + created.id + '/pay', 'PUT')).status, 200);
    await f.page.evaluate(async () => { await (window as any).loadExpenses(); });
    await f.page.locator(`tr[data-expense-id="${created.id}"] button[title="Editar"]`).click();
    assert.equal(await f.page.locator('#expenseStatusLabel').innerText(), 'Estado registrado:');
    assert.equal(await f.page.locator('#expenseStatusText').innerText(), 'Pagado');
    assert.equal(await f.page.locator('#expenseForm select#expenseStatus').count(), 0);
    await f.page.keyboard.press('Escape'); assert.equal((await f.request('/api/expenses/' + created.id)).body.data.status, 'paid');
  } finally { await f.close(); }
});

test('expense search suggests existing scoped values, filters without accents and supports click and keyboard without writes', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let writes = 0;
  try {
    const category = (await f.request('/api/expense-categories')).body.data.find((row: any) => row.name === 'Jardinería'); assert.ok(category);
    for (const description of ['Mantención jardín 10', 'Mantención jardín 2', '<img src=x onerror="window.__searchXss=1">']) {
      assert.equal((await f.request('/api/expenses', 'POST', { ...f.data, category_id: category.id, description })).status, 201);
    }
    const before = JSON.stringify((await f.request('/api/expenses')).body.data);
    f.page.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.evaluate(async () => { await (window as any).loadExpenses(); });
    const search = f.page.getByRole('combobox', { name: 'Buscar:', exact: true });
    assert.equal(await f.page.getByRole('button', { name: 'Mostrar sugerencias de búsqueda', exact: true }).count(), 1);
    await f.page.getByRole('button', { name: 'Mostrar sugerencias de búsqueda', exact: true }).click();
    assert.equal(await search.getAttribute('aria-expanded'), 'true');
    const options = await f.page.locator('#expenseSearchOptions [role="option"]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-value')));
    assert.equal(new Set(options).size, options.length, 'Repeated providers/categories must not repeat the same search value');
    assert.deepEqual(options, [...options].sort(new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' }).compare));
    assert.ok(options.includes(f.provider.name)); assert.ok(options.includes(f.provider.rut)); assert.ok(options.includes('Jardinería'));
    assert.equal(await f.page.locator('#expenseSearchOptions img').count(), 0); assert.equal(await f.page.evaluate(() => (window as any).__searchXss), undefined);
    await search.fill('JARDINERIA');
    await f.page.getByRole('option', { name: 'Categoría: Jardinería', exact: true }).click();
    assert.equal(await search.inputValue(), 'Jardinería'); assert.equal(await f.page.locator('tr[data-expense-id]').count(), 3); assert.equal(await search.getAttribute('aria-expanded'), 'false');
    await search.fill('  MANTENCION   jardin  '); assert.equal(await f.page.locator('tr[data-expense-id]').count(), 2);
    const first = await f.page.locator('#expenseSearchOptions [role="option"]').first().getAttribute('data-value'); assert.ok(first);
    await search.press('ArrowDown'); const active = await search.getAttribute('aria-activedescendant'); assert.ok(active);
    assert.equal(await f.page.locator('#' + active).getAttribute('aria-selected'), 'true');
    await search.press('Enter'); assert.equal(await search.inputValue(), first); assert.equal(await f.page.locator('tr[data-expense-id]').count(), 1);
    await search.fill('No matching expense'); assert.equal(await f.page.locator('#expenseSearchOptions').getByRole('option').count(), 0); assert.match(await f.page.locator('#expenseSearchHint').innerText(), /No hay sugerencias/);
    await search.press('Escape'); assert.equal(await search.inputValue(), 'No matching expense'); assert.equal(await search.getAttribute('aria-expanded'), 'false');
    await f.page.getByRole('button', { name: 'Limpiar', exact: true }).click(); assert.equal(await search.inputValue(), ''); assert.equal(await f.page.locator('tr[data-expense-id]').count(), 3);
    assert.equal(writes, 0); assert.equal(JSON.stringify((await f.request('/api/expenses')).body.data), before);
  } finally { await f.close(); }
});

test('expense search covers nonvisible pages, resets per community and blocks stale suggestions until refresh recovers', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let fail = false;
  try {
    for (let index = 0; index < 25; index++) assert.equal((await f.request('/api/expenses', 'POST', { ...f.data, description: 'Search fixture ' + index })).status, 201);
    await f.page.evaluate(async () => { await (window as any).loadExpenses(); });
    const search = f.page.locator('#filterText'); await search.focus();
    assert.equal(await f.page.locator('#expenseSearchOptions [role="option"]').count(), 20); assert.match(await f.page.locator('#expenseSearchHint').innerText(), /20 de/);
    await search.fill('Search fixture 24'); await f.page.getByRole('option', { name: 'Descripción: Search fixture 24', exact: true }).click();
    assert.equal(await f.page.locator('tr[data-expense-id]').count(), 1); assert.match(await f.page.locator('#expensesTableBody').innerText(), /Search fixture 24/);
    const registered = await f.request('/api/communities', 'POST', { name: 'Independent expense search fixture', type: 'houses', unit_count: 1 }); assert.equal(registered.status, 201);
    const other = registered.body.data.community.id; assert.equal((await f.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    await f.page.goto(f.app.base + '/pages/egresos.html?community_id=' + other); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
    await search.focus(); assert.equal(await f.page.locator('#expenseSearchOptions [role="option"]').count(), 0); assert.match(await f.page.locator('#expenseSearchHint').innerText(), /No hay egresos/);
    assert.equal((await f.request('/api/providers', 'POST', { rut: 'other-search-provider', name: 'Other-only supplier' }, undefined, other)).status, 201);
    const category = (await f.request('/api/expense-categories', 'GET', undefined, undefined, other)).body.data[0].id;
    assert.equal((await f.request('/api/expenses', 'POST', { ...f.data, provider_rut: 'other-search-provider', category_id: category, description: 'Other-only expense' }, undefined, other)).status, 201);
    await f.page.evaluate(async () => { await (window as any).loadExpenses(); }); await search.focus();
    assert.doesNotMatch(await f.page.locator('#expenseSearchOptions').innerText(), /Search fixture|Isolated expense supplier/);
    await f.page.route('**/api/expenses', async route => { if (fail && route.request().method() === 'GET') await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated search read failure' }) }); else await route.continue(); });
    await search.fill('Other-only'); fail = true; await f.page.evaluate(async () => { await (window as any).loadExpenses(); });
    assert.equal(await search.getAttribute('aria-expanded'), 'false'); assert.equal(await search.isDisabled(), true);
    assert.equal(await f.page.locator('#expenseSearchToggle').isDisabled(), true); assert.equal(await search.inputValue(), 'Other-only');
    fail = false; await f.page.locator('#refreshExpensesBtn').click(); await f.page.waitForFunction(() => document.getElementById('expensesStatus')?.dataset.state === 'ready');
    assert.equal(await search.isEnabled(), true); await search.focus(); assert.match(await f.page.locator('#expenseSearchOptions').innerText(), /Other-only/);
    assert.equal((await f.request('/api/expenses/summary')).body.data.count, 25); assert.equal((await f.request('/api/expenses/summary', 'GET', undefined, undefined, other)).body.data.count, 1);
  } finally { await f.close(); }
});
