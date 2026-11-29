import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
let uploadDir: string;
const previousUploadDir = process.env.UPLOAD_DIR;
before(async () => {
  const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir();
  await mkdir(root, { recursive: true }); uploadDir = await mkdtemp(path.join(root, 'condominio-payment-safety-'));
  process.env.UPLOAD_DIR = uploadDir;
  if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => {
  await browser?.close(); await rm(uploadDir, { recursive: true, force: true });
  if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = previousUploadDir;
});

async function apiFixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Payment safety fixture', type: 'houses', unit_count: 2 }); assert.equal(configured.status, 200);
  const community = configured.body.data.community.id; const property = configured.body.data.units[0].id;
  async function request(url: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': community, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json(), headers: response.headers };
  }
  const charge = await request('/api/charges', 'POST', { property_id: property, period: '2099-01', amount: 10000, due_date: '2099-01-31' }); assert.equal(charge.status, 201);
  return { database, app, community, property, properties: configured.body.data.units, charge: charge.body.data, request,
    payment: { property_id: property, amount: 2000, payment_date: '2099-01-10', method: 'efectivo', reference: 'Payment safety regression', details: [{ charge_id: charge.body.data.id, amount: 2000 }] },
    close: async () => { await app.close(); await database.close(); } };
}

async function fixture() {
  const f = await apiFixture();
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  await page.goto(f.app.base + '/pages/payments.html?community_id=' + f.community);
  await page.waitForFunction(id => !!document.querySelector(`#paymentPropertyId option[value="${id}"]`), f.property);
  return { ...f, context, page, close: async () => { await context.close(); await f.close(); } };
}

async function fillPayment(f: Awaited<ReturnType<typeof fixture>>, amount = '2000') {
  await f.page.getByRole('button', { name: 'Nuevo Pago', exact: true }).click();
  await f.page.locator('#paymentPropertyId').selectOption(f.property);
  await f.page.locator(`#charge_${f.charge.id}`).check(); await f.page.locator('#paymentAmount').fill(amount);
  await f.page.locator('#paymentDate').fill('2099-01-10'); await f.page.locator('#paymentMethod').selectOption('efectivo');
  await f.page.locator('#paymentReference').fill('Payment safety regression');
}

async function resident(f: Awaited<ReturnType<typeof apiFixture>>, role = 'user') {
  const email = `payment-safety-${randomUUID()}@example.invalid`; const password = 'Payment-safety-initial-2026';
  const created = await f.request('/api/users', 'POST', { email, password, full_name: 'Payment safety account', role,
    community_ids: [f.community], property_ids: [f.property] }); assert.equal(created.status, 201, JSON.stringify(created.body));
  const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200); const initial = await login.json();
  const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: login.headers.get('set-cookie')!.split(';')[0],
    'Content-Type': 'application/json', 'X-CSRF-Token': initial.data.csrfToken }, body: JSON.stringify({ currentPassword: password, newPassword: 'Payment-safety-changed-2026' }) });
  assert.equal(changed.status, 200); const session = await changed.json(); const cookie = changed.headers.get('set-cookie')!.split(';')[0];
  const request = async (url: string, method = 'GET', body?: unknown, key = randomUUID()) => {
    const response = await fetch(f.app.base + url, { method, headers: { Cookie: cookie, 'X-CSRF-Token': session.data.csrfToken,
      'Content-Type': 'application/json', 'X-Community-ID': f.community, 'Idempotency-Key': key }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  return { id: created.body.data.id, cookie, request };
}

test('schema 6 payment creation requires a valid operation key and never trusts body approval or identity', async () => {
  const f = await apiFixture();
  try {
    for (const key of [undefined, '', 'not-a-uuid']) {
      const response = await fetch(f.app.base + '/api/payments', { method: 'POST', headers: {
        Cookie: f.app.cookie, 'X-CSRF-Token': f.app.csrfToken, 'X-Community-ID': f.community, 'Content-Type': 'application/json',
        ...(key === undefined ? {} : { 'Idempotency-Key': key }) }, body: JSON.stringify(f.payment) });
      assert.equal(response.status, 400); assert.equal((await response.json()).code, key === undefined ? 'IDEMPOTENCY_KEY_REQUIRED' : 'INVALID_IDEMPOTENCY_KEY');
    }
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 0);
    const created = await f.request('/api/payments', 'POST', { ...f.payment, status: 'approved', created_by: randomUUID() });
    assert.equal(created.status, 201, JSON.stringify(created.body)); assert.equal(created.body.data.status, 'pending'); assert.equal(created.body.data.created_by, f.app.adminId);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 10000);
  } finally { await f.close(); }
});

