import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import forge from 'node-forge';
import { extractSignature } from '@signpdf/utils';
import { PDFDocument } from 'pdf-lib';
import jsQR from 'jsqr';
import { chromium, type Browser } from 'playwright-core';
import { systemSigningMaterial, inspectSigningMaterial, type SigningMaterial } from '../scr/services/certificateSignature.js';
import { certificateCommunityCard } from '../scr/services/certificateCommunityCard.js';
import { TestDatabase, startTestApp } from './helpers.js';

const issuer = { rut: '76.123.456-0', address: 'Domicilio de revisión 100', city: 'Santiago', responsible_name: 'Responsable de revisión', responsible_rut: '12.345.678-5', responsible_title: 'Administrador', expected_version: null };
const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value): value is string => !!value && existsSync(value));
const openssl = ['C:/Program Files/Git/usr/bin/openssl.exe', '/usr/bin/openssl'].find(existsSync);
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });
async function fixture(secure = false, details = { name: 'Signature review community', unit_count: 2 }) {
  const oldRoot = process.env.CERTIFICATE_SIGNING_DIRECTORY; const oldKey = process.env.CERTIFICATE_SIGNING_MASTER_KEY;
  const directory = await mkdtemp(path.join(process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir(), 'certificate-signing-test-'));
  process.env.CERTIFICATE_SIGNING_DIRECTORY = directory;
  if (secure) process.env.CERTIFICATE_SIGNING_MASTER_KEY = randomBytes(32).toString('hex'); else delete process.env.CERTIFICATE_SIGNING_MASTER_KEY;
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const setup = await app.request('/api/community', 'PUT', { ...details, type: 'houses' }); assert.equal(setup.status, 200);
  const community = setup.body.data.community.id; const unit = setup.body.data.units[0];
  const request = async (url: string, method = 'GET', data?: unknown) => {
    const response = await app.fetch(url, { method, headers: { 'X-Community-ID': community, 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await request('/api/owners', 'POST', { rut: 'PRUEBA-PROP-001', full_name: 'prueba1 apellido1', address: '[DATOS DE PRUEBA - REVISION] Test record' })).status, 201);
  assert.equal((await request('/api/properties/' + unit.id, 'PUT', { owner_rut: 'PRUEBA-PROP-001', occupancy_status: 'owner_occupied' })).status, 200);
  await database.query("INSERT INTO review_fixture_units(property_id,fixture_key) VALUES($1,'review-unit-1')", [unit.id]);
  const download = (type = 'residency') => app.fetch('/api/certificate-issuance/request', { method: 'POST', headers: { 'X-Community-ID': community, 'Content-Type': 'application/json' }, body: JSON.stringify({ rut: 'PRUEBA-PROP-001', type, property_id: unit.id }) });
  const upload = async (material: SigningMaterial, expected: string | null, issuerVersion: string, scope = community, confirmed = 'true') => {
    const form = new FormData(); form.set('file', new Blob([new Uint8Array(material.bundle)]), 'community.p12'); form.set('passphrase', material.passphrase);
    form.set('expected_version', expected || ''); form.set('issuer_version', issuerVersion); form.set('confirmed', confirmed);
    const response = await app.fetch('/api/certificate-issuance/signing', { method: 'PUT', headers: { 'X-Community-ID': scope }, body: form }); return { status: response.status, body: await response.json() };
  };
  return { database, app, community, unit, request, download, upload, directory, close: async () => {
    await app.close(); await database.close(); await rm(directory, { recursive: true, force: true });
    if (oldRoot === undefined) delete process.env.CERTIFICATE_SIGNING_DIRECTORY; else process.env.CERTIFICATE_SIGNING_DIRECTORY = oldRoot;
    if (oldKey === undefined) delete process.env.CERTIFICATE_SIGNING_MASTER_KEY; else process.env.CERTIFICATE_SIGNING_MASTER_KEY = oldKey;
  } };
}
async function configure(f: Awaited<ReturnType<typeof fixture>>) {
  assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', issuer)).status, 200);
  const state = (await f.request('/api/certificate-issuance/signing')).body.data; const material = await systemSigningMaterial(randomUUID());
  return { state, material };
}
async function legalEndpoint(f: Awaited<ReturnType<typeof fixture>>) {
  assert.equal((await f.request('/api/owners', 'POST', { rut: '11.111.111-1', full_name: 'Persona legal de revisión' })).status, 201);
  assert.equal((await f.request('/api/properties/' + f.unit.id, 'PUT', { owner_rut: '11.111.111-1', occupancy_status: 'owner_occupied' })).status, 200);
  return () => f.app.fetch('/api/certificate-issuance/request', { method: 'POST', headers: { 'X-Community-ID': f.community, 'Content-Type': 'application/json' }, body: JSON.stringify({ rut: '11.111.111-1', type: 'residency', property_id: f.unit.id }) });
}
async function verifyCms(bytes: Buffer, directory: string) {
  const extracted = extractSignature(bytes);
  assert.equal(extracted.ByteRange[2] + extracted.ByteRange[3], bytes.length, 'The signature must cover the complete original PDF');
  const signature = path.join(directory, 'signature.der'); const content = path.join(directory, 'signed.bin'); const output = path.join(directory, 'verified.bin');
  await writeFile(signature, Buffer.from(extracted.signature, 'binary')); await writeFile(content, extracted.signedData);
  const result = spawnSync(openssl!, ['cms', '-verify', '-binary', '-inform', 'DER', '-in', signature, '-content', content, '-noverify', '-out', output], { encoding: 'utf8', windowsHide: true });
  return result.status === 0;
}
test('community signature settings are root-only metadata with no secret values or writes on read', async () => {
  const f = await fixture();
  try {
    const result = await f.request('/api/certificate-issuance/signing'); assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.data.configured, false); assert.equal(result.body.data.system_available, true); assert.equal(result.body.data.version, null);
    assert.doesNotMatch(JSON.stringify(result.body), /PRIVATE KEY|passphrase|ciphertext/); assert.deepEqual(await readdir(f.directory), []);
  } finally { await f.close(); }
});

test('both system-signed formats verify with independent OpenSSL CMS validation and an altered PDF fails', { skip: !openssl }, async () => {
  const f = await fixture();
  try {
    const fingerprints = [];
    for (const type of ['residency','debt_status']) {
      const response = await f.download(type); assert.equal(response.status, 200); const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(await verifyCms(bytes, f.directory), true, 'An actual cryptographic signature must verify independently');
      const meta = await PDFDocument.load(bytes, { updateMetadata: false }); assert.match(meta.getKeywords()!, /signing-mode:system/); fingerprints.push(meta.getKeywords()!.match(/signer-sha256:([a-f0-9]{64})/)![1]);
      const changed = Buffer.from(bytes); const position = changed.indexOf('/Creator'); assert.ok(position > 0); changed[position + 1] = 88;
      assert.equal(await verifyCms(changed, f.directory), false, 'Altering signed PDF bytes must invalidate the CMS signature');
    }
    assert.equal(fingerprints[0], fingerprints[1]); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 0);
  } finally { await f.close(); }
});
test('the QR is readable and contains actual community information without missing issuer placeholders or private resident data', async () => {
  const f = await fixture(false, { name: 'las flores 3', unit_count: 45 });
  try {
    const response = await f.download(); const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(response.status, 200);
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'); const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false }); const pdf = await task.promise;
    try {
      assert.equal(pdf.numPages, 1); const page = await pdf.getPage(1); const viewport = page.getViewport({ scale: 2 }); const target = pdf.canvasFactory.create(viewport.width, viewport.height);
      await page.render({ canvasContext: target.context, viewport }).promise; const image = target.context.getImageData(0, 0, target.canvas.width, target.canvas.height);
      const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' }); assert.ok(code, 'The visible QR must decode from the real PDF');
      const card = code.data.replace(/\r\n[ \t]/g, ''); assert.match(card, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/); assert.ok(card.includes('FN:las flores 3')); assert.ok(card.includes('Unidades registradas: 45'));
      assert.doesNotMatch(card, /PRUEBA|RUT|http|passphrase|apellido|Pendiente|responsable/i);
      const metadata = await PDFDocument.load(bytes, { updateMetadata: false }); const reference = metadata.getKeywords()!.match(/certificate-reference:([a-f0-9-]{36})/)![1]; assert.ok(card.includes(reference));
      const text = (await page.getTextContent()).items.filter(item => 'str' in item).map(item => 'str' in item ? item.str : '').join(' '); assert.match(text, /FIRMA DEL SISTEMA/); assert.match(text, /autofirmado/);
      pdf.canvasFactory.destroy(target);
    } finally { await task.destroy(); }
  } finally { await f.close(); }
});
test('a community activates its encrypted credential once, signs real-format PDFs and can disable future signing without repeating changes', { skip: !openssl }, async () => {
  const f = await fixture(true);
  try {
    const { state, material } = await configure(f); const saved = await f.upload(material, null, state.issuer_version); assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const file = path.join(f.directory, f.community + '.json.enc'); const encrypted = await readFile(file); assert.ok(!encrypted.includes(material.bundle)); assert.ok(!encrypted.includes(material.passphrase)); assert.doesNotMatch(encrypted.toString(), /PRIVATE KEY|DEMOSTRACION/);
    const again = await f.upload(material, null, state.issuer_version); assert.equal(again.status, 200); assert.equal(again.body.data.changed, false); assert.ok((await readFile(file)).equals(encrypted));
    const download = await legalEndpoint(f); const response = await download(); assert.equal(response.status, 200); const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(await verifyCms(bytes, f.directory), true);
    assert.match((await PDFDocument.load(bytes, { updateMetadata: false })).getKeywords()!, /signing-mode:certificate/);
    const version = saved.body.data.version; const disabled = await f.request('/api/certificate-issuance/signing', 'DELETE', { expected_version: version }); assert.equal(disabled.status, 200); const after = await readFile(file);
    assert.equal((await f.request('/api/certificate-issuance/signing', 'DELETE', { expected_version: version })).body.data.changed, false); assert.ok((await readFile(file)).equals(after));
    const system = await download(); assert.equal(system.status, 200); const systemBytes = Buffer.from(await system.arrayBuffer()); assert.equal(await verifyCms(systemBytes, f.directory), true); assert.match((await PDFDocument.load(systemBytes, { updateMetadata: false })).getKeywords()!, /signing-mode:system/);
  } finally { await f.close(); }
});
test('wrong passwords, invalid or expired certificates, missing issuer consent and stale versions cannot activate a signing identity', async () => {
  const f = await fixture(true);
  try {
    const unconfigured = await systemSigningMaterial(randomUUID()); assert.equal((await f.upload(unconfigured, null, '0'.repeat(64))).status, 409);
    const { state, material } = await configure(f);
    assert.equal((await f.upload(material, null, state.issuer_version, f.community, 'false')).status, 400);
    assert.equal((await f.upload({ ...material, passphrase: 'incorrect-test-password' }, null, state.issuer_version)).status, 400);
    assert.equal((await f.upload({ bundle: Buffer.from('not a PKCS12'), passphrase: '' }, null, state.issuer_version)).status, 400);
    assert.equal((await f.upload(material, null, '0'.repeat(64))).status, 409);
    const parsed = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(material.bundle.toString('binary')), material.passphrase);
    const key = parsed.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag]![0].key!;
    const cert = parsed.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag]![0].cert!; cert.validity.notAfter = new Date(Date.now() - 1000); cert.sign(key, forge.md.sha256.create());
    const expired = { passphrase: 'expired-test', bundle: Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(key, [cert], 'expired-test')).getBytes(), 'binary') };
    assert.equal((await f.upload(expired, null, state.issuer_version)).status, 400); assert.deepEqual(await readdir(f.directory), []);
    const good = await f.upload(material, null, state.issuer_version); assert.equal(good.status, 200);
    const other = await systemSigningMaterial(randomUUID()); assert.equal((await f.upload(other, null, state.issuer_version)).status, 409);
  } finally { await f.close(); }
});

