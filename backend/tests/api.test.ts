import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startTestApp, LegacyTestDatabase as TestDatabase, legacySchema as schema } from './helpers.js';
import { unitStateUpgradeSql } from '../scripts/unit-state-sql.js';
import { PostgresDatabase } from '../scr/config/database.js';

const database = new TestDatabase();
let app: Awaited<ReturnType<typeof startTestApp>>;
let uploadDir: string;
const previousUploadDir = process.env.UPLOAD_DIR;
before(async () => {
  const tempRoot = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir();
  await mkdir(tempRoot, { recursive: true });
  uploadDir = await mkdtemp(path.join(tempRoot, 'condominio-test-'));
  process.env.UPLOAD_DIR = uploadDir;
  await database.setup();
  app = await startTestApp(database, { admin: true });
});
beforeEach(() => database.reset());
after(async () => {
  await app?.close(); await database.close();
  if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
  if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR;
  else process.env.UPLOAD_DIR = previousUploadDir;
});

async function ok(url: string, method = 'GET', body?: unknown, status = 200) {
  const result = await app.request(url, method, body);
  assert.equal(result.status, status, JSON.stringify(result.body));
  assert.equal(result.body.success, true);
  return result.body.data;
}
async function property(unit = '001', owner = true) {
  if (owner) await ok('/api/owners', 'POST', { rut: `owner-${unit}`, full_name: `Owner ${unit}` }, 201);
  const rows = await ok('/api/properties', 'POST', { unit_number: unit, owner_rut: owner ? `owner-${unit}` : null }, 201);
  return rows[0];
}
const today = () => new Date().toISOString().slice(0, 10);
const currentPeriod = () => today().slice(0, 7) + '-01';
async function charge(propertyId: string, amount = 100000, period = '2025-01-01', extra = {}) {
  return ok('/api/charges', 'POST', { property_id: propertyId, amount, period, due_date: '2025-01-31', ...extra }, 201);
}
async function payment(propertyId: string, chargeId: string, amount = 30000) {
  return ok('/api/payments', 'POST', { property_id: propertyId, amount, payment_date: today(),
    details: [{ charge_id: chargeId, amount }] }, 201);
}

test('schema is repeatable, self-contained and has no demo business records', async () => {
  await database.setup();
  assert.equal((await database.query('SELECT count(*)::integer AS count FROM expense_categories'))[0].count, 8);
  assert.equal((await database.query('SELECT count(*)::integer AS count FROM owners'))[0].count, 0);
  assert.equal((await database.query("SELECT count(*)::integer AS count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"))[0].count, 29);
});

test('all existing read routes and new real-data charts work on an empty schema', async () => {
  for (const url of ['/owners', '/properties', '/tenants', '/charges', '/charges/pending', '/charges/overdue', '/charges/summary',
    '/payments', '/payments/pending', '/payments/summary', '/expenses', '/expenses/pending', '/expenses/summary',
    '/providers', '/employees', '/employees/active', '/payslips', '/payslips/summary', '/expense-categories', '/arrears',
    '/arrears/stats', '/dashboard/kpis', '/dashboard/chart/monthly', '/dashboard/chart/charges', '/dashboard/chart/expenses',
    '/dashboard/chart/debt', '/dashboard/activity', '/dashboard/alerts', '/health']) await ok('/api' + url);
});

test('natural-key updates cascade, soft deletion filters lists and missing records return 404', async () => {
  const p = await property();
  await ok('/api/owners/owner-001', 'PUT', { rut: 'new-rut', full_name: "O'Connor" });
  const row = await ok(`/api/properties/${p.id}`);
  assert.equal(row.owner_rut, 'new-rut'); assert.equal(row.owners.full_name, "O'Connor");
  await ok('/api/owners/new-rut', 'DELETE');
  assert.equal((await ok(`/api/properties/${p.id}`)).owner_rut, 'new-rut', 'The legal owner identity survives contact removal');
  assert.equal((await ok('/api/owners/archives')).length, 1);
  assert.deepEqual(await ok('/api/owners'), []);
  assert.equal((await app.request('/api/owners/new-rut')).status, 404);
});