test('concurrent same-key API submissions and a fresh app return one payment, one allocation and one creation audit', async () => {
  const f = await apiFixture(); let next: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const key = randomUUID(); const headers = { 'Idempotency-Key': key };
    const results = await Promise.all(Array.from({ length: 3 }, () => f.request('/api/payments', 'POST', f.payment, headers)));
    for (const result of results) assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(new Set(results.map(result => result.body.data.id)).size, 1);
    assert.equal(results.filter(result => result.body.idempotencyReplayed).length, 2);
    for (const result of results.filter(result => result.body.idempotencyReplayed)) assert.equal(result.headers.get('Idempotency-Replayed'), 'true');
    const id = results[0].body.data.id;
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payment_details'))[0].count, 1);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payments' AND action='INSERT'"))[0].count, 1);
    assert.equal((await f.request('/api/payments/' + id + '/approve', 'POST')).status, 200);
    next = await startTestApp(f.database);
    const replay = await fetch(next.base + '/api/payments', { method: 'POST', headers: { Cookie: f.app.cookie, 'X-CSRF-Token': f.app.csrfToken,
      'X-Community-ID': f.community, 'Content-Type': 'application/json', 'Idempotency-Key': key.toUpperCase() }, body: JSON.stringify(f.payment) });
    const result = await replay.json(); assert.equal(replay.status, 201, JSON.stringify(result));
    assert.equal(result.data.id, id); assert.equal(result.idempotencyReplayed, true); assert.equal(result.data.status, 'approved');
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 8000);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
  } finally { await next?.close(); await f.close(); }
});

test('a reused payment key rejects changed data or allocations, never transfers a unit and never resurrects an archived payment', async () => {
  const f = await apiFixture();
  try {
    const headers = { 'Idempotency-Key': randomUUID() }; const created = await f.request('/api/payments', 'POST', f.payment, headers);
    assert.equal(created.status, 201); const id = created.body.data.id;
    for (const changed of [{ amount: 3000 }, { reference: 'Changed reference' }, { details: [] }, { property_id: f.properties[1].id }]) {
      const conflict = await f.request('/api/payments', 'POST', { ...f.payment, ...changed }, headers);
      assert.equal(conflict.status, 409, JSON.stringify(conflict.body)); assert.equal(conflict.body.code, 'IDEMPOTENCY_CONFLICT');
    }
    assert.equal((await f.request('/api/payments/' + id, 'PUT', { reference: 'Edited after creation' })).status, 200);
    assert.equal((await f.request('/api/payments', 'POST', f.payment, headers)).body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await f.request('/api/payments/' + id, 'DELETE')).status, 200);
    const archived = await f.request('/api/payments', 'POST', f.payment, headers);
    assert.equal(archived.status, 409); assert.equal(archived.body.code, 'IDEMPOTENCY_ARCHIVED');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
    assert.equal((await f.request('/api/payments')).body.data.length, 0);
  } finally { await f.close(); }
});

