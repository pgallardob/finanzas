import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
const database = new TestDatabase(); let app: Awaited<ReturnType<typeof startTestApp>>; let browser: Browser;
let a: string; let b: string; let pairId: string; let pairCookie: string; let unassignedCookie: string;
const initial = 'Scoped-UI-initial-password-2026'; const changed = 'Scoped-UI-changed-password-2026';
async function login(email: string) {
  const response = await fetch(app.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:initial})});assert.equal(response.status,200);
  const session=await response.json();const password=await fetch(app.base+'/api/auth/change-password',{method:'POST',headers:{Cookie:response.headers.get('set-cookie')!.split(';')[0],'X-CSRF-Token':session.data.csrfToken,'Content-Type':'application/json'},body:JSON.stringify({currentPassword:initial,newPassword:changed})});assert.equal(password.status,200);
  return password.headers.get('set-cookie')!.split(';')[0];
}
async function contextFor(cookie: string): Promise<BrowserContext> {
  const context=await browser.newContext({locale:'es-CL',timezoneId:'America/Santiago'});const[name,value]=cookie.split('=');await context.addCookies([{name,value,url:app.base,httpOnly:true,sameSite:'Lax'}]);
  await context.route('https://**/*',route=>route.abort());return context;
}
before(async()=>{
  if(!chromePath)return;await database.setup();app=await startTestApp(database,{admin:true});
  const current=await app.request('/api/community','PUT',{name:'Independent A',type:'houses',unit_count:2});assert.equal(current.status,200);a=current.body.data.community.id;
  const other=await app.request('/api/communities','POST',{name:'Independent B',type:'houses',unit_count:2});assert.equal(other.status,201);b=other.body.data.community.id;
  assert.equal((await app.request(`/api/communities/${b}/prepare`,'POST')).status,200);
  for(const[id,name,amount]of[[a,'Only A',11111],[b,'Only B',22222]]as const){
    const headers={'X-Community-ID':id,'Content-Type':'application/json'};
    assert.equal((await app.fetch('/api/owners',{method:'POST',headers,body:JSON.stringify({rut:'same-rut',full_name:name})})).status,201);
    const stock=await(await app.fetch('/api/properties',{headers})).json();
    assert.equal((await app.fetch('/api/charges',{method:'POST',headers,body:JSON.stringify({property_id:stock.data[0].id,period:'2026-01',amount,due_date:'2026-01-31'})})).status,201);
  }
  const pair=await app.request('/api/users','POST',{full_name:'Administrator with A and B',email:'scoped-pair@example.invalid',password:initial,role:'community_admin',community_ids:[a,b]});assert.equal(pair.status,201);pairId=pair.body.data.id;pairCookie=await login('scoped-pair@example.invalid');
  assert.equal((await app.request('/api/users','POST',{full_name:'No assigned communities',email:'scoped-unassigned@example.invalid',password:initial,role:'user',community_ids:[]})).status,201);unassignedCookie=await login('scoped-unassigned@example.invalid');
  browser=await chromium.launch({executablePath:chromePath,headless:true});
});
after(async()=>{await browser?.close();await app?.close();await database.close();});

