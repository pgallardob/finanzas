import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';
import { startSmtpInbox } from './smtp-helper.js';
import type { AuthMailer } from '../scr/auth/mailer.js';

const chromePath=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium'].find((value):value is string=>!!value&&existsSync(value));
let browser:Browser;
before(async()=>{if(chromePath)browser=await chromium.launch({executablePath:chromePath,headless:true});});
after(async()=>{await browser?.close();});

async function fixture(mode: 'normal'|'verify-failure'|'accepted-then-lost' = 'normal') {
  const database = new TestDatabase(); await database.setup(); const inbox = await startSmtpInbox();
  const mailer: AuthMailer = { ...inbox.mailer,
    verify: async () => { if (mode==='verify-failure') throw new Error('Isolated verify failure'); await inbox.mailer.verify(); },
    send: async message => { await inbox.mailer.send(message); if (mode==='accepted-then-lost') throw new Error('Isolated lost SMTP acknowledgement'); } };
  const app = await startTestApp(database,{admin:true,mailer});
  const setup = await app.request('/api/community','PUT',{name:'Comunidad de cobranza',type:'houses',unit_count:1}); assert.equal(setup.status,200);
  const community = setup.body.data.community.id; const unit = setup.body.data.units[0].id;
  await database.query("INSERT INTO owners(rut,full_name,email,phone) VALUES('80101180-2','Contacto <img src=x onerror=alert(1)>','debtor@example.com','Contacto de revisión')");
  await database.query("UPDATE properties SET owner_rut='80101180-2' WHERE id=$1",[unit]);
  const request = async (path: string,method='GET',body?:unknown,key?:string) => {
    const response = await app.fetch(path,{method,signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json','X-Community-ID':community,...(key?{'Idempotency-Key':key}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,body:await response.json(),headers:response.headers};
  };
  const charge = await request('/api/charges','POST',{property_id:unit,period:'2020-01',due_date:'2020-01-10',amount:62500,interest:900,late_fee:1000}); assert.equal(charge.status,201);
  const pay = await request('/api/payments','POST',{property_id:unit,amount:25760,method:'efectivo',details:[{charge_id:charge.body.data.id,amount:25760}]}); assert.equal(pay.status,201);
  assert.equal((await request('/api/payments/'+pay.body.data.id+'/approve','POST')).status,200);
  const route = '/api/arrears/property/'+unit;
  return {database,inbox,mailer,app,community,unit,charge:charge.body.data,request,route,
    preview:()=>request(route+'/notice'),send:(version:string,key=randomUUID(),extra={})=>request(route+'/notifications','POST',{expected_version:version,...extra},key),
    close:async()=>{await app.close();await inbox.close();await database.close();}};
}
async function financialRows(database:TestDatabase) {
  return Promise.all(['properties','charges','payments','payment_details','profiles','profile_communities','role_permissions'].map(table=>database.query(`SELECT to_jsonb(t) AS row FROM public.${table} t ORDER BY to_jsonb(t)::text`)));
}
async function pdfText(bytes:Buffer) {
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:false});
  try{const pdf=await task.promise;const pages=[];for(let n=1;n<=pdf.numPages;n++)pages.push((await(await pdf.getPage(n)).getTextContent()).items.map((item:any)=>item.str||'').join(' '));return pages.join(' ');}finally{await task.destroy();}
}

