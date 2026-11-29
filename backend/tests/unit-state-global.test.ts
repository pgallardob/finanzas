import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Route, type Response as BrowserResponse, type Request as BrowserRequest } from 'playwright-core';
import { TestDatabase, startTestApp, TEST_ADMIN, schema } from './helpers.js';
import { upgradeUnitStateCatalog } from '../scr/config/unitStateSchema.js';

const chrome=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium'].find((value):value is string=>!!value&&existsSync(value));
let browser:Browser;
before(async()=>{if(chrome)browser=await chromium.launch({executablePath:chrome,headless:true});});
after(async()=>{await browser?.close();});

async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Estado compartido A', type: 'houses', unit_count: 6 }); assert.equal(configured.status, 200);
  const a = configured.body.data.community.id, units = configured.body.data.units;
  const other = await app.request('/api/communities', 'POST', { name: 'Estado compartido B', type: 'houses', unit_count: 1 }); assert.equal(other.status, 201);
  const b = other.body.data.community.id; assert.equal((await app.request('/api/communities/' + b + '/prepare', 'POST')).status, 200);
  const request = async (url: string, method = 'GET', data?: unknown, scope = a) => {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  return { database, app, a, b, units, request, close: async () => { await app.close(); await database.close(); } };
}
test('superadmin persists Disponible and Vendida independently of occupancy and both communities expose the same status contract', async () => {
  const f = await fixture(); try {
    const before = await f.database.query('SELECT to_jsonb(p) AS row FROM profiles p ORDER BY id');
    assert.equal((await f.request('/api/properties/' + f.units[0].id, 'PUT', { commercial_status: 'available', occupancy_status: 'vacant' })).status, 200);
    assert.equal((await f.request('/api/properties/' + f.units[1].id, 'PUT', { commercial_status: 'sold', occupancy_status: 'owner_occupied' })).status, 200);
    const response = await f.request('/api/unit-states?ids=' + f.units.slice(0, 2).map((unit: any) => unit.id).join(',')); assert.equal(response.status, 200);
    assert.equal(response.body.data.units.find((unit: any) => unit.id === f.units[1].id).commercial_status, 'sold');
    assert.equal(response.body.data.units.find((unit: any) => unit.id === f.units[0].id).occupancy_status, 'vacant');
    assert.equal((await f.request('/api/unit-states?ids=' + f.units[0].id, 'GET', undefined, f.b)).body.data.units.length, 0);
    const second = (await f.request('/api/properties', 'GET', undefined, f.b)).body.data[0];
    assert.equal((await f.request('/api/properties/' + second.id, 'PUT', { commercial_status: 'for_sale' }, f.b)).status, 200);
    assert.equal((await f.request('/api/unit-states?ids=' + second.id, 'GET', undefined, f.b)).body.data.units[0].commercial_status, 'for_sale');
    assert.deepEqual(await f.database.query('SELECT to_jsonb(p) AS row FROM profiles p ORDER BY id'), before);
  } finally { await f.close(); }
});
test('state reads are bounded read-only and never expose people or states from another community', async () => {
  const f = await fixture(); try {
    const before = await f.database.query('SELECT to_jsonb(a) AS row FROM audit_logs a ORDER BY id');
    const response = await f.request('/api/unit-states?unit_numbers=' + encodeURIComponent(JSON.stringify([f.units[0].unit_number]))); assert.equal(response.status, 200);
    assert.equal(response.body.data.units[0].id, f.units[0].id);
    assert.deepEqual(Object.keys(response.body.data.units[0]).sort(), ['active', 'commercial_status', 'community_id', 'id', 'occupancy_status', 'owner_registered', 'unit_number', 'updated_at']);
    for (const query of ['ids=bad', 'ids=' + f.units[0].id + '&ids=' + f.units[1].id, 'unit_numbers={}', 'unit_numbers=' + encodeURIComponent(JSON.stringify(Array(101).fill('1'))), 'unexpected=true'])
      assert.equal((await f.request('/api/unit-states?' + query)).status, 400, query);
    assert.deepEqual(await f.database.query('SELECT to_jsonb(a) AS row FROM audit_logs a ORDER BY id'), before);
  } finally { await f.close(); }
});
test('resident state lookup is limited to its assigned units and cannot write states', async () => {
  const f = await fixture(); try {
    const created = await f.request('/api/users', 'POST', { username: 'unit.reader', full_name: 'State reader', email: 'state-reader@example.invalid', password: TEST_ADMIN.password, role: 'user', community_ids: [f.a], property_ids: [f.units[0].id] }); assert.equal(created.status, 201);
    await f.database.query('UPDATE profiles SET must_change_password=false WHERE id=$1', [created.body.data.id]);
    const login = await fetch(f.app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'unit.reader', password: TEST_ADMIN.password }) }); assert.equal(login.status, 200);
    const body = await login.json(), cookie = login.headers.get('set-cookie')!.split(';')[0];
    const response = await fetch(f.app.base + '/api/unit-states?ids=' + f.units.map((unit: any) => unit.id).join(','), { headers: { Cookie: cookie, 'X-Community-ID': f.a } }); assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data.units.map((unit: any) => unit.id), [f.units[0].id]);
    assert.equal((await fetch(f.app.base + '/api/properties/' + f.units[0].id, { method: 'PUT', headers: { Cookie: cookie, 'X-Community-ID': f.a, 'X-CSRF-Token': body.data.csrfToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ commercial_status: 'sold' }) })).status, 403);
    assert.equal((await fetch(f.app.base + '/api/unit-states?ids=' + f.units[0].id)).status, 401);
    for(const role of['community_admin','treasurer','secretary']){
      const staff=await f.request('/api/users','POST',{username:'state.'+role,full_name:'State '+role,email:role+'@example.invalid',password:TEST_ADMIN.password,role,community_ids:[f.a]});assert.equal(staff.status,201);
      await f.database.query('UPDATE profiles SET must_change_password=false WHERE id=$1',[staff.body.data.id]);
      const session=await fetch(f.app.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'state.'+role,password:TEST_ADMIN.password})});assert.equal(session.status,200);
      const staffCookie=session.headers.get('set-cookie')!.split(';')[0];
      assert.equal((await fetch(f.app.base+'/api/unit-states?ids='+f.units[0].id,{headers:{Cookie:staffCookie,'X-Community-ID':f.a}})).status,200);
      assert.equal((await fetch(f.app.base+'/api/unit-states?ids='+f.units[0].id,{headers:{Cookie:staffCookie,'X-Community-ID':f.b}})).status,403);
    }
  } finally { await f.close(); }
});

