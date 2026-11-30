import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp, schema, schema8 } from './helpers.js';
import { applyCertificateSchema, certificateMigrationPlan, CERTIFICATE_TABLES } from '../scr/config/certificateSchema.js';
import { certificateRut } from '../scr/services/certificateIssuanceService.js';

const issuer = { rut: '76.123.456-0', address: 'Calle de revisión 100', city: 'Santiago', responsible_name: 'Administración de revisión', responsible_rut: '12.345.678-5', responsible_title: 'Administrador' };
const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value): value is string => !!value && existsSync(value));
let browser: Browser; let uploadDirectory: string; const previousUploadDirectory = process.env.UPLOAD_DIR;
before(async () => {
  const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir(); await mkdir(root, { recursive: true });
  uploadDirectory = await mkdtemp(path.join(root, 'certificate-issuance-test-')); process.env.UPLOAD_DIR = uploadDirectory;
  if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => { await browser?.close(); await rm(uploadDirectory, { recursive: true, force: true }); if (previousUploadDirectory === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = previousUploadDirectory; });
async function fixture(database = new TestDatabase()) {
  await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Comunidad de revisión aislada', type: 'houses', unit_count: 3 }); assert.equal(configured.status, 200);
  const community = configured.body.data.community.id; const properties = configured.body.data.units;
  const request = async (url: string, method = 'GET', body?: unknown) => {
    const response = await app.fetch(url, { method, headers: { 'X-Community-ID': community, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const [root] = await database.query('SELECT full_name,email,role FROM profiles WHERE id=$1', [app.adminId]);
  assert.equal((await request('/api/users/' + app.adminId, 'PUT', { property_ids: [properties[0].id] })).status, 200);
  return { database, app, community, properties, request, root, close: async () => { await app.close(); await database.close(); } };
}
async function configure(f: Awaited<ReturnType<typeof fixture>>, profile = f.app.adminId, relationship = 'resident', rut = '11.111.111-1', fullName = 'Residente de revisión') {
  assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, expected_version: null })).status, 200);
  const result = await f.request('/api/certificate-issuance/people/' + profile, 'PUT', { full_name: fullName, rut, active: true, expected_version: null, confirmed: true,
    residences: [{ property_id: f.properties[0].id, relationship }] }); assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body.data;
}
async function account(f: Awaited<ReturnType<typeof fixture>>, properties = [f.properties[0].id], role = 'user') {
  const email = randomUUID() + '@example.invalid'; const password = 'Certificate-issue-initial-2026';
  const created = await f.request('/api/users', 'POST', { full_name: 'Display name is not legal identity', email, password, role, community_ids: [f.community], property_ids: properties }); assert.equal(created.status, 201);
  const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); assert.equal(login.status, 200);
  const initial = await login.json(); const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': initial.data.csrfToken }, body: JSON.stringify({ currentPassword: password, newPassword: 'Certificate-issue-personal-2026' }) }); assert.equal(changed.status, 200);
  const csrf = (await changed.json()).data.csrfToken; const cookie = changed.headers.get('set-cookie')!.split(';')[0];
  const request = (url: string, method = 'GET', body?: unknown, scope = f.community) => fetch(f.app.base + url, { method, headers: { Cookie: cookie, 'X-CSRF-Token': csrf, 'X-Community-ID': scope, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { id: created.body.data.id, cookie, request };
}
async function uiFixture(database = new TestDatabase()) {
  const f = await fixture(database); const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const goto = async () => { await page.goto(f.app.base + '/pages/certificates.html?community_id=' + f.community); await page.waitForLoadState('networkidle'); };
  return { ...f, context, page, goto, close: async () => { await page.unrouteAll({ behavior: 'wait' }); await context.close(); await f.close(); } };
}
async function extractedText(bytes: Buffer) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }); const pdf = await task.promise;
  try {
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) pages.push((await (await pdf.getPage(number)).getTextContent()).items.filter(item => 'str' in item).map(item => 'str' in item ? item.str : '').join(' '));
    return pages.join(' ').replace(/\s+/g, ' ');
  } finally { await task.destroy(); }
}

test('RUT check digits accept synthetic formatted variants including K and zero without weakening validation', () => {
  for (const value of ['12.345.678-5', '123456785', '6-k', '76.123.456-0']) assert.doesNotThrow(() => certificateRut(value));
  for (let index = 0; index < 1000; index++) {
    const body = String(10000000 + index * 7919);
    const sum = [...body].reduce((total, digit, position) => total + Number(digit) * (2 + (body.length - 1 - position) % 6), 0);
    const check = (11 - sum % 11) % 11; const digit = check === 10 ? 'K' : String(check);
    for (const value of [body + digit, body + '-' + digit, ' ' + body + '-' + digit.toLowerCase() + ' ', body.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + digit]) assert.doesNotThrow(() => certificateRut(value));
    assert.throws(() => certificateRut(body + '-' + (digit === '0' ? '1' : '0')), error => (error as Error).message.includes('verificador incorrecto'));
  }
});

