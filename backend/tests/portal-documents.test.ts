import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import PDFDocument from 'pdfkit';
import {chromium,type Browser} from 'playwright-core';
import {TestDatabase,startTestApp} from './helpers.js';

const chromePath=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium'].find((p):p is string=>!!p&&existsSync(p));
let browser:Browser;
before(async()=>{if(chromePath)browser=await chromium.launch({executablePath:chromePath,headless:true});});after(async()=>{await browser?.close();});
async function pdfText(bytes:Buffer){const{getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');const task=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:false});try{const pdf=await task.promise;const text=[];for(let i=1;i<=pdf.numPages;i++)text.push((await(await pdf.getPage(i)).getTextContent()).items.map((x:any)=>x.str||'').join(' '));return{text:text.join(' '),pages:pdf.numPages};}finally{await task.destroy();}}
async function fixture(ui=false){
 const previous=process.env.UPLOAD_DIR;const directory=await mkdtemp(path.join(process.platform==='win32'?path.join(os.tmpdir(),'opencode'):os.tmpdir(),'portal-documents-'));process.env.UPLOAD_DIR=directory;
 const database=new TestDatabase();await database.setup();const app=await startTestApp(database,{admin:true});
 const configured=await app.request('/api/community','PUT',{name:'Comunidad de documentos',type:'houses',unit_count:2});assert.equal(configured.status,200);const community=configured.body.data.community.id;const unit=configured.body.data.units[0].id;
 const headers={'X-Community-ID':community,'Content-Type':'application/json'};
 const root=async(url:string,method='GET',data?:unknown)=>{const response=await app.fetch(url,{method,headers,body:data===undefined?undefined:JSON.stringify(data)});return{status:response.status,body:await response.json()};};
 const charge=await root('/api/charges','POST',{property_id:unit,period:'2026-01',due_date:'2026-01-10',amount:10000});assert.equal(charge.status,201);
 const initial='Document-initial-password-2026';const personal='Document-personal-password-2026';
 const account=await root('/api/users','POST',{full_name:'Cuenta de documentos',email:randomUUID()+'@example.invalid',password:initial,role:'user',community_ids:[community],property_ids:[unit]});assert.equal(account.status,201);
 const logged=await fetch(app.base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:account.body.data.email,password:initial})});assert.equal(logged.status,200);const session=await logged.json();
 const changed=await fetch(app.base+'/api/auth/change-password',{method:'POST',headers:{Cookie:logged.headers.get('set-cookie')!.split(';')[0],'X-CSRF-Token':session.data.csrfToken,'Content-Type':'application/json'},body:JSON.stringify({currentPassword:initial,newPassword:personal})});assert.equal(changed.status,200);const auth=await changed.json();const cookie=changed.headers.get('set-cookie')!.split(';')[0];
 const ownFetch=(url:string,init:RequestInit={})=>{const requestHeaders=new Headers(init.headers);requestHeaders.set('Cookie',cookie);requestHeaders.set('X-CSRF-Token',auth.data.csrfToken);if(!requestHeaders.has('X-Community-ID'))requestHeaders.set('X-Community-ID',community);return fetch(app.base+url,{...init,headers:requestHeaders});};
 const original=await new Promise<Buffer>(resolve=>{const doc=new PDFDocument({size:'A4'});const buffers:Buffer[]=[];doc.on('data',b=>buffers.push(b));doc.on('end',()=>resolve(Buffer.concat(buffers)));doc.text('Original private document bytes');doc.end();});
 const receiptBody=new FormData();receiptBody.set('folder','receipts');receiptBody.set('file',new Blob([original],{type:'application/pdf'}),'original.pdf');const upload=await ownFetch('/api/upload',{method:'POST',body:receiptBody});assert.equal(upload.status,201);const receipt=await upload.json();
 const saved=await ownFetch('/api/portal/payments',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify({property_id:unit,amount:3000,payment_date:'2026-11-20',method:'transferencia',reference:'Referencia propia de revisión',receipt_url:receipt.fileUrl,details:[{charge_id:charge.body.data.id,amount:2000}]})});assert.equal(saved.status,201);const payment=(await saved.json()).data;
 const foreign=await root('/api/payments','POST',{property_id:unit,amount:7500,payment_date:'2026-11-20',reference:'PRIVATE OTHER ACCOUNT'});assert.equal(foreign.status,201);
 const certificateBody=new FormData();certificateBody.set('folder','certificates');certificateBody.set('file',new Blob([original],{type:'application/pdf'}),'original.pdf');const certificateUpload=await app.fetch('/api/upload',{method:'POST',headers:{'X-Community-ID':community},body:certificateBody});assert.equal(certificateUpload.status,201);const file=await certificateUpload.json();
 const certificate=await root('/api/certificates','POST',{property_id:unit,file_id:file.fileId,title:'Documento publicado de la unidad',certificate_type:'other'});assert.equal(certificate.status,201);
 const context=ui?await browser.newContext({locale:'es-CL',viewport:{width:1280,height:900}}):null;
 if(context){const[name,value]=cookie.split('=');await context.addCookies([{name,value,url:app.base,httpOnly:true,sameSite:'Lax'}]);await context.route('https://**/*',r=>r.abort());}
 const page=context?await context.newPage():null;
 return{database,app,community,unit,userId:account.body.data.id,payment,foreignId:foreign.body.data.id,certificateId:certificate.body.data.id,original,receipt,ownFetch,root,page:page!,context,directory,goto:async()=>{await page!.goto(app.base+'/pages/portal.html?community_id='+community);await page!.waitForLoadState('networkidle');},close:async()=>{await context?.close();await app.close();await database.close();await rm(directory,{recursive:true,force:true});if(previous===undefined)delete process.env.UPLOAD_DIR;else process.env.UPLOAD_DIR=previous;}};
}
async function stored(f:Awaited<ReturnType<typeof fixture>>){return Promise.all(['profiles','profile_properties','charges','payments','payment_details','files','certificates','audit_logs'].map(t=>f.database.query(`SELECT to_jsonb(r) AS row FROM ${t} r ORDER BY to_jsonb(r)::text`)));}