test('owners persist multiple units atomically, include inactive contacts and preserve omitted assignments', async () => {
  const first = await property('A-01', false); const second = await property('A-02', false);
  const [created] = await ok('/api/owners', 'POST', { rut: 'multi-owner', full_name: 'Multi Owner', property_ids: [first.id, second.id] }, 201);
  assert.deepEqual(created.properties.map((unit: any) => unit.unit_number), ['A-01', 'A-02']);
  await ok('/api/owners/multi-owner', 'PUT', { rut: 'renamed-owner', active: false });
  const [listed] = await ok('/api/owners');
  assert.equal(listed.active, false); assert.equal(listed.properties.length, 2);
  assert.equal((await ok(`/api/properties/${second.id}`)).owner_rut, 'renamed-owner');
  await ok(`/api/properties/${first.id}`, 'PUT', { active: false });
  await ok('/api/owners/renamed-owner', 'PUT', { property_ids: [] });
  const owner = await ok('/api/owners/renamed-owner');
  assert.deepEqual(owner.properties.map((unit: any) => unit.id), [first.id], 'Inactive-unit relationships must not be silently removed');
  assert.equal((await ok(`/api/properties/${second.id}`)).owner_rut, null);
  assert.equal((await app.request('/api/owners/renamed-owner', 'DELETE')).status, 200);
  assert.equal((await database.query('SELECT count(*)::integer AS count FROM profiles'))[0].count, 1, 'Owner creation must not create login accounts');
  assert.equal((await database.query('SELECT count(*)::integer AS count FROM profile_properties'))[0].count, 0, 'Legal ownership must not silently grant portal access');
});

test('owner assignment conflicts and invalid data never leave partial contact or unit changes', async () => {
  const occupied = await property('occupied'); const free = await property('free', false);
  const inactive = await property('inactive', false); await ok(`/api/properties/${inactive.id}`, 'PUT', { active: false });
  for (const body of [
    { rut: '', full_name: 'Name' }, { rut: 'bad', full_name: '   ' },
    { rut: 'bad', full_name: 'Name', active: 'false' }, { rut: 'bad', full_name: 'Name', email: 'invalid' },
    { rut: 'bad', full_name: 'Name', property_ids: ['not-a-uuid'] },
    { rut: 'bad', full_name: 'Name', property_ids: [inactive.id] },
    { rut: 'bad', full_name: 'Name', property_ids: ['00000000-0000-0000-0000-000000000000'] }
  ]) assert.equal((await app.request('/api/owners', 'POST', body)).status, 400, JSON.stringify(body));
  assert.equal((await app.request('/api/owners', 'POST', { rut: 'new', full_name: 'New', property_ids: [free.id, occupied.id] })).status, 409);
  assert.equal((await app.request('/api/owners/new')).status, 404);
  assert.equal((await ok(`/api/properties/${free.id}`)).owner_rut, null);
  await ok('/api/owners', 'POST', { rut: 'other', full_name: 'Original' }, 201);
  assert.equal((await app.request('/api/owners/other', 'PUT', { full_name: 'Changed', property_ids: [occupied.id] })).status, 409);
  assert.equal((await ok('/api/owners/other')).full_name, 'Original');
  assert.equal((await app.request('/api/owners/other', 'PUT', { full_name: '  ' })).status, 400);
});

test('a unit-write failure rolls back owner, associations and audit together', async () => {
  const unit = await property('rollback-owner', false);
  await database.engine.exec(`CREATE FUNCTION reject_test_owner_assignment() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'Injected owner assignment failure' USING ERRCODE = '23514'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER reject_test_owner_assignment BEFORE UPDATE ON properties
    FOR EACH ROW EXECUTE FUNCTION reject_test_owner_assignment()`);
  try {
    assert.equal((await app.request('/api/owners', 'POST', { rut: 'rollback-owner', full_name: 'Rollback', property_ids: [unit.id] })).status, 400);
    assert.equal((await app.request('/api/owners/rollback-owner')).status, 404);
    assert.equal((await ok(`/api/properties/${unit.id}`)).owner_rut, null);
    assert.equal((await database.query("SELECT count(*)::integer AS count FROM audit_logs WHERE table_name = 'owners'"))[0].count, 0);
  } finally {
    await database.engine.exec('DROP TRIGGER reject_test_owner_assignment ON properties; DROP FUNCTION reject_test_owner_assignment()');
  }
});

test('duplicate normalized units are rejected by the database, including concurrent requests', async () => {
  await property('ABC', false);
  assert.equal((await app.request('/api/properties', 'POST', { unit_number: ' abc ' })).status, 409);
  const results = await Promise.all([1, 2].map(() => app.request('/api/properties', 'POST', { unit_number: '002' })));
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
});

