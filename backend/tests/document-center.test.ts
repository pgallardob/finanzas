import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const base = '/api/certificate-issuance/documents';
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
let browser: Browser;
before(async()=>{if(chrome)browser=await chromium.launch({executablePath:chrome,headless:true});});
after(async()=>{await browser?.close();});
async function fixture() {
  const database=new TestDatabase();await database.setup();const app=await startTestApp(database,{admin:true});
  const setup=await app.request('/api/community','PUT',{name:'Comunidad de documentos',type:'houses',unit_count:2});assert.equal(setup.status,200);
  const community=setup.body.data.community.id,unit=setup.body.data.units[0].id;
  const request=async(url:string,method='GET',data?:unknown)=>{const response=await app.fetch(url,{method,headers:{'Content-Type':'application/json','X-Community-ID':community},body:data===undefined?undefined:JSON.stringify(data)});return{status:response.status,body:await response.json()};};
  assert.equal((await request('/api/owners','POST',{rut:'80101120-9',full_name:'Propietario de documentos',property_ids:[unit]})).status,201);
  const charge=await request('/api/charges','POST',{property_id:unit,period:'2020-01',due_date:'2020-01-10',amount:50000});assert.equal(charge.status,201);
  const pay=await request('/api/payments','POST',{property_id:unit,amount:22240,method:'transferencia',reference:'Referencia de documentos',details:[{charge_id:charge.body.data.id,amount:22240}]});assert.equal(pay.status,201);
  assert.equal((await request('/api/payments/'+pay.body.data.id+'/approve','POST')).status,200);
  const bytes=async(data:unknown)=>{const response=await app.fetch(base+'/request',{method:'POST',headers:{'Content-Type':'application/json','X-Community-ID':community},body:JSON.stringify(data)});return{status:response.status,bytes:Buffer.from(await response.arrayBuffer())};};
  return{database,app,community,unit,request,bytes,payment:pay.body.data,close:async()=>{await app.close();await database.close();}};
}
async function pdfText(bytes:Buffer){const{getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:false});try{const pdf=await task.promise;const parts=[];for(let n=1;n<=pdf.numPages;n++)parts.push((await(await pdf.getPage(n)).getTextContent()).items.map((item:any)=>item.str||'').join(' '));return parts.join(' ');}finally{await task.destroy();}}
async function rows(database:TestDatabase){return Promise.all(['profiles','properties','owners','charges','payments','payment_details','certificate_issuers','certificate_people','files','audit_logs'].map(table=>database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));}
async function actor(f:Awaited<ReturnType<typeof fixture>>,role='user'){
  const initial='Document-center-initial-2026',personal='Document-center-personal-2026';
  const created=await f.request('/api/users','POST',{full_name:'Cuenta de documentos',email:randomUUID()+'@example.invalid',password:initial,role,community_ids:[f.community],...(role==='user'?{property_ids:[f.unit]}:{})});assert.equal(created.status,201);
  const login=await fetch(f.app.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:created.body.data.username,password:initial})});assert.equal(login.status,200);const auth=await login.json();
  const changed=await fetch(f.app.base+'/api/auth/change-password',{method:'POST',headers:{Cookie:login.headers.get('set-cookie')!.split(';')[0],'X-CSRF-Token':auth.data.csrfToken,'Content-Type':'application/json'},body:JSON.stringify({currentPassword:initial,newPassword:personal})});assert.equal(changed.status,200);const next=await changed.json();
  const request=(url:string,method='GET',data?:unknown,scope=f.community)=>fetch(f.app.base+url,{method,headers:{Cookie:changed.headers.get('set-cookie')!.split(';')[0],'X-CSRF-Token':next.data.csrfToken,'Content-Type':'application/json','X-Community-ID':scope,'Idempotency-Key':randomUUID()},body:data===undefined?undefined:JSON.stringify(data)});
  return{id:created.body.data.id,request,cookie:changed.headers.get('set-cookie')!.split(';')[0]};
}
async function documentPage(f:Awaited<ReturnType<typeof fixture>>) {
  const page=await browser.newPage();const[name,value]=f.app.cookie.split('=');await page.context().addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
  await page.goto(f.app.base+'/pages/certificates.html?community_id='+f.community);await page.waitForLoadState('networkidle');return page;
}
async function prepareDocument(page:Page,type='payment_confirmation') {
  await page.locator('#certificateRut').fill('80101120-9');await page.locator('#rutCertificateChoice').selectOption(type);await page.locator('#findRutCertificatesBtn').click();
  await page.waitForFunction(()=>document.getElementById('certificateRutStatus')?.dataset.state==='ready');
}