test('independent identical payments and identical keys belonging to different actors or communities stay independent', async () => {
  const f = await apiFixture();
  try {
    const key = randomUUID(); const first = await f.request('/api/payments', 'POST', f.payment, { 'Idempotency-Key': key });
    const second = await f.request('/api/payments', 'POST', f.payment, { 'Idempotency-Key': randomUUID() });
    const treasurer = await resident(f, 'treasurer');
    const third = await treasurer.request('/api/payments', 'POST', f.payment, key);
    for (const result of [first, second, third]) assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(new Set([first, second, third].map(result => result.body.data.id)).size, 3);
    const community = await f.request('/api/communities', 'POST', { name: 'Independent payment safety fixture', type: 'houses', unit_count: 1 }); assert.equal(community.status, 201);
    const other = community.body.data.community.id; assert.equal((await f.request(`/api/communities/${other}/prepare`, 'POST')).status, 200);
    const units = await f.request('/api/properties', 'GET', undefined, { 'X-Community-ID': other });
    const fourth = await f.request('/api/payments', 'POST', { ...f.payment, property_id: units.body.data[0].id, details: [] }, { 'Idempotency-Key': key, 'X-Community-ID': other });
    assert.equal(fourth.status, 201, JSON.stringify(fourth.body)); assert.notEqual(fourth.body.data.id, first.body.data.id);
    assert.equal(fourth.body.community_id, other);
    assert.equal((await f.request('/api/payments/' + first.body.data.id, 'GET', undefined, { 'X-Community-ID': other })).status, 404);
    assert.equal((await f.request('/api/payments')).body.data.length, 3);
    assert.equal((await f.request('/api/payments', 'GET', undefined, { 'X-Community-ID': other })).body.data.length, 1);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 10000);
  } finally { await f.close(); }
});

test('a payment allocation failure rolls back the operation and audit so the same key can retry safely', async () => {
  const f = await apiFixture();
  try {
    const headers = { 'Idempotency-Key': randomUUID() };
    const repeated = await f.request('/api/payments', 'POST', { ...f.payment, details: [f.payment.details[0], { ...f.payment.details[0], charge_id: f.charge.id.toUpperCase() }] }, headers);
    assert.equal(repeated.status, 400); assert.match(repeated.body.error, /repetirse/);
    await f.database.engine.exec(`CREATE FUNCTION public.fail_payment_allocation_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated allocation failure'; END $$;
      CREATE TRIGGER fail_payment_allocation_fixture BEFORE INSERT ON public.payment_details FOR EACH ROW EXECUTE FUNCTION public.fail_payment_allocation_fixture();`);
    assert.equal((await f.request('/api/payments', 'POST', f.payment, headers)).status, 500);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 0);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payment_details'))[0].count, 0);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='payments'"))[0].count, 0);
    await f.database.engine.exec('DROP TRIGGER fail_payment_allocation_fixture ON public.payment_details; DROP FUNCTION public.fail_payment_allocation_fixture();');
    const retried = await f.request('/api/payments', 'POST', f.payment, headers); assert.equal(retried.status, 201, JSON.stringify(retried.body));
    assert.equal(retried.body.idempotencyReplayed, undefined);
  } finally { await f.close(); }
});

test('portal payment replay rechecks current unit assignment and cannot bypass a revoked assignment', async () => {
  const f = await apiFixture();
  try {
    const user = await resident(f); const key = randomUUID();
    const first = await user.request('/api/portal/payments', 'POST', f.payment, key); assert.equal(first.status, 201, JSON.stringify(first.body));
    const replay = await user.request('/api/portal/payments', 'POST', f.payment, key); assert.equal(replay.status, 201);
    assert.equal(replay.body.idempotencyReplayed, true); assert.equal(replay.body.data.id, first.body.data.id);
    assert.equal((await f.request('/api/users/' + user.id, 'PUT', { property_ids: [] })).status, 200);
    assert.equal((await user.request('/api/portal/payments', 'POST', f.payment, key)).status, 404, 'Unassigned units must not reveal their existence');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 10000);
  } finally { await f.close(); }
});

test('three consecutive payment submissions create exactly one payment and one allocation under a delayed response', { skip: !chromePath }, async () => {
  const f = await fixture(); const { page } = f; let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  try {
    let posts = 0;
    await page.route('**/api/payments', async route => {
      if (route.request().method() === 'POST') { posts++; await held; }
      await route.continue();
    });
    await fillPayment(f);
    await page.locator('#paymentForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    assert.equal(await page.locator('#paymentSaveBtn').isDisabled(), true);
    assert.equal(await page.locator('#paymentFields').evaluate((node: HTMLFieldSetElement) => node.disabled), true);
    assert.equal(await page.locator('#paymentAmount').isDisabled(), true); assert.equal(await page.locator('#paymentCancelBtn').isDisabled(), true);
    release();
    await page.waitForFunction(() => document.getElementById('paymentModal')?.classList.contains('hidden'));
    await page.waitForLoadState('networkidle');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.payments'))[0].count, 1);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.payment_details'))[0].count, 1);
    assert.equal(posts, 1);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 10000);
  } finally { release(); await f.close(); }
});