test('certificate schema eight creates empty local verification tables and preserves existing identities and financial records on repeat', async () => {
  const f = await fixture();
  try {
    assert.equal((await certificateMigrationPlan(f.database)).alreadyApplied, true);
    const rows = await f.database.query('SELECT * FROM profiles ORDER BY id');
    for (const table of CERTIFICATE_TABLES) assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM ' + table))[0].count, 0);
    await applyCertificateSchema(f.database, await schema(), 'public');
    assert.deepEqual(await f.database.query('SELECT * FROM profiles ORDER BY id'), rows);
    assert.equal((await f.database.query('SELECT max(version) AS version FROM schema_migrations'))[0].version, 10);
  } finally { await f.close(); }
});
test('own certificate options distinguish missing verified identity and issuer from an available downloadable document', async () => {
  const f = await fixture();
  try {
    const response = await f.request('/api/certificate-issuance'); assert.equal(response.status, 200);
    assert.equal(response.body.data.ready, true); assert.equal(response.body.data.issuer_configured, false); assert.equal(response.body.data.person, null);
    assert.deepEqual(response.body.data.units, []); assert.equal(response.body.data.templates.length, 2);
    const responsePdf = await f.app.fetch('/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id, { headers: { 'X-Community-ID': f.community } });
    assert.equal(responsePdf.status, 409);
  } finally { await f.close(); }
});
test('superadmin explicitly configures a verified resident without changing the account unit grants or contacts', async () => {
  const f = await fixture();
  try {
    const grants = await f.database.query('SELECT * FROM profile_properties ORDER BY profile_id,property_id'); const account = await f.database.query('SELECT * FROM profiles ORDER BY id');
    const configured = await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, expected_version: null }); assert.equal(configured.status, 200, JSON.stringify(configured.body));
    const person = await f.request('/api/certificate-issuance/people/' + f.app.adminId, 'PUT', { full_name: 'Residente de revisión', rut: '11.111.111-1', active: true, expected_version: null, confirmed: true,
      residences: [{ property_id: f.properties[0].id, relationship: 'resident' }] }); assert.equal(person.status, 200, JSON.stringify(person.body));
    assert.deepEqual(await f.database.query('SELECT * FROM profile_properties ORDER BY profile_id,property_id'), grants); assert.deepEqual(await f.database.query('SELECT * FROM profiles ORDER BY id'), account);
    const options = await f.request('/api/certificate-issuance'); assert.equal(options.body.data.units.length, 1); assert.equal(options.body.data.person.rut, '11.111.111-1');
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const pdf = await f.app.fetch('/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id, { headers: { 'X-Community-ID': f.community } });
    assert.equal(pdf.status, 200); assert.match(pdf.headers.get('content-type') || '', /application\/pdf/); assert.match(pdf.headers.get('cache-control') || '', /no-store/);
    const bytes = Buffer.from(await pdf.arrayBuffer()); assert.equal(bytes.subarray(0, 5).toString(), '%PDF-'); assert.ok(bytes.length > 2000);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 0);
  } finally { await f.close(); }
});

test('a resident downloads their legal identity not account display name or the unit owners name and cannot configure issuance', async () => {
  const f = await fixture();
  try {
    const resident = await account(f); await configure(f, resident.id, 'resident', '12.345.678-5', 'María Pérez González');
    assert.equal((await resident.request('/api/certificate-issuance/admin')).status, 403);
    assert.equal((await resident.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, expected_version: null })).status, 403);
    assert.equal((await resident.request('/api/certificate-issuance/people/' + resident.id, 'PUT', {})).status, 403);
    const page = await resident.request('/pages/certificates.html'); assert.equal(page.status, 200);
    const response = await resident.request('/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id); assert.equal(response.status, 200);
    const text = await extractedText(Buffer.from(await response.arrayBuffer())); assert.match(text, /María Pérez González/); assert.match(text, /12\.345\.678-5/); assert.match(text, /reside en la unidad/);
    assert.doesNotMatch(text, /es propietario|Display name|\[NOMBRE|FIRMA DIGITAL VÁLIDA/i); assert.match(text, /certificado autofirmado del sistema/i);
  } finally { await f.close(); }
});