test('private payment documents are read-only, status-aware and include own allocations and advance without another account payment',async()=>{
 const f=await fixture();try{const before=await stored(f);
  for(const route of ['/api/portal/payments/report.pdf','/api/portal/payments/'+f.payment.id+'/receipt.pdf','/api/portal/certificates/report.pdf']){
   const response=await f.ownFetch(route);assert.equal(response.status,200,route);assert.match(response.headers.get('cache-control')||'',/private, no-store/);assert.match(response.headers.get('content-type')||'',/application\/pdf/);const pdf=await pdfText(Buffer.from(await response.arrayBuffer()));assert.match(pdf.text,/Comunidad de documentos/);assert.doesNotMatch(pdf.text,/PRIVATE OTHER ACCOUNT/);
   if(route.includes('receipt.pdf')){assert.match(pdf.text,/Comprobante de registro de pago/);assert.match(pdf.text,/Pendiente de aprobación/);assert.match(pdf.text,/3\.000/);assert.match(pdf.text,/2\.000/);assert.match(pdf.text,/1\.000/);assert.match(pdf.text,/(?:no|ni) reemplaza el comprobante bancario/i);}
  }
  assert.equal((await f.ownFetch('/api/portal/payments/'+f.foreignId+'/receipt.pdf')).status,404);assert.deepEqual(await stored(f),before);
  const original=await f.ownFetch('/api/portal/certificates/'+f.certificateId+'/download');assert.deepEqual(Buffer.from(await original.arrayBuffer()),f.original);
 }finally{await f.close();}
});
test('revoked unit access denies receipt existence and removes report rows without converting financial failure into an empty report',async()=>{
 const f=await fixture();try{
  await f.database.query('DELETE FROM profile_properties WHERE profile_id=$1',[f.userId]);assert.equal((await f.ownFetch('/api/portal/payments/'+f.payment.id+'/receipt.pdf')).status,404);
  const empty=await f.ownFetch('/api/portal/payments/report.pdf');assert.equal(empty.status,200);assert.match((await pdfText(Buffer.from(await empty.arrayBuffer()))).text,/No existen registros/);
  await f.database.query('INSERT INTO profile_properties(profile_id,property_id) VALUES($1,$2)',[f.userId,f.unit]);await f.database.query('ALTER TABLE payment_details RENAME TO unavailable_details');
  assert.equal((await f.ownFetch('/api/portal/payments/report.pdf')).status,503);assert.equal((await f.ownFetch('/api/portal/payments/'+f.payment.id+'/receipt.pdf')).status,503);
  assert.equal((await f.ownFetch('/api/portal/certificates/report.pdf')).status,200,'Certificate index must not need financial tables');
 }finally{await f.close();}
});
test('identical payment UUIDs stay scoped to each authorised community and certificate reports require their own permission',async()=>{
 const f=await fixture();try{
  const next=await f.app.request('/api/communities','POST',{name:'Comunidad separada',type:'houses',unit_count:1});assert.equal(next.status,201);const other=next.body.data.community.id;assert.equal((await f.app.request('/api/communities/'+other+'/prepare','POST')).status,200);const schema='community_'+other.replaceAll('-','');
  await f.database.query('INSERT INTO public.profile_communities(profile_id,community_id) VALUES($1,$2)',[f.userId,other]);const [unit]=await f.database.query(`SELECT id FROM ${schema}.properties`);await f.database.query(`INSERT INTO ${schema}.profile_properties(profile_id,property_id) VALUES($1,$2)`,[f.userId,unit.id]);
  await f.database.query(`INSERT INTO ${schema}.payments(id,property_id,amount,created_by,reference) VALUES($1,$2,6543,$3,'SEPARATE COMMUNITY')`,[f.payment.id,unit.id,f.userId]);
  const a=await f.ownFetch('/api/portal/payments/'+f.payment.id+'/receipt.pdf');const b=await f.ownFetch('/api/portal/payments/'+f.payment.id+'/receipt.pdf',{headers:{'X-Community-ID':other}});
  assert.equal(a.status,200);assert.equal(b.status,200);const first=await pdfText(Buffer.from(await a.arrayBuffer()));const second=await pdfText(Buffer.from(await b.arrayBuffer()));assert.match(first.text,/3\.000/);assert.doesNotMatch(first.text,/SEPARATE COMMUNITY/);assert.match(second.text,/6\.543/);assert.match(second.text,/Comunidad separada/);
  assert.equal((await f.ownFetch('/api/portal/payments/report.pdf?community_id='+other)).status,400);
  await f.database.query("DELETE FROM role_permissions WHERE role_code='user' AND permission_code='portal.certificates'");assert.equal((await f.ownFetch('/api/portal/certificates/report.pdf')).status,403);assert.equal((await f.ownFetch('/api/portal/payments/report.pdf')).status,200);
 }finally{await f.close();}
});
test('payment reports paginate all rows and refuse over-limit output instead of silently truncating it',async()=>{
 const f=await fixture();try{
  await f.database.query("INSERT INTO payments(property_id,amount,created_by,reference) SELECT $1,1000,$2,'Registro adicional '||n FROM generate_series(1,35) n",[f.unit,f.userId]);
  const report=await f.ownFetch('/api/portal/payments/report.pdf');assert.equal(report.status,200);const pdf=await pdfText(Buffer.from(await report.arrayBuffer()));assert.ok(pdf.pages>1);assert.match(pdf.text,/36 pagos informados/);assert.match(pdf.text,/Registro adicional 35/);assert.match(pdf.text,/Página 1 de/);
  await f.database.query("INSERT INTO payments(property_id,amount,created_by) SELECT $1,1000,$2 FROM generate_series(1,965)",[f.unit,f.userId]);
  const over=await f.ownFetch('/api/portal/payments/report.pdf');assert.equal(over.status,413);assert.match(over.headers.get('content-type')||'',/application\/json/);
 }finally{await f.close();}
});
test('both portal disclosures remain discoverable and emit complete reports while folded, preserving form drafts', {skip:!chromePath},async()=>{
 const f=await fixture(true);try{await f.goto();const before=await stored(f);assert.equal(await f.page.locator('#myPaymentsDisclosure').getAttribute('open'),null);assert.equal(await f.page.locator('#myCertificatesDisclosure').getAttribute('open'),null);
  assert.equal(await f.page.locator('#emitMyPayments').isVisible(),true);assert.equal(await f.page.locator('#emitMyCertificates').isVisible(),true);assert.equal(await f.page.locator('#myPaymentsCount').innerText(),'1');assert.equal(await f.page.locator('#myCertificatesCount').innerText(),'1');
  await f.page.locator('#myProperty').selectOption(f.unit);await f.page.locator('#myAmount').fill('9876');await f.page.locator('#myReference').fill('Borrador vigente');
  await f.page.locator('#emitMyPayments').click();await f.page.waitForFunction(()=>!(document.getElementById('downloadDocumentPreview') as HTMLButtonElement)?.disabled);assert.equal(await f.page.locator('#privateDocumentPreview').isVisible(),true);assert.match(await f.page.locator('#documentPreviewFrame').getAttribute('src')||'',/^blob:/);
  await f.page.waitForFunction(()=>!(document.getElementById('printDocumentPreview') as HTMLButtonElement)?.disabled);const printing=f.page.waitForEvent('popup');await f.page.locator('#printDocumentPreview').click();const printTab=await printing;await printTab.waitForURL('blob:**');const printUrl=printTab.url();assert.equal(await printTab.evaluate(()=>window.opener===null),true);assert.match(await f.page.locator('#documentPreviewStatus').innerText(),/Seleccione Imprimir/);await printTab.close();await f.page.waitForFunction(async url=>{try{await fetch(url);return false;}catch{return true;}},printUrl);
  const downloading=f.page.waitForEvent('download');await f.page.locator('#downloadDocumentPreview').click();const download=await downloading;const file=await download.path();assert.ok(file);const content=await pdfText(await readFile(file!));assert.match(content.text,/Referencia propia/);assert.doesNotMatch(content.text,/PRIVATE OTHER/);
  await f.page.locator('#closeDocumentPreview').click();assert.equal(await f.page.locator('#myAmount').inputValue(),'9876');assert.equal(await f.page.locator('#myReference').inputValue(),'Borrador vigente');assert.equal(await f.page.locator('#myPaymentsDisclosure').getAttribute('open'),null);
  await f.page.locator('#emitMyCertificates').click();await f.page.waitForFunction(()=>!(document.getElementById('downloadDocumentPreview') as HTMLButtonElement)?.disabled);await f.page.keyboard.press('Escape');assert.equal(await f.page.locator('#privateDocumentPreview').isVisible(),false);assert.deepEqual(await stored(f),before);
 }finally{await f.close();}
});
test('original certificate preview downloads unchanged bytes without a second request and clears its object URL on close',{skip:!chromePath},async()=>{
 const f=await fixture(true);let requests=0;try{await f.goto();await f.page.locator('#myCertificatesDisclosure > summary').click();await f.page.route('**/api/portal/certificates/*/download*',async route=>{requests++;await route.continue();});
  await f.page.getByRole('button',{name:'Vista previa',exact:true}).click();await f.page.waitForFunction(()=>!(document.getElementById('downloadDocumentPreview') as HTMLButtonElement)?.disabled);const previewUrl=await f.page.locator('#documentPreviewFrame').getAttribute('src');
  const waiting=f.page.waitForEvent('download');await f.page.locator('#downloadDocumentPreview').click();const download=await waiting;assert.deepEqual(await readFile((await download.path())!),f.original);assert.equal(requests,1);
  await f.page.locator('#closeDocumentPreview').click();assert.equal(await f.page.evaluate(async url=>{try{await fetch(url!);return true;}catch{return false;}},previewUrl),false);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF9kAAAAASUVORK5CYII=','base64');await f.page.route('**/uploads/receipts/**',route=>route.fulfill({status:200,contentType:'image/png',body:png}));
  await f.page.locator('#myPaymentsDisclosure>summary').click();await f.page.getByRole('button',{name:'Adjunto original',exact:true}).click();await f.page.waitForFunction(()=>!(document.getElementById('printDocumentPreview') as HTMLButtonElement)?.disabled);assert.equal(await f.page.locator('#documentPreviewImage').isVisible(),true);
  const imageDownload=f.page.waitForEvent('download');await f.page.locator('#downloadDocumentPreview').click();assert.deepEqual(await readFile((await(await imageDownload).path())!),png);await f.page.locator('#closeDocumentPreview').click();
  await f.page.unroute('**/uploads/receipts/**');await f.page.route('**/uploads/receipts/**',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.concat([png.subarray(0,8),Buffer.from('invalid image')])}));await f.page.getByRole('button',{name:'Adjunto original',exact:true}).click();await f.page.waitForFunction(()=>document.getElementById('documentPreviewStatus')?.dataset.state==='error');assert.equal(await f.page.locator('#downloadDocumentPreview').isEnabled(),true);assert.equal(await f.page.locator('#printDocumentPreview').isDisabled(),true);await f.page.locator('#closeDocumentPreview').click();
 }finally{await f.close();}
});
test('preview close during a delayed response leaves no personal document, and denial clears portal data',{skip:!chromePath},async()=>{
 const f=await fixture(true);let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});try{await f.goto();await f.page.route('**/api/portal/payments/report.pdf*',async route=>{await held;await route.continue().catch(()=>{});});
  await f.page.locator('#emitMyPayments').click();await f.page.locator('#closeDocumentPreview').click();release();await f.page.waitForLoadState('networkidle');assert.equal(await f.page.locator('#privateDocumentPreview').isVisible(),false);assert.equal(await f.page.locator('#documentPreviewFrame').getAttribute('src'),'about:blank');
  await f.page.unroute('**/api/portal/payments/report.pdf*');await f.page.route('**/api/portal/payments/report.pdf*',route=>route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({success:false,error:'Acceso retirado'})}));
  await f.page.locator('#emitMyPayments').click();await f.page.waitForFunction(()=>document.getElementById('portalNotice')?.textContent?.includes('autorización'));assert.equal(await f.page.locator('#myBalance').innerText(),'—');assert.equal(await f.page.locator('#privateDocumentPreview').isVisible(),false);assert.equal(await f.page.locator('#emitMyPayments').isDisabled(),true);
 }finally{release();await f.close();}
});
