import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { PDFDocument } from 'pdf-lib';
import { documentCapabilities, documentStorageMode, requireDocumentReference } from '../scr/config/documentStorage.js';
import { TEST_ADMIN, TestDatabase, startTestApp } from './helpers.js';

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
let browser: Browser;
before(async () => { if (chrome) browser = await chromium.launch({ executablePath: chrome, headless: true }); });
after(async () => { await browser?.close(); });
const issuer = { rut: '76.123.456-0', address: 'Domicilio de revisión 100', city: 'Santiago', responsible_name: 'Responsable de revisión',
  responsible_rut: '12.345.678-5', responsible_title: 'Administrador', expected_version: null };

async function fixture(mode = 'emit-only') {
  const previous = { DOCUMENT_STORAGE_MODE: process.env.DOCUMENT_STORAGE_MODE, UPLOAD_DIR: process.env.UPLOAD_DIR,
    CERTIFICATE_SIGNING_DIRECTORY: process.env.CERTIFICATE_SIGNING_DIRECTORY, CERTIFICATE_SIGNING_MASTER_KEY: process.env.CERTIFICATE_SIGNING_MASTER_KEY };
  const directory = await mkdtemp(path.join(process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir(), 'emit-only-test-'));
  const uploads = path.join(directory, 'uploads'); const signatures = path.join(directory, 'signatures');
  await mkdir(uploads); await mkdir(signatures);
  Object.assign(process.env, { DOCUMENT_STORAGE_MODE: mode, UPLOAD_DIR: uploads, CERTIFICATE_SIGNING_DIRECTORY: signatures,
    CERTIFICATE_SIGNING_MASTER_KEY: '1'.repeat(64) });
  const database = new TestDatabase();
  let started: Awaited<ReturnType<typeof startTestApp>> | undefined;
  const close = async () => { await started?.close(); await database.close(); await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value; };
  try {
    await database.setup(); const app = started = await startTestApp(database, { admin: true });
    const setup = await app.request('/api/community', 'PUT', { name: 'Comunidad de emisión', type: 'houses', unit_count: 2 });
    assert.equal(setup.status, 200);
    const community = setup.body.data.community.id; const unit = setup.body.data.units[0].id;
    const request = async (url: string, method = 'GET', data?: unknown, headers: Record<string, string> = {}) => {
      const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': community, ...headers },
        body: data === undefined ? undefined : JSON.stringify(data) });
      return { status: response.status, body: await response.json(), headers: response.headers };
    };
    assert.equal((await request('/api/owners', 'POST', { rut: '80101120-9', full_name: 'Titular de emisión', property_ids: [unit] })).status, 201);
    assert.equal((await request('/api/properties/' + unit, 'PUT', { occupancy_status: 'owner_occupied' })).status, 200);
    const payment = await request('/api/payments', 'POST', { property_id: unit, amount: 22240, method: 'efectivo' });
    assert.equal(payment.status, 201);
    const upload = async () => {
      const form = new FormData(); form.set('folder', 'receipts'); form.set('file', new Blob(['%PDF-1.4\nFixture\n'], { type: 'application/pdf' }), 'fixture.pdf');
      return app.fetch('/api/upload', { method: 'POST', headers: { 'X-Community-ID': community, 'Idempotency-Key': randomUUID() }, body: form });
    };
    return { database, app, community, unit, payment: payment.body.data, request, upload, uploads, signatures, directory, close };
  } catch (error) { await close(); throw error; }
}

async function records(database: TestDatabase) {
  const tables = ['profiles', 'properties', 'owners', 'payments', 'payment_details', 'expenses', 'employees', 'employee_contracts',
    'employee_licenses', 'payslips', 'files', 'certificates', 'certificate_issuers', 'audit_logs'];
  return Promise.all(tables.map(table => database.query(`SELECT to_jsonb(t) AS record FROM ${table} t ORDER BY to_jsonb(t)::text`)));
}