test('unit occupancy and commercial states persist independently and reject unknown values', async () => {
  const [unit] = await ok('/api/properties', 'POST', { unit_number: 'independent', occupancy_status: 'rented', commercial_status: 'for_sale' }, 201);
  assert.equal(unit.occupancy_status, 'rented'); assert.equal(unit.commercial_status, 'for_sale');
  assert.equal(unit.owner_rut, null, 'A unit can be registered before its owner contact');
  await ok('/api/owners', 'POST', { rut: 'state-owner', full_name: 'State Owner', property_ids: [unit.id] }, 201);
  const linked = (await ok('/api/owners/state-owner')).properties[0];
  assert.equal(linked.occupancy_status, 'rented'); assert.equal(linked.commercial_status, 'for_sale');
  await ok(`/api/properties/${unit.id}`, 'PUT', { unit_number: 'renamed-independent' });
  assert.equal((await ok(`/api/properties/${unit.id}`)).commercial_status, 'for_sale');
  for (const input of [{ occupancy_status: 'unknown' }, { commercial_status: 'unknown' }, { active: 'false' }]) {
    assert.equal((await app.request(`/api/properties/${unit.id}`, 'PUT', input)).status, 400);
  }
  await ok(`/api/properties/${unit.id}`, 'PUT', { occupancy_status: 'owner_occupied', commercial_status: 'for_rent_and_sale', active: false });
  assert.equal((await ok('/api/properties')).length, 0);
  const managed = await ok('/api/properties?include_inactive=true');
  assert.equal(managed[0].active, false); assert.equal(managed[0].commercial_status, 'for_rent_and_sale');
  await ok(`/api/properties/${unit.id}`, 'PUT', { occupancy_status: null, commercial_status: null });
  assert.equal((await ok(`/api/properties/${unit.id}`)).occupancy_status, null);
});