test('schema 9 to 10 expands only managed constraints and preserves every original row with stale-preview rejection and repeatable completion',async()=>{
  const database=new TestDatabase();const source=await schema();
  await database.engine.exec(source.replace(/-- BEGIN EXTENDED UNIT STATES UPGRADE[\s\S]+?-- END EXTENDED UNIT STATES UPGRADE/,''));
  const app=await startTestApp(database,{admin:true});try{
    assert.equal((await app.request('/api/community','PUT',{name:'Catalog upgrade fixture',type:'houses',unit_count:2})).status,200);
    const before=await upgradeUnitStateCatalog(database,source);assert.equal(before.version,9);assert.equal(before.changed,false);
    await assert.rejects(upgradeUnitStateCatalog(database,source,'0'.repeat(64)),/preview changed/);
    const interrupted=source.replace('INSERT INTO public.schema_migrations(version) VALUES(10) ON CONFLICT DO NOTHING;',"INSERT INTO public.schema_migrations(version) VALUES(10) ON CONFLICT DO NOTHING; RAISE EXCEPTION 'Injected late catalog failure';");
    await assert.rejects(upgradeUnitStateCatalog(database,interrupted,before.confirmation),/Injected late catalog failure/);
    const rolledBack=await upgradeUnitStateCatalog(database,source);assert.equal(rolledBack.version,9);assert.equal(rolledBack.confirmation,before.confirmation);
    const after=await upgradeUnitStateCatalog(database,source,before.confirmation);assert.equal(after.version,10);assert.equal(after.changed,true);
    assert.equal(after.protectedDigest,before.protectedDigest);assert.equal((await upgradeUnitStateCatalog(database,source,after.confirmation)).changed,false);
  }finally{await app.close();await database.close();}
});