test('document capability policy is explicit and unchanged historical references are not silently removed', () => {
  assert.equal(documentStorageMode({}), 'full'); assert.equal(documentStorageMode({ DOCUMENT_STORAGE_MODE: 'emit-only' }), 'emit-only');
  assert.throws(() => documentStorageMode({ DOCUMENT_STORAGE_MODE: 'unknown' }), (error: any) => error.code === 'DOCUMENT_STORAGE_MODE_INVALID');
  const previous = process.env.DOCUMENT_STORAGE_MODE; process.env.DOCUMENT_STORAGE_MODE = 'emit-only';
  try {
    assert.deepEqual(documentCapabilities(), { documentStorageMode: 'emit-only', fileUploads: false, fileArchive: false, customSigning: false, systemSigning: true });
    assert.doesNotThrow(() => requireDocumentReference('/uploads/receipts/history.pdf', '/uploads/receipts/history.pdf'));
    assert.throws(() => requireDocumentReference('/uploads/receipts/new.pdf'), (error: any) => error.code === 'DOCUMENT_STORAGE_DISABLED');
  } finally { if (previous === undefined) delete process.env.DOCUMENT_STORAGE_MODE; else process.env.DOCUMENT_STORAGE_MODE = previous; }
});

test('emit-only rejects file uploads downloads and signer custody without writing records or files', async () => {
  const f = await fixture();
  try {
    const signerPath = path.join(f.signatures, f.community + '.json.enc'); await writeFile(signerPath, 'EXISTING_PRIVATE_FIXTURE_NOT_TO_READ');
    const before = await records(f.database);
    const session = await f.request('/api/auth/me'); assert.equal(session.body.data.capabilities.fileUploads, false);
    const upload = await f.upload(); assert.equal(upload.status, 503); assert.equal((await upload.json()).code, 'DOCUMENT_STORAGE_DISABLED');
    const archive = await f.app.fetch('/uploads/receipts/' + randomUUID() + '.pdf', { headers: { 'X-Community-ID': f.community } });
    assert.equal(archive.status, 503); assert.equal((await archive.json()).code, 'DOCUMENT_STORAGE_DISABLED');
    const state = await f.request('/api/certificate-issuance/signing'); assert.equal(state.status, 200);
    assert.equal(state.body.data.custom_signing_available, false); assert.equal(state.body.data.system_available, true);
    assert.equal(state.body.data.encryption_ready, false);
    for (const method of ['PUT', 'DELETE']) {
      const result = await f.request('/api/certificate-issuance/signing', method, { expected_version: null });
      assert.equal(result.status, 503); assert.equal(result.body.code, 'DOCUMENT_STORAGE_DISABLED');
    }
    assert.deepEqual(await readdir(f.uploads), []); assert.equal(await readFile(signerPath, 'utf8'), 'EXISTING_PRIVATE_FIXTURE_NOT_TO_READ');
    assert.deepEqual(await records(f.database), before);
  } finally { await f.close(); }
});

