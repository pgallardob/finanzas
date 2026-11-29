import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const issuer = { rut: '76.123.456-0', address: 'Domicilio registrado 100', city: 'Santiago', responsible_name: 'Responsable de revisión', responsible_rut: '12.345.678-5', responsible_title: 'Administrador', expected_version: null };
const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });
async function fixture(configured = true) {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const setup = await app.request('/api/community', 'PUT', { name: 'Comunidad de revisión RUT', type: 'houses', unit_count: 3 }); assert.equal(setup.status, 200);
  const community = setup.body.data.community.id; const units = setup.body.data.units;
  const request = async (url: string, method = 'GET', data?: unknown) => {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': community }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  if (configured) assert.equal((await request('/api/certificate-issuance/issuer', 'PUT', issuer)).status, 200);
  assert.equal((await request('/api/owners', 'POST', { rut: '11.111.111-1', full_name: 'Propietaria registrada' })).status, 201);
  assert.equal((await request('/api/properties/' + units[0].id, 'PUT', { owner_rut: '11.111.111-1', occupancy_status: 'owner_occupied' })).status, 200);
  assert.equal((await request('/api/tenants', 'POST', { rut: '12.345.678-5', full_name: 'Arrendataria registrada', property_id: units[1].id })).status, 201);
  return { database, app, community, units, request, close: async () => { await app.close(); await database.close(); } };
}
async function session(f: Awaited<ReturnType<typeof fixture>>, role = 'user') {
  const email = randomUUID() + '@example.invalid'; const password = 'RUT-review-initial-password-2026';
  const account = await f.request('/api/users', 'POST', { full_name: 'Cuenta de revisión', email, password, role, community_ids: [f.community], property_ids: [f.units[0].id] }); assert.equal(account.status, 201);
  const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); assert.equal(login.status, 200); const initial = await login.json();
  const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': initial.data.csrfToken }, body: JSON.stringify({ currentPassword: password, newPassword: 'RUT-review-personal-password-2026' }) }); assert.equal(changed.status, 200);
  const csrf = (await changed.json()).data.csrfToken; const cookie = changed.headers.get('set-cookie')!.split(';')[0];
  const request = (url: string, body?: unknown, scope = f.community) => fetch(f.app.base + url, { method: body === undefined ? 'GET' : 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': csrf, 'X-Community-ID': scope, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { id: account.body.data.id, cookie, request };
}
async function uiFixture(configured = true) {
  const f = await fixture(configured); const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async () => { await page.goto(f.app.base + '/pages/certificates.html?community_id=' + f.community); await page.waitForLoadState('networkidle'); };
  const lookup = async (rut = '123456785', type = 'residency') => { await page.locator('#certificateRut').fill(rut); await page.locator('#rutCertificateChoice').selectOption(type); await page.locator('#findRutCertificatesBtn').click(); await page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'ready'); };
  return { ...f, page, context, goto, lookup, close: async () => { await page.unrouteAll({ behavior: 'wait' }); await context.close(); await f.close(); } };
}
async function pdfText(bytes: Buffer, cleanPresentation = false) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'); const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }); const pdf = await task.promise;
  try {
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const text = (await (await pdf.getPage(number)).getTextContent()).items.filter(item => 'str' in item).map(item => 'str' in item ? item.str : '').join(' ');
      if (cleanPresentation) assert.doesNotMatch(text, /VISTA DE PRUEBA|SIN VALIDEZ|DEMOSTRACIÓN|hora del servidor/);
      pages.push(text);
    }
    return pages.join(' ').replace(/\s+/g, ' ');
  }
  finally { await task.destroy(); }
}
async function registerReviewRecords(f: Awaited<ReturnType<typeof fixture>>) {
  for (const [rut, full_name] of [['PRUEBA-PROP-001', 'prueba1 apellido1'], ['PRUEBA-PROP-002', 'prueba2 apellido2']]) {
    assert.equal((await f.request('/api/owners', 'POST', { rut, full_name, address: '[DATOS DE PRUEBA - REVISION] Registro ficticio para revisar la aplicación.' })).status, 201);
  }
  for (const [index, unit] of f.units.entries()) {
    assert.equal((await f.request('/api/properties/' + unit.id, 'PUT', { owner_rut: index === 0 ? 'PRUEBA-PROP-001' : 'PRUEBA-PROP-002', ...(index === 0 ? { occupancy_status: 'owner_occupied' } : {}) })).status, 200);
    await f.database.query('INSERT INTO review_fixture_units(property_id,fixture_key) VALUES($1,$2)', [unit.id, 'review-unit-' + (index + 1)]);
  }
  assert.equal((await f.request('/api/tenants', 'POST', { rut: 'PRUEBA-ARR-003', full_name: 'prueba3 apellido3', property_id: f.units[2].id })).status, 201);
}
async function reviewSnapshot(f: Awaited<ReturnType<typeof fixture>>) {
  return Promise.all(['owners','properties','tenants','tenant_history','review_fixture_units','profiles','profile_properties','profile_communities','certificate_people','certificate_residences','certificate_issuers','certificates','charges','payments','payment_details','files','audit_logs'].map(table => f.database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));
}
test('an authorised issuer enters a registered RUT and receives complete available documents without duplicate identity entry or writes', async () => {
  const f = await fixture();
  try {
    const people = await f.database.query('SELECT * FROM certificate_people'); const profiles = await f.database.query('SELECT * FROM profiles ORDER BY id'); const audit = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const result = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: '123456785' }); assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.data.status, 'ready'); assert.equal(result.body.data.person.full_name, 'Arrendataria registrada');
    assert.equal(result.body.data.documents.length, 2); assert.ok(result.body.data.documents.every((row: any) => row.property_id === f.units[1].id));
    assert.deepEqual(await f.database.query('SELECT * FROM certificate_people'), people); assert.deepEqual(await f.database.query('SELECT * FROM profiles ORDER BY id'), profiles); assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
  } finally { await f.close(); }
});
test('missing community data is an administrative availability issue, never a requester form or an invented address', async () => {
  const f = await fixture(false);
  try {
    const result = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: '12.345.678-5' }); assert.equal(result.status, 200);
    assert.equal(result.body.data.status, 'unavailable'); assert.deepEqual(result.body.data.documents, []); assert.equal(result.body.data.person, null);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM certificate_issuers'))[0].count, 0);
  } finally { await f.close(); }
});
test('RUT lookup lists all eligible units as ready downloads instead of silently selecting an address or claiming residence from ownership', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request('/api/properties/' + f.units[2].id, 'PUT', { owner_rut: '11.111.111-1', occupancy_status: 'vacant' })).status, 200);
    const result = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: '11.111.111-1' }); assert.equal(result.status, 200);
    const docs = result.body.data.documents;
    assert.equal(docs.filter((row: any) => row.type === 'residency').length, 1); assert.equal(docs.filter((row: any) => row.type === 'debt_status').length, 2);
    assert.equal(docs.find((row: any) => row.type === 'residency').property_id, f.units[0].id);
  } finally { await f.close(); }
});
test('the requested PDF resolves the registered RUT again and does not accept a supplied identity amount or another unit', async () => {
  const f = await fixture();
  try {
    const response = await f.app.fetch('/api/certificate-issuance/request', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Community-ID': f.community }, body: JSON.stringify({ rut: '12.345.678-5', type: 'residency', property_id: f.units[1].id }) });
    assert.equal(response.status, 200); assert.match(response.headers.get('content-type') || '', /application\/pdf/); assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    assert.equal((await f.request('/api/certificate-issuance/request', 'POST', { rut: '12.345.678-5', type: 'residency', property_id: f.units[0].id })).status, 404);
    assert.equal((await f.request('/api/certificate-issuance/request', 'POST', { rut: '12.345.678-5', type: 'debt_status', property_id: f.units[1].id, amount: 0 })).status, 400);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM certificates'))[0].count, 0);
  } finally { await f.close(); }
});

test('an ordinary requester cannot impersonate a neighbour using a public RUT, even with an authorised unit', async () => {
  const f = await fixture();
  try {
    const person = await session(f);
    assert.equal((await f.request('/api/certificate-issuance/people/' + person.id, 'PUT', { full_name: 'Titular de la cuenta', rut: '11.111.111-1', active: true, confirmed: true, expected_version: null, residences: [{ property_id: f.units[0].id, relationship: 'resident' }] })).status, 200);
    const own = await person.request('/api/certificate-issuance/lookup', { rut: '111111111' }); assert.equal(own.status, 200); assert.equal((await own.json()).data.person.full_name, 'Titular de la cuenta');
    const other = await person.request('/api/certificate-issuance/lookup', { rut: '123456785' }); assert.equal(other.status, 200); const data = (await other.json()).data; assert.equal(data.status, 'not_found'); assert.equal(data.person, null); assert.deepEqual(data.documents, []);
    assert.equal((await person.request('/api/certificate-issuance/request', { rut: '123456785', type: 'residency', property_id: f.units[1].id })).status, 404);
    assert.equal((await person.request('/pages/certificate-settings.html')).status, 403); assert.equal((await person.request('/pages/certificate-archive.html')).status, 403);
  } finally { await f.close(); }
});
test('administrative RUT resolution honours financial and contact-read permissions without granting new capabilities', async () => {
  const f = await fixture();
  try {
    const secretary = await session(f, 'secretary'); const response = await secretary.request('/api/certificate-issuance/lookup', { rut: '123456785' }); const data = (await response.json()).data;
    assert.equal(data.status, 'ready'); assert.equal(data.documents.length, 1); assert.equal(data.documents[0].type, 'residency');
    assert.equal((await secretary.request('/api/certificate-issuance/request', { rut: '123456785', type: 'debt_status', property_id: f.units[1].id })).status, 403);
    const policy = (await f.request('/api/users/role-permissions')).body.data.roles.find((row: any) => row.code === 'secretary');
    assert.equal((await f.request('/api/users/roles/secretary/permissions', 'PUT', { permissions: ['certificates.read'], expected_version: policy.version })).status, 200);
    const reader = await session(f, 'secretary'); const lookup = await reader.request('/api/certificate-issuance/lookup', { rut: '123456785' }); assert.equal((await lookup.json()).data.status, 'not_found');
  } finally { await f.close(); }
});
test('conflicting registered identities are not guessed and non-format characters cannot make a fake RUT match', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request('/api/tenants', 'POST', { rut: '11.111.111-1', full_name: 'Otra identidad incompatible', property_id: f.units[2].id })).status, 201);
    const ambiguous = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: '111111111' }); assert.equal(ambiguous.body.data.status, 'review_required'); assert.deepEqual(ambiguous.body.data.documents, []);
    assert.equal((await f.request('/api/owners', 'POST', { rut: 'BAD123456785', full_name: 'No es un RUT legal' })).status, 201);
    assert.equal((await f.request('/api/properties/' + f.units[0].id, 'PUT', { owner_rut: 'BAD123456785', occupancy_status: 'owner_occupied' })).status, 200);
    const exact = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: '123456785' }); assert.equal(exact.body.data.documents.length, 2); assert.ok(exact.body.data.documents.every((row: any) => row.property_id === f.units[1].id));
  } finally { await f.close(); }
});
test('RUT-generated debt PDFs use actual balances and never convert failed financial reads into zero', async () => {
  const f = await fixture();
  try {
    const [calendar] = await f.database.query("SELECT to_char(current_date,'YYYY-MM') AS period,(current_date-1)::text AS due");
    assert.equal((await f.request('/api/charges', 'POST', { property_id: f.units[0].id, period: calendar.period, due_date: calendar.due, amount: 27000 })).status, 201);
    const payload = { rut: '111111111', type: 'debt_status', property_id: f.units[0].id };
    const response = await f.app.fetch('/api/certificate-issuance/request', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Community-ID': f.community }, body: JSON.stringify(payload) }); assert.equal(response.status, 200);
    assert.match(await pdfText(Buffer.from(await response.arrayBuffer())), /Saldo pendiente registrado: \$27\.000 pesos chilenos/);
    await f.database.engine.exec('ALTER VIEW charge_balances RENAME TO rut_unavailable_balances');
    assert.equal((await f.request('/api/certificate-issuance/request', 'POST', payload)).status, 503);
  } finally { await f.close(); }
});
test('the requester enters one RUT then chooses a certificate without configuring or entering its other facts', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const paths: string[] = [];
  try {
    f.page.on('request', request => { if (request.url().includes('/api/')) paths.push(request.url()); }); await f.goto();
    assert.equal(await f.page.locator('main input').count(), 1); assert.equal(await f.page.locator('main select:visible').count(), 1); assert.equal(await f.page.locator('#rutCertificateResults').isVisible(), false);
    assert.equal(await f.page.locator('#certificateAdministration').count(), 0); assert.equal(await f.page.locator('#findRutCertificatesBtn').isEnabled(), true); assert.ok(!paths.some(path => path.includes('certificate-issuance/admin')));
    await f.lookup(); assert.equal(await f.page.locator('#rutCertificateChoice option').count(), 6); assert.equal(await f.page.locator('#rutCertificateChoice').inputValue(), 'residency');
    const download = f.page.waitForEvent('download'); await f.page.locator('#downloadRutCertificateBtn').click(); const output = await download;
    const text = await pdfText(await readFile((await output.path())!)); assert.match(text, /Arrendataria registrada/); assert.match(text, /Domicilio registrado 100/);
    assert.ok(paths.every(path => !path.includes('123456785') && !path.includes('12.345.678-5'))); assert.doesNotMatch(await f.page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(sessionStorage)))), /123456785|12\.345\.678-5|Arrendataria registrada/);
  } finally { await f.close(); }
});
test('incomplete community configuration never shows an unusable download or asks the requester to enter administrative facts', { skip: !chromePath }, async () => {
  const f = await uiFixture(false);
  try {
    await f.goto(); await f.page.locator('#certificateRut').fill('123456785'); await f.page.locator('#rutCertificateChoice').selectOption('residency'); await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'warning');
    assert.match(await f.page.locator('#certificateRutStatus').innerText(), /ficha de emisión/); assert.doesNotMatch(await f.page.locator('#certificateRutStatus').innerText(), /Usted no necesita|ingresarlos aquí/); assert.equal(await f.page.locator('#rutCertificateResults').isVisible(), false); assert.equal(await f.page.locator('main input').count(), 1); assert.equal(await f.page.locator('#rutCertificateChoice').isVisible(),true);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM certificate_issuers'))[0].count, 0);
  } finally { await f.close(); }
});
test('changing the entered RUT clears prior personal results before another lookup', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.goto(); await f.lookup(); assert.match(await f.page.locator('#rutCertificatePerson').innerText(), /Arrendataria registrada/);
    await f.page.locator('#certificateRut').fill('111111111'); assert.equal(await f.page.locator('#rutCertificateChoice option').count(), 6); assert.equal(await f.page.locator('#rutCertificatePerson').innerText(), ''); assert.equal(await f.page.locator('#rutDocumentTargets input').count(),0);
    await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'ready'); assert.match(await f.page.locator('#rutCertificatePerson').innerText(), /Propietaria registrada/);
  } finally { await f.close(); }
});
test('lookup submits are synchronously coalesced and an unavailable response never reveals stale documents', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let calls = 0;
  try {
    await f.goto(); await f.page.locator('#certificateRut').fill('123456785');
    await f.page.locator('#rutCertificateChoice').selectOption('residency');
    await f.page.route('**/api/certificate-issuance/documents/resolve', async route => { calls++; await held; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated lookup unavailable' }) }); });
    await f.page.locator('#findRutCertificatesBtn').click(); assert.equal(await f.page.locator('#certificateRut').isDisabled(), true);
    await f.page.evaluate(() => { for (let i = 0; i < 2; i++) document.getElementById('certificateRutForm')!.dispatchEvent(new Event('submit', { cancelable: true })); });
    release(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'error'); assert.equal(calls, 1); assert.equal(await f.page.locator('#rutCertificateChoice option').count(), 6); assert.equal(await f.page.locator('#rutDocumentTargets input').count(),0); assert.equal(await f.page.locator('#downloadRutCertificateBtn').isDisabled(), true);
  } finally { release(); await f.close(); }
});

test('registered legacy identifiers retain their exact data and privacy guards without visual test notices or business writes', async () => {
  const f = await fixture(false);
  try {
    await registerReviewRecords(f); const before = await reviewSnapshot(f);
    const result = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: 'prueba-prop-001' }); assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.data.status, 'ready'); assert.equal(result.body.data.preview, true); assert.equal(result.body.data.person.full_name, 'prueba1 apellido1');
    assert.equal(result.body.data.documents.length, 2); assert.ok(result.body.data.documents.every((row: any) => row.property_id === f.units[0].id));
    const owner = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: 'PRUEBA-PROP-002' }); assert.equal(owner.body.data.preview, true); assert.ok(owner.body.data.documents.every((row: any) => row.type === 'debt_status'));
    const tenant = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: 'PRUEBA-ARR-003' }); assert.equal(tenant.body.data.preview, true); assert.equal(tenant.body.data.documents.length, 2); assert.ok(tenant.body.data.documents.every((row: any) => row.property_id === f.units[2].id));
    for (const type of ['residency','debt_status']) {
      const response = await f.app.fetch('/api/certificate-issuance/request', { method: 'POST', headers: { 'X-Community-ID': f.community, 'Content-Type': 'application/json' }, body: JSON.stringify({ rut: 'PRUEBA-PROP-001', type, property_id: f.units[0].id }) });
      assert.equal(response.status, 200); assert.doesNotMatch(response.headers.get('content-disposition') || '', /vista-de-prueba/); assert.equal(response.headers.get('cache-control'), 'private, no-store');
      // PDF extraction inserts layout whitespace when the identifier wraps at a hyphen.
      const text = await pdfText(Buffer.from(await response.arrayBuffer()), true); assert.match(text, /identificador registrado N.º PRUEBA-\s*PROP-001/); assert.match(text, /Pendiente de registro/); assert.doesNotMatch(text, /cédula de identidad \/ RUT N.º PRUEBA|certifica que/);
    }
    assert.deepEqual(await reviewSnapshot(f), before);
    const legal = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: '123456785' }); assert.equal(legal.body.data.status, 'unavailable');
  } finally { await f.close(); }
});
test('review mode never accepts arbitrary identifiers or a caller supplied preview and legal configurations remain RUT-only', async () => {
  const f = await fixture();
  try {
    await registerReviewRecords(f);
    for (const rut of ['PRUEBA-PROP-003','PRUEBAPROP001','BAD123456785','11.111.111-2']) assert.equal((await f.request('/api/certificate-issuance/lookup', 'POST', { rut })).status, 400);
    assert.equal((await f.request('/api/certificate-issuance/lookup', 'POST', { rut: '123456785', preview: true })).status, 400);
    assert.equal((await f.request('/api/certificate-issuance/request', 'POST', { rut: 'PRUEBA-PROP-001', type: 'residency', property_id: f.units[0].id, preview: false })).status, 400);
    assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, rut: 'PRUEBA-PROP-001' })).status, 400);
    assert.equal((await f.request('/api/certificate-issuance/people/' + f.app.adminId, 'PUT', { full_name: 'prueba1 apellido1', rut: 'PRUEBA-PROP-001', active: true, confirmed: true, expected_version: null, residences: [] })).status, 400);
  } finally { await f.close(); }
});
test('review identifiers require current registered fixture provenance and cannot escape their community or substitute another unit', async () => {
  const f = await fixture(false);
  try {
    await registerReviewRecords(f); const payload = { rut: 'PRUEBA-PROP-001', type: 'residency', property_id: f.units[0].id };
    assert.equal((await f.request('/api/certificate-issuance/request', 'POST', { ...payload, property_id: f.units[1].id })).status, 404);
    await f.database.query('DELETE FROM review_fixture_units WHERE property_id=$1', [f.units[0].id]);
    const missing = await f.request('/api/certificate-issuance/lookup', 'POST', { rut: payload.rut }); assert.equal(missing.body.data.status, 'not_found'); assert.deepEqual(missing.body.data.documents, []); assert.equal(missing.body.data.person, null);
    assert.equal((await f.request('/api/certificate-issuance/request', 'POST', payload)).status, 404);
    await f.database.query('INSERT INTO review_fixture_units(property_id,fixture_key) VALUES($1,$2)', [f.units[0].id, 'review-unit-1']);
    assert.equal((await f.request('/api/owners/PRUEBA-PROP-001', 'PUT', { address: 'Not marked as review data' })).status, 200);
    assert.equal((await f.request('/api/certificate-issuance/lookup', 'POST', { rut: payload.rut })).body.data.status, 'not_found');
    const other = await f.request('/api/communities', 'POST', { name: 'Separate review context', type: 'houses', unit_count: 1 }); assert.equal(other.status, 201); const id = other.body.data.community.id;
    assert.equal((await f.request('/api/communities/' + id + '/prepare', 'POST')).status, 200);
    const foreign = await f.app.fetch('/api/certificate-issuance/lookup', { method: 'POST', headers: { 'X-Community-ID': id, 'Content-Type': 'application/json' }, body: JSON.stringify({ rut: 'PRUEBA-ARR-003' }) });
    assert.equal(foreign.status, 200); const data = (await foreign.json()).data; assert.equal(data.status, 'not_found'); assert.equal(data.person, null); assert.deepEqual(data.documents, []);
  } finally { await f.close(); }
});
test('synthetic previews preserve ordinary account privacy and administrative type permissions', async () => {
  const f = await fixture(false);
  try {
    await registerReviewRecords(f); const resident = await session(f); const result = await resident.request('/api/certificate-issuance/lookup', { rut: 'PRUEBA-PROP-001' });
    assert.equal(result.status, 200); const data = (await result.json()).data; assert.equal(data.status, 'not_found'); assert.equal(data.person, null); assert.deepEqual(data.documents, []);
    const secretary = await session(f, 'secretary'); const response = await secretary.request('/api/certificate-issuance/lookup', { rut: 'PRUEBA-ARR-003' }); const available = (await response.json()).data;
    assert.equal(available.status, 'ready'); assert.equal(available.preview, true); assert.equal(available.documents.length, 1); assert.equal(available.documents[0].type, 'residency');
    assert.equal((await secretary.request('/api/certificate-issuance/request', { rut: 'PRUEBA-ARR-003', type: 'debt_status', property_id: f.units[2].id })).status, 403);
    assert.equal((await f.request('/api/tenants/PRUEBA-ARR-003', 'DELETE')).status, 200);
    assert.equal((await f.request('/api/certificate-issuance/lookup', 'POST', { rut: 'PRUEBA-ARR-003' })).body.data.status, 'not_found');
  } finally { await f.close(); }
});
test('the simple page keeps requested copy removed and presents legacy identifiers without demo notices or filename prefixes', { skip: !chromePath }, async () => {
  const f = await uiFixture(false);
  try {
    await registerReviewRecords(f); await f.goto();
    const main = await f.page.locator('main').innerText(); assert.doesNotMatch(main, /Ingrese su RUT\. El sistema buscará|No necesita ingresar nombre, domicilio ni datos de la comunidad/);
    assert.equal(await f.page.locator('#certificateRut').getAttribute('aria-describedby'), null);
    await f.page.locator('#certificateRut').fill('PRUEBA-PROP-001'); await f.page.locator('#rutCertificateChoice').selectOption('residency'); await f.page.locator('#findRutCertificatesBtn').click();
    await f.page.waitForFunction(() => !document.getElementById('rutCertificateResults')!.hidden);
    assert.equal(await f.page.locator('#certificateRutStatus').getAttribute('data-state'), 'ready'); assert.match(await f.page.locator('#rutCertificatePerson').innerText(), /Identificación: PRUEBA-PROP-001/);
    assert.doesNotMatch(await f.page.locator('main').innerText(), /sin validez|demostración|vista de prueba|registro ficticio/i);
    assert.equal(await f.page.locator('#rutCertificateChoice').inputValue(),'residency');
    const download = f.page.waitForEvent('download'); await f.page.locator('#downloadRutCertificateBtn').click(); const output = await download;
    assert.equal(output.suggestedFilename(), 'certificado-de-residencia.pdf'); const text = await pdfText(await readFile((await output.path())!), true); assert.match(text, /FIRMA DEL SISTEMA/); assert.match(text, /prueba1 apellido1/);
    assert.equal(await f.page.locator('main input').count(), 1); assert.equal(await f.page.locator('main select').count(), 1);
  } finally { await f.close(); }
});

