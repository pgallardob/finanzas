import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';
import type { Queryable } from '../scr/config/database.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
const pdf = Buffer.from('%PDF-1.7\nIsolated certificate review\n%%EOF');
const file = { name: 'review-certificate.pdf', mimeType: 'application/pdf', buffer: pdf };
let browser: Browser;
let uploadDir: string;
const previousUploadDir = process.env.UPLOAD_DIR;
before(async () => {
  const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir();
  await mkdir(root, { recursive: true }); uploadDir = await mkdtemp(path.join(root, 'condominio-certificate-review-'));
  process.env.UPLOAD_DIR = uploadDir;
  if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => {
  await browser?.close(); await rm(uploadDir, { recursive: true, force: true });
  if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = previousUploadDir;
});

async function fixture(database = new TestDatabase()) {
  await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Isolated certificate community', type: 'houses', unit_count: 12 });
  assert.equal(configured.status, 200); const community = configured.body.data.community.id; const properties = configured.body.data.units;
  const request = async (url: string, method = 'GET', body?: unknown, key?: string, scope = community) => {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope,
      ...(key ? { 'Idempotency-Key': key } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  const upload = async (key?: string, bytes = pdf, name = file.name, mime = file.mimeType, scope = community) => {
    const form = new FormData(); form.set('folder', 'certificates'); form.set('file', new Blob([bytes], { type: mime }), name);
    const response = await app.fetch('/api/upload', { method: 'POST', headers: { 'X-Community-ID': scope, ...(key ? { 'Idempotency-Key': key } : {}) }, body: form });
    return { status: response.status, body: await response.json() };
  };
  const publish = (fileId: string, key?: string, extra: Record<string, unknown> = {}) => request('/api/certificates', 'POST', {
    property_id: properties[0].id, file_id: fileId, title: 'Isolated residency certificate', certificate_type: 'residency', ...extra
  }, key);
  return { database, app, community, properties, request, upload, publish, close: async () => { await app.close(); await database.close(); } };
}
async function uiFixture() {
  const f = await fixture(); const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async () => { await page.goto(f.app.base + '/pages/certificate-archive.html?community_id=' + f.community); await page.waitForLoadState('networkidle'); };
  const fill = async () => {
    await page.locator('#legacyCertificates').evaluate((element: HTMLDetailsElement) => { element.open = true; });
    await page.locator('#certificateProperty').selectOption(f.properties[0].id);
    await page.locator('#certificateType').selectOption('residency'); await page.locator('#certificateTitle').fill('Isolated residency certificate');
    await page.locator('#certificateFile').setInputFiles(file);
  };
  return { ...f, page, context, goto, fill, close: async () => { await page.unrouteAll({ behavior: 'wait' }); await context.close(); await f.close(); } };
}

test('certificate upload reuses its persistent operation and rejects different bytes without another file or audit', async () => {
  const f = await fixture();
  try {
    const key = randomUUID(); const first = await f.upload(key); assert.equal(first.status, 201);
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const replay = await f.upload(key); assert.equal(replay.status, 201); assert.equal(replay.body.fileId, first.body.fileId);
    assert.equal(replay.body.idempotencyReplayed, true);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
    const different = await f.upload(key, Buffer.from('%PDF-1.7\nDifferent certificate bytes\n%%EOF'));
    assert.equal(different.status, 409); assert.equal(different.body.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 1);
  } finally { await f.close(); }
});

test('keyed publication confirms one certificate and never restores a revoked certificate or accepts a changed payload', async () => {
  const f = await fixture();
  try {
    const uploaded = await f.upload(); assert.equal(uploaded.status, 201); const key = randomUUID();
    const first = await f.publish(uploaded.body.fileId, key); assert.equal(first.status, 201);
    const audit = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const replay = await f.publish(uploaded.body.fileId, key); assert.equal(replay.status, 201); assert.equal(replay.body.data.id, first.body.data.id);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
    assert.equal((await f.publish(uploaded.body.fileId, key, { title: 'Another title' })).status, 409);
    assert.equal((await f.request('/api/certificates/' + first.body.data.id + '/revoke', 'POST')).status, 200);
    assert.equal((await f.publish(uploaded.body.fileId, key)).status, 409);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 1);
    assert.equal((await f.database.query('SELECT status FROM certificates'))[0].status, 'revoked');
  } finally { await f.close(); }
});

test('repeating revocation preserves the original actor timestamp and audit history', async () => {
  const f = await fixture();
  try {
    const created = await f.publish((await f.upload()).body.fileId); assert.equal(created.status, 201);
    const endpoint = '/api/certificates/' + created.body.data.id + '/revoke'; assert.equal((await f.request(endpoint, 'POST')).status, 200);
    const row = await f.database.query('SELECT * FROM certificates'); const audit = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    assert.equal((await f.request(endpoint, 'POST')).status, 200);
    assert.deepEqual(await f.database.query('SELECT * FROM certificates'), row); assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
  } finally { await f.close(); }
});

test('certificate refresh preserves the draft file title unit type and naturally ordered choices', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.fill(); await f.page.evaluate(async () => { await loadCertificates(); });
    assert.equal(await f.page.locator('#certificateProperty').inputValue(), f.properties[0].id);
    assert.equal(await f.page.locator('#certificateType').inputValue(), 'residency');
    assert.equal(await f.page.locator('#certificateTitle').inputValue(), 'Isolated residency certificate');
    assert.equal(await f.page.locator('#certificateFile').evaluate((input: HTMLInputElement) => input.files?.[0].name), file.name);
    const labels = await f.page.locator('#certificateProperty option').allTextContents(); assert.equal(labels[0], 'Seleccione una opción');
    assert.deepEqual(labels.slice(1), [...labels.slice(1)].sort(new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true }).compare));
  } finally { await f.close(); }
});