test('the document type catalog is independent of issuer setup and financial records emit without inventing community facts',async()=>{
  const f=await fixture();try{
    const before=await rows(f.database);const catalog=await f.request(base+'/catalog');assert.equal(catalog.status,200);
    assert.deepEqual(new Set(catalog.body.data.types.map((item:any)=>item.code)),new Set(['residency','debt_status','payment_receipt','expense_receipt','payment_confirmation']));
    assert.ok(!JSON.stringify(catalog.body).includes('80101120-9'));
    const resolved=await f.request(base+'/resolve','POST',{rut:'80.101.120-9',type:'payment_receipt'});assert.equal(resolved.status,200);assert.equal(resolved.body.data.status,'ready');
    assert.equal(resolved.body.data.targets.length,1);assert.equal(resolved.body.data.targets[0].id,f.payment.id);
    for(const type of ['payment_receipt','payment_confirmation']){const result=await f.bytes({rut:'80101120-9',type,target_id:f.payment.id});assert.equal(result.status,200);const text=await pdfText(result.bytes);assert.match(text,/22\.240/);assert.match(text,/Comunidad de documentos/);assert.match(text,type==='payment_receipt'?/Comprobante de registro de pago/:/Constancia de pago aprobado/);}
    const legal=await f.request(base+'/resolve','POST',{rut:'80101120-9',type:'debt_status'});assert.equal(legal.body.data.status,'unavailable');
    assert.deepEqual(await rows(f.database),before);
  }finally{await f.close();}
});
test('an approved payment confirmation cannot be generated for pending rejected deleted or unrelated movements',async()=>{
  const f=await fixture();try{
    const pending=await f.request('/api/payments','POST',{property_id:f.unit,amount:1000});assert.equal(pending.status,201);
    const model={rut:'80101120-9',type:'payment_confirmation',target_id:pending.body.data.id};
    assert.equal((await f.bytes(model)).status,409);
    assert.equal((await f.request('/api/payments/'+pending.body.data.id+'/reject','POST',{reason:'Revisión de documentos'})).status,200);
    assert.equal((await f.bytes(model)).status,409);
    assert.equal((await f.request('/api/payments/'+f.payment.id,'DELETE')).status,200);
    assert.equal((await f.bytes({...model,target_id:f.payment.id})).status,404);
    assert.equal((await f.bytes({...model,target_id:randomUUID()})).status,404);
    assert.equal((await f.bytes({...model,amount:99999})).status,400);
  }finally{await f.close();}
});
test('the requester chooses one visible document type rather than searching or emitting existing PDFs',{skip:!chrome},async()=>{
  const f=await fixture();const page=await browser.newPage();let pdfs=0;
  try{
    const[name,value]=f.app.cookie.split('=');await page.context().addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    await page.goto(f.app.base+'/pages/certificates.html?community_id='+f.community);await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('main select:visible').count(),1);assert.equal(await page.locator('#rutCertificateChoice option').count(),6);
    assert.doesNotMatch(await page.locator('main').innerText(),/Buscar certificados|Usted no necesita|ingresarlos aquí/);
    page.on('request',request=>{if(new URL(request.url()).pathname===base+'/request')pdfs++;});
    await page.locator('#certificateRut').fill('80101120-9');await page.locator('#rutCertificateChoice').selectOption('payment_confirmation');assert.equal(pdfs,0);
    await page.locator('#findRutCertificatesBtn').click();await page.waitForFunction(()=>document.getElementById('certificateRutStatus')?.dataset.state==='ready');
    assert.equal(pdfs,0);const download=page.waitForEvent('download');await page.locator('#downloadRutCertificateBtn').click();assert.equal((await download).suggestedFilename(),'constancia-de-pago-aprobado.pdf');assert.equal(pdfs,1);
    assert.equal(await page.locator('#certificateRut').inputValue(),'');assert.equal(await page.locator('#rutCertificateChoice').inputValue(),'');
    await page.locator('#certificateRut').fill('80101120-9');await page.locator('#rutCertificateChoice').selectOption('debt_status');assert.equal(await page.locator('#rutCertificateResults').isVisible(),false);
    await page.locator('#findRutCertificatesBtn').click();await page.waitForFunction(()=>document.getElementById('certificateRutStatus')?.dataset.state==='warning');
    assert.equal(await page.locator('#rutCertificateChoice').isVisible(),true);assert.match(await page.locator('#certificateRutStatus').innerText(),/ficha de emisión/);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM certificate_issuers'))[0].count,0);
  }finally{await page.close();await f.close();}
});