test('debt PDF preserves canonical approved-only balances and separates due today from overdue at the database cutoff', async () => {
  const f = await fixture();
  try {
    await configure(f);
    const [calendar] = await f.database.query("SELECT current_date::text AS today,(current_date-3)::text AS past,(current_date+3)::text AS future,to_char(current_date,'YYYY-MM') AS period,to_char(current_date-interval '1 month','YYYY-MM') AS previous,to_char(current_date-interval '2 months','YYYY-MM') AS older");
    const charges = [];
    for (const [amount, due] of [[10000, calendar.past], [1000, calendar.future], [2000, calendar.today]]) {
      const result = await f.request('/api/charges', 'POST', { property_id: f.properties[0].id, amount, period: [calendar.older, calendar.previous, calendar.period][charges.length], due_date: due }); assert.equal(result.status, 201); charges.push(result.body.data);
    }
    const approved = await f.request('/api/payments', 'POST', { property_id: f.properties[0].id, amount: 3000, payment_date: calendar.today, method: 'efectivo', details: [{ charge_id: charges[0].id, amount: 3000 }] }); assert.equal(approved.status, 201);
    assert.equal((await f.request('/api/payments/' + approved.body.data.id + '/approve', 'POST')).status, 200);
    const pending = await f.request('/api/payments', 'POST', { property_id: f.properties[0].id, amount: 500, payment_date: calendar.today, method: 'efectivo', details: [{ charge_id: charges[0].id, amount: 500 }] }); assert.equal(pending.status, 201);
    const before = await f.database.query('SELECT * FROM charge_balances ORDER BY id'); const audit = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const response = await f.app.fetch('/api/certificate-issuance/download?type=debt_status&property_id=' + f.properties[0].id, { headers: { 'X-Community-ID': f.community } }); assert.equal(response.status, 200);
    const text = await extractedText(Buffer.from(await response.arrayBuffer())); assert.match(text, /Saldo pendiente registrado: \$10\.000 pesos chilenos/); assert.match(text, /monto vencido: \$7\.000 pesos chilenos/); assert.match(text, /aún no vencido: \$3\.000 pesos chilenos/);
    assert.doesNotMatch(text, /no registra saldo pendiente/); assert.match(text, /no atribuye una obligación personal/);
    assert.deepEqual(await f.database.query('SELECT * FROM charge_balances ORDER BY id'), before); assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
  } finally { await f.close(); }
});

test('a verified empty balance can state no pending debt but a failing financial read cannot issue a zero-debt PDF', async () => {
  const f = await fixture();
  try {
    await configure(f);
    const endpoint = '/api/certificate-issuance/download?type=debt_status&property_id=' + f.properties[0].id;
    const response = await f.app.fetch(endpoint, { headers: { 'X-Community-ID': f.community } }); assert.equal(response.status, 200);
    assert.match(await extractedText(Buffer.from(await response.arrayBuffer())), /no registra saldo pendiente/);
    await f.database.engine.exec('ALTER VIEW charge_balances RENAME TO temporarily_unavailable_balances');
    const failure = await f.app.fetch(endpoint, { headers: { 'X-Community-ID': f.community } }); assert.equal(failure.status, 503); assert.match(failure.headers.get('content-type') || '', /json/);
    const residence = await f.app.fetch('/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id, { headers: { 'X-Community-ID': f.community } }); assert.equal(residence.status, 200);
  } finally { await f.close(); }
});

test('being the owner or having unit access is not automatic proof of residence', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request('/api/owners', 'POST', { rut: '11.111.111-1', full_name: 'Registered owner' })).status, 201);
    assert.equal((await f.request('/api/properties/' + f.properties[0].id, 'PUT', { owner_rut: '11.111.111-1', occupancy_status: 'rented' })).status, 200);
    await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, expected_version: null });
    const owner = await f.request('/api/certificate-issuance/people/' + f.app.adminId, 'PUT', { full_name: 'Registered owner', rut: '11.111.111-1', active: true, confirmed: true, expected_version: null, residences: [{ property_id: f.properties[0].id, relationship: 'owner' }] });
    assert.equal(owner.status, 400); assert.equal((await f.request('/api/certificate-issuance')).body.data.person, null);
    assert.equal((await f.request('/api/properties/' + f.properties[0].id, 'PUT', { occupancy_status: 'owner_occupied' })).status, 200);
    const verified = await f.request('/api/certificate-issuance/people/' + f.app.adminId, 'PUT', { full_name: 'Registered owner', rut: '11.111.111-1', active: true, confirmed: true, expected_version: null, residences: [{ property_id: f.properties[0].id, relationship: 'owner' }] }); assert.equal(verified.status, 200);
    assert.equal((await f.request('/api/certificate-issuance')).body.data.units.length, 1);
  } finally { await f.close(); }
});

test('a tenant uses the same residence format and ending occupancy removes their ability to certify that address', async () => {
  const f = await fixture();
  try {
    const tenant = await account(f);
    assert.equal((await f.request('/api/tenants', 'POST', { rut: '12.345.678-5', full_name: 'Arrendataria de revisión', property_id: f.properties[0].id })).status, 201);
    await configure(f, tenant.id, 'tenant', '12.345.678-5', 'Arrendataria de revisión');
    const endpoint = '/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id;
    const response = await tenant.request(endpoint); assert.equal(response.status, 200); const text = await extractedText(Buffer.from(await response.arrayBuffer()));
    assert.match(text, /reside en la unidad/); assert.doesNotMatch(text, /es propietario/);
    assert.equal((await f.request('/api/tenants/' + encodeURIComponent('12.345.678-5'), 'PUT', { property_id: f.properties[1].id })).status, 200);
    assert.equal((await tenant.request(endpoint)).status, 409); assert.equal((await (await tenant.request('/api/certificate-issuance')).json()).data.units[0].residency_allowed, false);
  } finally { await f.close(); }
});