test('publishing synchronously locks its complete draft and coalesces repeated submissions throughout upload and publication', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let uploads = 0;
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/upload', async route => { uploads++; await held; await route.continue(); });
    await f.page.locator('#certificateForm button[type="submit"]').click();
    assert.equal(await f.page.locator('#certificateTitle').isDisabled(), true); assert.equal(await f.page.locator('#certificateProperty').isDisabled(), true);
    await f.page.evaluate(() => { const form = document.getElementById('certificateForm')!; const submitter = form.querySelector('button[type="submit"]')!; for (let i = 0; i < 2; i++) form.dispatchEvent(new SubmitEvent('submit', { cancelable: true, submitter })); });
    release(); await f.page.waitForFunction(() => document.getElementById('certificatesBody')?.textContent?.includes('Publicado'));
    assert.equal(uploads, 1); assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 1);
  } finally { release(); await f.close(); }
});

test('a failed initial certificate read is explicit blocks publication and recovers without inventing an empty list', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let fail = true;
  try {
    await f.page.route('**/api/certificates', route => fail && route.request().method() === 'GET'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated certificate query unavailable' }) }) : route.continue());
    await f.goto(); assert.equal(await f.page.evaluate(() => document.getElementById('certificateDataNotice')?.dataset.state), 'error');
    assert.equal(await f.page.locator('#certificateForm button[type="submit"]').isDisabled(), true);
    assert.doesNotMatch(await f.page.locator('#certificatesBody').innerText(), /no hay certificados/i);
    fail = false; await f.page.evaluate(async () => { await loadCertificates(); });
    assert.equal(await f.page.locator('#certificateDataNotice').getAttribute('data-state'), 'ready');
  } finally { await f.close(); }
});

test('confirmed publication is not reported as failed when refreshing the list later fails', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let fail = false;
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/certificates', async route => {
      if (route.request().method() === 'POST') { const response = await route.fetch(); fail = true; await route.fulfill({ response }); }
      else if (fail) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated refresh unavailable' }) });
      else await route.continue();
    });
    await f.page.locator('#certificateForm button[type="submit"]').click();
    await f.page.waitForFunction(() => document.getElementById('certificateOperationNotice')?.dataset.state === 'success'
      && document.getElementById('certificateDataNotice')?.dataset.state === 'error');
    assert.equal(await f.page.evaluate(() => document.getElementById('certificateOperationNotice')?.dataset.state), 'success');
    assert.match(await f.page.locator('#certificateOperationNotice').innerText(), /publicado/i);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 1);
  } finally { await f.close(); }
});

