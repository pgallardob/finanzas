import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LegacyTestDatabase as TestDatabase, startTestApp } from './helpers.js';
import { seedReviewData } from '../scripts/review-data-fixture.js';

test('tenant assignment and archived cascading removal preserve the original legal owner and unit', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); const fixtures = await seedReviewData(database); app = await startTestApp(database, { admin: true });
    const third = fixtures.tenant.property_id;
    await database.query("INSERT INTO charges(property_id,period,due_date,amount) VALUES ($1,'2026-01-01','2026-01-31',1000)", [third]);
    const removed = await app.request('/api/tenants/PRUEBA-ARR-003', 'DELETE', { reason: 'Fin de uso de prueba' });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.equal((await app.request('/api/tenants/PRUEBA-ARR-003')).status, 404);
    let unit = (await app.request(`/api/properties/${third}`)).body.data;
    assert.equal(unit.owner_rut, 'PRUEBA-PROP-002'); assert.equal(unit.owners.full_name, 'prueba2 apellido2');
    assert.equal(unit.occupancy_status, 'vacant'); assert.equal(unit.current_tenant, null);
    const archives = (await app.request('/api/tenants/archives')).body.data;
    assert.equal(archives.length, 1); assert.equal(archives[0].snapshot.person.full_name, 'prueba3 apellido3');
    assert.equal(archives[0].snapshot.units[0].owner_name, 'prueba2 apellido2');
    assert.equal((await database.query('SELECT active FROM tenant_history WHERE tenant_rut=$1', ['PRUEBA-ARR-003']))[0].active, false);
    const reassigned = await app.request('/api/tenants', 'POST', { rut: 'new-tenant', full_name: 'New Tenant', property_id: third, active: true });
    assert.equal(reassigned.status, 201, JSON.stringify(reassigned.body));
    unit = (await app.request(`/api/properties/${third}`)).body.data;
    assert.equal(unit.current_tenant.full_name, 'New Tenant'); assert.equal(unit.owners.full_name, 'prueba2 apellido2');
    assert.equal((await app.request(`/api/properties/${third}`, 'PUT', { occupancy_status: 'owner_occupied' })).status, 409);
    const secondOwner = await app.request('/api/owners/PRUEBA-PROP-002', 'DELETE');
    assert.equal(secondOwner.status, 200);
    unit = (await app.request(`/api/properties/${third}`)).body.data;
    assert.equal(unit.owners.full_name, 'prueba2 apellido2'); assert.ok(unit.owners.deleted_at);
    assert.equal(unit.current_tenant.full_name, 'New Tenant'); assert.equal(unit.active, true);
    assert.equal((await app.request('/api/tenants/new-tenant')).status, 200);
    assert.equal((await app.request('/api/owners/archives')).body.data[0].snapshot.units.length, 2);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM profiles'))[0].count, 1);
    assert.equal((await database.query('SELECT balance FROM charge_balances WHERE property_id=$1', [third]))[0].balance, 1000);
    assert.equal(JSON.stringify(archives[0].snapshot).includes('"amount"'), false, 'Contact history must not disclose financial rows to administrative-only readers');
  } finally { await app?.close(); await database.close(); }
});

test('failed contact offboarding rolls back the archive and all relationship changes', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); const fixtures = await seedReviewData(database); app = await startTestApp(database, { admin: true });
    await database.engine.exec(`CREATE FUNCTION reject_contact_removal() RETURNS trigger AS $$
      BEGIN IF NEW.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Injected removal failure' USING ERRCODE='23514'; END IF; RETURN NEW; END;
      $$ LANGUAGE plpgsql; CREATE TRIGGER reject_contact_removal BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION reject_contact_removal()`);
    assert.equal((await app.request('/api/tenants/PRUEBA-ARR-003', 'DELETE')).status, 400);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM person_archives'))[0].count, 0);
    assert.equal((await app.request('/api/tenants/PRUEBA-ARR-003')).status, 200);
    assert.equal((await database.query('SELECT active FROM tenant_history WHERE property_id=$1', [fixtures.tenant.property_id]))[0].active, true);
    assert.equal((await app.request(`/api/properties/${fixtures.tenant.property_id}`)).body.data.occupancy_status, 'rented');
  } finally { await app?.close(); await database.close(); }
});

test('editing a current tenant on an administratively inactive unit does not lose the occupancy or legal owner', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); const fixtures = await seedReviewData(database); app = await startTestApp(database, { admin: true });
    assert.equal((await app.request(`/api/properties/${fixtures.tenant.property_id}`, 'PUT', { active: false })).status, 200);
    assert.equal((await app.request('/api/tenants/PRUEBA-ARR-003', 'PUT', { full_name: 'Tenant updated', property_id: fixtures.tenant.property_id })).status, 200);
    const unit = (await app.request(`/api/properties/${fixtures.tenant.property_id}`)).body.data;
    assert.equal(unit.active, false); assert.equal(unit.owner_rut, 'PRUEBA-PROP-002'); assert.equal(unit.current_tenant.full_name, 'Tenant updated');
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM tenant_history WHERE active AND end_date IS NULL'))[0].count, 1);
  } finally { await app?.close(); await database.close(); }
});