test('unit state upgrade is additive and repeatable, with schema 3 reads remaining compatible', async () => {
  const legacy = new TestDatabase();
  let local: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const fullSchema = await schema();
    await legacy.engine.exec(fullSchema.replace(/-- BEGIN COMMUNITY CATALOG UPGRADE[\s\S]+?-- END COMMUNITY CATALOG UPGRADE/, '').replace(/-- BEGIN UNIT STATE UPGRADE[\s\S]+?-- END UNIT STATE UPGRADE/, ''));
    const [owner] = await legacy.query("INSERT INTO owners(rut,full_name) VALUES ('legacy-owner','Legacy Owner') RETURNING rut");
    const [unit] = await legacy.query("INSERT INTO properties(unit_number,owner_rut) VALUES ('legacy-unit',$1) RETURNING id", [owner.rut]);
    await legacy.query("INSERT INTO charges(property_id,period,due_date,amount) VALUES ($1,'2026-01-01','2026-01-31',25000)", [unit.id]);
    local = await startTestApp(legacy, { admin: true });
    assert.equal((await local.request('/api/health')).body.data.unitStatesReady, false);
    assert.equal((await local.request('/api/owners/legacy-owner')).body.data.properties[0].occupancy_status, null);
    assert.equal((await local.request('/api/properties', 'POST', { unit_number: 'pending', occupancy_status: 'rented', commercial_status: 'for_sale' })).status, 503);
    const beforeUnits = await legacy.query('SELECT to_jsonb(p) AS record FROM properties p ORDER BY id');
    const beforeCharges = await legacy.query('SELECT * FROM charges');
    const auditCount = (await legacy.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count;
    await legacy.engine.exec(unitStateUpgradeSql(fullSchema)); await legacy.engine.exec(unitStateUpgradeSql(fullSchema));
    assert.deepEqual(await legacy.query("SELECT to_jsonb(p) - 'occupancy_status' - 'commercial_status' AS record FROM properties p ORDER BY id"), beforeUnits);
    assert.deepEqual(await legacy.query('SELECT * FROM charges'), beforeCharges);
    assert.equal((await legacy.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count, auditCount);
    assert.equal((await local.request('/api/health')).body.data.unitStatesReady, true);
    const existing = (await local.request(`/api/properties/${unit.id}`)).body.data;
    assert.equal(existing.occupancy_status, null); assert.equal(existing.commercial_status, null);
    assert.equal((await local.request(`/api/properties/${unit.id}`, 'PUT', { occupancy_status: 'rented', commercial_status: 'for_sale' })).status, 200);
  } finally { await local?.close(); await legacy.close(); }
});

test('unit deletion preserves financial history, user assignments and tenant references', async () => {
  const empty = await property('removable-unit', false);
  await ok(`/api/properties/${empty.id}`, 'DELETE');
  assert.equal((await app.request(`/api/properties/${empty.id}`)).status, 404);
  const [removed] = await database.query('SELECT active, deleted_at FROM properties WHERE id = $1', [empty.id]);
  assert.equal(removed.active, false); assert.ok(removed.deleted_at);
  const billed = await property('billed-unit', false); const bill = await charge(billed.id);
  assert.equal((await app.request(`/api/properties/${billed.id}`, 'DELETE')).status, 409);
  assert.equal((await ok(`/api/charges/${bill.id}`)).balance, 100000);
  assert.equal((await ok(`/api/properties/${billed.id}`)).active, true);
  const assigned = await property('assigned-unit', false);
  await database.query('INSERT INTO profile_properties(profile_id,property_id,assigned_by) VALUES ($1,$2,$1)', [app.adminId, assigned.id]);
  assert.equal((await app.request(`/api/properties/${assigned.id}`, 'DELETE')).status, 409);
  const rented = await property('rented-unit', false);
  await database.query("INSERT INTO tenants(rut,full_name,property_number) VALUES ('tenant-ref','Tenant Reference',' RENTED-UNIT ')");
  assert.equal((await app.request(`/api/properties/${rented.id}`, 'DELETE')).status, 409);
  assert.equal((await ok(`/api/properties/${rented.id}`)).deleted_at, null);
  const paid = await property('payment-history-unit', false);
  await database.query('INSERT INTO payments(property_id,amount) VALUES ($1,1000)', [paid.id]);
  assert.equal((await app.request(`/api/properties/${paid.id}`, 'DELETE')).status, 409);
  const historic = await property('occupancy-history-unit', false);
  await database.query("INSERT INTO tenant_history(property_id,tenant_rut,start_date,end_date,active) VALUES ($1,'tenant-ref','2025-01-01','2025-12-31',false)", [historic.id]);
  assert.equal((await app.request(`/api/properties/${historic.id}`, 'DELETE')).status, 409);
  const documented = await property('document-history-unit', false);
  const [file] = await database.query("INSERT INTO files(path,filename,mime_type,size_bytes) VALUES ('certificates/unit-retention-fixture.pdf','fixture.pdf','application/pdf',0) RETURNING id");
  await database.query("INSERT INTO certificates(property_id,file_id,title,certificate_type,created_by) VALUES ($1,$2,'Unit retention fixture','other',$3)", [documented.id, file.id, app.adminId]);
  assert.equal((await app.request(`/api/properties/${documented.id}`, 'DELETE')).status, 409);
});

test('renaming a unit preserves tenant references and rolls back unit, references and audit on failure', async () => {
  const unit = await property('old-unit', false);
  await database.query("INSERT INTO tenants(rut,full_name,property_number) VALUES ('rename-tenant','Tenant',' OLD-UNIT ')");
  await ok(`/api/properties/${unit.id}`, 'PUT', { unit_number: 'new-unit' });
  assert.equal((await ok('/api/tenants/rename-tenant')).property_number, 'new-unit');
  const count = (await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count;
  await database.engine.exec(`CREATE FUNCTION reject_test_unit_rename() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'Injected tenant reference failure' USING ERRCODE = '23514'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER reject_test_unit_rename BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION reject_test_unit_rename()`);
  try {
    assert.equal((await app.request(`/api/properties/${unit.id}`, 'PUT', { unit_number: 'failed-unit', occupancy_status: 'vacant' })).status, 400);
    const saved = await ok(`/api/properties/${unit.id}`);
    assert.equal(saved.unit_number, 'new-unit'); assert.equal(saved.occupancy_status, null);
    assert.equal((await ok('/api/tenants/rename-tenant')).property_number, 'new-unit');
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count, count);
  } finally { await database.engine.exec('DROP TRIGGER reject_test_unit_rename ON tenants; DROP FUNCTION reject_test_unit_rename()'); }
});

test('ambiguous tenant references prevent identifier changes and reactivation collisions remain atomic', async () => {
  const first = await property('ambiguous-unit', false);
  const [inactive] = await ok('/api/properties', 'POST', { unit_number: 'AMBIGUOUS-UNIT', active: false }, 201);
  await database.query("INSERT INTO tenants(rut,full_name,property_number) VALUES ('ambiguous-tenant','Tenant','ambiguous-unit')");
  assert.equal((await app.request(`/api/properties/${first.id}`, 'PUT', { unit_number: 'new-label', commercial_status: 'for_sale' })).status, 409);
  assert.equal((await ok(`/api/properties/${first.id}`)).commercial_status, null);
  assert.equal((await ok('/api/tenants/ambiguous-tenant')).property_number, 'ambiguous-unit');
  assert.equal((await app.request(`/api/properties/${inactive.id}`, 'PUT', { active: true, occupancy_status: 'rented' })).status, 409);
  const unchanged = await ok(`/api/properties/${inactive.id}`);
  assert.equal(unchanged.active, false); assert.equal(unchanged.occupancy_status, null);
});

test('unassigned owners do not hide charges and property-specific queries never mix units', async () => {
  const p = await property('001', false); const other = await property('002', false);
  await charge(p.id); await charge(other.id);
  const rows = await ok(`/api/charges/property/${p.id}`);
  assert.equal(rows.length, 1); assert.equal(rows[0].properties.owners, null);
  assert.equal((await ok(`/api/charges?property_id=${p.id}`)).length, 1);
});

test('pending payments do not reduce balances; approval and rejection preserve other approved payments', async () => {
  const p = await property(); const c = await charge(p.id);
  const first = await payment(p.id, c.id, 30000);
  assert.equal((await ok(`/api/charges/${c.id}`)).balance, 100000);
  await ok(`/api/payments/${first.id}/approve`, 'POST');
  let balance = await ok(`/api/charges/${c.id}`);
  assert.equal(balance.balance, 70000); assert.equal(balance.status, 'partial');
  const second = await payment(p.id, c.id, 10000);
  await ok(`/api/payments/${second.id}/approve`, 'POST');
  await ok(`/api/payments/${first.id}/reject`, 'POST', { reason: 'Test rejection' });
  balance = await ok(`/api/charges/${c.id}`);
  assert.equal(balance.balance, 90000); assert.equal(balance.status, 'partial');
  assert.equal((await ok(`/api/payments/${first.id}`)).payment_details.length, 1);
  await ok(`/api/payments/${second.id}`, 'DELETE');
  assert.equal((await ok(`/api/charges/${c.id}`)).balance, 100000);
});

test('approval is idempotent and overpayments are rejected with no partial state change', async () => {
  const p = await property(); const c = await charge(p.id, 100);
  const first = await payment(p.id, c.id, 80); const second = await payment(p.id, c.id, 80);
  await ok(`/api/payments/${first.id}/approve`, 'POST');
  await ok(`/api/payments/${first.id}/approve`, 'POST');
  assert.equal((await app.request(`/api/payments/${second.id}/approve`, 'POST')).status, 409);
  assert.equal((await ok(`/api/payments/${second.id}`)).status, 'pending');
  assert.equal((await ok(`/api/charges/${c.id}`)).balance, 20);
});

test('failed payment creation rolls back; foreign-property, duplicate and excessive allocations fail', async () => {
  const p = await property(); const other = await property('002');
  const c = await charge(other.id);
  assert.equal((await app.request('/api/payments', 'POST', { property_id: p.id, amount: 100, details: [{ charge_id: c.id, amount: 100 }] })).status, 400);
  assert.equal((await database.query('SELECT count(*)::integer AS count FROM payments'))[0].count, 0);
  const own = await charge(p.id);
  for (const details of [[{ charge_id: own.id, amount: 200 }], [{ charge_id: own.id, amount: 50 }, { charge_id: own.id, amount: 50 }]]) {
    assert.equal((await app.request('/api/payments', 'POST', { property_id: p.id, amount: 100, details })).status, 400);
  }
});

test('a database failure after payment insert rolls back the payment, allocations and audit together', async () => {
  const p = await property(); const c = await charge(p.id);
  await database.engine.exec(`CREATE FUNCTION reject_test_allocation() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'Injected database constraint failure' USING ERRCODE = '23514'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER reject_test_allocation BEFORE INSERT ON payment_details
    FOR EACH ROW EXECUTE FUNCTION reject_test_allocation()`);
  try {
    assert.equal((await app.request('/api/payments', 'POST', { property_id: p.id, amount: 777,
      details: [{ charge_id: c.id, amount: 777 }] })).status, 400);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM payments'))[0].count, 0);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM payment_details'))[0].count, 0);
    assert.equal((await database.query("SELECT count(*)::integer AS count FROM audit_logs WHERE table_name = 'payments'"))[0].count, 0);
  } finally {
    await database.engine.exec('DROP TRIGGER reject_test_allocation ON payment_details; DROP FUNCTION reject_test_allocation()');
  }
});