test('resident payment evidence is restricted to the verified RUT current unit and payments actually reported by that account',async()=>{
  const f=await fixture();try{
    const resident=await actor(f);
    assert.equal((await f.request('/api/certificate-issuance/people/'+resident.id,'PUT',{full_name:'Titular verificado',rut:'80101120-9',active:true,confirmed:true,expected_version:null,residences:[]})).status,200);
    const own=await resident.request('/api/portal/payments','POST',{property_id:f.unit,amount:1000,method:'efectivo'});assert.equal(own.status,201);const payment=(await own.json()).data;
    assert.equal((await f.request('/api/payments/'+payment.id+'/approve','POST')).status,200);
    const resolved=await resident.request(base+'/resolve','POST',{rut:'80101120-9',type:'payment_confirmation'});assert.equal(resolved.status,200);const data=(await resolved.json()).data;
    assert.equal(data.status,'ready');assert.deepEqual(data.targets.map((target:any)=>target.id),[payment.id]);
    const proof=await resident.request(base+'/request','POST',{rut:'80101120-9',type:'payment_confirmation',target_id:payment.id});assert.equal(proof.status,200);assert.match(await pdfText(Buffer.from(await proof.arrayBuffer())),/Titular verificado/);
    assert.equal((await resident.request(base+'/request','POST',{rut:'80101120-9',type:'payment_receipt',target_id:f.payment.id})).status,404,'Another account payment in the same unit remains private');
    assert.equal((await resident.request(base+'/request','POST',{rut:'12.345.678-5',type:'payment_confirmation',target_id:payment.id})).status,404);
    const direct=await resident.request('/api/portal/payments/'+payment.id+'/confirmation.pdf');assert.equal(direct.status,200);
    assert.equal((await resident.request('/api/payments/'+payment.id+'/confirmation.pdf')).status,403);
    await f.database.query('DELETE FROM profile_properties WHERE profile_id=$1',[resident.id]);
    assert.equal((await resident.request('/api/portal/payments/'+payment.id+'/confirmation.pdf')).status,404);
    assert.equal((await resident.request(base+'/request','POST',{rut:'80101120-9',type:'payment_confirmation',target_id:payment.id})).status,404);
  }finally{await f.close();}
});
test('treasury can issue registered payment evidence but a secretary cannot obtain financial templates or use their routes',async()=>{
  const f=await fixture();try{
    const treasury=await actor(f,'treasurer'),secretary=await actor(f,'secretary');
    const catalog=await secretary.request(base+'/catalog');assert.equal(catalog.status,200);assert.deepEqual((await catalog.json()).data.types.map((item:any)=>item.code),['residency']);
    assert.equal((await secretary.request(base+'/resolve','POST',{rut:'80101120-9',type:'payment_receipt'})).status,403);
    assert.equal((await secretary.request(base+'/request','POST',{rut:'80101120-9',type:'payment_confirmation',target_id:f.payment.id})).status,403);
    assert.equal((await treasury.request(base+'/request','POST',{rut:'80101120-9',type:'payment_confirmation',target_id:f.payment.id})).status,200);
    const other=await f.request('/api/communities','POST',{name:'Comunidad documental ajena',type:'houses',unit_count:1});assert.equal(other.status,201);const scope=other.body.data.community.id;
    assert.equal((await f.request('/api/communities/'+scope+'/prepare','POST')).status,200);
    assert.equal((await treasury.request(base+'/resolve','POST',{rut:'80101120-9',type:'payment_receipt'},scope)).status,403);
    const foreign=await f.app.fetch(base+'/request',{method:'POST',headers:{'X-Community-ID':scope,'Content-Type':'application/json'},body:JSON.stringify({rut:'80101120-9',type:'payment_receipt',target_id:f.payment.id})});assert.equal(foreign.status,404);
  }finally{await f.close();}
});
test('expense receipts resolve only the recorded provider RUT and do not depend on a legal certificate issuer',async()=>{
  const f=await fixture();try{
    assert.equal((await f.request('/api/providers','POST',{rut:'12.345.678-5',name:'Proveedor documental'})).status,201);
    const expense=await f.request('/api/expenses','POST',{provider_rut:'12.345.678-5',amount:4500,description:'Servicio registrado'});assert.equal(expense.status,201);
    const before=await rows(f.database);const result=await f.request(base+'/resolve','POST',{rut:'123456785',type:'expense_receipt'});assert.equal(result.body.data.status,'ready');assert.equal(result.body.data.targets[0].id,expense.body.data.id);
    const receipt=await f.bytes({rut:'12.345.678-5',type:'expense_receipt',target_id:expense.body.data.id});assert.equal(receipt.status,200);const text=await pdfText(receipt.bytes);assert.match(text,/Proveedor documental/);assert.match(text,/4\.500/);assert.match(text,/Comunidad de documentos/);
    assert.equal((await f.bytes({rut:'80101120-9',type:'expense_receipt',target_id:expense.body.data.id})).status,404);assert.deepEqual(await rows(f.database),before);
  }finally{await f.close();}
});
test('approval revoked after selection cannot produce a stale confirmation through either staff or portal routes',async()=>{
  const f=await fixture();try{
    const resolved=await f.request(base+'/resolve','POST',{rut:'80101120-9',type:'payment_confirmation'});assert.equal(resolved.body.data.targets.length,1);
    assert.equal((await f.request('/api/payments/'+f.payment.id+'/reject','POST',{reason:'Decisión administrativa posterior'})).status,200);
    assert.equal((await f.bytes({rut:'80101120-9',type:'payment_confirmation',target_id:f.payment.id})).status,409);
    assert.equal((await f.app.fetch('/api/payments/'+f.payment.id+'/confirmation.pdf',{headers:{'X-Community-ID':f.community}})).status,409);
    assert.equal((await f.request(base+'/resolve','POST',{rut:'80101120-9',type:'payment_confirmation'})).body.data.status,'not_found');
  }finally{await f.close();}
});