test('revoked access and later reassignment require a new explicit residence verification, not restoration from an old link', async () => {
  const f = await fixture();
  try {
    const person = await account(f); const verified = await configure(f, person.id);
    const endpoint = '/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id;
    assert.equal((await person.request(endpoint)).status, 200);
    await f.request('/api/users/' + person.id, 'PUT', { property_ids: [] }); assert.equal((await person.request(endpoint)).status, 404);
    await f.request('/api/users/' + person.id, 'PUT', { property_ids: [f.properties[0].id] }); assert.equal((await person.request(endpoint)).status, 409);
    const update = await f.request('/api/certificate-issuance/people/' + person.id, 'PUT', { full_name: 'Residente de revisión', rut: '11.111.111-1', active: true, confirmed: true, expected_version: verified.version, residences: [{ property_id: f.properties[0].id, relationship: 'resident' }] }); assert.equal(update.status, 200);
    assert.equal((await person.request(endpoint)).status, 200);
  } finally { await f.close(); }
});

test('configuration and verification repeats preserve timestamps and audit while stale different changes conflict', async () => {
  const f = await fixture();
  try {
    const verified = await configure(f);
    const options = (await f.request('/api/certificate-issuance/admin')).body.data;
    const audit = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const repeatedIssuer = await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, expected_version: null }); assert.equal(repeatedIssuer.status, 200); assert.equal(repeatedIssuer.body.data.changed, false);
    const repeated = await f.request('/api/certificate-issuance/people/' + f.app.adminId, 'PUT', { full_name: 'Residente de revisión', rut: '11.111.111-1', active: true, expected_version: null, confirmed: true, residences: [{ property_id: f.properties[0].id, relationship: 'resident' }] }); assert.equal(repeated.status, 200); assert.equal(repeated.body.data.changed, false);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), audit);
    const changed = await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, city: 'Otra ciudad', expected_version: options.issuer_version }); assert.equal(changed.status, 200);
    assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, city: 'Ciudad obsoleta', expected_version: options.issuer_version })).status, 409);
    assert.equal((await f.request('/api/certificate-issuance/people/' + f.app.adminId, 'PUT', { full_name: 'Different identity', rut: '11.111.111-1', active: true, expected_version: null, confirmed: true, residences: [] })).status, 409);
    assert.equal(repeated.body.data.version, verified.version);
  } finally { await f.close(); }
});

test('a caller cannot supply another identity or request unassigned units and invalid RUTs or missing confirmation are rejected', async () => {
  const f = await fixture();
  try {
    await configure(f); const endpoint = '/api/certificate-issuance/download?type=residency&property_id=';
    assert.equal((await f.app.fetch(endpoint + f.properties[1].id, { headers: { 'X-Community-ID': f.community } })).status, 404);
    assert.equal((await f.app.fetch(endpoint + f.properties[0].id + '&full_name=Foreign', { headers: { 'X-Community-ID': f.community } })).status, 400);
    assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, rut: '11.111.111-2', expected_version: null })).status, 400);
    assert.equal((await f.request('/api/certificate-issuance/people/' + f.app.adminId, 'PUT', { full_name: 'Name', rut: '11.111.111-1', active: true, expected_version: null, confirmed: false, residences: [] })).status, 400);
  } finally { await f.close(); }
});