test('notice preview and PDF include complete approved-only overdue debt without sending or changing the ledger',async()=>{
  const f=await fixture();try{
    const before=await financialRows(f.database);const preview=await f.preview();assert.equal(preview.status,200);const data=preview.body.data;
    assert.equal(data.total_debt,38640);assert.equal(data.charges[0].paid_amount,25760);assert.equal(data.can_send,true);
    assert.ok(data.html.includes('&lt;img'));assert.doesNotMatch(data.html,/<img\b/);assert.ok(data.text.includes('80101180-2'));
    assert.equal((await f.preview()).body.data.version,data.version,'Emission time must not invalidate an unchanged preview');
    const response=await f.app.fetch(f.route+'/notice.pdf',{headers:{'X-Community-ID':f.community}});assert.equal(response.status,200);
    const text=await pdfText(Buffer.from(await response.arrayBuffer()));
    for(const value of ['Aviso de deuda vencida','80101180-2','62.500','900','1.000','64.400','25.760','38.640','2020-01','Página 1 de'])assert.ok(text.includes(value),value);
    assert.equal(f.inbox.messages.length,0);assert.equal(f.inbox.connections,0);assert.deepEqual(await financialRows(f.database),before);
  }finally{await f.close();}
});
test('same-key concurrent sends and later replay deliver one HTML/PDF message and leave all financial rows intact',async()=>{
  const f=await fixture();try{
    const data=(await f.preview()).body.data;const before=await financialRows(f.database);const key=randomUUID();
    const results=await Promise.all([f.send(data.version,key),f.send(data.version,key),f.send(data.version,key)]);
    assert.ok(results.every(result=>result.status===200));assert.ok(results.some(result=>result.body.data.status==='sent'));
    assert.equal(f.inbox.messages.length,1);const mail=f.inbox.messages[0];assert.ok(String(mail.html).includes('38.640'));assert.match(mail.text||'',/80101180-2/);
    assert.equal(mail.attachments.length,1);assert.equal(mail.attachments[0].contentType,'application/pdf');
    assert.ok((await pdfText(mail.attachments[0].content)).includes('38.640'));
    assert.equal((await f.send(data.version,key)).body.data.status,'sent');assert.equal(f.inbox.messages.length,1);
    assert.equal((await f.request(f.route+'/notification-status','GET',undefined,key)).body.data.status,'sent');
    assert.deepEqual(await financialRows(f.database),before);
    const marker=await f.database.query("SELECT new_data FROM audit_logs WHERE table_name='arrears_notifications'");assert.equal(marker.length,1);
    assert.ok(!JSON.stringify(marker).includes('debtor@example.com'));assert.ok(!JSON.stringify(marker).includes('<html'));
    assert.equal((await f.send(data.version)).status,429,'A different key must not bypass the recent-send guard');
  }finally{await f.close();}
});
test('stale balance contact changes arbitrary recipients and fictitious review email are rejected before SMTP',async()=>{
  const f=await fixture();try{
    const data=(await f.preview()).body.data;
    assert.equal((await f.send(data.version,randomUUID(),{to:'other@example.com'})).status,400);
    await f.database.query("UPDATE owners SET email='changed@example.com' WHERE rut='80101180-2'");
    assert.equal((await f.send(data.version)).body.code,'NOTICE_CHANGED');
    await f.database.query("UPDATE owners SET email='review@example.invalid' WHERE rut='80101180-2'");
    const review=(await f.preview()).body.data;assert.equal(review.can_send,false);assert.match(review.delivery_reason,/ficticio/);
    assert.equal((await f.send(review.version)).body.code,'NOTICE_NOT_SENDABLE');
    assert.equal(f.inbox.messages.length,0);assert.equal(f.inbox.connections,0);
    assert.equal((await f.database.query("SELECT count(*)::int AS count FROM audit_logs WHERE table_name='arrears_notifications'"))[0].count,0);
  }finally{await f.close();}
});
test('a payment approved after preview invalidates the old notice instead of billing an obsolete balance',async()=>{
  const f=await fixture();try{
    const old=(await f.preview()).body.data;
    const paid=await f.request('/api/payments','POST',{property_id:f.unit,amount:1000,details:[{charge_id:f.charge.id,amount:1000}]});assert.equal(paid.status,201);
    assert.equal((await f.request('/api/payments/'+paid.body.data.id+'/approve','POST')).status,200);
    assert.equal((await f.send(old.version)).body.code,'NOTICE_CHANGED');assert.equal(f.inbox.messages.length,0);
    assert.equal((await f.preview()).body.data.total_debt,37640);
  }finally{await f.close();}
});
test('SMTP verification failure is explicit and cannot alter payment status amounts allocations or balances',async()=>{
  const f=await fixture('verify-failure');try{
    const data=(await f.preview()).body.data;const before=await financialRows(f.database);const key=randomUUID();
    const response=await f.send(data.version,key);assert.equal(response.status,200);assert.equal(response.body.data.status,'failed');assert.equal(response.body.data.accepted,false);
    assert.equal((await f.send(data.version,key)).body.data.status,'failed');assert.equal(f.inbox.messages.length,0);
    assert.deepEqual(await financialRows(f.database),before);
  }finally{await f.close();}
});
test('an accepted SMTP message with lost acknowledgement stays uncertain and is never automatically sent twice',async()=>{
  const f=await fixture('accepted-then-lost');try{
    const data=(await f.preview()).body.data;const key=randomUUID();
    const response=await f.send(data.version,key);assert.equal(response.status,200);assert.equal(response.body.data.status,'uncertain');assert.equal(response.body.data.accepted,null);
    assert.equal(f.inbox.messages.length,1);assert.equal((await f.send(data.version,key)).body.data.status,'uncertain');assert.equal(f.inbox.messages.length,1);
    assert.equal((await f.request(f.route+'/notification-status','GET',undefined,key)).body.data.status,'uncertain');
  }finally{await f.close();}
});

