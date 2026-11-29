import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TestDatabase, startTestApp } from './helpers.js';

async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Universal report fixture', type: 'houses', unit_count: 2 });
  assert.equal(configured.status, 200); const community = configured.body.data.community.id;
  async function request(url: string, method = 'GET', data?: unknown, scope = community) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  }
  const units = (await request('/api/properties')).body.data;
  return { database, app, community, units, request, close: async () => { await app.close(); await database.close(); } };
}

test('report catalog covers every implemented domain without offering secret or invented lease data', async () => {
  const f = await fixture();
  try {
    const result = await f.request('/api/reports/catalog'); assert.equal(result.status, 200);
    const keys = result.body.data.types.map((type: any) => type.key);
    for (const key of ['income', 'payments', 'expenses', 'charges', 'debt', 'balance', 'payments_all', 'units', 'owners', 'owner_archives', 'tenants', 'tenant_archives', 'rentals',
      'employees', 'contracts', 'contract_drafts', 'licenses', 'vacations', 'payslips', 'providers', 'categories', 'certificates', 'configuration', 'accounts', 'roles', 'access_grants', 'audit', 'documents', 'dashboard', 'monthly_summary']) assert.ok(keys.includes(key), key);
    assert.equal(keys.length, 30); assert.equal(new Set(keys).size, 30);
    assert.doesNotMatch(JSON.stringify(result.body.data), /password_hash|session_token|smtp_password|lease_amount/i);
  } finally { await f.close(); }
});

test('unit reports filter independent administrative occupancy and commercial states without inferring them from owners', async () => {
  const f = await fixture();
  try {
    await f.database.query("UPDATE properties SET occupancy_status='rented',commercial_status='for_sale' WHERE id=$1", [f.units[0].id]);
    await f.database.query("UPDATE properties SET occupancy_status='vacant',commercial_status='for_rent',active=false WHERE id=$1", [f.units[1].id]);
    const all = await f.request('/api/reports/records/units'); assert.equal(all.status, 200); assert.equal(all.body.data.count, 2);
    const selected = await f.request('/api/reports/records/units?status=active&occupancy=rented&commercial=for_sale');
    assert.equal(selected.status, 200); assert.equal(selected.body.data.count, 1); assert.equal(selected.body.data.totalKind, 'count');
    assert.ok(selected.body.data.rows[0].includes('Arrendada')); assert.ok(selected.body.data.rows[0].includes('En venta'));
    assert.equal((await f.request('/api/reports/records/units?status=inactive')).body.data.count, 1);
    assert.equal((await f.database.query('SELECT owner_rut FROM properties WHERE id=$1', [f.units[0].id]))[0].owner_rut, null);
  } finally { await f.close(); }
});

test('staff reports preserve salary zero and registered states without exporting clinical notes or contract snapshots', async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO employees(rut,full_name,salary,status) VALUES('universal-zero','Isolated zero staff',0,'licencia')");
    await f.database.query("INSERT INTO employees(rut,full_name,salary,status,active) VALUES('universal-inactive','Isolated inactive staff',500,'inactivo',false)");
    const result = await f.request('/api/reports/records/employees?status=licencia'); assert.equal(result.status, 200); assert.equal(result.body.data.count, 1);
    const salary = result.body.data.columns.findIndex((column: any) => column.key === 'salary');
    assert.ok(salary >= 0); assert.equal(result.body.data.rows[0][salary], 0); assert.equal(result.body.data.columns[salary].format, 'money');
    assert.equal((await f.request('/api/reports/records/employees')).body.data.count, 2);
    assert.doesNotMatch(JSON.stringify(result.body.data), /password_hash|clinical_notes|"terms"/);
  } finally { await f.close(); }
});