test('emit-only refuses new attachment references but still records financial movements without attachments', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request('/api/employees', 'POST', { rut: 'EMP-EMIT', full_name: 'Empleado de emisión', salary: 500000, start_date: '2020-01-01' })).status, 201);
    const files: Record<string, string> = {};
    for (const folder of ['receipts', 'expenses', 'payslips', 'certificates', 'licenses', 'contracts', 'community-logos']) {
      files[folder] = randomUUID(); const extension = folder === 'community-logos' ? 'png' : 'pdf';
      await f.database.query(`INSERT INTO files(id,bucket,path,filename,mime_type,size_bytes,uploaded_by)
        VALUES($1,'local',$2,$3,$4,20,$5)`, [files[folder], folder + '/' + files[folder] + '.' + extension,
        'historical-fixture.' + extension, extension === 'png' ? 'image/png' : 'application/pdf', f.app.adminId]);
    }
    const before = await records(f.database);
    const attempts: Array<[string, string, unknown]> = [
      ['/api/payments', 'POST', { property_id: f.unit, amount: 1000, receipt_url: '/uploads/receipts/' + files.receipts + '.pdf' }],
      ['/api/payments/' + f.payment.id, 'PUT', { receipt_url: '/uploads/receipts/' + files.receipts + '.pdf' }],
      ['/api/expenses', 'POST', { amount: 1000, receipt_url: '/uploads/expenses/' + files.expenses + '.pdf' }],
      ['/api/payslips', 'POST', { employee_rut: 'EMP-EMIT', period: '2025-01', base_salary: 500000, pdf_url: '/uploads/payslips/' + files.payslips + '.pdf' }],
      ['/api/certificates', 'POST', { property_id: f.unit, certificate_type: 'other', title: 'Archivo no permitido', file_id: files.certificates }],
      ['/api/employees/EMP-EMIT/licenses', 'POST', { license_type: 'medical', start_date: '2020-01-01', end_date: '2020-01-02', file_url: '/uploads/licenses/' + files.licenses + '.pdf' }],
      ['/api/employees/EMP-EMIT/contracts', 'POST', { contract_type: 'indefinido', start_date: '2020-01-01', file_url: '/uploads/contracts/' + files.contracts + '.pdf' }],
      ['/api/certificate-issuance/issuer', 'PUT', { ...issuer, logo_file_id: files['community-logos'] }],
    ];
    for (const [url, method, body] of attempts) {
      const result = await f.request(url, method, body); assert.equal(result.status, 503, url + ': ' + JSON.stringify(result.body));
      assert.equal(result.body.code, 'DOCUMENT_STORAGE_DISABLED');
    }
    assert.deepEqual(await records(f.database), before); assert.deepEqual(await readdir(f.uploads), []);
    const plain = await f.request('/api/payments', 'POST', { property_id: f.unit, amount: 1000, method: 'efectivo' });
    assert.equal(plain.status, 201); assert.equal(plain.body.data.receipt_url, null);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 7);
  } finally { await f.close(); }
});

test('emit-only financial records remain in the database and can be read by a fresh application and session', async () => {
  const f = await fixture(); let reopened: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const charge = await f.request('/api/charges', 'POST', { property_id: f.unit, period: '2099-01', amount: 5000, due_date: '2099-01-31' });
    assert.equal(charge.status, 201);
    const payment = await f.request('/api/payments', 'POST', { property_id: f.unit, amount: 1200, method: 'efectivo',
      details: [{ charge_id: charge.body.data.id, amount: 1200 }] });
    assert.equal(payment.status, 201); assert.equal(payment.body.data.status, 'pending');
    assert.equal((await f.request('/api/charges/' + charge.body.data.id)).body.data.balance, 5000);
    assert.equal((await f.database.query('SELECT amount,status FROM payments WHERE id=$1', [payment.body.data.id]))[0].amount, 1200);
    const expense = await f.request('/api/expenses', 'POST', { amount: 2300, description: 'Stored expense without an attachment' });
    assert.equal(expense.status, 201);
    assert.equal((await f.request('/api/employees', 'POST', { rut: 'EMP-PERSIST', full_name: 'Persistence fixture', salary: 500000, start_date: '2020-01-01' })).status, 201);
    const payslip = await f.request('/api/payslips', 'POST', { employee_rut: 'EMP-PERSIST', period: '2099-01', base_salary: 500000 });
    assert.equal(payslip.status, 201);
    assert.equal((await f.request('/api/payments/' + payment.body.data.id + '/approve', 'POST')).status, 200);

    reopened = await startTestApp(f.database);
    const login = await fetch(reopened.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(TEST_ADMIN) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const read = async (url: string) => {
      const response = await fetch(reopened!.base + url, { headers: { Cookie: cookie, 'X-Community-ID': f.community } });
      assert.equal(response.status, 200); return (await response.json()).data;
    };
    const saved = await read('/api/payments/' + payment.body.data.id);
    assert.equal(saved.amount, 1200); assert.equal(saved.status, 'approved'); assert.equal(saved.receipt_url, null);
    assert.equal((await read('/api/charges/' + charge.body.data.id)).balance, 3800);
    assert.equal((await read('/api/expenses/' + expense.body.data.id)).amount, 2300);
    assert.equal((await read('/api/payslips/' + payslip.body.data.id)).base_salary, 500000);
    assert.deepEqual(await readdir(f.uploads), []);
  } finally { await reopened?.close(); await f.close(); }
});