test('unit state dialogs use a fresh version and stale confirmations cannot overwrite another administrative edit',async()=>{
  const f=await fixture();try{
    const read=(await f.request('/api/properties/'+f.units[0].id)).body.data;
    assert.equal(typeof read.state_version,'string');
    assert.equal((await f.request('/api/properties/'+f.units[0].id,'PUT',{commercial_status:'for_sale'})).status,200);
    const stale=await f.request('/api/properties/'+f.units[0].id,'PUT',{commercial_status:'sold',expected_state_version:read.state_version});
    assert.equal(stale.status,409);assert.equal(stale.body.code,'UNIT_STATE_CHANGED');
    assert.equal((await f.request('/api/properties/'+f.units[0].id)).body.data.commercial_status,'for_sale');
  }finally{await f.close();}
});

test('superadmin state editing from Users updates another profile view without selecting a unit or discarding either form draft',{skip:!chrome},async()=>{
  const f=await fixture();let rootContext:any,residentContext:any;try{
    assert.equal((await f.request('/api/properties/'+f.units[0].id,'PUT',{commercial_status:'available',occupancy_status:'vacant'})).status,200);
    const resident=await f.request('/api/users','POST',{username:'palette.resident',full_name:'Palette reader',email:'palette@example.invalid',password:TEST_ADMIN.password,role:'user',community_ids:[f.a],property_ids:[f.units[0].id]});assert.equal(resident.status,201);
    await f.database.query('UPDATE profiles SET must_change_password=false WHERE id=$1',[resident.body.data.id]);
    rootContext=await browser.newContext({viewport:{width:1280,height:900}});const[name,value]=f.app.cookie.split('=');await rootContext.addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    const root=await rootContext.newPage();await root.goto(f.app.base+'/pages/users.html?community_id='+f.a);await root.waitForFunction(()=>document.getElementById('usersDataNotice')?.dataset.state==='ready');
    const login=await fetch(f.app.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'palette.resident',password:TEST_ADMIN.password})});assert.equal(login.status,200);
    residentContext=await browser.newContext();const[n,v]=login.headers.get('set-cookie')!.split(';')[0].split('=');await residentContext.addCookies([{name:n,value:v,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    const reader=await residentContext.newPage();await reader.goto(f.app.base+'/pages/portal.html?community_id='+f.a);await reader.waitForFunction(()=>document.getElementById('portalDataNotice')?.dataset.state==='ready');
    await reader.locator('#myProperty').selectOption(f.units[0].id);await reader.locator('#myAmount').fill('12345');
    await reader.locator('.unit-selection-state [data-state-code="available"]').waitFor();
    const profiles=await f.database.query('SELECT to_jsonb(p) AS row FROM profiles p ORDER BY id');
    const grants=await f.database.query('SELECT * FROM profile_properties ORDER BY profile_id,property_id');
    await root.locator('#managedName').fill('Unsent administrative account draft');
    const checkbox=root.locator(`#managedProperties input[value="${f.units[0].id}"]`);assert.equal(await checkbox.isChecked(),false);
    await root.getByRole('button',{name:'Cambiar estado de unidad '+f.units[0].unit_number,exact:true}).click();
    await root.locator('#unitStateCommercial').selectOption('sold');await root.locator('#saveUnitState').click();await root.waitForFunction(()=>!(document.getElementById('unitStateEditor') as HTMLDialogElement).open);
    await root.waitForFunction(()=>document.getElementById('usersDataNotice')?.dataset.state==='ready');
    assert.equal(await root.locator('#managedName').inputValue(),'Unsent administrative account draft');assert.equal(await checkbox.isChecked(),false);
    await reader.evaluate(()=>window.dispatchEvent(new Event('focus')));await reader.locator('.unit-selection-state [data-state-code="sold"]').waitFor();
    assert.equal(await reader.locator('#myAmount').inputValue(),'12345');
    assert.deepEqual(await f.database.query('SELECT to_jsonb(p) AS row FROM profiles p ORDER BY id'),profiles);
    assert.deepEqual(await f.database.query('SELECT * FROM profile_properties ORDER BY profile_id,property_id'),grants);
  }finally{await rootContext?.close();await residentContext?.close();await f.close();}
});

