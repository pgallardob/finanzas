import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LegacyTestDatabase as TestDatabase, startTestApp, legacySchema as schema } from './helpers.js';
import { communityCatalogUpgradeSql } from '../scripts/community-catalog-sql.js';
import { seedReviewData } from '../scripts/review-data-fixture.js';

test('manual house catalog preserves explicitly mapped identities, owner and tenant and enforces capacity', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); const fixtures = await seedReviewData(database); app = await startTestApp(database, { admin: true });
    assert.equal((await app.request('/api/community')).body.data.configured, false);
    const before = await database.query('SELECT count(*)::integer AS count FROM charges');
    const assignments = fixtures.owners.flatMap(owner => owner.units).map((unit, index) => ({ property_id: unit.id, unit_key: `house:${index + 1}` }));
    const saved = await app.request('/api/community', 'PUT', { name: 'Comunidad de revisión', type: 'houses', unit_count: 4, assignments });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body.data.units.map((unit: any) => unit.unit_number), ['1', '2', '3', '4']);
    assert.equal(saved.body.data.units[0].id, assignments[0].property_id);
    const third = (await app.request(`/api/properties/${fixtures.tenant.property_id}`)).body.data;
    assert.equal(third.owner_rut, 'PRUEBA-PROP-002'); assert.equal(third.owners.full_name, 'prueba2 apellido2');
    assert.equal(third.current_tenant.full_name, 'prueba3 apellido3');
    assert.equal((await app.request('/api/tenants/PRUEBA-ARR-003')).body.data.property_number, '3');
    assert.deepEqual(await database.query('SELECT count(*)::integer AS count FROM charges'), before);
    assert.equal((await app.request('/api/properties', 'POST', { unit_number: '5' })).status, 409);
    assert.equal((await app.request(`/api/properties/${third.id}`, 'PUT', { unit_number: '99' })).status, 409);
    await assert.rejects(database.query("INSERT INTO properties(community_id,unit_key,unit_number) VALUES ($1,'house:5','5')", [saved.body.data.community.id]));
    const reduced = await app.request('/api/community', 'PUT', { name: 'Comunidad de revisión', type: 'houses', unit_count: 2 });
    assert.equal(reduced.status, 409);
    assert.equal((await app.request('/api/community')).body.data.community.unit_count, 4);
    const fourth = saved.body.data.units[3].id;
    assert.equal((await app.request('/api/community', 'PUT', { name: 'Comunidad de revisión', type: 'houses', unit_count: 3 })).status, 200);
    assert.equal((await app.request('/api/community', 'PUT', { name: 'Comunidad de revisión', type: 'houses', unit_count: 4 })).status, 200);
    assert.equal((await app.request('/api/properties')).body.data.find((unit: any) => unit.unit_number === '4').id, fourth);
    assert.deepEqual((await seedReviewData(database)).created, { owners: 0, units: 0, tenants: 0, occupancies: 0 });
  } finally { await app?.close(); await database.close(); }
});

test('building layouts use independent counts per floor and do not accept defaults or out of range departments', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); app = await startTestApp(database, { admin: true });
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM communities'))[0].count, 0);
    for (const body of [{ name: 'X', type: 'houses' }, { name: 'X', type: 'houses', unit_count: 0 },
      { name: 'X', type: 'building', building_name: 'A', floor_counts: [] }, { name: 'X', type: 'building', building_name: 'A', floor_counts: [2, 0] }]) {
      assert.equal((await app.request('/api/community', 'PUT', body)).status, 400);
    }
    const saved = await app.request('/api/community', 'PUT', { name: 'Comunidad edificio', type: 'building', building_name: 'A', floor_counts: [2, 3] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body)); assert.equal(saved.body.data.community.unit_count, 5);
    assert.deepEqual(saved.body.data.units.map((unit: any) => unit.unit_number), [
      'Edificio A · Piso 1 · Departamento 1', 'Edificio A · Piso 1 · Departamento 2',
      'Edificio A · Piso 2 · Departamento 1', 'Edificio A · Piso 2 · Departamento 2', 'Edificio A · Piso 2 · Departamento 3']);
    await assert.rejects(database.query("INSERT INTO properties(community_id,unit_key,unit_number) VALUES ($1,'floor:1:department:3','invalid')", [saved.body.data.community.id]));
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM owners'))[0].count, 0);
  } finally { await app?.close(); await database.close(); }
});

test('community upgrade is additive and repeatable without choosing a quantity or changing existing records', async () => {
  const database = new TestDatabase();
  try {
    const sql = await schema(); await database.engine.exec(sql.replace(/-- BEGIN COMMUNITY CATALOG UPGRADE[\s\S]+?-- END COMMUNITY CATALOG UPGRADE/, ''));
    await database.query("INSERT INTO properties(unit_number) VALUES ('legacy-number')");
    const before = await database.query('SELECT to_jsonb(p) AS record FROM properties p');
    const audits = await database.query('SELECT * FROM audit_logs ORDER BY id');
    await database.engine.exec(communityCatalogUpgradeSql(sql)); await database.engine.exec(communityCatalogUpgradeSql(sql));
    assert.deepEqual(await database.query("SELECT to_jsonb(p)-'community_id'-'unit_key'-'catalog_order' AS record FROM properties p"), before);
    assert.deepEqual(await database.query('SELECT * FROM audit_logs ORDER BY id'), audits);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM communities'))[0].count, 0);
  } finally { await database.close(); }
});

test('only superadmin can configure capacity and writes require CSRF', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); app = await startTestApp(database, { admin: true });
    const input = { name: 'Not authorized', type: 'houses', unit_count: 3 };
    assert.equal((await fetch(app.base + '/api/community', { method: 'PUT', headers: { Cookie: app.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).status, 403);
    const created = await app.request('/api/users', 'POST', { full_name: 'Secretary fixture', email: 'community-secretary@example.invalid', password: 'Fixture-secretary-password-2026', role: 'secretary', property_ids: [] });
    assert.equal(created.status, 201);
    await database.query('UPDATE profiles SET must_change_password=false WHERE id=$1', [created.body.data.id]);
    const login = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'community-secretary@example.invalid', password: 'Fixture-secretary-password-2026' }) });
    const session = await login.json(); const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const denied = await fetch(app.base + '/api/community', { method: 'PUT', headers: { Cookie: cookie, 'X-CSRF-Token': session.data.csrfToken, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    assert.equal(denied.status, 403);
    assert.equal((await fetch(app.base + '/pages/community.html', { headers: { Cookie: cookie } })).status, 403);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM communities'))[0].count, 0);
  } finally { await app?.close(); await database.close(); }
});