test('one explicit certificate selection controls the only emission button and a valid choice survives a same-RUT refresh', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const emissions: string[] = [];
  try {
    f.page.on('request', request => { if (new URL(request.url()).pathname === '/api/certificate-issuance/documents/request') emissions.push(request.postData() || ''); });
    await f.goto(); const select = f.page.locator('#rutCertificateChoice'); const button = f.page.locator('#downloadRutCertificateBtn');
    assert.equal(await select.count(), 1); assert.equal(await f.page.locator('#rutCertificateCards').count(), 0);
    assert.equal(await select.inputValue(), ''); assert.equal(await select.locator('option').first().innerText(), 'Seleccione una opción'); assert.equal(await button.isDisabled(), true); assert.deepEqual(emissions, []);
    const labels = await select.locator('option:not([value=""])').allTextContents(); assert.deepEqual(labels, labels.slice().sort(new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' }).compare));
    const key = 'debt_status'; await select.selectOption(key); assert.equal(await button.isDisabled(), true); assert.deepEqual(emissions, []);
    await f.page.locator('#certificateRut').fill('123456785');
    await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'ready'); assert.equal(await select.inputValue(), key); assert.equal(await button.isEnabled(), true); assert.deepEqual(emissions, []);
    await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'ready'); assert.equal(await select.inputValue(),key); assert.equal(await button.isEnabled(),true);
    const download = f.page.waitForEvent('download'); await button.click(); const file = await download; assert.equal(file.suggestedFilename(), 'certificado-de-situacion-de-deuda.pdf');
    assert.equal(emissions.length, 1); assert.deepEqual(JSON.parse(emissions[0]), { rut: '12.345.678-5', type: 'debt_status', target_id: f.units[1].id });
    assert.equal(await f.page.locator('#certificateRut').inputValue(),'');assert.equal(await select.inputValue(),'');
    await f.page.locator('#certificateRut').fill('111111111'); assert.equal(await select.inputValue(),''); assert.equal(await select.isEnabled(), true); assert.equal(await button.isDisabled(), true); assert.equal(await f.page.locator('#rutCertificateResults').isVisible(), false);
  } finally { await f.close(); }
});
test('a large metadata catalog does not generate PDFs on lookup or selection and submits only the chosen document', { skip: !chromePath }, async () => {
  const f = await uiFixture(); const emissions: string[] = [];
  try {
    const selected = { id: f.units[1].id, label: 'Unidad 2' };
    const targets = [selected, ...Array.from({ length: 4999 }, (_, index) => ({ id: randomUUID(), label: 'Unidad '+(index+3) }))];
    // This is a large choice-list stress test, not 5,000 implemented certificate templates.
    await f.page.route('**/api/certificate-issuance/documents/resolve', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { status: 'ready',type:'residency',label:'Certificado de residencia',signed:true, person: { full_name: 'Arrendataria registrada', rut: '12.345.678-5' }, community_name: 'Comunidad de revisión RUT', preview: false, logo_url: null, targets } }) }));
    f.page.on('request', request => { if (new URL(request.url()).pathname === '/api/certificate-issuance/documents/request') emissions.push(request.postData() || ''); });
    await f.goto(); await f.lookup(); assert.equal(await f.page.locator('#rutCertificateChoice option').count(), 6); assert.equal(await f.page.locator('#rutDocumentTargets input').count(),5000); assert.equal(await f.page.locator('#downloadRutCertificateBtn').isDisabled(),true); assert.equal(await f.page.locator('#rutCertificateDownloadForm button[type="submit"]').count(), 1); assert.equal(await f.page.locator('#previewRutCertificateBtn').count(),1); assert.deepEqual(emissions, []);
    await f.page.locator(`#rutDocumentTargets input[value="${selected.id}"]`).check(); assert.deepEqual(emissions, []);
    const download = f.page.waitForEvent('download'); await f.page.locator('#downloadRutCertificateBtn').click(); const file = await download;
    assert.match(await pdfText(await readFile((await file.path())!)), /Arrendataria registrada/); assert.equal(emissions.length, 1); assert.deepEqual(JSON.parse(emissions[0]), { rut: '12.345.678-5', type:'residency', target_id:selected.id });
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM certificates'))[0].count, 0);
  } finally { await f.close(); }
});