test('the same assigned administrator uses two independent tabs, cannot carry a form across contexts, and loses only a revoked community', {skip:!chromePath}, async()=>{
  const context=await contextFor(pairCookie);const pageA=await context.newPage();const pageB=await context.newPage();const errors:string[]=[];
  for(const page of[pageA,pageB])page.on('pageerror',error=>errors.push(error.message));
  try{
    const unscopedReads:string[]=[];pageA.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/dashboard'))unscopedReads.push(request.url());});
    await pageA.goto(app.base+'/index.html');await pageA.locator('#communityPicker').waitFor({state:'visible'});assert.deepEqual(unscopedReads,[],'No financial request is allowed before choosing a community');
    await pageA.locator('#communityPicker').selectOption(a);await pageA.waitForURL('**community_id='+a);await pageA.waitForFunction(()=>document.getElementById('totalDebt')?.textContent?.replace(/\D/g,'')==='11111');
    await pageB.goto(app.base+'/index.html');await pageB.locator('#communityPicker').waitFor({state:'visible'});await pageB.locator('#communityPicker').selectOption(b);
    await pageB.waitForURL('**community_id='+b);await pageB.waitForFunction(()=>document.getElementById('totalDebt')?.textContent?.replace(/\D/g,'')==='22222');
    assert.equal(await pageA.locator('#workingCommunity').inputValue(),a);assert.equal(await pageB.locator('#workingCommunity').inputValue(),b);
    assert.equal(await pageA.evaluate(()=>sessionStorage.getItem('condominio:community-id')),a);assert.equal(await pageB.evaluate(()=>sessionStorage.getItem('condominio:community-id')),b);
    const[ownersA,ownersB]=await Promise.all([pageA.evaluate(async()=>await(await(window as any).authenticatedFetch('/api/owners')).json()),pageB.evaluate(async()=>await(await(window as any).authenticatedFetch('/api/owners')).json())]);
    assert.equal(ownersA.data[0].full_name,'Only A');assert.equal(ownersB.data[0].full_name,'Only B');assert.equal(ownersA.community_id,a);assert.equal(ownersB.community_id,b);
    assert.match(await pageA.locator('#appFooter').textContent()||'',/Independent A/);assert.match(await pageB.locator('#appFooter').textContent()||'',/Independent B/);
    await pageA.goto(app.base+'/pages/owners.html');await pageA.waitForFunction(()=>document.getElementById('directoryStatus')?.dataset.state==='ready');
    await pageA.getByRole('button',{name:'Nuevo Propietario',exact:true}).click();await pageA.locator('#ownerName').fill('Unsaved private A');await pageA.locator('#ownerRut').fill('unsaved-A');
    pageA.once('dialog',dialog=>dialog.accept());await pageA.evaluate(id=>(window as any).AppAuth.chooseCommunity(id),b);
    await pageA.waitForURL('**community_id='+b);await pageA.waitForFunction(()=>document.getElementById('directoryStatus')?.dataset.state==='ready');
    await pageA.getByRole('button',{name:'Nuevo Propietario',exact:true}).click();assert.equal(await pageA.locator('#ownerName').inputValue(),'');assert.equal(await pageA.locator('#ownerRut').inputValue(),'');await pageA.keyboard.press('Escape');
    assert.equal((await database.query('SELECT id FROM communities WHERE is_current'))[0].id,a,'Working-tab selection never changes global legacy metadata');
    assert.equal((await app.request(`/api/users/${pairId}`,'PUT',{community_ids:[a]})).status,200);
    const denied=pageB.waitForResponse(response=>response.url().endsWith('/api/owners')&&response.status()===403);
    await pageB.evaluate(async()=>{try{await(window as any).authenticatedFetch('/api/owners');}catch{}}).catch(()=>{});await denied;
    await pageB.locator('#communityPicker').waitFor({state:'visible'});assert.equal(await pageB.locator(`#communityPicker option[value="${b}"]`).count(),0);
    assert.equal(await pageB.locator('#communityPicker option').count(),2);assert.doesNotMatch(await pageB.locator('body').textContent()||'',/Only B/);
    const stillA=await context.request.get(app.base+'/api/owners',{headers:{'X-Community-ID':a}});assert.equal(stillA.status(),200);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('SuperAdmin creates and edits one-or-many administrator grants in Users while unassigned accounts cannot load community data', {skip:!chromePath}, async()=>{
  const root=await contextFor(app.cookie);const page=await root.newPage();
  try{
    await page.goto(app.base+'/pages/users.html?community_id='+a);await page.waitForFunction(()=>document.querySelector('#managedRole option[value="community_admin"]'));
    assert.equal(await page.evaluate(()=>(window as any).AppAuth.isolationReady),true);assert.equal(await page.locator('#workingCommunity').inputValue(),a);
    assert.equal(await page.locator('#managedRole').inputValue(),'');await page.locator('#managedRole').selectOption('community_admin');
    await page.locator('#managedName').fill('New scoped UI administrator');await page.locator('#managedEmail').fill('scoped-created-ui@example.invalid');await page.locator('#managedPassword').fill(initial);
    await page.locator(`#managedCommunities input[value="${a}"]`).check();await page.locator(`#managedCommunities input[value="${b}"]`).check();
    await page.locator('#userForm button[type="submit"]').click();await page.waitForFunction(()=>document.getElementById('managedUsersBody')?.textContent?.includes('scoped-created-ui@example.invalid'));
    let user=(await app.request('/api/users')).body.data.find((row:any)=>row.email==='scoped-created-ui@example.invalid');assert.equal(user.role,'community_admin');assert.deepEqual(user.communities.map((row:any)=>row.id).sort(),[a,b].sort());
    const row=page.locator('#managedUsersBody tr').filter({hasText:'scoped-created-ui@example.invalid'});await row.getByRole('button',{name:'Editar',exact:true}).click();
    await page.locator(`#managedCommunities input[value="${a}"]`).uncheck();assert.equal(await page.locator('#managedProperties input[type="checkbox"]').first().isDisabled(),true);
    assert.equal(await page.locator('#managedProperties .managed-unit-state-action').first().isEnabled(),true,'Root state management stays independent from granting the edited account access');
    await page.locator('#userForm button[type="submit"]').click();await page.waitForFunction(()=>document.getElementById('managedUserId')?.getAttribute('value')===''||!(document.getElementById('managedUserId')as HTMLInputElement)?.value);
    user=(await app.request('/api/users')).body.data.find((row:any)=>row.email==='scoped-created-ui@example.invalid');assert.deepEqual(user.communities.map((row:any)=>row.id),[b]);
  }finally{await root.close();}
  const empty=await contextFor(unassignedCookie);const unassigned=await empty.newPage();
  try{
    const reads:string[]=[];unassigned.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/portal'))reads.push(request.url());});
    await unassigned.goto(app.base+'/pages/portal.html');await unassigned.getByRole('heading',{name:'Sin comunidades asignadas',exact:true}).waitFor({state:'visible'});
    assert.deepEqual(reads,[]);assert.equal(await unassigned.locator('#communityPicker option').count(),1);
    const response=await empty.request.get(app.base+'/api/portal/properties',{headers:{'X-Community-ID':a}});assert.equal(response.status(),403);
  }finally{await empty.close();}
});

test('preparing another community in the SuperAdmin screen creates only its own stock and never changes the working tab or grants', {skip:!chromePath}, async()=>{
  const context=await contextFor(app.cookie);const page=await context.newPage();
  try{
    await page.goto(app.base+'/pages/community.html?community_id='+a);await page.waitForFunction(()=>!document.getElementById('newCommunityBtn')?.hasAttribute('disabled'));
    await page.getByRole('button',{name:'Nueva comunidad',exact:true}).click();await page.locator('#communityName').fill('Independent D prepared by UI');
    await page.locator('#communityType').selectOption('houses');await page.locator('#communityUnitCount').fill('3');await page.getByRole('button',{name:'Crear comunidad',exact:true}).click();
    await page.waitForFunction(()=>!document.getElementById('saveCommunityBtn')?.hasAttribute('disabled')&&document.getElementById('communityStatus')?.textContent?.includes('Comunidad registrada'));
    const row=page.locator('#communityRegistryList article').filter({hasText:'Independent D prepared by UI'});
    page.once('dialog',dialog=>dialog.accept());await row.getByRole('button',{name:'Preparar operación independiente',exact:true}).click();
    await page.waitForFunction(()=>document.getElementById('communityStatus')?.textContent?.includes('Operación independiente preparada'));
    assert.equal(await page.locator('#workingCommunity').inputValue(),a);
    const registry=(await app.request('/api/communities')).body.data.communities;const prepared=registry.find((value:any)=>value.name==='Independent D prepared by UI');
    assert.equal(prepared.isolation_ready,true);assert.equal(prepared.physical_units,3);assert.equal((await database.query('SELECT count(*)::int AS count FROM public.properties'))[0].count,2);
    const target=await app.fetch('/api/charges',{headers:{'X-Community-ID':prepared.id}});assert.equal((await target.json()).data.length,0);
    const people=await app.fetch('/api/owners',{headers:{'X-Community-ID':prepared.id}});assert.equal((await people.json()).data.length,0,'Preparing D must not copy the existing people from A');
    assert.equal((await database.query('SELECT count(*)::int AS count FROM profile_communities WHERE community_id=$1',[prepared.id]))[0].count,0);
    assert.equal((await database.query('SELECT id FROM communities WHERE is_current'))[0].id,a);
  }finally{await context.close();}
});