test('a committed payment whose response is lost can be confirmed after reload without creating another, then a new identical payment is allowed', { skip: !chromePath }, async () => {
  const f = await fixture(); const keys: string[] = [];
  try {
    await f.page.route('**/api/payments', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await fillPayment(f); await f.page.locator('#paymentSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentFormError')?.textContent?.includes('pendiente de confirmar'));
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
    assert.equal(await f.page.locator('#paymentSaveBtn').isEnabled(), true);
    const stored = await f.page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('condominio:payment-operation:')).map(key => [key, sessionStorage.getItem(key)]));
    assert.equal(stored.length, 1); assert.match(stored[0][1]!, /^[a-f0-9-]{36}$/);
    await f.page.reload(); await f.page.waitForFunction(id => !!document.querySelector(`#paymentPropertyId option[value="${id}"]`), f.property);
    await fillPayment(f); await f.page.locator('#paymentSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentModal')?.classList.contains('hidden'));
    assert.match(await f.page.locator('#paymentOperationNotice').innerText(), /ya estaba registrado/);
    assert.equal(keys[0], keys[1]); assert.equal((await f.request('/api/payments')).body.data.length, 1);
    await fillPayment(f); await f.page.locator('#paymentSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentModal')?.classList.contains('hidden'));
    assert.notEqual(keys[2], keys[0]); assert.equal((await f.request('/api/payments')).body.data.length, 2);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 10000);
  } finally { await f.close(); }
});

test('changing a draft after a lost response and reload preserves its operation and rejects an accidental duplicate', { skip: !chromePath }, async () => {
  const f = await fixture(); const keys: string[] = [];
  try {
    await f.page.route('**/api/payments', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await fillPayment(f); await f.page.locator('#paymentSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentFormError')?.textContent?.includes('pendiente de confirmar'));
    const invalid = await f.page.evaluate(async property => {
      const service = (window as any).api || (0, eval)('api');
      try { await service.request('/payments', { method: 'POST', body: JSON.stringify({ property_id: property, amount: 0 }) }); }
      catch (error: any) { return error.responseStatus; }
    }, f.property);
    assert.equal(invalid, 400);
    assert.equal(await f.page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('condominio:payment-operation:')).length), 1, 'A validation failure cannot erase the identity of a previously uncertain operation');
    await f.page.reload(); await f.page.waitForFunction(id => !!document.querySelector(`#paymentPropertyId option[value="${id}"]`), f.property);
    await fillPayment(f, '3000'); await f.page.locator('#paymentSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentFormError')?.textContent?.includes('otros datos'));
    assert.equal(keys[0], keys[1]); assert.equal(keys[0], keys[2]); assert.equal((await f.request('/api/payments')).body.data.length, 1);
    assert.equal((await f.request('/api/payments')).body.data[0].amount, 2000);
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('#paymentCancelBtn').click();
    f.page.once('dialog', dialog => dialog.dismiss()); await f.page.locator('#paymentResolveBtn').click();
    assert.equal(await f.page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('condominio:payment-operation:')).length), 1);
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('#paymentResolveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentResolveBtn')?.hidden);
    assert.equal(await f.page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('condominio:payment-operation:')).length), 0);
    assert.equal((await f.request('/api/payments')).body.data.length, 1, 'Acknowledgement must not create, remove or edit payments');
    assert.equal((await f.request('/api/payments')).body.data[0].amount, 2000);
  } finally { await f.close(); }
});