test('a lost publication response survives reload and confirms the original file and certificate without retaining form data in storage', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/certificates', async route => { if (route.request().method() === 'POST') { const response = await route.fetch(); assert.equal(response.status(), 201); await route.abort('connectionfailed'); } else await route.continue(); });
    await f.page.locator('#certificateForm button[type="submit"]').click();
    await f.page.waitForFunction(() => !!document.getElementById('certificateError')?.textContent);
    const original = await f.database.query('SELECT id,file_id FROM certificates'); assert.equal(original.length, 1);
    const stored = await f.page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(sessionStorage))));
    assert.doesNotMatch(stored, /Isolated residency certificate|review-certificate\.pdf|%PDF/);
    await f.page.unrouteAll({ behavior: 'wait' }); await f.page.reload(); await f.page.waitForLoadState('networkidle'); await f.fill();
    const response = f.page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/certificates'));
    await f.page.locator('#certificateForm button[type="submit"]').click(); assert.equal((await response).status(), 201);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 1);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 1);
    assert.deepEqual(await f.database.query('SELECT id,file_id FROM certificates'), original);
  } finally { await f.close(); }
});

test('blocked attempt storage prevents certificate upload and publication before either request is sent', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let writes = 0;
  try {
    await f.goto(); await f.fill();
    await f.page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('Isolated blocked storage'); }; });
    f.page.on('request', request => { if (request.method() === 'POST' && /\/api\/(upload|certificates)$/.test(request.url())) writes++; });
    await f.page.locator('#certificateForm button[type="submit"]').click(); await f.page.waitForLoadState('networkidle');
    await f.page.waitForFunction(() => !!document.getElementById('certificateError')?.textContent);
    assert.equal(writes, 0); assert.match(await f.page.locator('#certificateError').innerText(), /almacenamiento|conservar la clave/i);
  } finally { await f.close(); }
});

test('certificate uploads reject image signatures and publication rejects nonlocal foreign-folder or inactive-unit references', async () => {
  const f = await fixture();
  try {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
    assert.equal((await f.upload(randomUUID(), png, 'image.png', 'image/png')).status, 400);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 0);
    const uploaded = await f.upload(); assert.equal(uploaded.status, 201);
    await f.database.query('UPDATE properties SET active=false WHERE id=$1', [f.properties[0].id]);
    assert.equal((await f.publish(uploaded.body.fileId, randomUUID())).status, 404);
    await f.database.query('UPDATE properties SET active=true WHERE id=$1', [f.properties[0].id]);
    await f.database.query("UPDATE files SET bucket='external' WHERE id=$1", [uploaded.body.fileId]);
    assert.equal((await f.publish(uploaded.body.fileId, randomUUID())).status, 400);
    await f.database.query("UPDATE files SET bucket='local',path=$2 WHERE id=$1", [uploaded.body.fileId, 'receipts/' + randomUUID() + '.pdf']);
    assert.equal((await f.publish(uploaded.body.fileId, randomUUID())).status, 400);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 0);
  } finally { await f.close(); }
});

test('concurrent publication and another app instance confirm the same certificate with one creation audit', async () => {
  const f = await fixture(); let second: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const uploaded = await f.upload(); const key = randomUUID();
    const responses = await Promise.all(Array.from({ length: 3 }, () => f.publish(uploaded.body.fileId, key)));
    for (const response of responses) assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(new Set(responses.map(response => response.body.data.id)).size, 1);
    assert.equal(responses.filter(response => response.body.idempotencyReplayed).length, 2);
    second = await startTestApp(f.database);
    const response = await f.app.fetch(second.base + '/api/certificates', { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-Community-ID': f.community, 'Idempotency-Key': key
    }, body: JSON.stringify({ property_id: f.properties[0].id, file_id: uploaded.body.fileId, title: 'Isolated residency certificate', certificate_type: 'residency' }) });
    assert.equal(response.status, 201); assert.equal((await response.json()).data.id, responses[0].body.data.id);
    assert.equal((await f.database.query("SELECT count(*)::integer AS count FROM audit_logs WHERE table_name='certificates' AND action='INSERT'"))[0].count, 1);
  } finally { await second?.close(); await f.close(); }
});