test('editing approved allocations refreshes both charges and refuses inconsistent amounts', async () => {
  const p = await property(); const first = await charge(p.id); const second = await charge(p.id, 100000, '2025-02-01');
  const pay = await payment(p.id, first.id, 40000); await ok(`/api/payments/${pay.id}/approve`, 'POST');
  assert.equal((await app.request(`/api/payments/${pay.id}`, 'PUT', { amount: 1 })).status, 400);
  await ok(`/api/payments/${pay.id}`, 'PUT', { details: [{ charge_id: second.id, amount: 40000 }] });
  assert.equal((await ok(`/api/charges/${first.id}`)).balance, 100000);
  assert.equal((await ok(`/api/charges/${second.id}`)).balance, 60000);
});

test('charge totals include interest and fees; reducing below approved payments and deleting allocated charges fail', async () => {
  const p = await property(); const c = await charge(p.id, 100, '2025-01-01', { interest: 10, late_fee: 5, status: 'paid', total: 1 });
  assert.equal(c.total, 115); assert.equal(c.status, 'overdue');
  const pay = await payment(p.id, c.id, 110); await ok(`/api/payments/${pay.id}/approve`, 'POST');
  assert.equal((await app.request(`/api/charges/${c.id}`, 'PUT', { amount: 1 })).status, 409);
  assert.equal((await app.request(`/api/charges/${c.id}`, 'DELETE')).status, 409);
  assert.equal((await app.request(`/api/charges/${c.id}/interest`, 'POST', { interestRate: 'bad' })).status, 400);
});