test('a failed list refresh after a successful save reports saved and never sends another creation', { skip: !chromePath }, async () => {
  const f = await fixture(); let posts = 0; let committed = false;
  let releaseRefresh!: () => void; const held = new Promise<void>(resolve => { releaseRefresh = resolve; });
  let observeRefresh!: () => void; const refreshing = new Promise<void>(resolve => { observeRefresh = resolve; });
  try {
    await f.page.route('**/api/payments', async route => {
      if (route.request().method() === 'POST') { posts++; const response = await route.fetch(); committed = true; await route.fulfill({ response }); }
      else if (committed) { observeRefresh(); await held; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated refresh failure' }) }); }
      else await route.continue();
    });
    await fillPayment(f); await f.page.locator('#paymentSaveBtn').click();
    await refreshing;
    assert.equal(await f.page.locator('#newPaymentBtn').isDisabled(), true, 'The previous handler must not unlock a new form during its refresh');
    await f.page.evaluate(() => (window as any).openPaymentModal());
    assert.equal(await f.page.locator('#paymentModal').evaluate(node => node.classList.contains('hidden')), true);
    releaseRefresh();
    await f.page.waitForFunction(() => document.getElementById('paymentOperationNotice')?.textContent?.includes('No se pudo actualizar'));
    const notice = await f.page.locator('#paymentOperationNotice').innerText(); assert.match(notice, /registrado exitosamente/); assert.match(notice, /sin registrar nuevamente/);
    assert.equal(posts, 1); assert.equal((await f.request('/api/payments')).body.data.length, 1);
    assert.equal(await f.page.locator('#paymentModal').evaluate(node => node.classList.contains('hidden')), true);
  } finally { releaseRefresh(); await f.close(); }
});

test('the shared API coalesces simultaneous identical JSON writes outside payments but allows a later deliberate write', { skip: !chromePath }, async () => {
  const f = await fixture(); let posts = 0;
  try {
    await f.page.route('**/api/providers', async route => { if (route.request().method() === 'POST') { posts++; await new Promise(resolve => setTimeout(resolve, 100)); } await route.continue(); });
    const results = await f.page.evaluate(async () => {
      const service = (window as any).api || (0, eval)('api');
      return Promise.all(Array.from({ length: 3 }, () => service.request('/providers', { method: 'POST', body: JSON.stringify({ rut: 'payment-safety-provider', name: 'Isolated provider' }) })));
    });
    assert.equal(results.length, 3); assert.equal(posts, 1); for (const result of results) assert.equal(result.success, true);
    const retry = await f.page.evaluate(async () => {
      const service = (window as any).api || (0, eval)('api');
      return service.request('/providers', { method: 'POST', body: JSON.stringify({ rut: 'payment-safety-provider-2', name: 'Independent provider' }) });
    });
    assert.equal(retry.success, true); assert.equal(posts, 2);
  } finally { await f.close(); }
});

test('portal triple submission with a receipt and a lost response creates one file and one payment across a retry', { skip: !chromePath }, async () => {
  const f = await fixture(); let uploads = 0; let posts = 0;
  try {
    const user = await resident(f); const [name, value] = user.cookie.split('=');
    await f.context.clearCookies(); await f.context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
    await f.page.goto(f.app.base + '/pages/portal.html?community_id=' + f.community);
    await f.page.waitForFunction(id => !!document.querySelector(`#myProperty option[value="${id}"]`), f.property);
    await f.page.route('**/api/upload', async route => { uploads++; await new Promise(resolve => setTimeout(resolve, 150)); await route.continue(); });
    await f.page.route('**/api/portal/payments', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      posts++; if (posts === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await f.page.locator('#myProperty').selectOption(f.property); await f.page.locator('#myChargeChoices input').check();
    await f.page.locator('#myAmount').fill('2000'); await f.page.locator('#myPaymentDate').fill('2099-01-10');
    await f.page.locator('#myMethod').selectOption('efectivo');
    await f.page.locator('#myReceipt').setInputFiles({ name: 'receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nPayment safety fixture\n%%EOF') });
    await f.page.locator('#portalPaymentForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    await f.page.waitForFunction(() => document.getElementById('portalPaymentError')?.textContent?.includes('Reintente este mismo'));
    assert.equal(uploads, 1); assert.equal(posts, 1);
    await f.page.locator('#portalPaymentForm button[type="submit"]').click();
    await f.page.waitForFunction(() => document.querySelectorAll('#myPaymentsBody tr').length === 1 && document.getElementById('myPaymentsBody')?.textContent?.includes('Pendiente'));
    await f.page.waitForLoadState('networkidle');
    assert.equal(uploads, 1); assert.equal(posts, 2);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payment_details'))[0].count, 1);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 10000);
  } finally { await f.close(); }
});

test('payment edit, approval, rejection and deletion each accept one in-flight action and preserve approved-only balances', { skip: !chromePath }, async () => {
  const f = await fixture(); const calls: Record<string, number> = {};
  try {
    const created = await f.request('/api/payments', 'POST', f.payment); assert.equal(created.status, 201); const id = created.body.data.id;
    await f.page.reload(); await f.page.waitForSelector(`tr[data-payment-id="${id}"]`);
    f.page.on('dialog', dialog => dialog.accept(dialog.type() === 'prompt' ? 'Payment safety rejection' : undefined));
    await f.page.route('**/api/payments/**', async route => {
      const request = route.request(); if (request.method() !== 'GET') {
        const key = request.method() + ' ' + new URL(request.url()).pathname; calls[key] = (calls[key] || 0) + 1;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      await route.continue();
    });
    await f.page.evaluate(async id => { const app = window as any; await Promise.all([app.approvePayment(id), app.approvePayment(id), app.approvePayment(id)]); }, id);
    assert.equal(calls['POST /api/payments/' + id + '/approve'], 1);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 8000);
    await f.page.locator(`tr[data-payment-id="${id}"] button[title="Editar"]`).click();
    await f.page.waitForFunction(() => !document.getElementById('paymentModal')?.classList.contains('hidden'));
    await f.page.waitForFunction(() => !(document.getElementById('paymentSaveBtn') as HTMLButtonElement).disabled);
    await f.page.locator('#paymentAmount').fill('1000');
    await f.page.locator('#paymentForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    await f.page.waitForFunction(() => document.getElementById('paymentModal')?.classList.contains('hidden'));
    await f.page.waitForLoadState('networkidle');
    assert.equal(calls['PUT /api/payments/' + id], 1);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 9000);
    await f.page.evaluate(async id => { const app = window as any; await Promise.all([app.rejectPayment(id), app.rejectPayment(id), app.rejectPayment(id)]); }, id);
    assert.equal(calls['POST /api/payments/' + id + '/reject'], 1);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 10000);
    await f.page.evaluate(async id => { const app = window as any; await Promise.all([app.deletePayment(id), app.deletePayment(id), app.deletePayment(id)]); }, id);
    assert.equal(calls['DELETE /api/payments/' + id], 1);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
    assert.equal((await f.request('/api/payments')).body.data.length, 0);
    assert.equal((await f.request('/api/charges/' + f.charge.id)).body.data.balance, 10000);
  } finally { await f.close(); }
});

test('payment creation fails closed before any POST if the browser cannot retain the operation across reloads', { skip: !chromePath }, async () => {
  const f = await fixture(); let posts = 0;
  try {
    await f.page.route('**/api/payments', async route => { if (route.request().method() === 'POST') posts++; await route.continue(); });
    await fillPayment(f);
    await f.page.evaluate(() => {
      const original = Storage.prototype.setItem; (window as any).__restorePaymentStorage = () => { Storage.prototype.setItem = original; };
      Storage.prototype.setItem = function(key: string, value: string) {
        if (key.startsWith('condominio:payment-operation:')) throw new DOMException('Isolated storage failure', 'SecurityError');
        return original.call(this, key, value);
      };
    });
    await f.page.locator('#paymentSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentFormError')?.textContent?.includes('No se envió esta solicitud'));
    assert.equal(posts, 0); assert.equal(await f.page.locator('#paymentSaveBtn').isEnabled(), true);
    assert.equal((await f.request('/api/payments')).body.data.length, 0);
    await f.page.evaluate(() => (window as any).__restorePaymentStorage());
    await f.page.locator('#paymentSaveBtn').click(); await f.page.waitForFunction(() => document.getElementById('paymentModal')?.classList.contains('hidden'));
    assert.equal(posts, 1); assert.equal((await f.request('/api/payments')).body.data.length, 1);
  } finally { await f.close(); }
});

test('editing only a payment reference preserves allocation UUIDs, amounts, advances and per-period balances', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    const second = await f.request('/api/charges', 'POST', { property_id: f.property, period: '2099-02', amount: 7000, due_date: '2099-02-28' }); assert.equal(second.status, 201);
    const created = await f.request('/api/payments', 'POST', { ...f.payment, details: [{ charge_id: f.charge.id, amount: 500 }, { charge_id: second.body.data.id, amount: 1000 }] });
    assert.equal(created.status, 201); const id = created.body.data.id;
    assert.equal((await f.request('/api/payments/' + id + '/approve', 'POST')).status, 200);
    const original = (await f.request('/api/payments/' + id)).body.data;
    const details = (p: any) => p.payment_details.map((d: any) => [d.id, d.charge_id, d.amount]).sort();
    const balances = async () => (await f.request('/api/charges')).body.data.map((c: any) => [c.id, c.paid_amount, c.balance, c.status]).sort();
    const before = await balances(); let payload: any;
    await f.page.route('**/api/payments/' + id, async route => { if (route.request().method() === 'PUT') payload = route.request().postDataJSON(); await route.continue(); });
    await f.page.reload(); await f.page.locator(`tr[data-payment-id="${id}"] button[title="Editar"]`).click();
    await f.page.waitForSelector('#pendingChargesList input:checked');
    await f.page.locator('#paymentReference').fill('Reference-only correction'); await f.page.locator('#paymentSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentModal')?.classList.contains('hidden'));
    const saved = (await f.request('/api/payments/' + id)).body.data;
    assert.deepEqual(details(saved), details(original)); assert.deepEqual(await balances(), before);
    assert.equal(saved.amount, 2000); assert.equal(saved.status, 'approved'); assert.equal(saved.reference, 'Reference-only correction');
    assert.equal(Object.hasOwn(payload, 'details'), false, 'Untouched allocations must not be replaced by an incidental edit');
  } finally { await f.close(); }
});