test('multiple movements require an explicit radio choice and changing RUT clears personal references without generating a PDF',{skip:!chrome},async()=>{
  const f=await fixture();const page=await browser.newPage();let pdfs=0;
  try{
    assert.equal((await f.request('/api/payments','POST',{property_id:f.unit,amount:1000,method:'efectivo'})).status,201);
    const before=await rows(f.database);const[name,value]=f.app.cookie.split('=');await page.context().addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    await page.goto(f.app.base+'/pages/certificates.html?community_id='+f.community);await page.waitForLoadState('networkidle');
    page.on('request',request=>{if(new URL(request.url()).pathname===base+'/request')pdfs++;});
    await page.locator('#certificateRut').fill('80101120-9');await page.locator('#rutCertificateChoice').selectOption('payment_receipt');
    await page.locator('#findRutCertificatesBtn').click();await page.waitForFunction(()=>document.getElementById('certificateRutStatus')?.dataset.state==='ready');
    assert.equal(await page.locator('main select').count(),1);assert.equal(await page.locator('#rutDocumentTargets input').count(),2);
    assert.equal(await page.locator('#rutDocumentTargets input:checked').count(),0);assert.equal(await page.locator('#downloadRutCertificateBtn').isDisabled(),true);assert.equal(pdfs,0);
    await page.locator(`#rutDocumentTargets input[value="${f.payment.id}"]`).check();assert.equal(pdfs,0);
    const waiting=page.waitForEvent('download');await page.locator('#downloadRutCertificateBtn').click();const downloaded=await waiting;
    assert.match(await pdfText(await readFile((await downloaded.path())!)),/22\.240/);assert.equal(pdfs,1);
    assert.equal(await page.locator('#certificateRut').inputValue(),'');assert.equal(await page.locator('#rutCertificateChoice').inputValue(),'');
    await prepareDocument(page,'payment_receipt');assert.equal(pdfs,1);
    for(const width of [320,390,1280]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
    await page.locator('#certificateRut').fill('12.345.678-5');assert.equal(await page.locator('#rutDocumentTargets input').count(),0);assert.equal(await page.locator('#rutCertificatePerson').innerText(),'');
    assert.equal(await page.locator('#rutCertificateChoice').inputValue(),'payment_receipt');assert.equal(await page.locator('#downloadRutCertificateBtn').isDisabled(),true);
    assert.deepEqual(await rows(f.database),before);
  }finally{await page.close();await f.close();}
});
test('approved payment evidence opens professionally from both Pagos and the reporting residents own portal',{skip:!chrome},async()=>{
  const f=await fixture();const page=await browser.newPage();
  try{
    const[name,value]=f.app.cookie.split('=');await page.context().addCookies([{name,value,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    await page.goto(f.app.base+'/pages/payments.html?community_id='+f.community);await page.waitForLoadState('networkidle');
    await page.locator(`tr[data-payment-id="${f.payment.id}"]`).getByTitle('Ver',{exact:true}).click();await page.locator('#paymentDetailsConfirmation').click();
    await page.waitForFunction(()=>!(document.getElementById('downloadDocumentPreview') as HTMLButtonElement).disabled);
    assert.equal(await page.locator('#documentPreviewTitle').innerText(),'Constancia de pago aprobado');await page.locator('#closeDocumentPreview').click();
    const resident=await actor(f);const saved=await resident.request('/api/portal/payments','POST',{property_id:f.unit,amount:1500,method:'efectivo'});assert.equal(saved.status,201);const pay=(await saved.json()).data;
    assert.equal((await f.request('/api/payments/'+pay.id+'/approve','POST')).status,200);
    await page.context().clearCookies();const[ownName,ownCookie]=resident.cookie.split('=');await page.context().addCookies([{name:ownName,value:ownCookie,url:f.app.base,httpOnly:true,sameSite:'Lax'}]);
    const before=await rows(f.database);await page.goto(f.app.base+'/pages/portal.html?community_id='+f.community);await page.waitForLoadState('networkidle');await page.locator('#myPaymentsDisclosure>summary').click();
    await page.getByRole('button',{name:'Constancia de pago aprobado',exact:true}).click();await page.waitForFunction(()=>!(document.getElementById('downloadDocumentPreview') as HTMLButtonElement).disabled);
    const waiting=page.waitForEvent('download');await page.locator('#downloadDocumentPreview').click();const output=await waiting;const content=await pdfText(await readFile((await output.path())!));
    assert.match(content,/Constancia de pago aprobado/);assert.match(content,/1\.500/);assert.doesNotMatch(content,/22\.240/);assert.deepEqual(await rows(f.database),before);
  }finally{await page.close();await f.close();}
});

test('a successful direct document download returns to a fresh query without re-emitting or changing business rows',{skip:!chrome},async()=>{
  const f=await fixture();const page=await documentPage(f);let emissions=0;let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
  try{
    const before=await rows(f.database);await prepareDocument(page);
    await page.route('**/api/certificate-issuance/documents/request',async route=>{emissions++;await held;await route.continue().catch(()=>{});});
    const waiting=page.waitForEvent('download');await page.locator('#downloadRutCertificateBtn').click();
    await page.locator('#rutCertificateDownloadForm').evaluate(form=>{for(let n=0;n<3;n++)form.dispatchEvent(new Event('submit',{cancelable:true}));});
    release();const file=await waiting;assert.match(await pdfText(await readFile((await file.path())!)),/22\.240/);
    assert.equal(await page.locator('#certificateRut').inputValue(),'');assert.equal(await page.locator('#rutCertificateChoice').inputValue(),'');
    assert.equal(await page.locator('#rutCertificateResults').isVisible(),false);assert.equal(await page.locator('#rutCertificatePerson').innerText(),'');assert.equal(await page.locator('#rutDocumentTargets input').count(),0);
    assert.equal(await page.locator('#rutCertificateChoice option').count(),6);assert.equal(await page.locator('#downloadRutCertificateBtn').isDisabled(),true);
    assert.equal(await page.locator('#certificateRutStatus').getAttribute('data-state'),'success');assert.equal(await page.evaluate(()=>document.activeElement?.id),'certificateRut');
    assert.equal(await page.evaluate(()=>(window as any).AppAuth.communityId),f.community);
    await page.locator('#rutCertificateDownloadForm').evaluate(form=>form.dispatchEvent(new Event('submit',{cancelable:true})));assert.equal(emissions,1);
    assert.deepEqual(await rows(f.database),before);
  }finally{release();await page.close();await f.close();}
});
test('a successful preview clears its source query while keeping the same PDF available to print or download',{skip:!chrome},async()=>{
  const f=await fixture();const page=await documentPage(f);let emissions=0;
  try{
    const before=await rows(f.database);page.on('request',request=>{if(new URL(request.url()).pathname===base+'/request')emissions++;});await prepareDocument(page);
    await page.locator('#previewRutCertificateBtn').click();await page.waitForFunction(()=>!(document.getElementById('downloadDocumentPreview') as HTMLButtonElement).disabled);
    assert.equal(await page.locator('#privateDocumentPreview').isVisible(),true);assert.equal(await page.locator('#certificateRut').inputValue(),'');assert.equal(await page.locator('#rutCertificateChoice').inputValue(),'');
    assert.equal(await page.locator('#rutCertificateResults').isVisible(),false);
    const waiting=page.waitForEvent('download');await page.locator('#downloadDocumentPreview').click();const file=await waiting;
    assert.match(await pdfText(await readFile((await file.path())!)),/Constancia de pago aprobado/);assert.equal(emissions,1);
    assert.equal(await page.locator('#privateDocumentPreview').isVisible(),true,'Downloading the loaded PDF does not close its modal');
    await page.locator('#closeDocumentPreview').click();assert.equal(await page.evaluate(()=>document.activeElement?.id),'certificateRut');
    assert.equal(await page.locator('#privateDocumentPreview').isVisible(),false);
    assert.equal(await page.locator('#documentPreviewFrame').getAttribute('src'),'about:blank');
    assert.equal(await page.locator('#certificateRutStatus').innerText(),'Puede iniciar una nueva consulta.');
    assert.equal(await page.locator('#findRutCertificatesBtn').isEnabled(),true);assert.deepEqual(await rows(f.database),before);
  }finally{await page.close();await f.close();}
});
test('a failed response or invalid PDF never consumes the entered RUT and document type as a successful download',{skip:!chrome},async()=>{
  const f=await fixture();const page=await documentPage(f);let mode='unavailable';let downloads=0;
  try{
    const before=await rows(f.database);page.on('download',()=>downloads++);
    await page.route('**/api/certificate-issuance/documents/request',route=>mode==='unavailable'
      ?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({success:false,error:'Isolated document outage'})})
      :route.fulfill({status:200,contentType:'application/pdf',body:'Not a valid PDF'}));
    for(mode of ['unavailable','invalid']){
      await prepareDocument(page);await page.locator('#downloadRutCertificateBtn').click();await page.waitForFunction(()=>document.getElementById('certificateRutStatus')?.dataset.state==='error');
      assert.equal(await page.locator('#certificateRut').inputValue(),'80101120-9');assert.equal(await page.locator('#rutCertificateChoice').inputValue(),'payment_confirmation');
      assert.equal(await page.locator('#rutCertificateResults').isVisible(),false);assert.equal(await page.locator('#findRutCertificatesBtn').isEnabled(),true);
    }
    assert.equal(downloads,0);assert.deepEqual(await rows(f.database),before);
  }finally{await page.close();await f.close();}
});