test('a committed full-mode payment with an attachment still replays safely after switching to emit-only', async () => {
  const f = await fixture('full');
  try {
    const uploaded = await f.upload(); assert.equal(uploaded.status, 201); const attachment = await uploaded.json();
    const key = randomUUID(); const body = { property_id: f.unit, amount: 900, receipt_url: attachment.fileUrl };
    const original = await f.request('/api/payments', 'POST', body, { 'Idempotency-Key': key }); assert.equal(original.status, 201);
    process.env.DOCUMENT_STORAGE_MODE = 'emit-only';
    const before = await records(f.database); const repeated = await f.request('/api/payments', 'POST', body, { 'Idempotency-Key': key });
    assert.equal(repeated.status, 201); assert.equal(repeated.body.data.id, original.body.data.id);
    assert.equal(repeated.headers.get('Idempotency-Replayed'), 'true'); assert.deepEqual(await records(f.database), before);
  } finally { await f.close(); }
});

test('financial and system-signed certificate PDFs emit in memory without a file archive or signer custody', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', issuer)).status, 200);
    await writeFile(path.join(f.signatures, f.community + '.json.enc'), 'DO_NOT_READ_PRIVATE_FIXTURE');
    const before = await records(f.database);
    const finance = await f.app.fetch('/api/certificate-issuance/documents/request', { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-Community-ID': f.community }, body: JSON.stringify({ rut: '80101120-9', type: 'payment_receipt', target_id: f.payment.id }) });
    assert.equal(finance.status, 200); assert.equal(Buffer.from(await finance.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    const certificate = await f.app.fetch('/api/certificate-issuance/request', { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-Community-ID': f.community }, body: JSON.stringify({ rut: '80101120-9', type: 'debt_status', property_id: f.unit }) });
    assert.equal(certificate.status, 200); const bytes = Buffer.from(await certificate.arrayBuffer());
    assert.match((await PDFDocument.load(bytes, { updateMetadata: false })).getKeywords()!, /signing-mode:system/);
    assert.deepEqual(await readdir(f.uploads), []); assert.deepEqual(await records(f.database), before);
  } finally { await f.close(); }
});

test('the real browser blocks file controls and historical downloads while generated document downloads remain usable', { skip: !chrome }, async () => {
  const f = await fixture(); const page = await browser.newPage(); const errors: string[] = []; let uploads = 0;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/upload') uploads++; });
  try {
    const [name, value] = f.app.cookie.split('='); await page.context().addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.goto(f.app.base + '/pages/portal.html?community_id=' + f.community);
    await page.waitForFunction(() => (window as any).AppAuth?.documentStorageAvailable === false);
    assert.equal(await page.locator('#myReceipt').isDisabled(), true);
    await page.evaluate(() => { (document.getElementById('myReceipt') as HTMLInputElement).disabled = false; });
    await page.waitForFunction(() => (document.getElementById('myReceipt') as HTMLInputElement).disabled);
    assert.equal(await page.locator('#documentStorageNotice,.document-mode-notice').count(), 0);
    assert.doesNotMatch(await page.locator('body').innerText(), /Modo de emisión y descarga|Esta instalación no guarda adjuntos/);
    await page.reload(); await page.waitForFunction(() => (window as any).AppAuth?.documentStorageAvailable === false);
    assert.equal(await page.locator('#documentStorageNotice,.document-mode-notice').count(), 0);
    const blocked = await page.evaluate(async () => { try { await (window as any).eval('api').uploadFile(new File(['%PDF-1.4'], 'fixture.pdf', { type: 'application/pdf' }), 'receipts'); return ''; }
      catch (error) { return (error as any).code; } });
    assert.equal(blocked, 'DOCUMENT_STORAGE_DISABLED'); assert.equal(uploads, 0);
    await page.goto(f.app.base + '/pages/certificate-settings.html?community_id=' + f.community);
    await page.waitForFunction(() => document.getElementById('certificateSigningStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#certificateSigningStatus').isHidden(), true);
    assert.doesNotMatch(await page.locator('body').innerText(), /Modo de emisión y descarga|Esta instalación no guarda/);
    assert.equal(await page.locator('#certificateSigningPassword').isDisabled(), true); assert.equal(await page.locator('#saveCertificateSigningBtn').isDisabled(), true);
    assert.equal(await page.locator('#issuerRut').isEnabled(), true, 'Verified issuer facts remain editable independently of file custody');
    await page.setViewportSize({ width: 806, height: 584 });
    const signingActions = await page.evaluate(() => ['saveCertificateSigningBtn', 'refreshCertificateSigningBtn', 'disableCertificateSigningBtn'].map(id => {
      const node = document.getElementById(id)!; const box = node.getBoundingClientRect();
      return { width: box.width, height: box.height, extraLabel: getComputedStyle(node, '::after').content };
    }));
    for (const action of signingActions) { assert.ok(action.width <= 240 && action.height <= 38); assert.ok(['none', 'normal', '""'].includes(action.extraLabel)); }
    await page.route('**/api/certificate-issuance/signing', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Signing query unavailable' }) }));
    await page.locator('#refreshCertificateSigningBtn').click();
    await page.waitForFunction(() => document.getElementById('certificateSigningStatus')?.dataset.state === 'error');
    assert.equal(await page.locator('#certificateSigningStatus').isVisible(), true, 'Real errors remain visible after removing mode announcements');
    await page.unroute('**/api/certificate-issuance/signing');
    await page.goto(f.app.base + '/pages/certificate-archive.html?community_id=' + f.community);
    await page.waitForFunction(() => (window as any).AppAuth?.documentStorageAvailable === false);
    assert.equal(await page.locator('#certificateFields').isDisabled(), true);
    const archivePath = '/api/certificates/' + randomUUID() + '/download'; let archiveRequests = 0;
    page.on('request', request => { if (new URL(request.url()).pathname === archivePath) archiveRequests++; });
    await page.evaluate(({ archivePath, payment }) => {
      const archived = document.createElement('a'); archived.id = 'historicalAttachmentProbe'; archived.href = archivePath; archived.textContent = 'Adjunto histórico';
      const generated = document.createElement('a'); generated.id = 'generatedDocumentProbe'; generated.href = '/api/payments/' + payment + '/receipt.pdf'; generated.textContent = 'Comprobante generado';
      document.body.append(archived, generated);
    }, { archivePath, payment: f.payment.id });
    await page.waitForFunction(() => document.getElementById('historicalAttachmentProbe')?.getAttribute('aria-disabled') === 'true');
    assert.equal(await page.locator('#generatedDocumentProbe').getAttribute('aria-disabled'), null);
    await page.locator('#historicalAttachmentProbe').click({ force: true });
    assert.equal(archiveRequests, 0); assert.ok(page.url().includes('/pages/certificate-archive.html'));
    await page.goto(f.app.base + '/pages/certificates.html?community_id=' + f.community);
    await page.waitForFunction(() => (window as any).AppAuth?.documentStorageAvailable === false);
    assert.equal(await page.locator('#rutCommunityLogo').getAttribute('src'), '/img/community-logo-default.svg');
    await page.waitForFunction(() => (document.getElementById('rutCommunityLogo') as HTMLImageElement)?.naturalWidth > 0);
    await page.locator('#certificateRut').fill('80101120-9'); await page.locator('#rutCertificateChoice').selectOption('payment_receipt');
    await page.locator('#findRutCertificatesBtn').click(); await page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'ready');
    const download = page.waitForEvent('download'); await page.locator('#downloadRutCertificateBtn').click();
    assert.equal((await download).suggestedFilename(), 'comprobante-de-registro-de-pago.pdf'); assert.equal(uploads, 0);
    assert.deepEqual(errors, []); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 0);
  } finally { await page.close(); await f.close(); }
});