test('editing a historical payment retains its inactive unit UUID without offering it for a new payment', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    const created = await f.request('/api/payments', 'POST', f.payment); assert.equal(created.status, 201); const id = created.body.data.id;
    assert.equal((await f.request('/api/properties/' + f.property, 'PUT', { active: false })).status, 200);
    await f.page.reload(); await f.page.waitForSelector(`tr[data-payment-id="${id}"]`);
    assert.equal(await f.page.locator(`#paymentPropertyId option[value="${f.property}"]`).count(), 0);
    let fail = true;
    await f.page.route('**/api/payments/' + id, async route => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch(); const body = await response.json();
      // A previous compatible backend may not supply the combined charge snapshot.
      delete body.data.available_charges; await route.fulfill({ response, json: body });
    });
    await f.page.route('**/api/charges/property/' + f.property, async route => {
      if (fail) { fail = false; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated charge read failure' }) }); }
      else await route.continue();
    });
    await f.page.locator(`tr[data-payment-id="${id}"] button[title="Editar"]`).click();
    await f.page.waitForFunction(() => !document.getElementById('paymentModal')?.classList.contains('hidden'));
    await f.page.waitForFunction(() => !!(document.getElementById('paymentPropertyId') as HTMLSelectElement).value);
    assert.equal(await f.page.locator('#paymentPropertyId').inputValue(), f.property);
    assert.equal(await f.page.locator('#paymentPropertyId').isDisabled(), true);
    await f.page.getByRole('button', { name: 'Reintentar cobros', exact: true }).waitFor();
    assert.equal(await f.page.locator('#paymentSaveBtn').isDisabled(), true);
    await f.page.getByRole('button', { name: 'Reintentar cobros', exact: true }).click();
    await f.page.locator('#paymentReference').fill('Historical unit retained'); await f.page.locator('#paymentSaveBtn').click();
    await f.page.waitForFunction(() => document.getElementById('paymentModal')?.classList.contains('hidden'));
    const saved = (await f.request('/api/payments/' + id)).body.data; assert.equal(saved.property_id, f.property); assert.equal(saved.amount, 2000);
    await f.page.locator('#newPaymentBtn').click(); assert.equal(await f.page.locator(`#paymentPropertyId option[value="${f.property}"]`).count(), 0);
  } finally { await f.close(); }
});