async function anotherCommunity(f: Awaited<ReturnType<typeof fixture>>) {
  const registered = await f.request('/api/communities', 'POST', { name: 'Other isolated certificate community', type: 'houses', unit_count: 2 });
  assert.equal(registered.status, 201); const id = registered.body.data.community.id;
  assert.equal((await f.request('/api/communities/' + id + '/prepare', 'POST')).status, 200);
  const units = await f.request('/api/properties', 'GET', undefined, undefined, id); assert.equal(units.status, 200);
  return { id, units: units.body.data };
}
test('one operation key remains independent between communities and cannot copy a file or certificate to another scope', async () => {
  const f = await fixture();
  try {
    const other = await anotherCommunity(f); const key = randomUUID();
    const firstFile = await f.upload(key); const original = await f.publish(firstFile.body.fileId, key); assert.equal(original.status, 201);
    const foreign = await f.request('/api/certificates', 'POST', { property_id: other.units[0].id, file_id: firstFile.body.fileId, title: 'Foreign file rejected', certificate_type: 'residency' }, key, other.id);
    assert.equal(foreign.status, 404);
    const otherFile = await f.upload(key, pdf, file.name, file.mimeType, other.id); assert.equal(otherFile.status, 201); assert.notEqual(otherFile.body.fileId, firstFile.body.fileId);
    const created = await f.request('/api/certificates', 'POST', { property_id: other.units[0].id, file_id: otherFile.body.fileId, title: 'Other community certificate', certificate_type: 'residency' }, key, other.id);
    assert.equal(created.status, 201); assert.notEqual(created.body.data.id, original.body.data.id);
    assert.equal((await f.request('/api/certificates/' + original.body.data.id + '/revoke', 'POST', undefined, undefined, other.id)).status, 404);
    const download = await f.app.fetch('/api/certificates/' + original.body.data.id + '/download?community_id=' + other.id); assert.equal(download.status, 404);
    assert.equal((await f.request('/api/certificates')).body.data.length, 1);
  } finally { await f.close(); }
});

