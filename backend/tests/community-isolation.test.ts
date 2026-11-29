import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TestDatabase, LegacyTestDatabase, startTestApp, schema } from './helpers.js';
import { communityIsolationUpgradeSql } from '../scripts/community-isolation-sql.js';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

async function fixture() {
  const database = new TestDatabase(); await database.setup();
  const app = await startTestApp(database, { admin: true });
  const current = await app.request('/api/community', 'PUT', { name: 'Community A', type: 'houses', unit_count: 2 });
  assert.equal(current.status, 200, JSON.stringify(current.body));
  const a = current.body.data.community.id;
  const next = await app.request('/api/communities', 'POST', { name: 'Community B', type: 'houses', unit_count: 2 });
  assert.equal(next.status, 201, JSON.stringify(next.body)); const b = next.body.data.community.id;
  const prepared = await app.request(`/api/communities/${b}/prepare`, 'POST');
  assert.equal(prepared.status, 200, JSON.stringify(prepared.body));
  const request = async (community: string | undefined, url: string, method = 'GET', body?: unknown) => {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(community ? { 'X-Community-ID': community } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  return { database, app, a, b, request, close: async () => { await app.close(); await database.close(); } };
}

async function administrator(f: Awaited<ReturnType<typeof fixture>>, communities: string[], name = 'Assigned administrator', role = 'community_admin') {
  const email = `${role}-${Math.random().toString(16).slice(2)}@example.invalid`; const password = 'Isolation-test-initial-2026';
  const created = await f.app.request('/api/users', 'POST', { full_name: name, email, password, role, community_ids: communities });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200); const session = await login.json();
  const changed = await fetch(f.app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: login.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': session.data.csrfToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: password, newPassword: 'Isolation-test-changed-2026' }) });
  assert.equal(changed.status, 200); const active = await changed.json(); const cookie = changed.headers.get('set-cookie')!.split(';')[0];
  const fetchAs = (url: string, community?: string, options: RequestInit = {}) => fetch(f.app.base + url, { ...options, headers: {
    Cookie: cookie, 'X-CSRF-Token': active.data.csrfToken, ...(community ? { 'X-Community-ID': community } : {}),
    ...((options.method || 'GET').toUpperCase() === 'POST' && /^\/api\/(?:(?:portal\/)?payments|expenses|payslips(?:\/generate)?|employees\/[^/]+\/(?:licenses|contract-drafts|vacations|payrolls))\/?$/.test(url) ? { 'Idempotency-Key': randomUUID() } : {}),
    ...Object.fromEntries(new Headers(options.headers)) } });
  return { id: created.body.data.id, cookie, csrfToken: active.data.csrfToken, fetch: fetchAs,
    request: async (community: string | undefined, url: string, method = 'GET', body?: unknown) => {
      const response = await fetchAs(url, community, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    } };
}

test('canonical schema is repeatable, retains scoped administrators and adds no identities or communities by default', async () => {
  const database = new TestDatabase();
  try {
    await database.setup(); await database.setup();
    assert.equal((await database.query('SELECT max(version) AS version FROM schema_migrations'))[0].version, 10);
    assert.equal((await database.query('SELECT count(*)::int AS count FROM profiles'))[0].count, 0);
    assert.equal((await database.query('SELECT count(*)::int AS count FROM communities'))[0].count, 0);
    assert.deepEqual((await database.query('SELECT code FROM roles ORDER BY code')).map(row => row.code), ['community_admin','secretary','super_admin','treasurer','user']);
    assert.equal((await database.query("SELECT count(*)::int AS count FROM role_permissions WHERE role_code='community_admin' AND permission_code='users.manage'"))[0].count, 0);
  } finally { await database.close(); }
});

test('preparation creates empty independent business schemas with local keys, catalog, view and audit without copying data', async () => {
  const f = await fixture();
  try {
    const raw = (await f.database.query('SELECT * FROM communities WHERE id=$1', [f.b]))[0];
    assert.match(raw.data_schema, /^community_[a-f0-9]{32}$/); assert.equal(raw.is_current, false); assert.equal(raw.isolation_ready, true);
    const a = await f.request(f.a, '/api/properties'); const b = await f.request(f.b, '/api/properties');
    assert.equal(a.status, 200, JSON.stringify(a.body)); assert.equal(b.status, 200, JSON.stringify(b.body));
    assert.deepEqual(a.body.data.map((row: any) => row.unit_number), ['1','2']); assert.deepEqual(b.body.data.map((row: any) => row.unit_number), ['1','2']);
    assert.notEqual(a.body.data[0].id, b.body.data[0].id); assert.equal(b.body.community_id, f.b);
    assert.equal((await f.request(f.a, '/api/owners', 'POST', { rut: 'same-rut', full_name: 'Owner A' })).status, 201);
    assert.equal((await f.request(f.b, '/api/owners', 'POST', { rut: 'same-rut', full_name: 'Owner B' })).status, 201);
    assert.equal((await f.request(f.a, '/api/owners')).body.data[0].full_name, 'Owner A');
    assert.equal((await f.request(f.b, '/api/owners')).body.data[0].full_name, 'Owner B');
    assert.equal((await f.request(f.a, '/api/charges', 'POST', { property_id: a.body.data[0].id, period: '2026-01', amount: 13777, due_date: '2026-01-31' })).status, 201);
    assert.equal((await f.request(f.b, '/api/charges')).body.data.length, 0);
    assert.equal((await f.request(f.b, '/api/dashboard/kpis')).body.data.totalDebt, 0);
    assert.equal((await f.request(f.a, '/api/dashboard/kpis')).body.data.totalDebt, 13777);
    assert.equal((await f.request(f.b, '/api/properties/' + a.body.data[0].id)).status, 404);
    assert.equal((await f.request(f.b, '/api/charges', 'POST', { property_id: a.body.data[0].id, period: '2026-01', amount: 13777, due_date: '2026-01-31' })).status, 409);
    assert.equal((await f.request(undefined, '/api/owners')).status, 409, 'Multiple communities require an explicit request context');
    assert.equal((await f.request(f.b, '/api/owners', 'POST', (await f.request(f.a, '/api/owners')).body.data[0])).status, 409, 'A system record must not be copied into another context');
    const audit = (await f.request(f.b, '/api/audit')).body.data;
    assert.ok(audit.some((row: any) => row.table_name === 'owners' && row.new_data?.full_name === 'Owner B'));
    assert.ok(!JSON.stringify(audit).includes('Owner A'));
    assert.equal((await f.app.request(`/api/communities/${f.b}/prepare`, 'POST')).body.data.prepared, false, 'Preparing twice preserves the same stock');
    assert.equal((await f.database.query('SELECT id FROM communities WHERE is_current'))[0].id, f.a, 'No global context switch occurred');
  } finally { await f.close(); }
});

test('only SuperAdmin assigns one or multiple communities, while revocation affects only the selected grant', async () => {
  const f = await fixture();
  try {
    const alice = await administrator(f, [f.a, f.b], 'Administrator A and B'); const bob = await administrator(f, [f.b], 'Administrator B');
    const third = await f.app.request('/api/communities','POST',{name:'Unassigned community C',type:'houses',unit_count:1}); assert.equal(third.status,201);
    assert.equal((await f.app.request(`/api/communities/${third.body.data.community.id}/prepare`,'POST')).status,200);
    assert.deepEqual((await alice.request(undefined, '/api/community-access')).body.data.communities.map((row: any) => row.id).sort(), [f.a, f.b].sort());
    assert.deepEqual((await bob.request(undefined, '/api/community-access')).body.data.communities.map((row: any) => row.id), [f.b]);
    assert.equal((await bob.request(undefined, '/api/community')).status,409,'Even one grant requires explicit request context, never a global fallback');
    assert.equal((await bob.request(f.b, '/api/community')).body.data.community.id, f.b);
    assert.equal((await bob.request(f.a, '/api/owners')).status, 403);
    assert.equal((await alice.request(third.body.data.community.id, '/api/owners')).status, 403, 'Multiple grants must not imply access to future communities');
    assert.equal((await alice.request(undefined, '/api/owners')).status, 409);
    assert.equal((await alice.request(f.a, '/api/users', 'PUT', { community_ids: [f.a, f.b] })).status, 403);
    assert.equal((await alice.request(f.a, `/api/users/${alice.id}`, 'PUT', { role: 'super_admin', community_ids: [f.a, f.b] })).status, 403);
    assert.equal((await alice.request(f.a, '/api/communities')).status, 403);
    assert.equal((await f.app.request('/api/users', 'POST', { full_name: 'No assignments', email: 'empty-admin@example.invalid', password: 'Isolation-test-initial-2026', role: 'community_admin', community_ids: [] })).status, 400);
    assert.equal((await alice.request(f.a, '/api/charges', 'POST', { amount: 99999 })).status, 403, 'Manual common-charge values stay SuperAdmin-only');
    assert.equal((await f.app.request(`/api/users/${alice.id}`, 'PUT', { community_ids: [f.b] })).status, 200);
    assert.equal((await alice.request(f.a, '/api/owners')).status, 403);
    assert.equal((await alice.request(f.b, '/api/owners')).status, 200);
    assert.equal((await bob.request(f.b, '/api/owners')).status, 200);
    const [profile] = await f.database.query('SELECT role,active FROM profiles WHERE id=$1', [alice.id]);
    assert.equal(profile.role, 'community_admin'); assert.equal(profile.active, true, 'Revoking A must not disable the identity or B');
    await f.database.setup();
    const afterSetup=(await f.database.query('SELECT role,active FROM profiles WHERE id=$1',[alice.id]))[0];
    assert.equal(afterSetup.role,'community_admin');assert.equal(afterSetup.active,true,'Repeating the canonical schema must not downgrade a valid community administrator');
    assert.equal((await alice.request(f.a,'/api/owners')).status,403,'Repeating setup must not restore a revoked grant');
    const options = (await f.app.request('/api/auth/registration-options')).body.data;
    assert.deepEqual(options.map((row: any) => row.code).sort(), ['secretary','treasurer','user']);
  } finally { await f.close(); }
});

test('pending registry metadata is visible only to SuperAdmin and never authorizes an unprepared or unassigned community', async () => {
  const f = await fixture();
  try {
    const admin = await administrator(f, [f.a, f.b]);
    const registration = await f.app.request('/api/communities', 'POST', { name: 'Private pending registry entry', type: 'houses', unit_count: 3 });
    assert.equal(registration.status, 201); const id = registration.body.data.community.id;
    const root = (await f.app.request('/api/community-access')).body.data;
    assert.deepEqual(root.communities.map((row: any) => row.id).sort(), [f.a, f.b].sort());
    assert.deepEqual(root.pendingCommunities, [{ id, name: 'Private pending registry entry', type: 'houses', unit_count: 3 }]);
    assert.equal(JSON.stringify(root).includes('data_schema'), false);
    const assigned = (await admin.request(undefined, '/api/community-access')).body.data;
    assert.deepEqual(assigned.pendingCommunities, []); assert.equal(JSON.stringify(assigned).includes(id), false);
    assert.equal((await f.request(id, '/api/properties')).status, 403, 'Even SuperAdmin cannot operate before independent preparation');
    assert.equal((await f.app.request(`/api/communities/${id}/prepare`, 'POST')).status, 200);
    const prepared = (await f.app.request('/api/community-access')).body.data;
    assert.deepEqual(prepared.pendingCommunities, []); assert.ok(prepared.communities.some((row: any) => row.id === id));
    assert.equal((await f.request(id, '/api/properties')).body.data.length, 3);
    assert.equal((await admin.request(id, '/api/properties')).status, 403, 'Preparation must not grant the pending community to an administrator of A and B');
    assert.equal((await f.database.query('SELECT id FROM communities WHERE is_current'))[0].id, f.a);
  } finally { await f.close(); }
});

test('all business modules, reports and natural keys stay in their selected community, including parallel requests and cascading archives', async () => {
  const f = await fixture();
  try {
    const admin = await administrator(f, [f.a, f.b]);
    const stockA = (await f.request(f.a, '/api/properties')).body.data; const stockB = (await f.request(f.b, '/api/properties')).body.data;
    const ids: Record<string, any> = {};
    for (const [community, marker, stock, amount] of [[f.a, 'A', stockA, 13777], [f.b, 'B', stockB, 28888]] as const) {
      assert.equal((await admin.request(community, '/api/owners', 'POST', { rut: 'same-owner', full_name: `Owner ${marker}` })).status, 201);
      assert.equal((await admin.request(community, `/api/properties/${stock[0].id}`, 'PUT', { owner_rut: 'same-owner' })).status, 200);
      assert.equal((await admin.request(community, '/api/tenants', 'POST', { rut: 'same-tenant', full_name: `Tenant ${marker}`, property_id: stock[0].id })).status, 201);
      const charge = await f.request(community, '/api/charges', 'POST', { property_id: stock[0].id, period: '2026-01', amount, due_date: '2026-01-31' }); assert.equal(charge.status, 201);
      const payment = await admin.request(community, '/api/payments', 'POST', { property_id: stock[0].id, amount: 1000, details: [{ charge_id: charge.body.data.id, amount: 1000 }] }); assert.equal(payment.status, 201);
      assert.equal((await admin.request(community, `/api/payments/${payment.body.data.id}/approve`, 'POST')).status, 200);
      assert.equal((await admin.request(community, '/api/providers', 'POST', { rut: 'same-provider', name: `Provider ${marker}` })).status, 201);
      const category = (await admin.request(community, '/api/expense-categories')).body.data[0].id;
      const expense = await admin.request(community, '/api/expenses', 'POST', { provider_rut: 'same-provider', category_id: category, amount: 123, description: `Expense ${marker}` }); assert.equal(expense.status, 201);
      assert.equal((await admin.request(community, '/api/employees', 'POST', { rut: 'same-employee', full_name: `Employee ${marker}`, salary: amount, start_date: '2020-01-01' })).status, 201);
      const payslip = await admin.request(community, '/api/payslips', 'POST', { employee_rut: 'same-employee', period: '2026-01', base_salary: amount }); assert.equal(payslip.status, 201);
      ids[marker] = { charge: charge.body.data.id, payment: payment.body.data.id, expense: expense.body.data.id, payslip: payslip.body.data.id, category };
    }
    const routes = ['/api/owners','/api/tenants','/api/properties','/api/charges','/api/charges/pending','/api/charges/summary','/api/payments','/api/payments/summary',
      '/api/providers','/api/expenses','/api/expenses/summary','/api/employees','/api/payslips','/api/payslips/summary','/api/arrears','/api/arrears/stats','/api/dashboard/kpis',
      '/api/dashboard/chart/monthly?year=2026','/api/dashboard/chart/charges','/api/dashboard/chart/expenses','/api/dashboard/chart/debt','/api/dashboard/activity','/api/dashboard/alerts','/api/audit'];
    const responses = await Promise.all(routes.flatMap(url => [admin.request(f.a, url), admin.request(f.b, url)]));
    responses.forEach((response, index) => { assert.equal(response.status, 200, `${routes[Math.floor(index / 2)]}: ${JSON.stringify(response.body)}`); assert.equal(response.body.community_id, index % 2 ? f.b : f.a); });
    assert.equal((await admin.request(f.a, '/api/dashboard/kpis')).body.data.totalDebt, 12777);
    assert.equal((await admin.request(f.b, '/api/dashboard/kpis')).body.data.totalDebt, 27888);
    assert.equal((await admin.request(f.a, '/api/employees')).body.data[0].full_name, 'Employee A');
    assert.equal((await admin.request(f.b, '/api/employees')).body.data[0].full_name, 'Employee B');
    for (const [resource, id] of [['payments',ids.B.payment],['expenses',ids.B.expense],['payslips',ids.B.payslip],['charges',ids.B.charge]]) {
      assert.equal((await admin.request(f.a, `/api/${resource}/${id}`)).status, 404);
      const result = await admin.request(f.a, `/api/${resource}/${id}`, 'PUT', resource === 'payslips' ? { base_salary: 9999 } : { amount: 9999 }); assert.ok([403,404].includes(result.status));
    }
    assert.equal((await admin.request(f.a, '/api/expenses', 'POST', { category_id: ids.B.category, amount: 123, description: 'Foreign category' })).status, 409);
    assert.equal((await admin.request(f.a, '/api/payments', 'POST', { property_id: stockA[1].id, amount: 100, details: [{ charge_id: ids.B.charge, amount: 100 }] })).status, 404);
    assert.equal((await admin.request(f.a, '/api/tenants/same-tenant', 'DELETE')).status, 200);
    assert.equal((await admin.request(f.a, '/api/tenants/archives')).body.data.length, 1);
    assert.equal((await admin.request(f.b, '/api/tenants/archives')).body.data.length, 0);
    assert.equal((await admin.request(f.b, '/api/tenants/same-tenant')).body.data.full_name, 'Tenant B');
    assert.equal((await admin.request(f.b, '/api/charges/' + ids.B.charge)).body.data.balance, 27888);
    const conflict = await f.app.fetch('/api/owners?community_id=' + f.b, { headers: { 'X-Community-ID': f.a } }); assert.equal(conflict.status, 400);
  } finally { await f.close(); }
});

test('private file metadata, binary roots and certificate references cannot cross communities even for a shared administrator', async () => {
  const f = await fixture(); const previous = process.env.UPLOAD_DIR;
  const root = path.join(os.tmpdir(), 'opencode'); await mkdir(root, { recursive: true }); const directory = await mkdtemp(path.join(root, 'isolation-files-')); process.env.UPLOAD_DIR = directory;
  try {
    const admin = await administrator(f, [f.a, f.b]); const propertiesA = (await f.request(f.a, '/api/properties')).body.data;
    const uploaded: Record<string, any> = {};
    for (const [community, marker] of [[f.a,'A'],[f.b,'B']]) {
      const form = new FormData(); form.append('folder','certificates'); form.append('file',new Blob([`%PDF-1.7\nCommunity ${marker}\n%%EOF`], { type: 'application/pdf' }), `community-${marker}.pdf`);
      const response = await admin.fetch('/api/upload',community,{method:'POST',body:form}); assert.equal(response.status,201); uploaded[marker] = await response.json();
    }
    assert.ok((await readFile(path.join(directory, uploaded.A.fileUrl.replace('/uploads/','')), 'utf8')).includes('Community A'));
    assert.ok((await readFile(path.join(directory,'communities',f.b,uploaded.B.fileUrl.replace('/uploads/','')),'utf8')).includes('Community B'));
    assert.equal((await admin.fetch(uploaded.B.fileUrl+'?community_id='+f.b,f.a)).status,400,'Contradictory download context is rejected');
    assert.equal((await admin.fetch(uploaded.B.fileUrl,f.a)).status,404);
    const binary = await admin.fetch(uploaded.B.fileUrl+'?community_id='+f.b); assert.equal(binary.status,200); assert.ok((await binary.text()).includes('Community B'));
    assert.equal((await admin.request(f.a,'/api/certificates','POST',{property_id:propertiesA[0].id,file_id:uploaded.B.fileId,title:'Foreign PDF',certificate_type:'residency'})).status,404);
    assert.equal((await admin.request(f.a,'/api/expenses','POST',{amount:123,description:'Foreign local reference',receipt_url:uploaded.B.fileUrl})).status,400);
    assert.equal((await admin.request(f.a,'/api/expenses','POST',{amount:123,description:'Foreign uppercase reference',receipt_url:uploaded.B.fileUrl.replace('/uploads/','/UPLOADS/')+'?community_id='+f.b})).status,409);
    const alias = f.app.base.replace('127.0.0.1','localhost');
    assert.equal((await admin.request(f.a,'/api/expenses','POST',{amount:123,description:'Foreign host alias reference',receipt_url:alias+uploaded.B.fileUrl})).status,400);
    assert.equal((await admin.request(f.a,'/api/expenses','POST',{amount:123,description:'Foreign API document context',receipt_url:`/api/certificates/foreign/download?community_id=${f.b}`})).status,409);
    const created = await admin.request(f.a,'/api/certificates','POST',{property_id:propertiesA[0].id,file_id:uploaded.A.fileId,title:'Certificate A',certificate_type:'residency'}); assert.equal(created.status,201);
    assert.equal((await admin.request(f.b,'/api/certificates')).body.data.length,0);
    assert.equal((await admin.fetch(`/api/certificates/${created.body.data.id}/download?community_id=${f.b}`)).status,404);
    assert.equal((await admin.fetch(`/api/certificates/${created.body.data.id}/download?community_id=${f.a}`)).status,200);
  } finally { if(previous===undefined)delete process.env.UPLOAD_DIR;else process.env.UPLOAD_DIR=previous;await f.close();await rm(directory,{recursive:true,force:true}); }
});

test('version 5 upgrade preserves original business rows, identifiers and one-community grants and never restores a revoked grant', async () => {
  const database = new LegacyTestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); app = await startTestApp(database,{admin:true});
    const current = await app.request('/api/community','PUT',{name:'Existing original community',type:'houses',unit_count:2}); assert.equal(current.status,200);
    const staff = await app.request('/api/users','POST',{full_name:'Existing treasurer',email:'upgrade-treasurer@example.invalid',password:'Upgrade-fixture-password-2026',role:'treasurer'}); assert.equal(staff.status,201);
    const before = await database.query('SELECT to_jsonb(p) AS record FROM properties p ORDER BY id'); const audits = await database.query('SELECT * FROM audit_logs ORDER BY id');
    const sql = communityIsolationUpgradeSql(await schema()); await database.engine.exec(sql);
    assert.deepEqual(await database.query('SELECT to_jsonb(p) AS record FROM properties p ORDER BY id'),before);
    assert.deepEqual(await database.query('SELECT * FROM audit_logs ORDER BY id'),audits);
    const grants = await database.query('SELECT * FROM profile_communities WHERE profile_id=$1',[staff.body.data.id]);
    assert.equal(grants.length,1);assert.equal(grants[0].community_id,current.body.data.community.id);
    await database.query('UPDATE profile_communities SET active=false WHERE profile_id=$1',[staff.body.data.id]); await database.engine.exec(sql);
    assert.equal((await database.query('SELECT active FROM profile_communities WHERE profile_id=$1',[staff.body.data.id]))[0].active,false);
  } finally { await app?.close();await database.close(); }
});

test('a missing local table fails closed instead of reading the legacy community and never leaves a pooled schema behind', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request(f.a,'/api/owners','POST',{rut:'private-A',full_name:'Private data A'})).status,201);
    const [row] = await f.database.query('SELECT data_schema FROM communities WHERE id=$1',[f.b]);
    await f.database.engine.exec(`DROP TABLE "${row.data_schema}".owners CASCADE`);
    const failed = await f.request(f.b,'/api/owners'); assert.equal(failed.status,503); assert.equal(JSON.stringify(failed.body).includes('Private data A'),false);
    assert.equal((await f.request(f.a,'/api/owners')).body.data[0].full_name,'Private data A');
    assert.equal(String((await f.database.query("SELECT current_setting('search_path') AS path"))[0].path).includes(row.data_schema),false);
  } finally { await f.close(); }
});