test('a slow mail verification never blocks payment registration and cancels a now-obsolete notice before dispatch',async()=>{
  const f=await fixture();let release!:()=>void;let started!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});const waiting=new Promise<void>(resolve=>{started=resolve;});
  const slow=await startTestApp(f.database,{mailer:{...f.inbox.mailer,verify:async()=>{started();await held;await f.inbox.mailer.verify();}}});
  let delivery:Promise<any>|undefined;
  try{
    const data=(await f.preview()).body.data;
    delivery=fetch(slow.base+f.route+'/notifications',{method:'POST',headers:{Cookie:f.app.cookie,'X-CSRF-Token':f.app.csrfToken,
      'X-Community-ID':f.community,'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify({expected_version:data.version})}).then(response=>response.json());
    await waiting;
    const paid=await f.request('/api/payments','POST',{property_id:f.unit,amount:1000,details:[{charge_id:f.charge.id,amount:1000}]});assert.equal(paid.status,201);
    assert.equal((await f.request('/api/payments/'+paid.body.data.id+'/approve','POST')).status,200);
    release();const result=await delivery;assert.equal(result.data.status,'failed');assert.match(result.data.message,/Cambió el saldo/);
    assert.equal(f.inbox.messages.length,0);assert.equal((await f.preview()).body.data.total_debt,37640);
  }finally{release();await delivery?.catch(()=>{});await slow.close();await f.close();}
});

test('treasury can notify its assigned community while residents secretaries and foreign scopes cannot',async()=>{
  const f=await fixture();
  try{
    const actor=async(role:string)=>{
      const password='Notice-actor-initial-2026';const changed='Notice-actor-personal-2026';
      const created=await f.request('/api/users','POST',{username:'notice.'+role,email:role+'@example.invalid',full_name:'Notice '+role,password,role,community_ids:[f.community],...(role==='user'?{property_ids:[f.unit]}:{})});assert.equal(created.status,201);
      const login=await fetch(f.app.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'notice.'+role,password})});assert.equal(login.status,200);const session=await login.json();
      const reset=await fetch(f.app.base+'/api/auth/change-password',{method:'POST',headers:{Cookie:login.headers.get('set-cookie')!.split(';')[0],'X-CSRF-Token':session.data.csrfToken,'Content-Type':'application/json'},body:JSON.stringify({currentPassword:password,newPassword:changed})});assert.equal(reset.status,200);const next=await reset.json();
      return (route:string,method='GET',body?:unknown,community=f.community)=>fetch(f.app.base+route,{method,headers:{Cookie:reset.headers.get('set-cookie')!.split(';')[0],
        'X-CSRF-Token':next.data.csrfToken,'Content-Type':'application/json','X-Community-ID':community,'Idempotency-Key':randomUUID()},body:body===undefined?undefined:JSON.stringify(body)});
    };
    const treasury=await actor('treasurer');const secretary=await actor('secretary');const resident=await actor('user');const preview=(await f.preview()).body.data;
    for(const request of [secretary,resident]){
      assert.equal((await request(f.route+'/notice')).status,403);
      assert.equal((await request(f.route+'/notifications','POST',{expected_version:preview.version})).status,403);
      assert.equal((await request('/api/payments/'+(await f.database.query('SELECT id FROM payments LIMIT 1'))[0].id+'/receipt.pdf')).status,403);
    }
    const sent=await treasury(f.route+'/notifications','POST',{expected_version:preview.version});assert.equal(sent.status,200);assert.equal((await sent.json()).data.status,'sent');
    const other=await f.request('/api/communities','POST',{name:'Other notice community',type:'houses',unit_count:1});assert.equal(other.status,201);const id=other.body.data.community.id;
    assert.equal((await f.request('/api/communities/'+id+'/prepare','POST')).status,200);
    assert.equal((await treasury(f.route+'/notice','GET',undefined,id)).status,403);
    const separate=await f.app.fetch(f.route+'/notice',{headers:{'X-Community-ID':id}});assert.equal(separate.status,404);
    assert.equal(f.inbox.messages.length,1);
  }finally{await f.close();}
});