async function sessionFor(f: Awaited<ReturnType<typeof fixture>>, role: string, assigned = true) {
  const password = 'Certificate-review-initial-2026'; const email = 'certificate-' + randomUUID() + '@example.invalid';
  const account = await f.request('/api/users', 'POST', { full_name: 'Isolated certificate ' + role, email, password, role,
    community_ids: [f.community], property_ids: assigned ? [f.properties[0].id] : [] }); assert.equal(account.status, 201);
  const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200); const initial = await login.json();
  const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie')!.split(';')[0],
    'X-CSRF-Token': initial.data.csrfToken }, body: JSON.stringify({ currentPassword: password, newPassword: 'Certificate-review-personal-2026' }) });
  assert.equal(changed.status, 200); const cookie = changed.headers.get('set-cookie')!.split(';')[0]; const csrf = (await changed.json()).data.csrfToken;
  const request = (url: string, method = 'GET', body?: unknown, key?: string) => fetch(f.app.base + url, { method, headers: { Cookie: cookie, 'X-CSRF-Token': csrf,
    'X-Community-ID': f.community, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { id: account.body.data.id, cookie, request };
}
test('certificate type ownership resident assignment and revocation guards remain enforced at all download routes', async () => {
  const f = await fixture();
  try {
    const resident = await sessionFor(f, 'user'); const foreign = await sessionFor(f, 'user', false); const secretary = await sessionFor(f, 'secretary');
    const uploaded = await f.upload(); const administrative = await f.publish(uploaded.body.fileId, randomUUID()); assert.equal(administrative.status, 201);
    const financialFile = await f.upload(); const debt = await f.publish(financialFile.body.fileId, randomUUID(), { certificate_type: 'debt_status' }); assert.equal(debt.status, 201);
    assert.equal((await resident.request('/api/portal/certificates/' + administrative.body.data.id + '/download')).status, 200);
    assert.equal((await foreign.request('/api/portal/certificates/' + administrative.body.data.id + '/download')).status, 404);
    assert.equal((await secretary.request('/api/certificates/' + debt.body.data.id + '/download')).status, 404);
    assert.equal((await secretary.request(financialFile.body.fileUrl)).status, 404);
    assert.equal((await secretary.request('/api/certificates/' + debt.body.data.id + '/revoke', 'POST')).status, 403);
    const unassignedFile = await f.upload();
    assert.equal((await secretary.request('/api/certificates', 'POST', { property_id: f.properties[0].id, file_id: unassignedFile.body.fileId, title: 'Wrong file owner', certificate_type: 'residency' }, randomUUID())).status, 400);
    const endpoint = '/api/certificates/' + administrative.body.data.id + '/revoke'; assert.equal((await f.request(endpoint, 'POST')).status, 200);
    const original = await f.database.query('SELECT * FROM certificates WHERE id=$1', [administrative.body.data.id]); const audit = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    assert.equal((await secretary.request(endpoint, 'POST')).status, 200);
    assert.deepEqual(await f.database.query('SELECT * FROM certificates WHERE id=$1', [administrative.body.data.id]), original);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
    assert.equal((await resident.request('/api/portal/certificates/' + administrative.body.data.id + '/download')).status, 404);
    assert.equal((await resident.request(uploaded.body.fileUrl)).status, 404);
    assert.equal((await secretary.request('/api/certificates/' + administrative.body.data.id + '/download')).status, 200);
    await f.database.query('UPDATE certificates SET deleted_at=now() WHERE id=$1', [administrative.body.data.id]);
    assert.equal((await secretary.request(uploaded.body.fileUrl)).status, 404);
  } finally { await f.close(); }
});

class LateFailureDatabase extends TestDatabase {
  fail = false;
  override transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T> {
    return super.transaction(client => work({ query: async (sql, values = []) => {
      const result = await client.query(sql, values);
      if (this.fail && sql.startsWith('INSERT INTO certificates')) { this.fail = false; throw new Error('Isolated failure after certificate insertion'); }
      return result;
    } }));
  }
}
test('late certificate failure rolls back publication and audit while preserving the uploaded file for the same retry', async () => {
  const database = new LateFailureDatabase(); const f = await fixture(database);
  try {
    const key = randomUUID(); const uploaded = await f.upload(key); const audit = await database.query('SELECT * FROM audit_logs ORDER BY id'); database.fail = true;
    assert.equal((await f.publish(uploaded.body.fileId, key)).status, 500);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 0);
    assert.deepEqual(await database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
    const replay = await f.upload(key); assert.equal(replay.body.fileId, uploaded.body.fileId);
    assert.equal((await f.publish(replay.body.fileId, key)).status, 201);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 1);
  } finally { await f.close(); }
});

test('certificate filters pagination CSV and printing cover all matching metadata safely without any business writes', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let writes = 0; const errors: string[] = []; f.page.on('pageerror', error => errors.push(error.message));
  try {
    for (let i = 0; i < 7; i++) {
      const row = await f.publish((await f.upload()).body.fileId, randomUUID(), { title: i === 0 ? '=SUM(1;2)' : 'Certificate filter ' + i }); assert.equal(row.status, 201);
      if (i === 6) assert.equal((await f.request('/api/certificates/' + row.body.data.id + '/revoke', 'POST')).status, 200);
    }
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id'); await f.goto();
    f.page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    assert.equal(await f.page.locator('#certificatesBody tr').count(), 5);
    await f.page.locator('#certificateFilterStatus').selectOption('issued'); await f.page.locator('#certificateFilterForm button[type="submit"]').click();
    assert.match(await f.page.locator('#certificatePaginationInfo').innerText(), /de 6 certificados/);
    await f.page.locator('#certificatePagination').getByRole('button', { name: 'Siguiente', exact: true }).click();
    assert.equal(await f.page.locator('#certificatesBody tr').count(), 1);
    const download = f.page.waitForEvent('download'); await f.page.locator('#exportCertificatesBtn').click(); const output = await download;
    const csv = await readFile((await output.path())!, 'utf8'); assert.equal(csv.trim().split(/\r?\n/).length, 7); assert.match(csv, /'=SUM/);
    assert.doesNotMatch(csv, /[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i);
    // Keep browser-side callbacks free of the TypeScript runner's __name helper.
    await f.page.evaluate('void (window.open = () => ({ opener: null, document: { write(html) { window.__certificatePrint = html; }, close() {} }, focus() {}, print() {} }))');
    await f.page.locator('#printCertificatesBtn').click();
    const html = await f.page.evaluate(() => (window as any).__certificatePrint);
    assert.equal(typeof html, 'string', JSON.stringify({ errors })); assert.equal((html.match(/<tbody>[\s\S]*<\/tbody>/)?.[0].match(/<tr>/g) || []).length, 6);
    assert.match(html, /P.Gallardo/); assert.match(html, /No es un certificado legal/);
    assert.deepEqual(errors, []);
    await f.page.evaluate('window.open = () => null'); await f.page.locator('#printCertificatesBtn').click();
    assert.match(await f.page.locator('#certificateOperationNotice').innerText(), /Habilite las ventanas emergentes/);
    await f.page.locator('#certificateFilterSearch').fill('No matching certificate'); assert.equal(await f.page.locator('#exportCertificatesBtn').isDisabled(), true);
    await f.page.locator('#certificateFilterForm button[type="submit"]').click(); assert.match(await f.page.locator('#certificatesBody').innerText(), /No hay certificados que coincidan/);
    assert.equal(writes, 0); assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
  } finally { await f.close(); }
});

test('failed refresh marks the last certificate snapshot unverified and denial clears its documents and draft', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let status = 503;
  try {
    assert.equal((await f.publish((await f.upload()).body.fileId)).status, 201); await f.goto(); await f.fill();
    await f.page.route('**/api/certificates', route => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated unavailable query' }) }));
    await f.page.locator('#refreshCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateDataNotice')?.dataset.state === 'error');
    assert.match(await f.page.locator('#certificatesBody').innerText(), /Isolated residency certificate/); assert.equal(await f.page.locator('#exportCertificatesBtn').isDisabled(), true);
    assert.equal(await f.page.locator('#certificatesBody a[href]').count(), 0);
    status = 403; await f.page.locator('#refreshCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateDataNotice')?.textContent?.includes('autorización'));
    assert.equal(await f.page.locator('#certificateTitle').inputValue(), ''); assert.equal(await f.page.locator('#certificatesBody a').count(), 0);
    assert.doesNotMatch(await f.page.locator('#certificatesBody').innerText(), /Isolated residency certificate/);
  } finally { await f.close(); }
});