test('custom defaults, triggers and people from A are never used as the template for another community', async () => {
  const f = await fixture();
  try {
    const pending = await f.app.request('/api/communities','POST',{name:'Pending validation',type:'houses',unit_count:3}); assert.equal(pending.status,201);const id=pending.body.data.community.id;
    await f.database.engine.exec(`ALTER TABLE public.employees ALTER COLUMN salary SET DEFAULT 98765;
      CREATE FUNCTION unreviewed_trigger() RETURNS trigger AS $$ BEGIN NEW.full_name='Private customized A'; RETURN NEW; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER unreviewed_trigger BEFORE INSERT ON public.owners FOR EACH ROW EXECUTE FUNCTION unreviewed_trigger()`);
    assert.equal((await f.request(f.a,'/api/owners','POST',{rut:'only-A',full_name:'Owner A'})).body.data[0].full_name,'Private customized A');
    const prepared = await f.app.request(`/api/communities/${id}/prepare`,'POST'); assert.equal(prepared.status,200,JSON.stringify(prepared.body));
    assert.equal((await f.request(id,'/api/owners')).body.data.length,0);
    const owner=await f.request(id,'/api/owners','POST',{rut:'only-C',full_name:'Owner C'});assert.equal(owner.status,201);assert.equal(owner.body.data[0].full_name,'Owner C');
    const employee=await f.request(id,'/api/employees','POST',{rut:'only-C',full_name:'Employee C'});assert.equal(employee.status,201);assert.equal(employee.body.data.salary,0,'A community-specific default is not copied');
    assert.equal((await f.request(f.a,'/api/owners')).body.data[0].full_name,'Private customized A','Existing A customization stays untouched');
    assert.equal((await f.request(f.a,'/api/properties')).body.data.length,2);assert.equal((await f.request(f.b,'/api/properties')).body.data.length,2);
  } finally { await f.close(); }
});