test('a verified nonresident can request unit debt without a false residence certificate and type permissions still apply', async () => {
  const f = await fixture();
  try {
    const resident = await account(f);
    await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, expected_version: null });
    const person = await f.request('/api/certificate-issuance/people/' + resident.id, 'PUT', { full_name: 'Propietario no residente', rut: '11.111.111-1', active: true, expected_version: null, confirmed: true, residences: [] }); assert.equal(person.status, 200);
    assert.equal((await resident.request('/api/certificate-issuance/download?type=debt_status&property_id=' + f.properties[0].id)).status, 200);
    assert.equal((await resident.request('/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id)).status, 409);
    const secretary = await account(f, [f.properties[0].id], 'secretary'); await configure(f, secretary.id);
    const options = (await (await secretary.request('/api/certificate-issuance')).json()).data;
    assert.equal(options.templates.length, 1); assert.equal(options.templates[0].code, 'residency');
    assert.equal((await secretary.request('/api/certificate-issuance/download?type=debt_status&property_id=' + f.properties[0].id)).status, 403);
  } finally { await f.close(); }
});

test('the schema seven upgrade is additive in two prepared namespaces and a repeated plan is a no-op', async () => {
  const database = new TestDatabase();
  try {
    const source = await schema8(); const schema7 = source.replace(/-- BEGIN CERTIFICATE ISSUANCE UPGRADE[\s\S]+?-- END CERTIFICATE ISSUANCE UPGRADE/, ''); await database.engine.exec(schema7);
    const app = await startTestApp(database, { admin: true });
    try {
      await app.request('/api/community', 'PUT', { name: 'First namespace', type: 'houses', unit_count: 1 });
      const second = await app.request('/api/communities', 'POST', { name: 'Second namespace', type: 'houses', unit_count: 1 });
      const id = second.body.data.community.id; assert.equal((await app.request('/api/communities/' + id + '/prepare', 'POST')).status, 200);
      const plan = await certificateMigrationPlan(database); assert.equal(plan.version, 7); assert.equal(plan.namespaces.length, 2);
      const profiles = await database.query('SELECT * FROM profiles ORDER BY id'); const units = await database.query('SELECT * FROM properties ORDER BY id'); const grants = await database.query('SELECT * FROM profile_communities ORDER BY profile_id,community_id');
      await database.transaction(async client => { for (const namespace of plan.namespaces) await applyCertificateSchema(client, source, namespace); await client.query('INSERT INTO schema_migrations(version) VALUES(8)'); });
      assert.deepEqual(await database.query('SELECT * FROM profiles ORDER BY id'), profiles); assert.deepEqual(await database.query('SELECT * FROM properties ORDER BY id'), units); assert.deepEqual(await database.query('SELECT * FROM profile_communities ORDER BY profile_id,community_id'), grants);
      assert.equal((await certificateMigrationPlan(database)).alreadyApplied, true);
      for (const namespace of plan.namespaces) for (const table of CERTIFICATE_TABLES) assert.equal((await database.query(`SELECT count(*)::integer AS count FROM "${namespace}"."${table}"`))[0].count, 0);
    } finally { await app.close(); }
  } finally { await database.close(); }
});

test('a late migration failure rolls back all new tables and the version marker without touching previous rows', async () => {
  const database = new TestDatabase();
  try {
    const source = await schema8(); await database.engine.exec(source.replace(/-- BEGIN CERTIFICATE ISSUANCE UPGRADE[\s\S]+?-- END CERTIFICATE ISSUANCE UPGRADE/, ''));
    const before = await database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code');
    await assert.rejects(database.transaction(async client => { await applyCertificateSchema(client, source, 'public'); await client.query('INSERT INTO schema_migrations(version) VALUES(8)'); throw new Error('Isolated late DDL failure'); }), /Isolated late DDL failure/);
    assert.equal((await database.query('SELECT max(version) AS version FROM schema_migrations'))[0].version, 7);
    for (const table of CERTIFICATE_TABLES) assert.equal((await database.query('SELECT to_regclass($1) IS NULL AS absent', ['public.' + table]))[0].absent, true);
    assert.deepEqual(await database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'), before);
  } finally { await database.close(); }
});

test('a verified identity and issuer in one community never authorise or personalise another community', async () => {
  const f = await fixture();
  try {
    await configure(f); const registered = await f.request('/api/communities', 'POST', { name: 'Otra comunidad aislada', type: 'houses', unit_count: 1 }); const other = registered.body.data.community.id;
    assert.equal((await f.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    const response = await f.app.fetch('/api/certificate-issuance', { headers: { 'X-Community-ID': other } }); assert.equal(response.status, 200); const data = (await response.json()).data;
    assert.equal(data.issuer_configured, false); assert.equal(data.person, null); assert.deepEqual(data.units, []);
    assert.equal((await f.app.fetch('/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id, { headers: { 'X-Community-ID': other } })).status, 404);
    assert.equal((await f.request('/api/certificate-issuance')).body.data.units.length, 1);
  } finally { await f.close(); }
});

test('embedded Unicode fonts preserve legal names and unsupported glyphs block a misleading PDF rather than omit characters', async () => {
  const f = await fixture();
  try {
    const person = await configure(f, f.app.adminId, 'resident', '11.111.111-1', 'Łukasz Anaïs Dvořák');
    const endpoint = '/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id;
    const response = await f.app.fetch(endpoint, { headers: { 'X-Community-ID': f.community } }); assert.equal(response.status, 200);
    assert.match(await extractedText(Buffer.from(await response.arrayBuffer())), /Łukasz Anaïs Dvořák/);
    const changed = await f.request('/api/certificate-issuance/people/' + f.app.adminId, 'PUT', { full_name: 'Nombre con 🏢', rut: '11.111.111-1', active: true, expected_version: person.version, confirmed: true, residences: [{ property_id: f.properties[0].id, relationship: 'resident' }] }); assert.equal(changed.status, 200);
    const unsupported = await f.app.fetch(endpoint, { headers: { 'X-Community-ID': f.community } }); assert.equal(unsupported.status, 409); assert.match((await unsupported.json()).error, /tipografía/);
  } finally { await f.close(); }
});

function logoPng() {
  const crc = (bytes: Buffer) => { let value = 0xffffffff; for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : value >>> 1; } return (value ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, bytes: Buffer) => { const header = Buffer.alloc(4); header.writeUInt32BE(bytes.length); const payload = Buffer.concat([Buffer.from(type), bytes]); const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc(payload)); return Buffer.concat([header, payload, checksum]); };
  const size = Buffer.alloc(13); size.writeUInt32BE(1); size.writeUInt32BE(1, 4); size[8] = 8; size[9] = 2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', size), chunk('IDAT', deflateSync(Buffer.from([0,40,120,210]))), chunk('IEND', Buffer.alloc(0))]);
}
test('a configured private community logo is embedded without accepting a foreign image or exposing its raw file path', async () => {
  const f = await fixture();
  try {
    const person = await account(f); await configure(f, person.id); const bytes = logoPng(); const form = new FormData(); form.set('folder', 'community-logos'); form.set('file', new Blob([bytes], { type: 'image/png' }), 'logo.png');
    const uploaded = await f.app.fetch('/api/upload', { method: 'POST', headers: { 'X-Community-ID': f.community, 'Idempotency-Key': randomUUID() }, body: form }); assert.equal(uploaded.status, 201); const file = await uploaded.json();
    const current = (await f.request('/api/certificate-issuance/admin')).body.data;
    assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, logo_file_id: file.fileId, expected_version: current.issuer_version })).status, 200);
    const logo = await person.request('/api/certificate-issuance/logo'); assert.equal(logo.status, 200); assert.deepEqual(Buffer.from(await logo.arrayBuffer()), bytes);
    assert.equal((await person.request(file.fileUrl)).status, 404);
    const pdf = await person.request('/api/certificate-issuance/download?type=residency&property_id=' + f.properties[0].id); assert.equal(pdf.status, 200);
    assert.match(await extractedText(Buffer.from(await pdf.arrayBuffer())), /Residente de revisión/);
    assert.doesNotMatch(JSON.stringify((await (await person.request('/api/certificate-issuance')).json()).data), /community-logos\//);
  } finally { await f.close(); }
});

test('the actual primary UI configures verified facts and downloads a generated PDF without requiring an uploaded document', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.page.goto(f.app.base + '/pages/certificate-settings.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    for (const [id, value] of Object.entries({ issuerRut: issuer.rut, issuerAddress: issuer.address, issuerCity: issuer.city, issuerName: issuer.responsible_name, issuerResponsibleRut: issuer.responsible_rut, issuerTitle: issuer.responsible_title })) await f.page.locator('#' + id).fill(value);
    await f.page.locator('#saveCertificateIssuerBtn').click(); await f.page.waitForFunction(() => document.getElementById('issuanceAdminStatus')?.dataset.state === 'success');
    await f.page.locator('#certificateProfile').selectOption(f.app.adminId); assert.equal(await f.page.locator('#verifiedPersonName').inputValue(), '');
    await f.page.locator('#verifiedPersonName').fill('Nombre legal verificado UI'); await f.page.locator('#verifiedPersonRut').fill('11.111.111-1'); await f.page.locator('#verifiedPersonActive').check();
    await f.page.locator(`#certificateResidenceChoices input[value="${f.properties[0].id}"]`).check(); await f.page.locator('#residence-' + f.properties[0].id).selectOption('resident'); await f.page.locator('#confirmCertificateResidence').check();
    await f.page.locator('#saveCertificatePersonBtn').click(); await f.page.waitForFunction(() => document.getElementById('issuanceAdminStatus')?.textContent?.includes('residencias verificadas guardadas'));
    await f.goto(); assert.equal(await f.page.locator('#certificateRutForm input').count(), 1); assert.equal(await f.page.locator('#certificateAdministration').count(), 0);
    await f.page.locator('#certificateRut').fill('11.111.111-1'); await f.page.locator('#rutCertificateChoice').selectOption('residency'); await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'ready');
    const download = f.page.waitForEvent('download'); await f.page.locator('#downloadRutCertificateBtn').click(); const result = await download;
    assert.match(await extractedText(await readFile((await result.path())!)), /Nombre legal verificado UI/);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 0); assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 0);
  } finally { await f.close(); }
});

