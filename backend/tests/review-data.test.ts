import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LegacyTestDatabase as TestDatabase } from './helpers.js';
import { previewReviewData, seedReviewData, REVIEW_OWNERS, REVIEW_TENANT, REVIEW_UNITS } from '../scripts/review-data-fixture.js';

test('review data preview is read-only and seed creates the three requested test cases without finance or accounts', async () => {
  const database = new TestDatabase();
  try {
    await database.setup();
    const preview = await previewReviewData(database);
    assert.deepEqual(preview.existingReservedRecords, { owners: 0, units: 0, tenants: 0 });
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count, 0);
    const seeded = await seedReviewData(database);
    assert.deepEqual(seeded.created, { owners: 2, units: 3, tenants: 1, occupancies: 1 });
    assert.deepEqual(seeded.owners.map(owner => [owner.full_name, owner.units.length]), [['prueba1 apellido1', 1], ['prueba2 apellido2', 2]]);
    assert.equal(seeded.tenant.full_name, 'prueba3 apellido3');
    const [rented] = await database.query('SELECT * FROM properties WHERE id = $1', [seeded.tenant.property_id]);
    assert.equal(rented.owner_rut, REVIEW_OWNERS[1].rut); assert.equal(rented.occupancy_status, 'rented'); assert.equal(rented.commercial_status, 'for_sale');
    const [history] = await database.query('SELECT * FROM tenant_history');
    assert.equal(history.tenant_rut, REVIEW_TENANT.rut); assert.equal(history.property_id, rented.id); assert.equal(history.active, true);
    for (const table of ['profiles', 'profile_properties', 'charges', 'payments', 'payment_details']) {
      assert.equal((await database.query(`SELECT count(*)::integer AS count FROM ${table}`))[0].count, 0, table);
    }
    const before = await database.query('SELECT * FROM properties ORDER BY id');
    const audits = (await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count;
    assert.deepEqual((await seedReviewData(database)).created, { owners: 0, units: 0, tenants: 0, occupancies: 0 });
    assert.deepEqual(await database.query('SELECT * FROM properties ORDER BY id'), before);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count, audits);
  } finally { await database.close(); }
});

test('review seeding refuses reserved identifier collisions without overwriting unrelated records', async () => {
  const database = new TestDatabase();
  try {
    await database.setup();
    await database.query('INSERT INTO properties(unit_number) VALUES ($1)', [REVIEW_UNITS[2].unit_number]);
    const before = await database.query('SELECT * FROM properties');
    const audits = (await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count;
    await assert.rejects(seedReviewData(database), /Review fixture conflict/);
    assert.deepEqual(await database.query('SELECT * FROM properties'), before);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM owners'))[0].count, 0);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count, audits);
  } finally { await database.close(); }
});

test('late review fixture failure rolls back every contact, unit, relationship and audit insert', async () => {
  const database = new TestDatabase();
  try {
    await database.setup();
    await database.engine.exec(`CREATE FUNCTION reject_review_history() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'Injected review fixture failure' USING ERRCODE = '23514'; END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER reject_review_history BEFORE INSERT ON tenant_history FOR EACH ROW EXECUTE FUNCTION reject_review_history()`);
    await assert.rejects(seedReviewData(database));
    for (const table of ['owners', 'properties', 'tenants', 'tenant_history', 'audit_logs']) {
      assert.equal((await database.query(`SELECT count(*)::integer AS count FROM ${table}`))[0].count, 0, table);
    }
  } finally { await database.close(); }
});

test('review seeding never resurrects a deleted test contact or resets edited review data', async () => {
  const database = new TestDatabase();
  try {
    await database.setup(); await seedReviewData(database);
    await database.query('UPDATE tenants SET active = false, deleted_at = now() WHERE rut = $1', [REVIEW_TENANT.rut]);
    const before = await database.query('SELECT * FROM tenants');
    const audits = (await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count;
    await assert.rejects(seedReviewData(database), /Review fixture conflict/);
    assert.deepEqual(await database.query('SELECT * FROM tenants'), before);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM audit_logs'))[0].count, audits);
  } finally { await database.close(); }
});