test('the notice modal requires explicit consent sends one local HTML/PDF email and preserves the debt detail underneath', {skip:!chromePath},async()=>{
  const f=await fixture();const page=await browser.newPage();
  try{
    const[name,value]=f.app.cookie.split('=');await page.context().addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    await page.goto(f.app.base+'/pages/morosidad.html?community_id='+f.community);await page.waitForLoadState('networkidle');
    await page.locator(`tr[data-property-id="${f.unit}"]`).getByTitle('Ver detalle').click();
    await page.getByRole('button',{name:'Preparar notificación',exact:true}).click();
    await page.waitForFunction(()=>!!document.getElementById('arrearsNoticePreview')?.textContent?.includes('38.640'));
    assert.equal(await page.locator('#arrearsNoticePreview img').count(),0);assert.equal(await page.locator('#sendArrearsNoticeBtn').isDisabled(),true);
    for(const width of [320,390,1280]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
    await page.locator('#previewArrearsNoticeBtn').click();await page.waitForFunction(()=>!(document.getElementById('downloadDocumentPreview') as HTMLButtonElement)?.disabled);
    await page.keyboard.press('Escape');assert.equal(await page.locator('#arrearsNoticeDialog').isVisible(),true);
    await page.locator('#arrearsNoticeConfirmed').check();await page.locator('#sendArrearsNoticeBtn').click();
    await page.waitForFunction(()=>document.getElementById('arrearsNoticeStatus')?.dataset.state==='success');
    assert.equal(f.inbox.messages.length,1);assert.equal(await page.locator('#sendArrearsNoticeBtn').isDisabled(),true);
    await page.locator('#closeArrearsNoticeBtn').click();assert.equal(await page.locator('#detailModal').isVisible(),true);
    assert.equal((await f.preview()).body.data.total_debt,38640);
  }finally{await page.close();await f.close();}
});

test('a fictitious review contact still has a professional preview and PDF but no enabled mail dispatch', {skip:!chromePath},async()=>{
  const f=await fixture();const page=await browser.newPage();
  try{
    await f.database.query("UPDATE owners SET email='review@example.invalid' WHERE rut='80101180-2'");
    const[name,value]=f.app.cookie.split('=');await page.context().addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    await page.goto(f.app.base+'/pages/morosidad.html?community_id='+f.community);await page.waitForLoadState('networkidle');
    await page.locator(`tr[data-property-id="${f.unit}"]`).getByTitle('Ver detalle').click();await page.getByRole('button',{name:'Preparar notificación',exact:true}).click();
    await page.waitForFunction(()=>document.getElementById('arrearsNoticeStatus')?.textContent?.includes('ficticio'));
    assert.equal(await page.locator('#sendArrearsNoticeBtn').isDisabled(),true);assert.equal(await page.locator('#previewArrearsNoticeBtn').isEnabled(),true);
    assert.equal(f.inbox.messages.length,0);assert.equal(f.inbox.connections,0);
  }finally{await page.close();await f.close();}
});

test('a lost HTTP response recovers the sent attempt without resending and distinguishes it from a newer debt preview',{skip:!chromePath},async()=>{
  const f=await fixture();const page=await browser.newPage();
  try{
    const[name,value]=f.app.cookie.split('=');await page.context().addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    await page.goto(f.app.base+'/pages/morosidad.html?community_id='+f.community);await page.waitForLoadState('networkidle');
    await page.locator(`tr[data-property-id="${f.unit}"]`).getByTitle('Ver detalle').click();await page.getByRole('button',{name:'Preparar notificación',exact:true}).click();
    await page.waitForFunction(()=>!!document.getElementById('arrearsNoticePreview')?.textContent?.includes('38.640'));
    await page.route('**'+f.route+'/notifications',async route=>{const response=await route.fetch();assert.equal(response.status(),200);await route.abort();});
    await page.locator('#arrearsNoticeConfirmed').check();await page.locator('#sendArrearsNoticeBtn').click();
    await page.waitForFunction(()=>document.getElementById('arrearsNoticeStatus')?.dataset.state==='error');assert.equal(f.inbox.messages.length,1);
    await page.locator('#closeArrearsNoticeBtn').click();await page.unroute('**'+f.route+'/notifications');
    const payment=await f.request('/api/payments','POST',{property_id:f.unit,amount:1000,details:[{charge_id:f.charge.id,amount:1000}]});assert.equal(payment.status,201);
    assert.equal((await f.request('/api/payments/'+payment.body.data.id+'/approve','POST')).status,200);
    await page.getByRole('button',{name:'Preparar notificación',exact:true}).click();
    await page.waitForFunction(()=>document.getElementById('arrearsNoticeStatus')?.textContent?.includes('versión anterior'));
    assert.match(await page.locator('#arrearsNoticePreview').innerText(),/37\.640/);assert.equal(await page.locator('#sendArrearsNoticeBtn').isDisabled(),true);
    assert.equal(f.inbox.messages.length,1);
  }finally{await page.close();await f.close();}
});

test('closing a delayed notice preview discards a late response and leaves no hidden personal document',{skip:!chromePath},async()=>{
  const f=await fixture();const page=await browser.newPage();let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
  try{
    const[name,value]=f.app.cookie.split('=');await page.context().addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    await page.goto(f.app.base+'/pages/morosidad.html?community_id='+f.community);await page.waitForLoadState('networkidle');
    await page.locator(`tr[data-property-id="${f.unit}"]`).getByTitle('Ver detalle').click();
    await page.route('**'+f.route+'/notice',async route=>{await held;await route.continue().catch(()=>{});});
    await page.getByRole('button',{name:'Preparar notificación',exact:true}).click();await page.locator('#arrearsNoticeDialog').waitFor({state:'visible'});
    await page.locator('#closeArrearsNoticeBtn').click();release();await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('#arrearsNoticeDialog').isVisible(),false);assert.equal(await page.locator('#arrearsNoticePreview').innerText(),'');
    assert.equal(f.inbox.messages.length,0);assert.equal(f.inbox.connections,0);
  }finally{release();await page.close();await f.close();}
});