test('repeated download submits coalesce while pending and failed confirmation never creates a certificate or changes balances', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let requests = 0;
  try {
    await configure(f); await f.goto(); await f.page.locator('#certificateRut').fill('11.111.111-1'); await f.page.locator('#rutCertificateChoice').selectOption('debt_status'); await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'ready');
    await f.page.route('**/api/certificate-issuance/documents/request', async route => { requests++; await held; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated unavailable snapshot' }) }); });
    await f.page.locator('#downloadRutCertificateBtn').click(); assert.equal(await f.page.locator('#certificateRut').isDisabled(), true); assert.equal(await f.page.locator('#rutCertificateChoice').isDisabled(), true);
    await f.page.evaluate(() => { for (let i = 0; i < 2; i++) document.getElementById('rutCertificateDownloadForm')!.dispatchEvent(new Event('submit', { cancelable: true })); });
    release(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'error'); assert.equal(requests, 1);
    assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM certificates'))[0].count, 0); assert.equal((await f.database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 0);
  } finally { release(); await f.close(); }
});

test('a resident sees only their request form while a forbidden refresh clears personalised data and verification drafts', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    const resident = await account(f); await configure(f, resident.id); const [name, value] = resident.cookie.split('='); await f.context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
    await f.goto(); assert.equal(await f.page.locator('#certificateAdministration').count(), 0); assert.equal(await f.page.locator('#legacyCertificates').count(), 0);
    await f.page.locator('#certificateRut').fill('11.111.111-1'); await f.page.locator('#rutCertificateChoice').selectOption('residency'); await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'ready');
    assert.match(await f.page.locator('#rutCertificatePerson').innerText(), /Residente de revisión/);
    await f.page.route('**/api/certificate-issuance/documents/resolve', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated access revoked' }) }));
    await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'error');
    assert.equal(await f.page.locator('#rutCertificatePerson').innerText(), ''); assert.equal(await f.page.locator('#rutCertificateChoice option').count(), 1); assert.equal(await f.page.locator('#downloadRutCertificateBtn').isDisabled(), true); assert.equal(await f.page.locator('#certificateRut').inputValue(), '');
  } finally { await f.close(); }
});

