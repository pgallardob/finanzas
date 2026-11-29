import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LegacyTestDatabase as TestDatabase, startTestApp } from './helpers.js';

async function configuredApp(database: TestDatabase) {
  await database.setup();
  const app = await startTestApp(database, { admin: true });
  const saved = await app.request('/api/community', 'PUT', { name: 'Common charges fixture', type: 'houses', unit_count: 4 });
  assert.equal(saved.status, 200);
  return { app, units: saved.body.data.units };
}

async function staffClient(app: Awaited<ReturnType<typeof startTestApp>>, role: string) {
  const email = `${role}-charges@example.invalid`; const password = 'Test-only-staff-initial-2026';
  assert.equal((await app.request('/api/users', 'POST', { full_name: `${role} fixture`, email, password, role })).status, 201);
  const login = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const initial = await login.json(); const initialCookie = login.headers.get('set-cookie')!.split(';')[0];
  const changed = await fetch(app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: initialCookie, 'X-CSRF-Token': initial.data.csrfToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: password, newPassword: 'Test-only-staff-changed-2026' }) });
  assert.equal(changed.status, 200);
  const session = await changed.json(); const cookie = changed.headers.get('set-cookie')!.split(';')[0];
  return async (url: string, method = 'GET', body?: unknown) => {
    const response = await fetch(app.base + url, { method, headers: { Cookie: cookie, 'X-CSRF-Token': session.data.csrfToken, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
}

test('only SuperAdmin manually enters common charge values; treasury remains able to read and manage other finances', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const fixture = await configuredApp(database); app = fixture.app;
    const input = { property_id: fixture.units[0].id, period: '2026-01', amount: 13777, interest: 0, late_fee: 0, due_date: '2026-01-31' };
    const created = await app.request('/api/charges', 'POST', input); assert.equal(created.status, 201);
    assert.equal(created.body.data.amount, 13777); assert.equal(created.body.data.total, 13777);
    const treasurer = await staffClient(app, 'treasurer'); const secretary = await staffClient(app, 'secretary');
    assert.equal((await treasurer('/api/charges')).status, 200);
    for (const [url, method, body] of [['/api/charges', 'POST', input], [`/api/charges/${created.body.data.id}`, 'PUT', { amount: 999 }],
      [`/api/charges/${created.body.data.id}`, 'DELETE', undefined], ['/api/charges/generate', 'POST', { period: '2026-02', amount: 999, dueDate: '2026-02-28', property_ids: [fixture.units[1].id] }],
      [`/api/charges/${created.body.data.id}/interest`, 'POST', { interestRate: 0.01 }], ['/api/charges/recalculate', 'POST', {}]] as const) {
      assert.equal((await treasurer(url, method, body)).status, 403, url);
    }
    assert.equal((await treasurer('/api/payments')).status, 200); assert.equal((await treasurer('/api/expenses')).status, 200);
    assert.equal((await treasurer('/api/users')).status, 403); assert.equal((await secretary('/api/charges')).status, 403);
    assert.equal((await app.request(`/api/charges/${created.body.data.id}`)).body.data.amount, 13777);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM charges'))[0].count, 1);
  } finally { await app?.close(); await database.close(); }
});

test('generation requires selected catalog units, preserves per-unit manual amounts and never expands to unselected stock', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const fixture = await configuredApp(database); app = fixture.app; const [one, two, three] = fixture.units;
    const input = { period: '2026-03', amount: 22222, dueDate: '2026-03-17' };
    for (const property_ids of [undefined, [], ['bad-id'], [one.id, one.id]]) {
      assert.equal((await app.request('/api/charges/generate', 'POST', { ...input, property_ids })).status, 400);
    }
    const existing = await app.request('/api/charges', 'POST', { property_id: one.id, period: input.period, amount: 11111, due_date: input.dueDate });
    assert.equal(existing.status, 201);
    const generated = await app.request('/api/charges/generate', 'POST', { ...input, property_ids: [one.id, two.id] });
    assert.equal(generated.status, 200); assert.equal(generated.body.data.count, 1); assert.equal(generated.body.data.charges[0].property_id, two.id);
    assert.equal((await app.request(`/api/charges/${existing.body.data.id}`)).body.data.amount, 11111);
    assert.equal((await app.request('/api/charges/generate', 'POST', { ...input, amount: 99999, property_ids: [one.id, two.id] })).body.data.count, 0);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM charges WHERE property_id=$1', [three.id]))[0].count, 0);
    await app.request(`/api/properties/${three.id}`, 'PUT', { active: false });
    const before = await database.query('SELECT * FROM charges ORDER BY id');
    assert.equal((await app.request('/api/charges/generate', 'POST', { ...input, period: '2026-04', property_ids: [two.id, three.id] })).status, 409);
    assert.deepEqual(await database.query('SELECT * FROM charges ORDER BY id'), before);
  } finally { await app?.close(); await database.close(); }
});