test('monthly generation is atomic and repeatable for charges and payrolls', async () => {
  await property(); await property('002');
  assert.equal((await ok('/api/charges/generate', 'POST', { period: '2025-01', amount: 1000, dueDate: '2025-01-31' })).count, 2);
  assert.equal((await ok('/api/charges/generate', 'POST', { period: '2025-01', amount: 1000, dueDate: '2025-01-31' })).count, 0);
  await ok('/api/employees', 'POST', { rut: 'employee-1', full_name: 'Test Employee', salary: 500 }, 201);
  assert.equal((await ok('/api/payslips/generate', 'POST', { period: '2025-01' })).count, 1);
  assert.equal((await ok('/api/payslips/generate', 'POST', { period: '2025-01' })).count, 0);
});

test('arrears and dashboard use remaining debt and count properties, not missing selected IDs', async () => {
  const p = await property(); const other = await property('002');
  const c = await charge(p.id); await charge(p.id, 50000, '2025-02-01'); await charge(other.id, 25000);
  const pay = await payment(p.id, c.id, 30000); await ok(`/api/payments/${pay.id}/approve`, 'POST');
  const stats = await ok('/api/arrears/stats');
  assert.equal(stats.total_debtors, 2); assert.equal(stats.total_debt, 145000); assert.equal(stats.critical_count, 2);
  const kpis = await ok('/api/dashboard/kpis');
  assert.equal(kpis.totalDebt, 145000); assert.equal(kpis.totalIncome, 30000); assert.equal(kpis.totalProperties, 2);
  assert.equal((await ok('/api/charges/summary')).paid, 30000);
});

test('future leave does not change current status; dates and generated day counts are consistent', async () => {
  await ok('/api/employees', 'POST', { rut: 'employee-1', full_name: 'Test Employee' }, 201);
  const future = await ok('/api/employees/employee-1/licenses', 'POST', { license_type: 'Test', start_date: '2099-01-01', end_date: '2099-01-03', days_count: 999 }, 201);
  assert.equal(future.days_count, 3);
  assert.equal((await ok('/api/employees/employee-1')).status, 'activo');
  assert.equal((await app.request('/api/employees/employee-1/licenses', 'POST', { license_type: 'Test', start_date: '2025-02-02', end_date: '2025-02-01' })).status, 400);
  const active = await ok('/api/employees/employee-1/licenses', 'POST', { license_type: 'Today', start_date: today(), end_date: today() }, 201);
  assert.equal((await ok('/api/employees/employee-1')).status, 'licencia');
  await ok(`/api/employees/licenses/${active.id}`, 'DELETE');
  assert.equal((await ok('/api/employees/employee-1')).status, 'activo');
});