test('stale issuer saves stay blocked and explicit reload only replaces confirmed unsaved edits', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await configure(f); await f.page.goto(f.app.base + '/pages/certificate-settings.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    await f.page.locator('#issuerCity').fill('Unsaved local city'); await f.page.locator('#certificateProfile').selectOption(f.app.adminId); await f.page.locator('#verifiedPersonName').fill('Unsaved verified name');
    const current = (await f.request('/api/certificate-issuance/admin')).body.data;
    assert.equal((await f.request('/api/certificate-issuance/issuer', 'PUT', { ...issuer, city: 'Cambio de otro administrador', expected_version: current.issuer_version })).status, 200);
    await f.page.locator('#saveCertificateIssuerBtn').click(); await f.page.waitForFunction(() => document.getElementById('issuanceAdminStatus')?.dataset.state === 'error');
    assert.equal((await f.request('/api/certificate-issuance/admin')).body.data.issuer.city, 'Cambio de otro administrador');
    assert.equal(await f.page.locator('#issuerCity').inputValue(), 'Unsaved local city');
    assert.doesNotMatch(await f.page.locator('#issuanceAdminStatus').innerText(), /borrador/i);
    let reads = 0;
    f.page.on('request', request => { if (new URL(request.url()).pathname === '/api/certificate-issuance/admin') reads++; });
    f.page.once('dialog', dialog => dialog.dismiss()); await f.page.locator('#refreshIssuanceAdminBtn').click();
    assert.equal(reads, 0); assert.equal(await f.page.locator('#issuerCity').inputValue(), 'Unsaved local city');
    assert.equal(await f.page.locator('#verifiedPersonName').inputValue(), 'Unsaved verified name');
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('#refreshIssuanceAdminBtn').click();
    await f.page.waitForFunction(() => document.getElementById('issuanceAdminStatus')?.dataset.state === 'ready');
    assert.equal(reads, 1); assert.equal(await f.page.locator('#issuerCity').inputValue(), 'Cambio de otro administrador');
    assert.equal(await f.page.locator('#verifiedPersonName').inputValue(), 'Residente de revisión');
    await f.page.locator('#issuerCity').fill('Saved after explicit reload');
    await f.page.locator('#saveCertificateIssuerBtn').click(); await f.page.waitForFunction(() => document.getElementById('issuanceAdminStatus')?.dataset.state === 'success');
    assert.equal((await f.request('/api/certificate-issuance/admin')).body.data.issuer.city, 'Saved after explicit reload');
  } finally { await f.close(); }
});

test('document settings actions clearly save document facts and stay compact across viewports', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.page.goto(f.app.base + '/pages/certificate-settings.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    const labels = { saveCertificateIssuerBtn: 'Guardar ficha', refreshIssuanceAdminBtn: 'Recargar ficha', saveCertificateSigningBtn: 'Guardar y activar', refreshCertificateSigningBtn: 'Actualizar estado', disableCertificateSigningBtn: 'Desactivar firma' };
    for (const [id, label] of Object.entries(labels)) assert.equal(await f.page.locator('#' + id).innerText(), label);
    assert.match(await f.page.locator('#certificateAdministration > summary').innerText(), /documentos/);
    for (const width of [806, 1280, 390]) {
      await f.page.setViewportSize({ width, height: 800 });
      const buttons = await f.page.evaluate(ids => ids.map(id => {
        const node = document.getElementById(id)!; const box = node.getBoundingClientRect(); const style = getComputedStyle(node);
        return { id, x: box.x, width: box.width, height: box.height, font: parseFloat(style.fontSize), weight: style.fontWeight };
      }), Object.keys(labels));
      for (const button of buttons) {
        assert.ok(button.height <= (width <= 600 ? 44 : 38) && button.height >= (width <= 600 ? 44 : 36), JSON.stringify({ viewportWidth: width, ...button }));
        assert.ok(button.width <= 240 && button.x >= 0 && button.x + button.width <= width, button.id);
        assert.equal(button.font, 14); assert.equal(button.weight, '600');
      }
    }
  } finally { await f.close(); }
});