test('concurrent different signer imports have one version winner and do not change accounts, grants, business rows or audit', async () => {
  const f = await fixture(true);
  try {
    const { state, material } = await configure(f); const other = await systemSigningMaterial(randomUUID());
    const tables = ['profiles','auth_sessions','profile_properties','profile_communities','role_permissions','owners','properties','charges','payments','files','certificates','certificate_issuers','certificate_people','certificate_residences','audit_logs'];
    const snapshot = () => Promise.all(tables.map(table => f.database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));
    const before = await snapshot(); const results = await Promise.all([f.upload(material, null, state.issuer_version), f.upload(other, null, state.issuer_version)]);
    assert.deepEqual(results.map(result => result.status).sort(), [200,409]); assert.deepEqual(await snapshot(), before);
    assert.equal((await readdir(f.directory)).filter(file => file.endsWith('.json.enc')).length, 1); assert.ok((await readdir(f.directory)).every(file => !file.endsWith('.tmp')));
  } finally { await f.close(); }
});
test('a missing encryption key blocks an existing signer and new imports without destroying or silently replacing its configuration', async () => {
  const f = await fixture(true);
  try {
    const { state, material } = await configure(f); assert.equal((await f.upload(material, null, state.issuer_version)).status, 200); const download = await legalEndpoint(f);
    const file = path.join(f.directory, f.community + '.json.enc'); const original = await readFile(file); const key = process.env.CERTIFICATE_SIGNING_MASTER_KEY; delete process.env.CERTIFICATE_SIGNING_MASTER_KEY;
    try { assert.equal((await f.request('/api/certificate-issuance/signing')).status, 503); assert.equal((await download()).status, 503); assert.equal((await f.upload(material, null, state.issuer_version)).status, 503); assert.ok((await readFile(file)).equals(original)); }
    finally { process.env.CERTIFICATE_SIGNING_MASTER_KEY = key; }
    assert.equal((await f.request('/api/certificate-issuance/signing')).body.data.configured, true);
  } finally { await f.close(); }
});
test('credentials and system keys remain community-specific and copying encrypted configuration to another community fails authentication', async () => {
  const f = await fixture(true);
  try {
    const { state, material } = await configure(f); assert.equal((await f.upload(material, null, state.issuer_version)).status, 200);
    const registered = await f.request('/api/communities', 'POST', { name: 'Separate signer community', type: 'houses', unit_count: 1 }); assert.equal(registered.status, 201); const id = registered.body.data.community.id;
    assert.equal((await f.request('/api/communities/' + id + '/prepare', 'POST')).status, 200);
    const readOther = async () => { const response = await f.app.fetch('/api/certificate-issuance/signing', { headers: { 'X-Community-ID': id } }); return { status: response.status, body: await response.json() }; };
    assert.equal((await readOther()).body.data.configured, false);
    const otherKey = await systemSigningMaterial(id); assert.notEqual(inspectSigningMaterial(material).fingerprint, inspectSigningMaterial(otherKey).fingerprint);
    await copyFile(path.join(f.directory, f.community + '.json.enc'), path.join(f.directory, id + '.json.enc')); assert.equal((await readOther()).status, 503);
    assert.equal((await f.request('/api/certificate-issuance/signing')).body.data.configured, true);
  } finally { await f.close(); }
});
test('a changed responsible person or unreadable encrypted credential blocks signed issuance rather than downgrading it', async () => {
  const f = await fixture(true);
  try {
    const { state, material } = await configure(f); assert.equal((await f.upload(material, null, state.issuer_version)).status, 200); const download = await legalEndpoint(f);
    const admin = (await f.request('/api/certificate-issuance/admin')).body.data;
    assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, responsible_name: 'Otro responsable de revisión', expected_version: admin.issuer_version })).status, 200);
    assert.equal((await f.request('/api/certificate-issuance/signing')).body.data.issuer_matches, false); assert.equal((await download()).status, 409);
    const file = path.join(f.directory, f.community + '.json.enc'); const record = JSON.parse(await readFile(file, 'utf8')); record.tag = '00'.repeat(16); await writeFile(file, JSON.stringify(record));
    assert.equal((await f.request('/api/certificate-issuance/signing')).status, 503); assert.equal((await download()).status, 503);
  } finally { await f.close(); }
});
test('only a live root session with CSRF can configure signatures and no private credential URL is served', async () => {
  const f = await fixture(true);
  try {
    const { state, material } = await configure(f); assert.equal((await f.upload(material, null, state.issuer_version)).status, 200);
    const anonymous = await fetch(f.app.base + '/api/certificate-issuance/signing'); assert.equal(anonymous.status, 401);
    const missingCsrf = await fetch(f.app.base + '/api/certificate-issuance/signing', { method: 'DELETE', headers: { Cookie: f.app.cookie, 'X-Community-ID': f.community, 'Content-Type': 'application/json' }, body: JSON.stringify({ expected_version: null }) }); assert.equal(missingCsrf.status, 403);
    const email = randomUUID() + '@example.invalid'; const password = 'Signing-review-initial-2026';
    assert.equal((await f.request('/api/users', 'POST', { full_name: 'Signature reader', email, password, role: 'user', community_ids: [f.community], property_ids: [f.unit.id] })).status, 201);
    const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); const signed = await login.json();
    const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: login.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': signed.data.csrfToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: password, newPassword: 'Signing-review-personal-2026' }) }); assert.equal(changed.status, 200);
    const token = (await changed.json()).data.csrfToken; const cookie = changed.headers.get('set-cookie')!.split(';')[0];
    for (const method of ['GET','PUT','DELETE']) {
      const response = await fetch(f.app.base + '/api/certificate-issuance/signing', { method, headers: { Cookie: cookie, 'X-CSRF-Token': token, 'X-Community-ID': f.community, 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify({ expected_version: null }) }); assert.equal(response.status, 403);
    }
    assert.equal((await f.app.fetch('/private/certificate-signatures/' + f.community + '.json.enc')).status, 404);
    const metadata = await f.request('/api/certificate-issuance/signing'); assert.doesNotMatch(JSON.stringify(metadata.body), /PRIVATE KEY|passphrase|\.json\.enc/); assert.ok(!JSON.stringify(metadata.body).includes(material.passphrase));
  } finally { await f.close(); }
});
test('the real community settings form imports one credential without persisting its password and uses the shared write lock', { skip: !chromePath }, async () => {
  const f = await fixture(true); const context = await browser.newContext(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let writes = 0;
  try {
    const { material } = await configure(f); const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]); const page = await context.newPage();
    await page.route('https://**/*', route => route.abort()); const loaded = await page.goto(f.app.base + '/pages/certificate-settings.html?community_id=' + f.community); await page.waitForLoadState('networkidle');
    assert.match(loaded!.headers()['content-security-policy'], /script-src 'self'/); assert.equal(await page.locator('script[src^="https://"]').count(), 0);
    await page.locator('#certificateSigningFile').setInputFiles({ name: 'review.p12', mimeType: 'application/x-pkcs12', buffer: material.bundle }); await page.locator('#certificateSigningPassword').fill(material.passphrase); await page.locator('#certificateSigningConfirmed').check();
    await page.route('**/api/certificate-issuance/signing', async route => { if (route.request().method() === 'PUT') { writes++; await held; } await route.continue(); });
    await page.locator('#saveCertificateSigningBtn').click(); assert.equal(await page.locator('#issuerRut').isDisabled(), true); assert.equal(await page.locator('#certificateSigningFile').isDisabled(), true);
    await page.evaluate(() => { for (let n = 0; n < 2; n++) document.getElementById('certificateSigningForm')!.dispatchEvent(new Event('submit', { cancelable: true })); });
    release(); await page.waitForFunction(() => document.getElementById('certificateSigningStatus')?.textContent?.includes('Certificado propio activado')); assert.equal(writes, 1);
    assert.equal(await page.locator('#certificateSigningPassword').inputValue(), ''); assert.equal(await page.locator('#certificateSigningConfirmed').isChecked(), false);
    const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } })); assert.ok(!storage.includes(material.passphrase));
  } finally { release(); await context.close(); await f.close(); }
});
test('a registered legacy identifier receives an embedded system signature rather than only a printed label', async () => {
  const f = await fixture();
  try {
    const response = await f.app.fetch('/api/certificate-issuance/request', { method: 'POST', headers: { 'X-Community-ID': f.community, 'Content-Type': 'application/json' }, body: JSON.stringify({ rut: 'PRUEBA-PROP-001', type: 'residency', property_id: f.unit.id }) });
    assert.equal(response.status, 200); const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(/\/ByteRange\s*\[\s*0\s+\d+\s+\d+\s+\d+\s*\]/.test(bytes.toString('latin1')), 'The PDF must contain a populated signature byte range');
    assert.ok(/\/SubFilter\s*\/adbe\.pkcs7\.detached/.test(bytes.toString('latin1')), 'The PDF must contain a detached CMS signature');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM certificates'))[0].count, 0); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM certificate_issuers'))[0].count, 0);
  } finally { await f.close(); }
});