test('contract creation rolls back deactivation when the replacement is invalid', async () => {
  await ok('/api/employees', 'POST', { rut: 'employee-1', full_name: 'Test Employee', salary: 100 }, 201);
  const contract = await ok('/api/employees/employee-1/contracts', 'POST', { contract_type: 'indefinido', start_date: '2025-01-01', salary: 200 }, 201);
  assert.equal((await app.request('/api/employees/employee-1/contracts', 'POST', { contract_type: 'plazo_fijo', start_date: '2025-01-01', end_date: '2024-01-01' })).status, 400);
  const contracts = await ok('/api/employees/employee-1/contracts');
  assert.equal(contracts.length, 1); assert.equal(contracts[0].id, contract.id); assert.equal(contracts[0].active, true);
  await ok(`/api/employees/contracts/${contract.id}`, 'PUT', { file_name: 'test.pdf', file_url: '/uploads/contracts/test.pdf' });
});

test('database failure on a replacement contract rolls back prior contract deactivation', async () => {
  await ok('/api/employees', 'POST', { rut: 'employee-1', full_name: 'Test Employee', salary: 100 }, 201);
  const current = await ok('/api/employees/employee-1/contracts', 'POST', { contract_type: 'indefinido', start_date: '2025-01-01' }, 201);
  await database.engine.exec(`CREATE FUNCTION reject_test_contract() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'Injected database constraint failure' USING ERRCODE = '23514'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER reject_test_contract BEFORE INSERT ON employee_contracts
    FOR EACH ROW EXECUTE FUNCTION reject_test_contract()`);
  try {
    assert.equal((await app.request('/api/employees/employee-1/contracts', 'POST', { contract_type: 'plazo_fijo', start_date: '2025-02-01', salary: 200 })).status, 400);
    const contracts = await ok('/api/employees/employee-1/contracts');
    assert.equal(contracts.length, 1); assert.equal(contracts[0].id, current.id); assert.equal(contracts[0].active, true);
    assert.equal((await ok('/api/employees/employee-1')).salary, 100);
  } finally {
    await database.engine.exec('DROP TRIGGER reject_test_contract ON employee_contracts; DROP FUNCTION reject_test_contract()');
  }
});

test('payroll compatibility URLs share payslips, totals are generated and printable text is escaped', async () => {
  await ok('/api/employees', 'POST', { rut: 'employee-1', full_name: '<script>alert(1)</script>' }, 201);
  const slip = await ok('/api/employees/employee-1/payrolls', 'POST', { period: '2025-01', base_salary: 100, bonuses: 20, deductions: 10, total: 1 }, 201);
  assert.equal(slip.total, 110); assert.equal((await ok('/api/payslips')).length, 1);
  await ok(`/api/payslips/${slip.id}`, 'PUT', { bonuses: 30 });
  assert.equal((await ok('/api/employees/employee-1/payrolls'))[0].total, 120);
  assert.equal((await app.request(`/api/payslips/${slip.id}`, 'PUT', { deductions: 999 })).status, 400);
  const html = await (await app.fetch(`/api/employees/payrolls/${slip.id}/print`)).text();
  assert.ok(html.includes('&lt;script&gt;')); assert.ok(!html.includes('<script>alert'));
});

test('expense POST and PUT approval aliases agree and deleted expenses leave summaries', async () => {
  const expense = await ok('/api/expenses', 'POST', { amount: 500, expense_date: today(), description: 'Test' }, 201);
  assert.equal((await app.request(`/api/expenses/${expense.id}/pay`, 'POST')).status, 409);
  await ok(`/api/expenses/${expense.id}/approve`, 'POST'); await ok(`/api/expenses/${expense.id}/pay`, 'PUT');
  assert.equal((await ok('/api/dashboard/kpis')).totalExpenses, 500);
  await ok(`/api/expenses/${expense.id}`, 'DELETE');
  assert.equal((await ok('/api/expenses/summary')).total, 0);
});