test('rental reports expose recorded current and closed occupancy periods without replacing the legal owner', async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO owners(rut,full_name) VALUES('universal-legal-owner','Isolated legal owner')");
    await f.database.query('UPDATE properties SET owner_rut=$1 WHERE id=$2', ['universal-legal-owner', f.units[0].id]);
    await f.database.query("INSERT INTO tenants(rut,full_name,status) VALUES('universal-tenant','Isolated tenant','arrendada')");
    await f.database.query("INSERT INTO tenant_history(property_id,tenant_rut,start_date,end_date,active) VALUES($1,'universal-tenant','2010-01-01','2011-01-01',false)", [f.units[0].id]);
    await f.database.query("INSERT INTO tenant_history(property_id,tenant_rut,start_date) VALUES($1,'universal-tenant','2020-01-01')", [f.units[0].id]);
    const current = await f.request('/api/reports/records/rentals?status=current'); assert.equal(current.status, 200); assert.equal(current.body.data.count, 1);
    assert.ok(current.body.data.rows[0].includes('Isolated legal owner')); assert.ok(current.body.data.rows[0].includes('Isolated tenant'));
    assert.equal((await f.request('/api/reports/records/rentals?status=closed')).body.data.count, 1);
    assert.equal((await f.database.query('SELECT owner_rut FROM properties WHERE id=$1', [f.units[0].id]))[0].owner_rut, 'universal-legal-owner');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM profiles'))[0].count, 1);
  } finally { await f.close(); }
});

test('every permitted record report executes its actual schema query and returns typed rows without business writes', async () => {
  const f = await fixture();
  try {
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const types = (await f.request('/api/reports/catalog')).body.data.types;
    for (const type of types.filter((type: any) => type.mode === 'records')) {
      const suffix = type.dateRequired ? '?from=2026-01-01&to=2026-12-31' : '';
      const response = await f.request('/api' + type.endpoint + suffix);
      assert.equal(response.status, 200, type.key + ': ' + JSON.stringify(response.body));
      const model = response.body.data;
      assert.equal(model.type, type.key); assert.equal(model.count, model.rows.length);
      assert.equal(model.totalKind, 'count'); assert.equal(model.total, model.count);
      assert.ok(model.columns.length >= 2);
      for (const row of model.rows) assert.equal(row.length, model.columns.length, type.key);
      assert.ok(model.columns.every((column: any) => !Object.hasOwn(column, 'sql')));
      assert.doesNotMatch(JSON.stringify(model), /password_hash|csrf_token|token_hash|old_data|new_data|data_schema/);
    }
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await f.request('/api/reports/records/units', method, {})).status, 405);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
  } finally { await f.close(); }
});

test('report filters reject malformed repeated unknown or inapplicable values and bind text as literal search', async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO owners(rut,full_name) VALUES('universal-accent','María Peña 100%_'),('universal-other','Different owner')");
    for (const query of ['?from=0000-01-01', '?from=2026-02-30', '?from=2026-02-01&to=2026-01-01', '?status=active&status=inactive', '?status=paid', '?occupancy=rented', '?commercial=for_sale', '?search=x&search=y', '?table=profiles', '?search=' + 'x'.repeat(301)]) {
      assert.equal((await f.request('/api/reports/records/owners' + query)).status, 400, query);
    }
    for (const search of ['  MARIA  PENA ', '100%_']) assert.equal((await f.request('/api/reports/records/owners?search=' + encodeURIComponent(search))).body.data.count, 1);
    assert.equal((await f.request('/api/reports/records/owners?search=' + encodeURIComponent("' OR 1=1 --"))).body.data.count, 0);
    assert.equal((await f.request('/api/reports/records/payments_all')).status, 400);
    assert.equal((await f.request('/api/reports/records/dashboard?from=2026-01-01')).status, 400);
    assert.equal((await f.request('/api/reports/records/roles?status=active')).status, 400);
    assert.equal((await f.request('/api/reports/records/not-a-table')).status, 404);
    assert.equal((await f.request('/api/reports/records/income')).status, 404);
  } finally { await f.close(); }
});

test('monthly reports preserve canonical series and use complete selected months rather than silently omitting a partial first month', async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO payments(property_id,amount,payment_date,status) VALUES($1,321,'2026-01-05','approved'),($1,654,'2026-02-10','pending')", [f.units[0].id]);
    const report = await f.request('/api/reports/records/monthly_summary?from=2026-01-20&to=2026-02-25');
    assert.equal(report.status, 200); assert.equal(report.body.data.count, 2);
    assert.deepEqual(report.body.data.rows, [['2026-01-01', 321, 0], ['2026-02-01', 0, 0]]);
    assert.equal((await f.request('/api/reports/records/monthly_summary?from=2025-12-01&to=2026-01-31')).status, 400);
  } finally { await f.close(); }
});