test('a missing PDF reports a local download error without navigating away or modifying the certificate', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    const created = await f.publish((await f.upload()).body.fileId); assert.equal(created.status, 201); await f.goto();
    const originalUrl = f.page.url();
    await f.page.route('**/api/certificates/*/download*', route => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Documento no encontrado en el almacenamiento local' }) }));
    await f.page.locator('#certificatesBody a').first().click(); await f.page.waitForFunction(() => document.getElementById('certificateOperationNotice')?.dataset.state === 'error');
    assert.match(await f.page.locator('#certificateOperationNotice').innerText(), /No se descargó.*Documento no encontrado/);
    assert.equal(f.page.url(), originalUrl); assert.equal((await f.database.query('SELECT status FROM certificates'))[0].status, 'issued');
  } finally { await f.close(); }
});

test('a lost upload response is recovered after reload without creating another file before publication', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/upload', async route => { const response = await route.fetch(); assert.equal(response.status(), 201); await route.abort('connectionfailed'); });
    await f.page.locator('#publishCertificateBtn').click(); await f.page.waitForFunction(() => !!document.getElementById('certificateError')?.textContent);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 1); assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 0);
    await f.page.unrouteAll({ behavior: 'wait' }); await f.page.reload(); await f.page.waitForLoadState('networkidle'); await f.fill();
    await f.page.locator('#publishCertificateBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateOperationNotice')?.dataset.state === 'success');
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 1); assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 1);
  } finally { await f.close(); }
});