test('payment filtering survives a deletion on the last page and empty results reset pagination', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    for (let index = 0; index < 7; index++) assert.equal((await f.request('/api/payments', 'POST', { ...f.payment, reference: 'Independent fixture ' + index })).status, 201);
    const payments = (await f.request('/api/payments')).body.data;
    assert.equal((await f.request('/api/payments/' + payments[0].id + '/reject', 'POST', { reason: 'Isolated rejection' })).status, 200);
    await f.page.reload(); await f.page.waitForSelector('tr[data-payment-id]');
    await f.page.locator('#filterStatus').selectOption('pending'); await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await f.page.evaluate(() => (window as any).changePage(2));
    const last = f.page.locator('#paymentsTableBody tr[data-payment-id]'); assert.equal(await last.count(), 1);
    f.page.once('dialog', dialog => dialog.accept()); await last.locator('button[title="Eliminar"]').click();
    await f.page.waitForFunction(() => document.getElementById('paginationInfo')?.textContent?.includes('1-5 de 5'));
    assert.equal(await f.page.locator('#filterStatus').inputValue(), 'pending'); assert.equal(await f.page.locator('#paymentsTableBody tr[data-payment-id]').count(), 5);
    assert.doesNotMatch(await f.page.locator('#paymentsTableBody').innerText(), /Rechazado/);
    await f.page.locator('#filterProperty').fill('No matching unit'); await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await f.page.locator('#paginationInfo').innerText(), 'Sin registros'); assert.equal(await f.page.locator('#paginationControls button').count(), 0);
  } finally { await f.close(); }
});