async function account(f: Awaited<ReturnType<typeof fixture>>, role: string, communities: string[]) {
  const email = `reports-${role}-${communities[0]}@example.invalid`; const password = 'Universal-report-test-initial-2026';
  const created = await f.app.request('/api/users', 'POST', { full_name: `Isolated ${role}`, email, password, role, community_ids: communities });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200); const session = await login.json();
  const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: login.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': session.data.csrfToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: password, newPassword: 'Universal-report-test-changed-2026' }) });
  assert.equal(changed.status, 200); const cookie = changed.headers.get('set-cookie')!.split(';')[0];
  return { id: created.body.data.id, request: async (url: string, scope = f.community) => {
    const response = await fetch(f.app.base + url, { headers: { Cookie: cookie, 'X-Community-ID': scope } }); return { status: response.status, body: await response.json() };
  } };
}

test('catalog and direct record access enforce the existing finance gate and sensitive superadmin-only types', async () => {
  const f = await fixture();
  try {
    for (const role of ['community_admin', 'treasurer']) {
      const actor = await account(f, role, [f.community]);
      const response = await actor.request('/api/reports/catalog'); assert.equal(response.status, 200);
      const keys = response.body.data.types.map((type: any) => type.key);
      assert.ok(keys.includes('employees')); assert.ok(keys.includes('units')); assert.ok(keys.includes('audit'));
      for (const key of ['accounts', 'access_grants', 'roles', 'documents']) {
        assert.equal(keys.includes(key), false); assert.equal((await actor.request('/api/reports/records/' + key)).status, 403);
      }
      assert.equal((await actor.request('/api/reports/records/employees')).status, 200);
    }
    for (const role of ['secretary', 'user']) {
      const actor = await account(f, role, [f.community]);
      assert.equal((await actor.request('/api/reports/catalog')).status, 403);
      assert.equal((await actor.request('/api/reports/records/units')).status, 403);
    }
    assert.equal((await fetch(f.app.base + '/api/reports/catalog')).status, 401);
  } finally { await f.close(); }
});

test('record and security reports stay in the requested community and do not leak other accounts or secret snapshots', async () => {
  const f = await fixture();
  try {
    const registered = await f.app.request('/api/communities', 'POST', { name: 'Universal other community', type: 'houses', unit_count: 1 }); assert.equal(registered.status, 201);
    const other = registered.body.data.community.id; assert.equal((await f.app.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    const a = await account(f, 'community_admin', [f.community]); const b = await account(f, 'community_admin', [other]);
    for (const [scope, marker] of [[f.community, 'AAA-only'], [other, 'BBB-only']]) {
      assert.equal((await f.request('/api/owners', 'POST', { rut: 'same-report-rut', full_name: marker }, scope)).status, 201);
    }
    const first = await f.request('/api/reports/records/owners'); const second = await f.request('/api/reports/records/owners', 'GET', undefined, other);
    assert.match(JSON.stringify(first.body), /AAA-only/); assert.doesNotMatch(JSON.stringify(first.body), /BBB-only/);
    assert.match(JSON.stringify(second.body), /BBB-only/); assert.doesNotMatch(JSON.stringify(second.body), /AAA-only/);
    assert.equal((await a.request('/api/reports/records/owners', other)).status, 403);
    assert.equal((await f.app.request('/api/reports/catalog')).status, 409);
    assert.equal((await f.request('/api/reports/records/owners?community_id=' + other)).status, 400);
    const accountsA = JSON.stringify((await f.request('/api/reports/records/accounts')).body.data);
    const accountsB = JSON.stringify((await f.request('/api/reports/records/accounts', 'GET', undefined, other)).body.data);
    assert.ok(accountsA.includes(a.id) === false, 'Only safe account columns are projected');
    const visible = (id: string) => id.slice(0, 4) + '…' + id.slice(-4);
    assert.ok(accountsA.includes(`reports-community_admin-${visible(f.community)}`)); assert.ok(!accountsA.includes(`reports-community_admin-${visible(other)}`));
    assert.ok(accountsB.includes(`reports-community_admin-${visible(other)}`)); assert.ok(!accountsB.includes(`reports-community_admin-${visible(f.community)}`));
    assert.doesNotMatch(accountsA + accountsB, /password_hash|token_hash|csrf_token|password_changed_at/);
    const audit = JSON.stringify((await a.request('/api/reports/records/audit')).body.data);
    assert.doesNotMatch(audit, /old_data|new_data|BBB-only|password_hash/);
    const configuration = await f.request('/api/reports/records/configuration', 'GET', undefined, other);
    assert.equal(configuration.body.data.count, 1); assert.ok(configuration.body.data.rows[0].includes('Universal other community'));
    await f.database.query('UPDATE profile_communities SET active=false WHERE profile_id=$1', [b.id]);
    assert.equal((await b.request('/api/reports/records/owners', other)).status, 403);
  } finally { await f.close(); }
});

test('oversized reports reject instead of certifying or exporting a silently truncated dataset', async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO owners(rut,full_name) SELECT 'bulk-'||n,'Isolated bulk '||n FROM generate_series(1,10001) n");
    const response = await f.request('/api/reports/records/owners'); assert.equal(response.status, 413); assert.equal(response.body.success, false);
    assert.match(response.body.error, /10.000.*Acote/);
    assert.equal((await f.request('/api/reports/records/owners?search=Isolated%20bulk%2010001')).body.data.count, 1);
  } finally { await f.close(); }
});