test('a late preparation failure rolls back the entire new namespace without leaving ready metadata or partial stock', async () => {
  const f=await fixture();
  try{
    const pending=await f.app.request('/api/communities','POST',{name:'Atomic pending',type:'houses',unit_count:3});const id=pending.body.data.community.id;
    await f.database.engine.exec(`CREATE FUNCTION reject_preparation() RETURNS trigger AS $$ BEGIN IF NEW.action='PREPARE' THEN RAISE EXCEPTION 'Injected preparation failure' USING ERRCODE='23514'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER reject_preparation BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION reject_preparation()`);
    assert.equal((await f.app.request(`/api/communities/${id}/prepare`,'POST')).status,400);
    const row=(await f.database.query('SELECT data_schema,isolation_ready FROM communities WHERE id=$1',[id]))[0];assert.equal(row.data_schema,null);assert.equal(row.isolation_ready,false);
    assert.equal((await f.database.query('SELECT to_regnamespace($1) AS namespace',['community_'+id.replace(/-/g,'')]))[0].namespace,null);
    assert.equal((await f.request(f.a,'/api/properties')).body.data.length,2);assert.equal((await f.request(f.b,'/api/properties')).body.data.length,2);
  }finally{await f.close();}
});

test('resident unit grants and informed payments require both the community and its local property assignment', async () => {
  const f = await fixture();
  try {
    const resident = await administrator(f, [f.a, f.b], 'Resident in two communities', 'user');
    const a = (await f.request(f.a, '/api/properties')).body.data;
    const b = (await f.request(f.b, '/api/properties')).body.data;
    assert.equal((await f.request(f.a, `/api/users/${resident.id}`, 'PUT', { property_ids: [a[0].id] })).status, 200);
    assert.equal((await f.request(f.b, `/api/users/${resident.id}`, 'PUT', { property_ids: [b[1].id] })).status, 200);
    assert.deepEqual((await resident.request(f.a, '/api/portal/properties')).body.data.map((row: any) => row.id), [a[0].id]);
    assert.deepEqual((await resident.request(f.b, '/api/portal/properties')).body.data.map((row: any) => row.id), [b[1].id]);
    assert.equal((await f.request(f.a, `/api/users/${resident.id}`, 'PUT', { property_ids: [b[1].id] })).status, 400);
    const charge = await f.request(f.a, '/api/charges', 'POST', {
      property_id: a[0].id, period: '2026-01', amount: 12345, due_date: '2026-01-31'
    });
    assert.equal(charge.status, 201);
    assert.equal((await resident.request(f.b, '/api/portal/charges')).body.data.length, 0);
    const payment = await resident.request(f.a, '/api/portal/payments', 'POST', {
      property_id: a[0].id, amount: 2345, status: 'approved', created_by: f.app.adminId,
      details: [{ charge_id: charge.body.data.id, amount: 2345 }]
    });
    assert.equal(payment.status, 201);
    assert.equal(payment.body.data.status, 'pending');
    assert.equal(payment.body.data.created_by, resident.id);
    assert.equal((await resident.request(f.a, '/api/portal/charges')).body.data[0].balance, 12345);
    assert.equal((await resident.request(f.b, '/api/portal/payments')).body.data.length, 0);
    assert.equal((await resident.request(f.b, '/api/portal/payments', 'POST', { property_id: a[0].id, amount: 100 })).status, 404);
    assert.equal((await resident.request(f.a, '/api/portal/payments', 'POST', { property_id: a[1].id, amount: 100 })).status, 404);
    assert.equal((await f.app.request(`/api/users/${resident.id}`, 'PUT', { community_ids: [f.b] })).status, 200);
    assert.equal((await resident.request(f.a, '/api/portal/properties')).status, 403);
    assert.deepEqual((await resident.request(f.b, '/api/portal/properties')).body.data.map((row: any) => row.id), [b[1].id]);
  } finally { await f.close(); }
});

