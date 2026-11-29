import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { LegacyTestDatabase as TestDatabase, startTestApp } from './helpers.js';

async function configure(database: TestDatabase) {
  await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Operating community', type: 'houses', unit_count: 3 });
  assert.equal(configured.status, 200);
  assert.equal((await app.request('/api/charges', 'POST', { property_id: configured.body.data.units[0].id, period: '2026-01', amount: 12345, due_date: '2026-01-31' })).status, 201);
  return { app, current: configured.body.data.community };
}

async function unchangedData(database: TestDatabase) {
  const result: Record<string, unknown> = {};
  for (const table of ['properties', 'owners', 'tenants', 'tenant_history', 'profiles', 'profile_properties', 'charges', 'payments']) {
    result[table] = await database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`);
  }
  return result;
}

test('SuperAdmin registers independent house and building layouts without replacing operation or creating stock and finance', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const fixture = await configure(database); app = fixture.app;
    const before = await unchangedData(database); const current = (await app.request('/api/community')).body.data;
    const house = await app.request('/api/communities', 'POST', { name: 'New houses', type: 'houses', unit_count: 5 });
    const building = await app.request('/api/communities', 'POST', { name: 'New building', type: 'building', building_name: 'B', floor_counts: [1, 3] });
    for (const response of [house, building]) {
      assert.equal(response.status, 201, JSON.stringify(response.body)); assert.equal(response.body.data.operationReady, false);
      assert.equal(response.body.data.physicalUnitsCreated, 0); assert.equal(response.body.data.community.is_current, false);
      assert.equal(response.body.data.community.created_by, app.adminId);
    }
    assert.equal(house.body.data.community.unit_count, 5); assert.equal(building.body.data.community.unit_count, 4);
    assert.deepEqual(building.body.data.community.floor_counts, [1, 3]);
    const registry = (await app.request('/api/communities')).body.data.communities;
    assert.equal(registry.length, 3); assert.equal(registry[0].id, fixture.current.id);
    assert.equal(registry.filter((row: any) => !row.is_current).every((row: any) => row.physical_units === 0), true);
    assert.deepEqual((await app.request('/api/community')).body.data, current);
    assert.deepEqual(await unchangedData(database), before);
    assert.equal((await app.request('/api/community', 'PUT', { name: fixture.current.name, type: 'houses', unit_count: 3 })).status, 200, 'Registering planned communities must not block current configuration');
    const audit = await database.query("SELECT * FROM audit_logs WHERE table_name='communities' AND record_id=$1", [house.body.data.community.id]);
    assert.equal(audit.length, 1); assert.equal(audit[0].user_id, app.adminId); assert.equal(audit[0].new_data.is_current, false);
  } finally { await app?.close(); await database.close(); }
});

test('registered metadata can be edited but duplicates, activation, current-operation edits and unsafe stock changes are rejected', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const fixture = await configure(database); app = fixture.app;
    const created = await app.request('/api/communities', 'POST', { name: 'Registered layout', type: 'houses', unit_count: 6 });
    const id = created.body.data.community.id; const data = { name: 'Registered layout', type: 'building', building_name: 'A', floor_counts: [2, 1] };
    assert.equal((await app.request(`/api/communities/${id}`, 'PUT', data)).status, 200);
    assert.equal((await app.request('/api/communities', 'POST', { name: '  REGISTERED LAYOUT  ', type: 'houses', unit_count: 4 })).status, 409);
    assert.equal((await app.request('/api/community', 'PUT', { name: 'Registered layout', type: 'houses', unit_count: 3 })).status, 409);
    assert.equal((await app.request('/api/community')).body.data.community.name, fixture.current.name);
    for (const extra of [{ is_current: true }, { is_current: false }, { assignments: [] }, { created_by: app.adminId }]) {
      assert.equal((await app.request(`/api/communities/${id}`, 'PUT', { ...data, ...extra })).status, 400);
    }
    assert.equal((await app.request(`/api/communities/${fixture.current.id}`, 'PUT', data)).status, 409);
    assert.equal((await app.request('/api/communities/bad-id', 'PUT', data)).status, 400);
    assert.equal((await app.request(`/api/communities/${randomUUID()}`, 'PUT', data)).status, 404);
    assert.equal((await app.request(`/api/communities/${id}/activate`, 'POST')).status, 404);
    await database.query("INSERT INTO properties(community_id,unit_key,unit_number,active) VALUES ($1,'floor:1:department:1','ignored',false)", [id]);
    assert.equal((await app.request(`/api/communities/${id}`, 'PUT', { ...data, floor_counts: [1] })).status, 409);
    assert.deepEqual((await database.query('SELECT floor_counts FROM communities WHERE id=$1', [id]))[0].floor_counts, [2, 1]);
  } finally { await app?.close(); await database.close(); }
});

test('community registry needs existing setup, valid manual values, SuperAdmin and CSRF', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); app = await startTestApp(database, { admin: true });
    const input = { name: 'New houses', type: 'houses', unit_count: 5 };
    assert.equal((await app.request('/api/communities', 'POST', input)).status, 409);
    assert.equal((await app.request('/api/community', 'PUT', { name: 'Operating', type: 'houses', unit_count: 2 })).status, 200);
    assert.equal((await fetch(app.base + '/api/communities')).status, 401);
    assert.equal((await fetch(app.base + '/api/communities', { method: 'POST', headers: { Cookie: app.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).status, 403);
    for (const value of [undefined, 0, -1, 1.5, '5']) assert.equal((await app.request('/api/communities', 'POST', { ...input, unit_count: value })).status, 400);
    for (const role of ['treasurer', 'secretary', 'user']) {
      const email = `registry-${role}@example.invalid`; const password = 'Registry-test-initial-2026';
      const created = await app.request('/api/users', 'POST', { full_name: role, email, password, role });
      await database.query('UPDATE profiles SET must_change_password=false WHERE id=$1', [created.body.data.id]);
      const login = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      const session = await login.json(); const cookie = login.headers.get('set-cookie')!.split(';')[0];
      for (const method of ['GET', 'POST', 'PUT']) {
        const response = await fetch(app.base + '/api/communities' + (method === 'PUT' ? '/' + randomUUID() : ''), { method,
          headers: { Cookie: cookie, 'X-CSRF-Token': session.data.csrfToken, 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(input) });
        assert.equal(response.status, 403, `${role} ${method}`);
      }
    }
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM communities'))[0].count, 1);
  } finally { await app?.close(); await database.close(); }
});

test('failed registry audit rolls back the new community without changing operational data', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const fixture = await configure(database); app = fixture.app;
    const before = await unchangedData(database); const audits = await database.query('SELECT * FROM audit_logs ORDER BY id');
    await database.engine.exec(`CREATE FUNCTION reject_registry_audit() RETURNS trigger AS $$ BEGIN
      IF NEW.table_name='communities' AND NEW.new_data->>'is_current'='false' THEN RAISE EXCEPTION 'Injected registry audit failure' USING ERRCODE='23514'; END IF; RETURN NEW; END;
      $$ LANGUAGE plpgsql; CREATE TRIGGER reject_registry_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION reject_registry_audit()`);
    assert.equal((await app.request('/api/communities', 'POST', { name: 'Must roll back', type: 'houses', unit_count: 8 })).status, 400);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM communities'))[0].count, 1);
    assert.deepEqual(await unchangedData(database), before); assert.deepEqual(await database.query('SELECT * FROM audit_logs ORDER BY id'), audits);
  } finally { await app?.close(); await database.close(); }
});