test('certificate preview emits only the selected PDF once and downloads the exact signed response without another emission', { skip: !chromePath }, async () => {
  const f=await uiFixture();const emissions:string[]=[];let emitted:Buffer|undefined;
  try {
    await f.page.route('**/api/certificate-issuance/documents/request*',async route=>{emissions.push(route.request().postData()||'');const response=await route.fetch();emitted=await response.body();await route.fulfill({response});});
    await f.goto();assert.equal(await f.page.locator('#previewRutCertificateBtn').isDisabled(),true);
    await f.lookup();assert.equal(await f.page.locator('#previewRutCertificateBtn').isEnabled(),true);
    assert.equal(await f.page.locator('#rutCertificateChoice').inputValue(),'residency');assert.deepEqual(emissions,[]);const before=await reviewSnapshot(f);
    await f.page.locator('#previewRutCertificateBtn').click();await f.page.waitForFunction(()=>!(document.getElementById('downloadDocumentPreview') as HTMLButtonElement)?.disabled);
    assert.equal(await f.page.locator('#privateDocumentPreview').isVisible(),true);assert.equal(emissions.length,1);
    const waiting=f.page.waitForEvent('download');await f.page.locator('#downloadDocumentPreview').click();const download=await waiting;const bytes=await readFile((await download.path())!);
    assert.deepEqual(bytes,emitted);assert.match(await pdfText(bytes,true),/Arrendataria registrada/);assert.equal(emissions.length,1);assert.deepEqual(await reviewSnapshot(f),before);
    await f.page.locator('#closeDocumentPreview').click();
    assert.equal(await f.page.locator('#certificateRut').inputValue(),'');assert.equal(await f.page.locator('#rutCertificateChoice').inputValue(),'');
    await f.lookup();assert.equal(emissions.length,1,'A new query does not emit another PDF');
    await f.page.unroute('**/api/certificate-issuance/documents/request*');await f.page.route('**/api/certificate-issuance/documents/request*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({success:false,error:'No se pudo preparar el documento'})}));
    await f.page.locator('#previewRutCertificateBtn').click();await f.page.waitForFunction(()=>document.getElementById('documentPreviewStatus')?.dataset.state==='error');await f.page.locator('#closeDocumentPreview').click();assert.equal(await f.page.locator('#certificateRutStatus').getAttribute('data-state'),'warning');assert.equal(await f.page.locator('#rutCertificateChoice').inputValue(),'residency');
    await f.page.locator('#certificateRut').fill('111111111');assert.equal(await f.page.locator('#rutCertificateResults').isVisible(),false);assert.equal(await f.page.locator('#privateDocumentPreview').isVisible(),false);
  }finally{await f.close();}
});