test('an incomplete publication response keeps the original attempt until the server can confirm it after reload', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/certificates', async route => {
      if (route.request().method() === 'POST') { const response = await route.fetch(); assert.equal(response.status(), 201); await route.fulfill({ response, json: { success: true, data: {} } }); }
      else await route.continue();
    });
    await f.page.locator('#publishCertificateBtn').click(); await f.page.waitForFunction(() => !!document.getElementById('certificateError')?.textContent);
    const original = await f.database.query('SELECT id,file_id FROM certificates'); assert.equal(original.length, 1);
    assert.equal(await f.page.evaluate(() => Object.keys(sessionStorage).some(key => key.startsWith('condominio:certificate-operation:'))), true);
    await f.page.unrouteAll({ behavior: 'wait' }); await f.page.reload(); await f.page.waitForLoadState('networkidle'); await f.fill();
    await f.page.locator('#publishCertificateBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateOperationNotice')?.dataset.state === 'success');
    assert.deepEqual(await f.database.query('SELECT id,file_id FROM certificates'), original);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 1);
  } finally { await f.close(); }
});

test('an unavailable property directory does not hide authorised certificate consultation or enable an unverified publication', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    assert.equal((await f.publish((await f.upload()).body.fileId)).status, 201);
    await f.page.route('**/api/properties', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated directory unavailable' }) }));
    await f.goto(); assert.equal(await f.page.locator('#certificateDataNotice').getAttribute('data-state'), 'warning');
    assert.match(await f.page.locator('#certificatesBody').innerText(), /Isolated residency certificate/); assert.equal(await f.page.locator('#publishCertificateBtn').isDisabled(), true);
    assert.equal(await f.page.locator('#exportCertificatesBtn').isEnabled(), true);
  } finally { await f.close(); }
});

test('overlapping certificate refreshes coalesce and preserve a draft edited while the query is pending', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let reads = 0;
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/certificates', async route => { reads++; await held; await route.continue(); });
    await f.page.evaluate(() => { (window as any).__certificateRefresh = Promise.all([loadCertificates(), loadCertificates()]); });
    await f.page.locator('#certificateTitle').fill('Draft edited during refresh'); assert.equal(await f.page.locator('#publishCertificateBtn').isDisabled(), true);
    release(); await f.page.evaluate(async () => { await (window as any).__certificateRefresh; });
    assert.equal(reads, 1); assert.equal(await f.page.locator('#certificateTitle').inputValue(), 'Draft edited during refresh');
    assert.equal(await f.page.locator('#certificateProperty').inputValue(), f.properties[0].id); assert.equal(await f.page.locator('#certificateType').inputValue(), 'residency');
    assert.equal(await f.page.locator('#certificateFile').evaluate((input: HTMLInputElement) => input.files?.[0].name), file.name);
  } finally { release(); await f.close(); }
});

test('changing a lost certificate attempt cannot publish another document and clearing its draft does not forget the attempt', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.fill();
    await f.page.route('**/api/certificates', async route => { if (route.request().method() === 'POST') { await route.fetch(); await route.abort('connectionfailed'); } else await route.continue(); });
    await f.page.locator('#publishCertificateBtn').click(); await f.page.waitForFunction(() => !!document.getElementById('certificateError')?.textContent);
    const original = await f.database.query('SELECT * FROM certificates'); assert.equal(original.length, 1);
    await f.page.unrouteAll({ behavior: 'wait' }); await f.page.locator('#certificateTitle').fill('Changed draft after uncertain outcome');
    await f.page.locator('#publishCertificateBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateError')?.textContent?.includes('otro certificado'));
    assert.deepEqual(await f.database.query('SELECT * FROM certificates'), original);
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('#clearCertificateDraftBtn').click();
    assert.equal(await f.page.locator('#reviewCertificateAttemptBtn').isVisible(), true);
    assert.equal(await f.page.evaluate(() => Object.keys(sessionStorage).some(key => key.startsWith('condominio:certificate-operation:'))), true);
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('#reviewCertificateAttemptBtn').click();
    await f.page.waitForFunction(() => document.getElementById('reviewCertificateAttemptBtn')?.hidden === true);
    assert.deepEqual(await f.database.query('SELECT * FROM certificates'), original);
  } finally { await f.close(); }
});