test('ordinary administration reads preserve unsaved input without hypothetical conflict warnings or writes', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await configure(f); await f.page.goto(f.app.base + '/pages/certificate-settings.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    const before = (await f.request('/api/certificate-issuance/admin')).body.data;
    await f.page.locator('#issuerCity').fill('Unsaved local city');
    await f.page.evaluate(async () => { await (window as any).loadIssuanceAdmin(); });
    assert.equal(await f.page.locator('#issuerCity').inputValue(), 'Unsaved local city');
    assert.equal(await f.page.locator('#issuanceAdminStatus').getAttribute('data-state'), 'ready');
    assert.equal(await f.page.locator('#issuanceAdminStatus').isHidden(), true);
    assert.deepEqual((await f.request('/api/certificate-issuance/admin')).body.data, before);
  } finally { await f.close(); }
});

test('failed explicit reload keeps entered values and blocks edits until the pending read finishes', { skip: !chromePath }, async () => {
  const f = await uiFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  try {
    await configure(f); await f.page.goto(f.app.base + '/pages/certificate-settings.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    await f.page.locator('#issuerCity').fill('Unsaved local city');
    await f.page.route('**/api/certificate-issuance/admin', async route => { await held; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated administration read failure' }) }); });
    const request = f.page.waitForRequest('**/api/certificate-issuance/admin');
    f.page.once('dialog', dialog => dialog.accept()); await f.page.locator('#refreshIssuanceAdminBtn').click(); await request;
    assert.equal(await f.page.locator('#issuerCity').isDisabled(), true); assert.equal(await f.page.locator('#saveCertificateIssuerBtn').isDisabled(), true);
    release(); await f.page.waitForFunction(() => document.getElementById('issuanceAdminStatus')?.dataset.state === 'error');
    assert.equal(await f.page.locator('#issuerCity').inputValue(), 'Unsaved local city');
    assert.doesNotMatch(await f.page.locator('#issuanceAdminStatus').innerText(), /borrador|versión original/i);
    assert.equal((await f.request('/api/certificate-issuance/admin')).body.data.issuer.city, issuer.city);
  } finally { release(); await f.close(); }
});

test('invalid responsible check digits do not save a document record and corrected synthetic input saves normally', { skip: !chromePath }, async () => {
  const f = await uiFixture();
  try {
    await f.page.goto(f.app.base + '/pages/certificate-settings.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    for (const [id, value] of Object.entries({ issuerRut: issuer.rut, issuerAddress: issuer.address, issuerCity: issuer.city, issuerName: issuer.responsible_name, issuerResponsibleRut: '12.345.678-0', issuerTitle: issuer.responsible_title })) await f.page.locator('#' + id).fill(value);
    await f.page.locator('#saveCertificateIssuerBtn').click(); await f.page.waitForFunction(() => document.getElementById('issuanceAdminStatus')?.dataset.state === 'error');
    assert.match(await f.page.locator('#issuanceAdminStatus').innerText(), /RUT del responsable/);
    assert.doesNotMatch(await f.page.locator('#issuanceAdminStatus').innerText(), /borrador/i);
    assert.equal(await f.page.locator('#issuerResponsibleRut').inputValue(), '12.345.678-0');
    assert.equal((await f.request('/api/certificate-issuance/admin')).body.data.issuer, null);
    await f.page.locator('#issuerResponsibleRut').fill(issuer.responsible_rut);
    await f.page.locator('#saveCertificateIssuerBtn').click(); await f.page.waitForFunction(() => document.getElementById('issuanceAdminStatus')?.dataset.state === 'success');
    assert.equal((await f.request('/api/certificate-issuance/admin')).body.data.issuer.responsible_rut, issuer.responsible_rut);
  } finally { await f.close(); }
});

class SchemaSevenDatabase extends TestDatabase {
  override async setup() { await this.engine.exec((await schema8()).replace(/-- BEGIN CERTIFICATE ISSUANCE UPGRADE[\s\S]+?-- END CERTIFICATE ISSUANCE UPGRADE/, '')); }
}
test('before activation the UI reports the missing capability without requesting unavailable administration endpoints or pretending the database is down', { skip: !chromePath }, async () => {
  const f = await uiFixture(new SchemaSevenDatabase()); const failures: string[] = []; let adminRequests = 0;
  try {
    f.page.on('response', response => { if (response.status() >= 400 && response.url().includes('/api/')) failures.push(response.url()); });
    f.page.on('request', request => { if (request.url().includes('/api/certificate-issuance/admin')) adminRequests++; });
    await f.goto(); assert.equal(await f.page.locator('#findRutCertificatesBtn').isEnabled(), true); assert.equal(await f.page.locator('#rutCertificateResults').isVisible(), false);
    await f.page.locator('#certificateRut').fill('11.111.111-1'); await f.page.locator('#rutCertificateChoice').selectOption('residency'); await f.page.locator('#findRutCertificatesBtn').click(); await f.page.waitForFunction(() => document.getElementById('certificateRutStatus')?.dataset.state === 'warning');
    assert.match(await f.page.locator('#certificateRutStatus').innerText(), /Administración/);
    assert.equal(adminRequests, 0); assert.deepEqual(failures, []); assert.equal((await f.database.query('SELECT max(version) AS version FROM schema_migrations'))[0].version, 7);
  } finally { await f.close(); }
});