test('common charge writes reject foreign-community units and retain a flat explicit interest rate with the previous rounding', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const fixture = await configuredApp(database); app = fixture.app;
    const [other] = await database.query("INSERT INTO communities(name,type,unit_count,is_current) VALUES ('Other fixture','houses',1,false) RETURNING id");
    const [foreign] = await database.query("INSERT INTO properties(community_id,unit_key,unit_number) VALUES ($1,'house:1','1') RETURNING id", [other.id]);
    assert.equal((await app.request('/api/charges', 'POST', { property_id: foreign.id, period: '2020-01', amount: 3333, due_date: '2020-01-31' })).status, 409);
    assert.equal((await app.request('/api/charges/generate', 'POST', { property_ids: [foreign.id], period: '2020-01', amount: 3333, dueDate: '2020-01-31' })).status, 409);
    const charge = await app.request('/api/charges', 'POST', { property_id: fixture.units[0].id, period: '2020-01', amount: 3333, due_date: '2020-01-31' });
    assert.equal(charge.status, 201);
    for (const interestRate of [undefined, null, '0.015', -0.01, 1.01]) assert.equal((await app.request(`/api/charges/${charge.body.data.id}/interest`, 'POST', { interestRate })).status, 400);
    assert.equal((await app.request(`/api/charges/${charge.body.data.id}`)).body.data.interest, 0);
    const interest = await app.request(`/api/charges/${charge.body.data.id}/interest`, 'POST', { interestRate: 0.015 });
    assert.equal(interest.status, 200); assert.equal(interest.body.data.interest, 50); assert.equal(interest.body.data.total, 3383);
    assert.equal((await app.request(`/api/charges/${charge.body.data.id}/interest`, 'POST', { interestRate: 0.015 })).body.data.interest, 50);
    assert.equal((await app.request(`/api/charges/${charge.body.data.id}`, 'PUT', { amount: 0 })).status, 400);
  } finally { await app?.close(); await database.close(); }
});

test('a late generation failure rolls back every selected charge and audit record', async () => {
  const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    const fixture = await configuredApp(database); app = fixture.app;
    await database.engine.exec(`CREATE FUNCTION reject_selected_charge() RETURNS trigger AS $$ BEGIN
      IF NEW.property_id='${fixture.units[1].id}'::uuid THEN RAISE EXCEPTION 'Injected failure' USING ERRCODE='23514'; END IF; RETURN NEW; END;
      $$ LANGUAGE plpgsql; CREATE TRIGGER reject_selected_charge BEFORE INSERT ON charges FOR EACH ROW EXECUTE FUNCTION reject_selected_charge()`);
    const before = await database.query('SELECT * FROM audit_logs ORDER BY id');
    assert.equal((await app.request('/api/charges/generate', 'POST', { period: '2026-01', amount: 12345, dueDate: '2026-01-31', property_ids: fixture.units.slice(0, 2).map((unit: any) => unit.id) })).status, 400);
    assert.equal((await database.query('SELECT count(*)::integer AS count FROM charges'))[0].count, 0);
    assert.deepEqual(await database.query('SELECT * FROM audit_logs ORDER BY id'), before);
  } finally { await app?.close(); await database.close(); }
});