test('state-first unit filters use registered facts and every palette color keeps a visible text label',{skip:!chrome},async()=>{
  const f=await fixture();let context:any;try{
    const data=[{commercial_status:'available',occupancy_status:'vacant'},{commercial_status:'sold',occupancy_status:'owner_occupied'},
      {commercial_status:'for_sale',occupancy_status:'rented'},{commercial_status:'for_rent',occupancy_status:'vacant'},
      {active:false,commercial_status:'not_listed',occupancy_status:'vacant'}];
    for(let i=0;i<data.length;i++)assert.equal((await f.request('/api/properties/'+f.units[i].id,'PUT',data[i])).status,200);
    context=await browser.newContext({viewport:{width:1280,height:900}});const[name,value]=f.app.cookie.split('=');await context.addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    const page=await context.newPage();await page.goto(f.app.base+'/pages/users.html?community_id='+f.a);await page.waitForFunction(()=>document.getElementById('usersDataNotice')?.dataset.state==='ready');
    const expected={available:'rgb(107, 33, 168)',sold:'rgb(17, 94, 89)',for_sale:'rgb(153, 27, 27)',for_rent:'rgb(133, 77, 14)',rented:'rgb(30, 64, 175)',owner_occupied:'rgb(22, 101, 52)',vacant:'rgb(120, 53, 15)',inactive:'rgb(71, 85, 105)'};
    for(const[code,color]of Object.entries(expected)){const badge=page.locator('#managedProperties [data-state-code="'+code+'"]').first();assert.ok((await badge.innerText()).trim());assert.equal(await badge.evaluate((element:Element)=>getComputedStyle(element).color),color);}
    if(process.env.UNIT_PALETTE_VISUAL_DIR){mkdirSync(process.env.UNIT_PALETTE_VISUAL_DIR,{recursive:true});await page.locator('#unitStateLegend').evaluate((node:HTMLDetailsElement)=>{node.open=true;});
      for(const width of[320,390,1280]){await page.setViewportSize({width,height:1000});await page.locator('#unitStateLegend').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(process.env.UNIT_PALETTE_VISUAL_DIR,'palette-'+width+'.png')});}}
    const audit=await f.database.query('SELECT to_jsonb(a) AS row FROM audit_logs a ORDER BY id');
    await page.locator('#managedUnitState').selectOption('available');await page.locator('#managedUnitsFilter').click();await page.waitForFunction(()=>document.getElementById('usersDataNotice')?.dataset.state==='ready');
    assert.equal(await page.locator('#managedProperties [data-property-id]').count(),1);assert.equal(await page.locator('#managedProperties [data-property-id]').getAttribute('data-property-id'),f.units[0].id);
    assert.deepEqual(await f.database.query('SELECT to_jsonb(a) AS row FROM audit_logs a ORDER BY id'),audit);
    for(const width of[320,390,1280]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
  }finally{await context?.close();await f.close();}
});

test('a late unit-state editor response cannot replace a newer unit or change the save recipient',{skip:!chrome},async()=>{
  const f=await fixture();let context:any;let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});try{
    context=await browser.newContext();const[name,value]=f.app.cookie.split('=');await context.addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);const page=await context.newPage();
    await page.goto(f.app.base+'/pages/users.html?community_id='+f.a);await page.waitForFunction(()=>document.getElementById('usersDataNotice')?.dataset.state==='ready');
    await page.route('**/api/properties/'+f.units[0].id,async(route:Route)=>{if(route.request().method()==='GET')await held;await route.continue();});
    await page.getByRole('button',{name:'Cambiar estado de unidad '+f.units[0].unit_number,exact:true}).click();await page.locator('#closeUnitState').click();
    await page.waitForFunction(()=>!(document.getElementById('unitStateEditor') as HTMLDialogElement).open);
    await page.getByRole('button',{name:'Cambiar estado de unidad '+f.units[1].unit_number,exact:true}).click();await page.locator('#unitStateCommercial').selectOption('sold');
    const received=page.waitForResponse((response:BrowserResponse)=>response.url().endsWith('/api/properties/'+f.units[0].id)&&response.request().method()==='GET');release();await received;
    assert.equal(await page.locator('#unitStateCommercial').inputValue(),'sold');const writes:string[]=[];page.on('request',(request:BrowserRequest)=>{if(request.method()==='PUT')writes.push(new URL(request.url()).pathname);});
    await page.locator('#saveUnitState').click();await page.waitForFunction(()=>!(document.getElementById('unitStateEditor') as HTMLDialogElement).open);
    assert.deepEqual(writes,['/api/properties/'+f.units[1].id]);assert.equal((await f.request('/api/properties/'+f.units[0].id)).body.data.commercial_status,null);
  }finally{release();await context?.close();await f.close();}
});