test('populated labor archive document and audit reports project safe metadata rather than private payloads or paths', async () => {
  const f = await fixture();
  try {
    await f.database.query("INSERT INTO employees(rut,full_name,salary) VALUES('safe-metadata','Isolated safe staff',0)");
    await f.database.query("INSERT INTO employee_contract_drafts(employee_rut,contract_type,terms,template_version,created_by) VALUES('safe-metadata','indefinido',$1,'cl-test-v1',$2)", [JSON.stringify({ private: 'PRIVATE-CONTRACT-SENTINEL' }), f.app.adminId]);
    await f.database.query("INSERT INTO employee_licenses(employee_rut,license_type,start_date,end_date,notes,file_url) VALUES('safe-metadata','Reference only','2020-01-01','2020-01-03','PRIVATE-CLINICAL-SENTINEL','https://example.invalid/PRIVATE-URL-SENTINEL')");
    await f.database.query("INSERT INTO files(path,filename,mime_type,size_bytes,uploaded_by) VALUES('contracts/PRIVATE-PATH-SENTINEL.pdf','Reference.pdf','application/pdf',99,$1)", [f.app.adminId]);
    await f.database.query("INSERT INTO person_archives(person_type,person_key,snapshot,reason,archived_by) VALUES('owner','isolated-archive',$1,'Recorded departure',$2)", [JSON.stringify({ person: { full_name: 'Isolated archived owner', private: 'PRIVATE-ARCHIVE-SENTINEL' }, history: [{ private: 'PRIVATE-HISTORY-SENTINEL' }] }), f.app.adminId]);
    for (const key of ['contract_drafts', 'licenses', 'documents', 'owner_archives', 'audit']) {
      const response = await f.request('/api/reports/records/' + key); assert.equal(response.status, 200); assert.ok(response.body.data.count > 0, key);
      assert.doesNotMatch(JSON.stringify(response.body.data), /PRIVATE-.*?-SENTINEL|file_url|old_data|new_data|"terms"|"notes"/);
    }
  } finally { await f.close(); }
});