test('contracts, licenses, payroll aliases and printed salary data remain local even when the same employee RUT exists in both communities', async () => {
  const f = await fixture();
  const previousUploads = process.env.UPLOAD_DIR; const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir();
  await mkdir(root, { recursive: true }); const uploads = await mkdtemp(path.join(root, 'labor-isolation-')); process.env.UPLOAD_DIR = uploads;
  try {
    const admin = await administrator(f, [f.a, f.b]);
    const saved: Record<string, any> = {};
    for (const [community, marker, amount] of [[f.a, 'A', 13777], [f.b, 'B', 28888]] as const) {
      assert.equal((await admin.request(community, '/api/employees', 'POST', { rut: 'staff-same', full_name: `Employee ${marker}` })).status, 201);
      const contract = await admin.request(community, '/api/employees/staff-same/contracts', 'POST', { contract_type: 'indefinido', start_date: '2026-01-01', salary: amount });
      assert.equal(contract.status, 201, JSON.stringify(contract.body));
      const body = new FormData(); body.append('folder', 'licenses'); body.append('file', new Blob(['%PDF-1.7\nIsolated license\n%%EOF'], { type: 'application/pdf' }), 'license.pdf');
      const uploaded = await admin.fetch('/api/upload', community, { method: 'POST', body }); assert.equal(uploaded.status, 201); const document = await uploaded.json();
      const license = await admin.request(community, '/api/employees/staff-same/licenses', 'POST', {
        license_type: `Leave ${marker}`, start_date: '2026-01-10', end_date: '2026-01-12', file_url: document.fileUrl
      });
      assert.equal(license.status, 201); assert.equal(license.body.data.days_count, 3);
      const payroll = await admin.request(community, '/api/employees/staff-same/payrolls', 'POST', {
        period: '2026-01', gross_amount: amount, bonuses: 123, deductions: 23
      });
      assert.equal(payroll.status, 201); assert.equal(payroll.body.data.net_amount, amount + 100);
      saved[marker] = { contract: contract.body.data.id, license: license.body.data.id, payroll: payroll.body.data.id };
    }
    assert.equal((await admin.request(f.a, '/api/employees/staff-same')).body.data.salary, 13777);
    assert.equal((await admin.request(f.b, '/api/employees/staff-same')).body.data.salary, 28888);
    assert.equal((await admin.request(f.b, `/api/employees/contracts/${saved.A.contract}`, 'PUT', { salary: 99999 })).status, 404);
    assert.equal((await admin.request(f.b, `/api/employees/licenses/${saved.A.license}`, 'DELETE')).status, 404);
    assert.equal((await admin.request(f.b, `/api/employees/payrolls/${saved.A.payroll}`, 'DELETE')).status, 404);
    const print = await admin.fetch(`/api/employees/payrolls/${saved.A.payroll}/print?community_id=${f.a}`);
    assert.equal(print.status, 200); const html = await print.text();
    assert.ok(html.includes('Employee A')); assert.ok(!html.includes('Employee B'));
    assert.equal((await admin.fetch(`/api/employees/payrolls/${saved.A.payroll}/print?community_id=${f.b}`)).status, 404);
    assert.equal((await admin.request(f.b, '/api/employees/staff-same/history')).body.data.contracts[0].salary, 28888);
    assert.equal((await admin.request(f.a, '/api/employees/staff-same/licenses')).body.data[0].days_count, 3);
  } finally { await f.close(); await rm(uploads, { recursive: true, force: true }); if (previousUploads === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = previousUploads; }
});

test('a building has its own physical-floor capacity and all business foreign keys remain within its namespace except shared identity and registry', async () => {
  const f = await fixture();
  try {
    const registered = await f.app.request('/api/communities', 'POST', {
      name: 'Independent building', type: 'building', building_name: 'Tower Z', floor_counts: [2, 1, 3]
    });
    assert.equal(registered.status, 201); const id = registered.body.data.community.id;
    assert.equal((await f.app.request(`/api/communities/${id}/prepare`, 'POST')).status, 200);
    const stock = (await f.request(id, '/api/properties')).body.data;
    assert.equal(stock.length, 6);
    assert.deepEqual(stock.map((row: any) => row.floor), [1, 1, 2, 3, 3, 3]);
    assert.ok(stock.every((row: any) => row.tower === 'Tower Z' && row.community_id === id));
    assert.equal((await f.request(f.a, '/api/properties')).body.data.length, 2);
    const schema = 'community_' + id.replace(/-/g, '');
    const keys = await f.database.query(`SELECT nt.nspname AS target_schema,t.relname AS target FROM pg_constraint c
      JOIN pg_class s ON s.oid=c.conrelid JOIN pg_namespace ns ON ns.oid=s.relnamespace
      JOIN pg_class t ON t.oid=c.confrelid JOIN pg_namespace nt ON nt.oid=t.relnamespace
      WHERE c.contype='f' AND ns.nspname=$1`, [schema]);
    assert.ok(keys.length > 20);
    assert.ok(keys.every(row => row.target_schema === schema || row.target_schema === 'public' && ['profiles', 'communities'].includes(row.target)));
    for (const [namespace, total] of [['public', 123], [schema, 456]] as const) {
      await f.database.query(`INSERT INTO "${namespace}".monthly_closures(period,total_income) VALUES ('2026-01-01',$1)`, [total]);
      assert.equal((await f.database.query(`SELECT total_income FROM "${namespace}".monthly_closures`))[0].total_income, total);
    }
    assert.equal((await f.request(id, '/api/community', 'PUT', {
      name: 'Independent building', type: 'building', building_name: 'Tower Z', floor_counts: [2, 2, 3]
    })).status, 200);
    assert.equal((await f.request(id, '/api/properties')).body.data.length, 7);
    assert.equal((await f.request(f.b, '/api/properties')).body.data.length, 2);
  } finally { await f.close(); }
});