test('audit logs capture natural keys and old/new values through database triggers', async () => {
  await ok('/api/owners', 'POST', { rut: 'owner', full_name: 'Before' }, 201);
  await ok('/api/owners/owner', 'PUT', { full_name: 'After' });
  const [audit] = await database.query("SELECT * FROM audit_logs WHERE table_name = 'owners' AND action = 'UPDATE'");
  assert.equal(audit.record_id, 'owner'); assert.equal(audit.old_data.full_name, 'Before'); assert.equal(audit.new_data.full_name, 'After');
  assert.equal(audit.user_id, app.adminId);
});

test('invalid financial inputs, date rollover and unsafe API origin fail cleanly', async () => {
  const p = await property();
  for (const amount of [-1, 1.5, '100', Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await app.request('/api/charges', 'POST', { property_id: p.id, period: '2025-01', due_date: '2025-01-31', amount })).status, 400);
  }
  assert.equal((await app.request('/api/charges', 'POST', { property_id: p.id, period: '2025-02-30', due_date: '2025-03-31', amount: 100 })).status, 400);
  assert.equal((await fetch(app.base + '/api/owners', { method: 'POST', headers: { Origin: 'https://untrusted.invalid', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await fetch(app.base + '/api/owners', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400);
  assert.equal((await app.request('/api/dashboard/chart/monthly?year=bad')).status, 400);
});

test('uploads validate content and folder; valid files receive unique local URLs and metadata', async () => {
  const invalid = new FormData(); invalid.append('file', new Blob(['<html>'], { type: 'application/pdf' }), 'fake.pdf');
  assert.equal((await app.fetch('/api/upload', { method: 'POST', body: invalid })).status, 400);
  const escaped = new FormData(); escaped.append('folder', '../escape'); escaped.append('file', new Blob(['%PDF-test'], { type: 'application/pdf' }), 'test.pdf');
  assert.equal((await app.fetch('/api/upload', { method: 'POST', body: escaped })).status, 400);
  const valid = new FormData(); valid.append('folder', 'payslips'); valid.append('file', new Blob(['%PDF-test'], { type: 'application/pdf' }), '../test.pdf');
  const response = await app.fetch('/api/upload', { method: 'POST', body: valid });
  assert.equal(response.status, 201);
  const result = await response.json(); assert.match(result.fileUrl, /^\/uploads\/payslips\/[a-f0-9-]+\.pdf$/);
  assert.equal((await app.fetch(result.fileUrl)).status, 200);
  assert.equal((await database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 1);
  assert.ok((await readdir(uploadDir)).includes('payslips'));
});

test('oversized documents are rejected before writing metadata', async () => {
  const form = new FormData(); form.append('file', new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'application/pdf' }), 'large.pdf');
  assert.equal((await app.fetch('/api/upload', { method: 'POST', body: form })).status, 413);
  assert.equal((await database.query('SELECT count(*)::integer AS count FROM files'))[0].count, 0);
});

test('unconfigured or malformed database URLs give 503 while the interface remains available', async () => {
  for (const url of ['', 'not-a-connection-url']) {
    const connection = new PostgresDatabase(url);
    const unavailable = await startTestApp(connection);
    try {
      assert.equal((await unavailable.request('/api/health')).status, 503);
      assert.equal((await fetch(unavailable.base + '/')).status, 200);
    } finally { await unavailable.close(); await connection.close(); }
  }
});

test('database outages return a truthful 503 without leaking provider error details', async () => {
  const outage = () => Object.assign(new Error('secret-password-and-query'), { code: 'ECONNREFUSED' });
  const unavailable = await startTestApp({
    query: async () => { throw outage(); },
    // Central access now also opens an explicit transaction. Model the same
    // connection outage at either database entry point, not an unrelated error.
    transaction: async () => { throw outage(); }, close: async () => {},
  });
  try {
    const result = await unavailable.request('/api/health');
    assert.equal(result.status, 503); assert.equal(result.body.success, false);
    assert.ok(!JSON.stringify(result.body).includes('secret-password'));
    assert.equal((await fetch(unavailable.base + '/')).status, 200);
    assert.equal((await fetch(unavailable.base + '/missing.html')).status, 404);
    assert.equal((await fetch(unavailable.base + '/.env')).status, 404);
  } finally { await unavailable.close(); }
});
