import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser, type Route } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chrome=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium']
  .find((value):value is string=>!!value&&existsSync(value));
let browser:Browser;
before(async()=>{if(chrome)browser=await chromium.launch({executablePath:chrome,headless:true});});
after(async()=>{await browser?.close();});

async function fixture(){
  const database=new TestDatabase();await database.setup();const app=await startTestApp(database,{admin:true});
  const configured=await app.request('/api/community','PUT',{name:'State refresh safety',type:'houses',unit_count:2});assert.equal(configured.status,200);
  const community=configured.body.data.community.id,units=configured.body.data.units;
  const context=await browser.newContext({viewport:{width:1000,height:800}});const[name,value]=app.cookie.split('=');
  await context.addCookies([{name,value,url:app.base,httpOnly:true,sameSite:'Lax'}]);const page=await context.newPage();
  await page.route('**/state-audit.html?*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><link rel="stylesheet" href="/css/styles.css"></head><body><main><input id="draft" value="Unsent draft"><div id="stateAudit"></div></main><script src="/js/shared.js"></script><script src="/js/auth.js"></script><script src="/js/api.js"></script></body></html>'}));
  const goto=async()=>{await page.goto(app.base+'/state-audit.html?community_id='+community);await page.evaluate(async()=>{await(window as any).AppAuth.ready;});};
  const render=async(id:string,number:string)=>{await page.evaluate(({id,number})=>{document.getElementById('stateAudit')!.innerHTML=(window as any).UnitStates.reference({id,unit_number:number});},{id,number});};
  const update=async(id:string,state:string)=>{const response=await app.fetch('/api/properties/'+id,{method:'PUT',headers:{'Content-Type':'application/json','X-Community-ID':community},body:JSON.stringify({commercial_status:state})});assert.equal(response.status,200);};
  return{database,app,community,units,page,goto,render,update,close:async()=>{await page.unrouteAll({behavior:'wait'});await context.close();await app.close();await database.close();}};
}

test('a forced state refresh requested during an older HTTP read is retained and paints the latest committed state',{skip:!chrome},async()=>{
  const f=await fixture();let release!:()=>void;let fetched!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;}),ready=new Promise<void>(resolve=>{fetched=resolve;});let requests=0;
  try{
    await f.update(f.units[0].id,'available');await f.goto();
    await f.page.route('**/api/unit-states?*',async(route:Route)=>{requests++;const response=await route.fetch();if(requests===1){fetched();await held;}await route.fulfill({response});});
    await f.render(f.units[0].id,f.units[0].unit_number);await ready;await f.update(f.units[0].id,'sold');
    await f.page.evaluate(async()=>{await(window as any).UnitStates.refresh(true);});
    const newer=f.page.waitForRequest('**/api/unit-states?*',{timeout:2500});release();await newer;
    await f.page.locator('#stateAudit [data-state-code="sold"]').waitFor();assert.equal(requests,2);
    assert.equal(await f.page.locator('#draft').inputValue(),'Unsent draft');
  }finally{release();await f.close();}
});

test('new unit references rendered during an HTTP flight are verified after that read completes',{skip:!chrome},async()=>{
  const f=await fixture();let release!:()=>void;let fetched!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;}),ready=new Promise<void>(resolve=>{fetched=resolve;});
  try{
    await f.update(f.units[1].id,'for_sale');await f.goto();let requests=0;
    await f.page.route('**/api/unit-states?*',async(route:Route)=>{requests++;const response=await route.fetch();if(requests===1){fetched();await held;}await route.fulfill({response});});
    await f.render(f.units[0].id,f.units[0].unit_number);await ready;
    await f.render(f.units[1].id,f.units[1].unit_number);await f.page.evaluate(async()=>{await(window as any).UnitStates.refresh();});
    const newer=f.page.waitForRequest('**/api/unit-states?*',{timeout:2500});release();await newer;
    await f.page.locator('#stateAudit [data-state-code="for_sale"]').waitFor();
    assert.equal(await f.page.locator('#stateAudit [data-unit-state-id]').getAttribute('data-unit-state-id'),f.units[1].id);
    assert.equal(await f.page.locator('#draft').inputValue(),'Unsent draft');
  }finally{release();await f.close();}
});

test('a successful but foreign-community state response is not presented as verified unit availability',{skip:!chrome},async()=>{
  const f=await fixture();try{
    await f.update(f.units[0].id,'available');await f.goto();let corrupt=true;
    await f.page.route('**/api/unit-states?*',async(route:Route)=>{const response=await route.fetch();const body=await response.json();if(corrupt)for(const unit of body.data.units){unit.community_id='00000000-0000-4000-8000-000000000001';unit.commercial_status='sold';}await route.fulfill({response,json:body});});
    await f.render(f.units[0].id,f.units[0].unit_number);
    await f.page.waitForResponse('**/api/unit-states?*');
    await f.page.locator('#stateAudit [data-state-code="unknown"]').filter({hasText:'Estado no disponible'}).waitFor({timeout:2500});
    assert.equal(await f.page.locator('#stateAudit [data-state-code="sold"]').count(),0);
    corrupt=false;await f.page.evaluate(async()=>{await(window as any).UnitStates.refresh(true);});
    await f.page.locator('#stateAudit [data-state-code="available"]').waitFor();assert.equal(await f.page.locator('#draft').inputValue(),'Unsent draft');
  }finally{await f.close();}
});

test('incomplete unknown or duplicate state records fail closed and a verified retry restores the current state',{skip:!chrome},async()=>{
  const f=await fixture();try{
    await f.update(f.units[0].id,'available');await f.goto();let variant='incomplete';
    await f.page.route('**/api/unit-states?*',async(route:Route)=>{
      const response=await route.fetch();const body=await response.json();
      if(variant==='incomplete')delete body.data.units[0].active;
      if(variant==='unknown')body.data.units[0].commercial_status='invented_state';
      if(variant==='duplicate')body.data.units.push({...body.data.units[0]});
      await route.fulfill({response,json:body});
    });
    for(const issue of['incomplete','unknown','duplicate']){
      variant=issue;await f.render(f.units[0].id,f.units[0].unit_number);
      await f.page.locator('#stateAudit [data-state-code="unknown"]').filter({hasText:'Estado no disponible'}).waitFor();
      assert.equal(await f.page.locator('#stateAudit [data-state-code="available"]').count(),0,issue);
    }
    variant='verified';await f.page.evaluate(async()=>{await(window as any).UnitStates.refresh(true);});
    await f.page.locator('#stateAudit [data-state-code="available"]').waitFor();assert.equal(await f.page.locator('#draft').inputValue(),'Unsent draft');
  }finally{await f.close();}
});