test('unit-bearing administrative financial history report and certificate queries all render the same canonical state color',{skip:!chrome},async()=>{
  const f=await fixture();let context:any;try{
    assert.equal((await f.request('/api/owners','POST',{rut:'80101120-9',full_name:'Shared palette owner',property_ids:[f.units[0].id]})).status,201);
    assert.equal((await f.request('/api/properties/'+f.units[0].id,'PUT',{commercial_status:'sold',occupancy_status:'vacant'})).status,200);
    const charge=await f.request('/api/charges','POST',{property_id:f.units[0].id,period:'2020-01',due_date:'2020-01-10',amount:50000});assert.equal(charge.status,201);
    assert.equal((await f.request('/api/payments','POST',{property_id:f.units[0].id,amount:1000,method:'transferencia'})).status,201);
    const tables=['profiles','properties','owners','charges','payments','audit_logs'];
    const snapshot=()=>Promise.all(tables.map(table=>f.database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));
    const before=await snapshot();context=await browser.newContext({viewport:{width:1280,height:1000}});const[name,value]=f.app.cookie.split('=');await context.addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    const page=await context.newPage();
    for(const module of['properties','owners','charges','payments','morosidad','history','reports','certificates','dashboard']){
      await page.goto(f.app.base+'/pages/'+module+'.html?community_id='+f.a);
      if(module==='reports'){await page.locator('#reportType').selectOption('units');await page.locator('#generateReportBtn').click();await page.waitForFunction(()=>document.getElementById('reportStatus')?.dataset.state==='ready');}
      if(module==='certificates'){await page.locator('#certificateRut').fill('80101120-9');await page.locator('#rutCertificateChoice').selectOption('payment_receipt');await page.locator('#findRutCertificatesBtn').click();await page.waitForFunction(()=>document.getElementById('certificateRutStatus')?.dataset.state==='ready');}
      if(module==='dashboard')await page.locator('#dashboardAlertsDisclosure').evaluate((node:HTMLDetailsElement)=>{node.open=true;});
      const reference=page.locator(`[data-unit-state-id="${f.units[0].id}"][data-unit-state-field="all"], [data-unit-state-id="${f.units[0].id}"][data-unit-state-field="commercial"], [data-unit-state-number="${f.units[0].unit_number}"][data-unit-state-field="all"]`).first();
      try {
        await reference.waitFor({state:'attached'});await reference.scrollIntoViewIfNeeded();
        await reference.waitFor({state:'visible'});
        await page.waitForFunction(({id,number}:{id:string;number:string})=>[...document.querySelectorAll<HTMLElement>('[data-unit-state-id],[data-unit-state-number]')].some(node=>{
          if(node.dataset.unitStateId!==id&&node.dataset.unitStateNumber!==number)return false;
          const badge=node.querySelector('[data-state-code="sold"]');return !!badge&&getComputedStyle(badge).color==='rgb(17, 94, 89)';
        }),{id:f.units[0].id,number:f.units[0].unit_number});
      }
      catch(error){
        const diagnostic=await page.evaluate(()=>({title:document.title,visibleHeight:innerHeight,unitReferences:[...document.querySelectorAll<HTMLElement>('[data-unit-state-id],[data-unit-state-number]')].map(node=>({id:node.dataset.unitStateId,number:node.dataset.unitStateNumber,top:node.getBoundingClientRect().top,text:node.textContent})),filters:[...document.querySelectorAll<HTMLSelectElement>('select')].map(node=>({id:node.id,value:node.value}))}));
        throw new Error('Missing sold badge in '+module+': '+JSON.stringify(diagnostic),{cause:error});
      }
      assert.equal(await reference.evaluate((node:Element)=>getComputedStyle(node.querySelector('[data-state-code="sold"]')!).color),'rgb(17, 94, 89)',module);
    }
    assert.deepEqual(await snapshot(),before);
  }finally{await context?.close();await f.close();}
});