test('payment details show scoped receipt, allocations and advance safely without any mutation', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    const form = new FormData(); form.append('folder', 'receipts'); form.append('file', new Blob(['%PDF-1.7\nPayment review fixture\n%%EOF'], { type: 'application/pdf' }), 'receipt.pdf');
    const uploaded = await f.app.fetch('/api/upload', { method: 'POST', headers: { 'X-Community-ID': f.community }, body: form }); assert.equal(uploaded.status, 201);
    const receipt = await uploaded.json();
    const created = await f.request('/api/payments', 'POST', { ...f.payment, reference: '<img src=x onerror="window.__paymentXss=1">', receipt_url: receipt.fileUrl,
      details: [{ charge_id: f.charge.id, amount: 500 }] }); assert.equal(created.status, 201); const id = created.body.data.id;
    await f.page.reload(); await f.page.waitForSelector(`tr[data-payment-id="${id}"]`);
    assert.equal(await f.page.locator('#paymentDetailsModal').count(), 1);
    await f.page.route('**/api/**', async route => { if (!['GET','HEAD','OPTIONS'].includes(route.request().method())) writes++; await route.continue(); });
    await f.page.locator(`tr[data-payment-id="${id}"] button[title="Ver"]`).click(); await f.page.waitForSelector('#paymentDetailsModal:not(.hidden)');
    await f.page.locator('#paymentDetailAllocated').waitFor();
    assert.equal(await f.page.locator('#paymentDetailsModal').getAttribute('role'), 'dialog');
    assert.match(await f.page.locator('#paymentDetailsContent').innerText(), /<img src=x/);
    assert.equal(await f.page.locator('#paymentDetailAllocated').innerText(), '$500'); assert.equal(await f.page.locator('#paymentDetailAdvance').innerText(), '$1.500');
    const link = await f.page.getByRole('link', { name: 'Adjunto bancario original', exact: true }).getAttribute('href'); assert.ok(link);
    assert.equal(new URL(link, f.app.base).searchParams.get('community_id'), f.community);
    assert.equal((await f.app.fetch(link, { headers: { 'X-Community-ID': f.community } })).status, 200);
    await f.page.locator('#paymentDetailsReceipt').click();
    await f.page.waitForFunction(() => !(document.getElementById('downloadDocumentPreview') as HTMLButtonElement).disabled);
    assert.match(await f.page.locator('#documentPreviewTitle').innerText(), /Comprobante de registro de pago/);
    await f.page.keyboard.press('Escape'); assert.equal(await f.page.locator('#paymentDetailsModal').isVisible(), true);
    assert.equal(await f.page.evaluate(() => (window as any).__paymentXss), undefined); assert.equal(writes, 0);
    await f.page.keyboard.press('Escape'); assert.equal(await f.page.locator('#paymentDetailsModal').evaluate(node => node.classList.contains('hidden')), true);
    assert.equal((await f.request('/api/payments/' + id)).body.data.status, 'pending');
  } finally { await f.close(); }
});
