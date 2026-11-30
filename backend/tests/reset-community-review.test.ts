import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp,readdir,readFile,rm } from 'node:fs/promises';
import path from 'node:path';
import { testTemporaryRoot } from './temporaryDirectory.js';
import type { Database } from '../scr/config/database.js';
import { applyCommunityReset,previewCommunityReset,numericRut } from '../scripts/reset-community-review-fixture.js';
import { BUSINESS_TABLES } from '../scr/services/communityProvisioningService.js';
import { TestDatabase,startTestApp,schema8 } from './helpers.js';

async function fixture(version: 8 | 10 = 8) {
  const directory = await mkdtemp(path.join(testTemporaryRoot,'review-reset-isolated-'));
  const previousUploads = process.env.UPLOAD_DIR; process.env.UPLOAD_DIR = directory;
  const database = new TestDatabase();
  if (version === 8) await database.engine.exec(await schema8()); else await database.setup();
  assert.equal((await database.query('SELECT max(version)::integer AS version FROM schema_migrations'))[0].version, version);
  const app = await startTestApp(database,{admin:true});
  const first = await app.request('/api/community','PUT',{name:'las flores 3',type:'houses',unit_count:45}); assert.equal(first.status,200); const a = first.body.data.community.id;
  const next = await app.request('/api/communities','POST',{name:'prueba2',type:'building',building_name:'torre unica',floor_counts:[10,10,10,10,10,10,10,10,10,1]}); assert.equal(next.status,201); const b = next.body.data.community.id;
  assert.equal((await app.request('/api/communities/'+b+'/prepare','POST')).status,200);
  for (const role of ['treasurer','secretary','user']) {
    const created = await app.request('/api/users','POST',{full_name:'Previous '+role,email:role+'@example.invalid',password:'Isolated-previous-account-2026',role,active:role!=='user',community_ids:[a,b]}); assert.equal(created.status,201);
  }
  await database.query("INSERT INTO owners(rut,full_name) VALUES('PRUEBA-PROP-001','Previous owner')");
  await database.query("UPDATE properties SET owner_rut='PRUEBA-PROP-001' WHERE id=$1",[first.body.data.units[0].id]);
  await database.query("INSERT INTO charges(property_id,period,amount,due_date) VALUES($1,'2025-01-01',12345,'2025-01-10')",[first.body.data.units[0].id]);
  return {database,app,a,b,directory,schema:'community_'+b.replaceAll('-',''),close:async()=>{await app.close();await database.close();await rm(directory,{recursive:true,force:true});if(previousUploads===undefined)delete process.env.UPLOAD_DIR;else process.env.UPLOAD_DIR=previousUploads;}};
}
async function snapshot(f: Awaited<ReturnType<typeof fixture>>) {
  const names = ['profiles','auth_sessions','auth_tokens','roles','permissions','role_permissions','schema_migrations','communities','profile_communities',...BUSINESS_TABLES];
  return Promise.all([...names.map(t=>`public.${t}`),...BUSINESS_TABLES.map(t=>`${f.schema}.${t}`)].map(async name=>[name,await f.database.query(`SELECT to_jsonb(r) AS row FROM ${name} r ORDER BY to_jsonb(r)::text`)]));
}
async function files(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory,{withFileTypes:true})) {
    const name = path.join(directory,entry.name); if (entry.isDirectory()) found.push(...await files(name)); else found.push(name);
  }
  return found.sort();
}
test('the reset preview is read-only and confirms two specific communities, ten positions each and no backup', async()=>{
  const f = await fixture(); try {
    const before = await snapshot(f); const preview = await previewCommunityReset(f.database);
    assert.equal(preview.applied,false); assert.equal(preview.backupCreated,false); assert.equal(preview.accountsBefore,4);
    assert.deepEqual(preview.communities.map(c=>[c.name,c.oldUnitCount,c.newUnitCount,c.floorCounts]),[['las flores 3',45,10,[]],['prueba2',91,10,[10]]]);
    assert.equal(preview.preservedSuperadmin,f.app.adminId); assert.match(preview.confirmation,/^[a-f0-9]{64}$/); assert.deepEqual(await snapshot(f),before); assert.deepEqual(await files(f.directory),[]);
  } finally {await f.close();}
});
test('the confirmed reset preserves the original superadmin session and policy, seeds every operational table and grants only the selected community', async()=>{
  const f = await fixture(); try {
    const beforeRoot = await f.database.query('SELECT md5(row_to_json(p)::text) AS fingerprint FROM profiles p WHERE id=$1',[f.app.adminId]);
    const beforeSessions = await f.database.query('SELECT * FROM auth_sessions WHERE profile_id=$1 ORDER BY id',[f.app.adminId]);
    const policy = await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code');
    const preview = await previewCommunityReset(f.database); const result = await applyCommunityReset(f.database,preview.confirmation,f.directory);
    assert.equal(result.applied,true); assert.equal(result.backupCreated,false); assert.equal(result.remainingAccounts,1); assert.equal(result.removedAccounts,3); assert.equal(result.superadminUnchanged,true);
    assert.deepEqual(await f.database.query('SELECT md5(row_to_json(p)::text) AS fingerprint FROM profiles p WHERE id=$1',[f.app.adminId]),beforeRoot);
    assert.deepEqual(await f.database.query('SELECT * FROM auth_sessions WHERE profile_id=$1 ORDER BY id',[f.app.adminId]),beforeSessions); assert.deepEqual(await f.database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'),policy);
    assert.equal((await f.app.request('/api/auth/me')).status,200);
    const allUnits: string[][] = [];
    for (const community of result.communities) {
      const request = async(url: string)=>{const response=await f.app.fetch(url,{headers:{'X-Community-ID':community.id}});assert.equal(response.status,200,url);return response.json();};
      const units=(await request('/api/portal/properties')).data; const charges=(await request('/api/portal/charges')).data; const payments=(await request('/api/portal/payments')).data; const certificates=(await request('/api/portal/certificates')).data;
      assert.equal(units.length,10);assert.equal(charges.length,10);assert.equal(payments.length,10);assert.equal(certificates.length,10);assert.ok(charges.every((row:any)=>row.balance>0));assert.equal(new Set(payments.map((row:any)=>row.status)).size,3);allUnits.push(units.map((u:any)=>u.id));
      const schema=community.id===f.a?'public':f.schema;
      for(const category of ['owners','tenants','providers','employees']) {const rows=await f.database.query(`SELECT rut FROM ${schema}.${category}`);assert.equal(rows.length,10);assert.ok(rows.every(row=>/^\d{8}-\d$/.test(row.rut)));}
      for(const t of ['certificate_issuers','certificate_people','certificate_residences','review_fixture_units','person_archives'])assert.equal((await f.database.query(`SELECT count(*)::int AS count FROM ${schema}.${t}`))[0].count,0);
      const certificate=await f.app.fetch('/api/portal/certificates/'+certificates[0].id+'/download',{headers:{'X-Community-ID':community.id}});assert.equal(certificate.status,200);assert.equal(Buffer.from(await certificate.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
      const audit=await f.database.query(`SELECT * FROM ${schema}.audit_logs WHERE old_data IS NOT NULL`);assert.equal(audit.length,0);
    }
    assert.ok(allUnits[0].every(id=>!allUnits[1].includes(id))); const documents=await files(f.directory);assert.equal(documents.length,120);assert.ok(documents.every(name=>name.endsWith('.pdf')));
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM owners WHERE rut='PRUEBA-PROP-001'"))[0].count,0);
    const signature=await snapshot(f);await assert.rejects(()=>applyCommunityReset(f.database,preview.confirmation,f.directory),/existing private files|changed since preview/);assert.deepEqual(await snapshot(f),signature);assert.equal((await files(f.directory)).length,120);
  } finally {await f.close();}
});
test('stale confirmations, unexpected communities and extra tables stop before any destructive write', async()=>{
  const f=await fixture();try{
    const preview=await previewCommunityReset(f.database);await f.database.query("INSERT INTO owners(rut,full_name) VALUES('changed-after-preview','Changed')");const before=await snapshot(f);
    await assert.rejects(()=>applyCommunityReset(f.database,preview.confirmation,f.directory),/changed since preview/);assert.deepEqual(await snapshot(f),before);assert.deepEqual(await files(f.directory),[]);
    await f.database.query('CREATE TABLE public.unreviewed_table(id integer)');await assert.rejects(()=>previewCommunityReset(f.database),/unexpected tables/);await f.database.query('DROP TABLE public.unreviewed_table');
    await f.database.query("UPDATE communities SET name='Different community' WHERE id=$1",[f.b]);await assert.rejects(()=>previewCommunityReset(f.database),/two explicitly requested communities/);
  }finally{await f.close();}
});
test('a late insert failure restores both communities, accounts and credentials and removes only newly generated files', async()=>{
  const f=await fixture();try{
    await f.database.engine.exec("CREATE FUNCTION public.fail_seed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.full_name LIKE 'Propietario Flores%' THEN RAISE EXCEPTION 'Isolated seed failure'; END IF;RETURN NEW;END $$;CREATE TRIGGER fail_seed AFTER INSERT ON public.owners FOR EACH ROW EXECUTE FUNCTION public.fail_seed()");
    const preview=await previewCommunityReset(f.database);const before=await snapshot(f);
    await assert.rejects(()=>applyCommunityReset(f.database,preview.confirmation,f.directory),/Isolated seed failure/);assert.deepEqual(await snapshot(f),before);assert.deepEqual(await files(f.directory),[]);
  }finally{await f.close();}
});
test('a lost commit acknowledgement reconciles committed data instead of deleting its private documents', async()=>{
  const f=await fixture();try{
    const preview=await previewCommunityReset(f.database);let lost=false;
    const flaky:Database={query:f.database.query.bind(f.database),close:async()=>{},transaction:async work=>{const value=await f.database.transaction(work);if((value as any)?.applied&&!lost){lost=true;throw new Error('Isolated lost commit acknowledgement');}return value;}};
    const result=await applyCommunityReset(flaky,preview.confirmation,f.directory);assert.equal(result.applied,true);assert.equal(result.commitAcknowledgementRecovered,true);assert.equal((await files(f.directory)).length,120);assert.equal((await f.database.query('SELECT count(*)::int AS count FROM properties'))[0].count,10);
    for(const filename of (await files(f.directory)).slice(0,3))assert.equal((await readFile(filename)).subarray(0,5).toString(),'%PDF-');
  }finally{await f.close();}
});
test('generated synthetic RUTs have numeric check digits without collisions',()=>{
  const identifiers=new Set<string>();for(let community=0;community<2;community++)for(let family=1;family<=6;family++)for(let i=0;i<10;i++){
    const rut=numericRut(80000000+community*100000+family*1000+i*20);assert.match(rut,/^\d{8}-\d$/);assert.equal(identifiers.has(rut),false);identifiers.add(rut);
  }
});

test('the historical reset refuses the current schema without changing accounts records or files', async()=>{
  const f=await fixture(10);try{
    const before=await snapshot(f);
    await assert.rejects(()=>previewCommunityReset(f.database),/expected the already installed schema 8/);
    await assert.rejects(()=>applyCommunityReset(f.database,'0'.repeat(64),f.directory),/expected the already installed schema 8/);
    assert.deepEqual(await snapshot(f),before);assert.deepEqual(await files(f.directory),[]);
  }finally{await f.close();}
});

test('parallel inventory branch order cannot change an otherwise identical preview confirmation',async()=>{
  const f=await fixture();try{
    const original=await previewCommunityReset(f.database);
    const reordered:Database={query:f.database.query.bind(f.database),close:async()=>{},transaction:work=>f.database.transaction(client=>work({query:async(text,values)=>{
      const rows=await client.query(text,values);return (text.includes('UNION ALL')&&text.includes('string_agg')?[...rows].reverse():rows) as any;
    }}))};
    const second=await previewCommunityReset(reordered);assert.equal(second.confirmation,original.confirmation);assert.deepEqual(second.existingCounts,original.existingCounts);
  }finally{await f.close();}
});