test('issued PDFs have a clean product presentation while accurately identifying a self-signed system certificate', async () => {
  const f = await fixture();
  try {
    for (const type of ['residency','debt_status']) {
      const response = await f.download(type); assert.equal(response.status, 200); assert.doesNotMatch(response.headers.get('content-disposition') || '', /vista-de-prueba|demo/i);
      const bytes = Buffer.from(await response.arrayBuffer()); const meta = await PDFDocument.load(bytes, { updateMetadata: false });
      assert.doesNotMatch([meta.getTitle(),meta.getSubject(),meta.getKeywords()].join(' '), /demostraci|demo|sin validez|vista de prueba/i);
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'); const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false }); const pdf = await task.promise;
      try {
        const lines = []; for (let n = 1; n <= pdf.numPages; n++) lines.push((await (await pdf.getPage(n)).getTextContent()).items.filter(item => 'str' in item).map(item => 'str' in item ? item.str : '').join(' '));
        const text = lines.join(' '); assert.doesNotMatch(text, /demostraci|sin validez|vista de prueba|hora del servidor|registro es ficticio|únicamente para probar/i);
        assert.match(text, /certificado autofirmado/i); assert.match(text, /prueba1 apellido1/); assert.match(text, /PRUEBA-\s*PROP-001/); assert.doesNotMatch(text, /cédula de identidad \/ RUT N.º PRUEBA|firma avanzada|firma contratada/i);
      } finally { await task.destroy(); }
    }
  } finally { await f.close(); }
});
test('the scannable community card uses registered issuer facts rather than an opaque code or residents personal data', async () => {
  const f = await fixture(true);
  try {
    await configure(f); const response = await f.download(); assert.equal(response.status, 200); const bytes = Buffer.from(await response.arrayBuffer());
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'); const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false }); const pdf = await task.promise;
    try {
      const page = await pdf.getPage(1); const viewport = page.getViewport({ scale: 2 }); const target = pdf.canvasFactory.create(viewport.width, viewport.height);
      await page.render({ canvasContext: target.context, viewport }).promise; const image = target.context.getImageData(0, 0, target.canvas.width, target.canvas.height);
      const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' }); assert.ok(code);
      const card = code.data.replace(/\r\n[ \t]/g, ''); assert.match(card, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/); assert.ok(card.includes('FN:Signature review community'));
      assert.ok(card.includes(issuer.address)); assert.ok(card.includes(issuer.city)); assert.ok(card.includes(issuer.rut));
      assert.ok(!card.includes(issuer.responsible_name)); assert.ok(!card.includes(issuer.responsible_rut)); assert.doesNotMatch(card, /prueba1|PRUEBA-PROP|PRIVATE KEY|passphrase|Saldo/);
      const metadata = await PDFDocument.load(bytes, { updateMetadata: false }); const reference = metadata.getKeywords()!.match(/certificate-reference:([a-f0-9-]{36})/)![1]; assert.ok(card.includes(reference));
      pdf.canvasFactory.destroy(target);
    } finally { await task.destroy(); }
  } finally { await f.close(); }
});

test('community contact cards preserve Unicode and escape property delimiters without splitting UTF-8 characters', () => {
  const name = 'Condominio Ñandú, Norte; Sector \\ A '.repeat(5); const card = certificateCommunityCard({ name, type: 'houses', unit_count: 45,
    issuer: { rut: '76.123.456-0', address: 'Calle 10, piso 2; acceso \\ A\nTEL:unexpected', city: 'Ñuñoa' } }, '00000000-0000-4000-8000-000000000001');
  assert.ok(card.split('\r\n').every(line => Buffer.byteLength(line, 'utf8') <= 75)); assert.ok(!card.includes('\uFFFD'));
  const unfolded = card.replace(/\r\n[ \t]/g, ''); assert.match(unfolded, /FN:Condominio Ñandú\\, Norte\\; Sector \\\\ A/);
  assert.ok(unfolded.includes('Ñuñoa')); assert.ok(unfolded.includes('Unidades registradas: 45')); assert.ok(unfolded.includes('\\nTEL:unexpected')); assert.ok(!unfolded.includes('\r\nTEL:'));
});