test('configuration reports describe houses and floor quantities in Spanish instead of exposing JSON arrays', async () => {
  const f = await fixture();
  try {
    const houses = await f.request('/api/reports/records/configuration'); assert.equal(houses.status, 200);
    const columns = houses.body.data.columns.map((column: any) => column.key);
    assert.equal(houses.body.data.rows[0][columns.indexOf('type')], 'Casas');
    assert.equal(houses.body.data.rows[0][columns.indexOf('floors')], 'No aplica a comunidades de casas');
    const registration = await f.app.request('/api/communities', 'POST', { name: 'Edificio aislado', type: 'building', building_name: 'A', floor_counts: [2, 1] });
    assert.equal(registration.status, 201, JSON.stringify(registration.body)); const other = registration.body.data.community.id;
    assert.equal((await f.app.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    const before = await f.database.query('SELECT * FROM communities ORDER BY id');
    const building = await f.request('/api/reports/records/configuration', 'GET', undefined, other); assert.equal(building.status, 200);
    assert.equal(building.body.data.rows[0][columns.indexOf('type')], 'Edificio');
    assert.equal(building.body.data.rows[0][columns.indexOf('floors')], 'Piso 1: 2 departamentos; Piso 2: 1 departamento');
    assert.deepEqual(await f.database.query('SELECT * FROM communities ORDER BY id'), before);
  } finally { await f.close(); }
});

test('indicator monetary units say Pesos chilenos without changing the canonical values', async () => {
  const f = await fixture();
  try {
    const canonical = (await f.request('/api/dashboard/kpis')).body.data;
    const response = await f.request('/api/reports/records/dashboard'); assert.equal(response.status, 200);
    const monetary = response.body.data.rows.filter((row: any[]) => row[2] === 'Pesos chilenos');
    assert.equal(monetary.length, 4); assert.equal(monetary[0][1], String(canonical.totalIncome));
    assert.equal(monetary[3][1], String(canonical.totalDebt)); assert.doesNotMatch(JSON.stringify(response.body.data.rows), /\bCLP\b/);
  } finally { await f.close(); }
});

test('audit reports translate operations and resources and mask references without rewriting the original audit', async () => {
  const f = await fixture(); const id = '7bf79dd4-53b8-8ee7-9234-094b2edb89d6';
  try {
    await f.database.query('INSERT INTO expenses(id,amount,description) VALUES($1,123,$2)', [id, 'Egreso aislado']);
    const before = await f.database.query('SELECT * FROM audit_logs ORDER BY id');
    const response = await f.request('/api/reports/records/audit?status=INSERT&search=egreso'); assert.equal(response.status, 200);
    assert.equal(response.body.data.count, 1); const row = response.body.data.rows[0];
    assert.equal(row[1], 'Alta'); assert.equal(row[2], 'Egresos'); assert.equal(row[3], 'Egreso · referencia 7bf7…89d6');
    assert.doesNotMatch(JSON.stringify(response.body.data.rows), /INSERT|expenses|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i);
    assert.equal((await f.request('/api/reports/records/audit?search=' + encodeURIComponent('7bf7…89d6'))).body.data.count, 1);
    assert.deepEqual(await f.database.query('SELECT * FROM audit_logs ORDER BY id'), before);
    assert.equal((await f.database.query('SELECT id FROM expenses WHERE id=$1', [id]))[0].id, id);
  } finally { await f.close(); }
});

test('report values use Spanish labels for roles permissions payment methods certificate types and document metadata', async () => {
  const f = await fixture();
  try {
    const id = '7bf79dd4-53b8-8ee7-9234-094b2edb89d6';
    await f.database.query("INSERT INTO payments(property_id,amount,payment_date,method,reference) VALUES($1,123,'2026-01-01','bank_transfer',$2)", [f.units[0].id, id]);
    await f.database.query("INSERT INTO employees(rut,full_name) VALUES('report-labels','Empleado aislado')");
    await f.database.query("INSERT INTO employee_contracts(employee_rut,contract_type,start_date) VALUES('report-labels','plazo_fijo','2020-01-01')");
    const [file] = await f.database.query("INSERT INTO files(path,filename,mime_type,size_bytes) VALUES('certificates/isolated.pdf','Documento.pdf','application/pdf',12) RETURNING id");
    await f.database.query("INSERT INTO certificates(property_id,file_id,title,certificate_type,created_by) VALUES($1,$2,'Certificado aislado','residency',$3)", [f.units[0].id, file.id, f.app.adminId]);
    const roles = (await f.request('/api/reports/records/roles')).body.data.rows;
    assert.match(JSON.stringify(roles), /Superadministrador|Consultar información financiera/);
    assert.doesNotMatch(JSON.stringify(roles), /super_admin|community_admin|finance\.read|staff\.write/);
    const payments = (await f.request('/api/reports/records/payments_all?from=2026-01-01&to=2026-01-31')).body.data.rows;
    assert.ok(payments[0].includes('Transferencia bancaria')); assert.ok(payments[0].includes('7bf7…89d6'));
    assert.ok((await f.request('/api/reports/records/contracts')).body.data.rows[0].includes('Plazo fijo'));
    assert.ok((await f.request('/api/reports/records/certificates')).body.data.rows[0].includes('Residencia'));
    const documents = (await f.request('/api/reports/records/documents')).body.data.rows;
    assert.ok(documents[0].includes('Certificados')); assert.ok(documents[0].includes('Documento PDF'));
    assert.doesNotMatch(JSON.stringify(documents), /application\/pdf|certificates/);
  } finally { await f.close(); }
});
