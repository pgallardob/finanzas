import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chrome=['C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
let browser:Browser;
before(async()=>{if(chrome)browser=await chromium.launch({executablePath:chrome,headless:true});});
after(async()=>{await browser?.close();});
const password='Assignment-visibility-fixture-2026';
async function fixture(){
  const database=new TestDatabase();await database.setup();const app=await startTestApp(database,{admin:true});
  const configured=await app.request('/api/community','PUT',{name:'Comunidad de acceso A',type:'houses',unit_count:3});assert.equal(configured.status,200);
  const a=configured.body.data.community.id,units=configured.body.data.units;
  const request=async(path:string,method='GET',data?:unknown,scope=a)=>{const response=await app.fetch(path,{method,headers:{'Content-Type':'application/json','X-Community-ID':scope},body:data===undefined?undefined:JSON.stringify(data)});return{status:response.status,body:await response.json()};};
  const added=await request('/api/communities','POST',{name:'Comunidad de acceso B',type:'houses',unit_count:1});assert.equal(added.status,201);const b=added.body.data.community.id;
  assert.equal((await request('/api/communities/'+b+'/prepare','POST')).status,200);
  assert.equal((await request('/api/owners','POST',{rut:'11.111.111-1',full_name:'Propietaria <img src=x onerror=alert(1)>',property_ids:[units[1].id]})).status,201);
  assert.equal((await request('/api/tenants','POST',{rut:'12.345.678-5',full_name:'Arrendataria registrada',property_id:units[1].id})).status,201);
  assert.equal((await request('/api/properties/'+units[0].id,'PUT',{occupancy_status:'vacant',commercial_status:'for_rent'})).status,200);
  const create=async(username:string,active:boolean,property_ids?:string[])=>{
    const response=await request('/api/users','POST',{username,full_name:username,email:username+'@example.invalid',password,role:'user',active,community_ids:property_ids?[a]:[],...(property_ids?{property_ids}:{})});assert.equal(response.status,201);return response.body.data;
  };
  const target=await create('usuariouno.fixture',true),other=await create('resident.other',true,[units[1].id]),historical=await create('resident.inactive',false,[units[2].id]);
  assert.equal((await request('/api/users/'+app.adminId,'PUT',{property_ids:[units[1].id]})).status,200);
  assert.equal((await request('/api/properties/'+units[2].id,'PUT',{active:false})).status,200);
  const context=await browser.newContext({locale:'es-CL',viewport:{width:1280,height:900}}),page=await context.newPage();
  const[name,value]=app.cookie.split('=');await context.addCookies([{name,value,url:app.base,httpOnly:true,sameSite:'Lax'}]);await context.route('https://**/*',route=>route.abort());
  const ready=async()=>{await page.waitForFunction(()=>document.getElementById('usersDataNotice')?.dataset.state==='ready');};
  const goto=async(scope:string|null=a)=>{await page.goto(app.base+'/pages/users.html'+(scope?'?community_id='+scope:''));await ready();};
  return{database,app,a,b,units,target,other,historical,request,context,page,goto,ready,close:async()=>{await context.close();await app.close();await database.close();}};
}
async function state(database:TestDatabase){return Promise.all(['profiles','profile_communities','profile_properties','roles','role_permissions','properties','owners','tenants','tenant_history','audit_logs'].map(table=>database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));}

test('Users opens with a visible searchable account directory instead of the global role editor',{skip:!chrome},async()=>{
  const f=await fixture();try{
    const before=await state(f.database);await f.goto();
    assert.equal(await f.page.locator('main > section,main > details').first().getAttribute('id'),'managedAccountsPanel');
    assert.equal(await f.page.locator('#rolePrivilegesPanel').evaluate((node:HTMLDetailsElement)=>node.open),false);
    assert.ok((await f.page.locator('#managedUsersBody tr').first().boundingBox())!.y<750);
    await f.page.locator('#managedUsersSearch').fill('usuariouno.fixture');await f.page.locator('#managedUsersFilter').click();await f.ready();assert.equal(await f.page.locator('#managedUsersBody tr[data-user-id]').count(),1);
    assert.match(await f.page.locator('#managedUsersBody').innerText(),/usuariouno\.fixture/);
    await f.page.locator('#managedUsersSearch').fill('');await f.page.locator('#managedUsersStatus').selectOption('inactive');await f.page.locator('#managedUsersFilter').click();await f.ready();
    assert.equal(await f.page.locator('#managedUsersBody tr[data-user-id]').count(),1);assert.match(await f.page.locator('#managedUsersBody').innerText(),/resident\.inactive/);
    assert.deepEqual(await state(f.database),before);
  }finally{await f.close();}
});
test('unit choices explain occupancy contacts and other account links without treating global administration as exclusive possession',{skip:!chrome},async()=>{
  const f=await fixture();try{
    const before=await state(f.database);await f.goto();await f.page.locator(`tr[data-user-id="${f.target.id}"]`).getByRole('button',{name:'Editar',exact:true}).click();
    await f.page.locator(`#managedCommunities input[value="${f.a}"]`).check();
    const rented=f.page.locator(`#managedProperties label[data-property-id="${f.units[1].id}"]`);
    for(const text of ['Activa','Arrendada','Propietaria <img','Arrendataria registrada','resident.other'])assert.ok((await rented.innerText()).includes(text),text);
    assert.equal(await rented.locator('img').count(),0);assert.equal(await rented.locator('input').isDisabled(),false);
    const inactive=f.page.locator(`#managedProperties input[value="${f.units[2].id}"]`);assert.equal(await inactive.isDisabled(),true);
    assert.match(await f.page.locator(`#managedProperties label[data-property-id="${f.units[0].id}"]`).innerText(),/Desocupada/);
    for(const width of [320,390,1280]){await f.page.setViewportSize({width,height:900});assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
    assert.deepEqual(await state(f.database),before);
  }finally{await f.close();}
});
test('assigning an occupied unit changes only the reviewed account grants and keeps other linked accounts intact',{skip:!chrome},async()=>{
  const f=await fixture();try{
    await f.goto();await f.page.locator(`tr[data-user-id="${f.target.id}"]`).getByRole('button',{name:'Editar',exact:true}).click();
    await f.page.locator(`#managedCommunities input[value="${f.a}"]`).check();await f.page.locator(`#managedProperties input[value="${f.units[1].id}"]`).check();
    const before=await f.database.query('SELECT * FROM profile_properties WHERE profile_id=$1',[f.other.id]);let payload:any;
    await f.page.route('**/api/users/'+f.target.id,async route=>{if(route.request().method()==='PUT')payload=route.request().postDataJSON();await route.continue();});
    await f.page.locator('#saveManagedUserBtn').click();await f.page.waitForFunction(()=>document.getElementById('userActionNotice')?.dataset.state==='success');
    assert.deepEqual(Object.keys(payload).sort(),['community_ids','property_ids']);assert.deepEqual(payload.property_ids,[f.units[1].id]);
    assert.deepEqual(await f.database.query('SELECT * FROM profile_properties WHERE profile_id=$1',[f.other.id]),before);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM profile_properties WHERE profile_id=$1 AND property_id=$2',[f.target.id,f.units[1].id]))[0].count,1);
  }finally{await f.close();}
});
test('switching working community retains the account being edited but discards only an explicitly confirmed unsaved draft',{skip:!chrome},async()=>{
  const f=await fixture();try{
    const before=await state(f.database);await f.goto();await f.page.locator(`tr[data-user-id="${f.target.id}"]`).getByRole('button',{name:'Editar',exact:true}).click();
    await f.page.locator(`#managedCommunities input[value="${f.a}"]`).check();f.page.once('dialog',dialog=>dialog.accept());
    await f.page.locator('#workingCommunity').selectOption(f.b);await f.page.waitForURL(url=>url.searchParams.get('community_id')===f.b);await f.ready();
    await f.page.waitForFunction(id=>(document.getElementById('managedUserId') as HTMLInputElement)?.value===id,f.target.id);
    assert.equal(await f.page.locator('#managedUserId').inputValue(),f.target.id);assert.equal(new URL(f.page.url()).searchParams.get('edit'),f.target.id);
    assert.equal(await f.page.locator(`#managedProperties input[value="${f.units[0].id}"]`).count(),0);assert.doesNotMatch(await f.page.locator('#managedProperties').innerText(),/Arrendataria registrada/);
    assert.deepEqual(await state(f.database),before);
  }finally{await f.close();}
});
test('global privilege editing remains an explicit discoverable action and does not change grants by opening it',{skip:!chrome},async()=>{
  const f=await fixture();try{
    const before=await state(f.database);await f.goto(null);
    assert.match(await f.page.locator('#managedUsersBody').innerText(),/usuariouno\.fixture/);
    await f.page.locator('header a[href="#rolePrivilegesPanel"]').click();assert.equal(await f.page.locator('#rolePrivilegesPanel').evaluate((node:HTMLDetailsElement)=>node.open),true);
    await f.page.locator('#privilegeRole').selectOption('treasurer');assert.deepEqual(await state(f.database),before);
  }finally{await f.close();}
});

test('a synthetic inactive-unit selection is rejected before any account permission update',{skip:!chrome},async()=>{
  const f=await fixture();let writes=0;try{
    const before=await state(f.database);await f.goto();await f.page.locator(`tr[data-user-id="${f.target.id}"]`).getByRole('button',{name:'Editar',exact:true}).click();
    await f.page.locator(`#managedCommunities input[value="${f.a}"]`).check();
    await f.page.locator(`#managedProperties input[value="${f.units[2].id}"]`).evaluate((input:HTMLInputElement)=>{input.checked=true;});
    f.page.on('request',request=>{if(request.method()==='PUT'&&request.url().includes('/api/users/'))writes++;});
    await f.page.locator('#userForm').evaluate((form:HTMLFormElement)=>form.requestSubmit());
    await f.page.waitForFunction(()=>document.getElementById('userFormError')?.textContent?.includes('inactiva'));
    assert.equal(writes,0);assert.deepEqual(await state(f.database),before);
  }finally{await f.close();}
});

test('a selected unit made inactive by another edit remains removable after refresh but cannot be newly granted',{skip:!chrome},async()=>{
  const f=await fixture();let writes=0;let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});try{
    await f.goto();await f.page.locator(`tr[data-user-id="${f.target.id}"]`).getByRole('button',{name:'Editar',exact:true}).click();
    await f.page.locator(`#managedCommunities input[value="${f.a}"]`).check();const input=f.page.locator(`#managedProperties input[value="${f.units[0].id}"]`);await input.check();
    await f.database.query('UPDATE properties SET active=false WHERE id=$1',[f.units[0].id]);const before=await state(f.database);
    await f.page.route('**/api/users/assignment-options?*',async route=>{await held;await route.continue();});
    await f.page.locator('#refreshManagedUsers').click();await f.page.waitForFunction(()=>document.getElementById('usersDataNotice')?.dataset.state==='loading');
    assert.equal(await input.isDisabled(),true,'The entire assignment editor must stay locked until its new snapshot is verified');
    assert.equal(await input.isChecked(),true);release();await f.ready();assert.equal(await input.isChecked(),true);
    const controls=await input.evaluate((node:HTMLInputElement)=>({checked:node.checked,disabled:node.disabled,unavailable:node.dataset.unavailable,fieldset:(node.closest('fieldset') as HTMLFieldSetElement)?.disabled,data:document.getElementById('usersDataNotice')?.dataset.state,communities:[...document.querySelectorAll<HTMLInputElement>('#managedCommunities input:checked')].map(input=>input.value)}));
    assert.equal(await input.isEnabled(),true,JSON.stringify(controls));
    f.page.on('request',request=>{if(request.method()==='PUT'&&request.url().includes('/api/users/'))writes++;});
    await f.page.locator('#saveManagedUserBtn').click();await f.page.waitForFunction(()=>document.getElementById('userFormError')?.textContent?.includes('inactiva'));
    assert.equal(writes,0);await input.uncheck();assert.equal(await input.isDisabled(),true);assert.deepEqual(await state(f.database),before);
  }finally{release();await f.close();}
});
