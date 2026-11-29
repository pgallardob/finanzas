import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });

async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const setup = await app.request('/api/community', 'PUT', { name: 'Cobranza de revisión', type: 'houses', unit_count: 2 });
  assert.equal(setup.status, 200); const community = setup.body.data.community.id; const unit = setup.body.data.units[0].id;
  await database.query("INSERT INTO owners(rut,full_name,email) VALUES('80101180-2','Propietario de revisión','debtor@example.com')");
  await database.query("UPDATE properties SET owner_rut='80101180-2' WHERE id=$1", [unit]);
  const request = async (path: string, method = 'GET', data?: unknown) => {
    const response = await app.fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': community }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  const charge = await request('/api/charges', 'POST', { property_id: unit, period: '2020-01', amount: 62500, interest: 900, late_fee: 1000, due_date: '2020-01-10' });
  assert.equal(charge.status, 201);
  const pay = await request('/api/payments', 'POST', { property_id: unit, amount: 25760, method: 'transferencia', reference: 'Abono de revisión', details: [{ charge_id: charge.body.data.id, amount: 25760 }] });
  assert.equal(pay.status, 201); assert.equal((await request('/api/payments/' + pay.body.data.id + '/approve', 'POST')).status, 200);
  const page = chromePath ? await browser.newPage({ locale: 'es-CL' }) : null;
  if (page) { const [name, value] = app.cookie.split('='); await page.context().addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]); }
  return { database, app, request, community, unit, payment: pay.body.data, charge: charge.body.data, page: page!,
    close: async () => { await page?.close(); await app.close(); await database.close(); } };
}
async function text(bytes: Buffer) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false });
  try { const pdf = await task.promise; const lines = []; for (let n = 1; n <= pdf.numPages; n++) lines.push((await (await pdf.getPage(n)).getTextContent()).items.map((item: any) => item.str || '').join(' ')); return lines.join(' '); }
  finally { await task.destroy(); }
}

test('approved partial payments remain approved while reporting their real overdue property debt and a complete edit snapshot', async () => {
  const f = await fixture();
  try {
    const listed = (await f.request('/api/payments')).body.data[0];
    assert.equal(listed.status, 'approved'); assert.equal(listed.has_overdue_debt, true); assert.equal(listed.overdue_balance, 38640);
    const detail = (await f.request('/api/payments/' + f.payment.id)).body.data;
    assert.equal(detail.properties.owner_rut, '80101180-2'); assert.match(detail.as_of, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(detail.payment_details.length, 1); assert.equal(detail.available_charges.length, 1);
    assert.equal(detail.available_charges[0].balance, 38640);
  } finally { await f.close(); }
});

test('finance payment and expense documents are professional read-only records and keep bank attachments separate', async () => {
  const f = await fixture();
  try {
    const before = await f.database.query('SELECT to_jsonb(p) AS row FROM payments p ORDER BY id');
    const receipt = await f.app.fetch(`/api/payments/${f.payment.id}/receipt.pdf`, { headers: { 'X-Community-ID': f.community } });
    assert.equal(receipt.status, 200); const content = await text(Buffer.from(await receipt.arrayBuffer()));
    for (const value of ['Comprobante de registro de pago', 'Cobranza de revisión', '80101180-2', '25.760', 'Abono de revisión', 'Página 1 de']) assert.ok(content.includes(value), value);
    assert.match(content, /no reemplaza el comprobante bancario/i);
    const expense = await f.request('/api/expenses', 'POST', { amount: 12500, description: 'Reparación de revisión' }); assert.equal(expense.status, 201);
    const outgoing = await f.app.fetch(`/api/expenses/${expense.body.data.id}/receipt.pdf`, { headers: { 'X-Community-ID': f.community } });
    assert.equal(outgoing.status, 200); const record = await text(Buffer.from(await outgoing.arrayBuffer()));
    assert.match(record, /Comprobante de registro de egreso/); assert.match(record, /Reparación de revisión/); assert.match(record, /12\.500/); assert.match(record, /Pendiente/);
    assert.deepEqual(await f.database.query('SELECT to_jsonb(p) AS row FROM payments p ORDER BY id'), before);
  } finally { await f.close(); }
});

test('payment filters find normalized owner RUT and overdue debt without inventing a payment status', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.page.goto(f.app.base + '/pages/payments.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    await f.page.locator('#filterRut').fill('80.101.180-2'); await f.page.locator('#filterDebt').selectOption('overdue');
    await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await f.page.locator('#paymentsTableBody tr[data-payment-id]').count(), 1);
    assert.match(await f.page.locator('#paymentsTableBody').innerText(), /Aprobado/);
    await f.page.locator('#filterStatus').selectOption('pending'); await f.page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await f.page.locator('#paymentsTableBody tr[data-payment-id]').count(), 0);
  } finally { await f.close(); }
});

test('View and Edit open loading modals before their delayed request and edit reuses one fresh snapshot', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; let held = new Promise<void>(resolve => { release = resolve; }); let detailReads = 0; let chargeReads = 0; let writes = 0;
  try {
    await f.page.goto(f.app.base + '/pages/payments.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    await f.page.route(`**/api/payments/${f.payment.id}`, async route => { detailReads++; await held; await route.continue().catch(() => {}); });
    f.page.on('request', request => { if (request.url().includes('/api/charges/property/')) chargeReads++;
      if (request.url().includes('/api/') && !['GET','HEAD','OPTIONS'].includes(request.method())) writes++; });
    const row = f.page.locator(`tr[data-payment-id="${f.payment.id}"]`);
    await row.getByTitle('Ver', { exact: true }).click(); await f.page.locator('#paymentDetailsModal').waitFor({ state: 'visible', timeout: 1500 });
    assert.match(await f.page.locator('#paymentDetailsContent').innerText(), /Cargando/); release();
    await f.page.locator('#paymentDetailsReceipt').waitFor(); await f.page.locator('#paymentDetailsCloseBtn').click();
    held = new Promise<void>(resolve => { release = resolve; });
    await row.getByTitle('Editar', { exact: true }).click(); await f.page.locator('#paymentModal').waitFor({ state: 'visible', timeout: 1500 });
    assert.equal(await f.page.locator('#paymentSaveBtn').isDisabled(), true);
    await f.page.evaluate(async unit => {
      (document.getElementById('paymentAmount') as HTMLInputElement).value='1000';
      (document.getElementById('paymentPropertyId') as HTMLSelectElement).value=unit;
      (document.getElementById('paymentDate') as HTMLInputElement).value='2026-01-01';
      (document.getElementById('paymentMethod') as HTMLSelectElement).value='efectivo';
      await (window as any).handlePaymentSubmit({preventDefault(){}});
    },f.unit);assert.equal(writes,0,'Even a synthetic submit must be blocked during an unverified edit');release();
    await f.page.waitForFunction(() => !(document.getElementById('paymentSaveBtn') as HTMLButtonElement).disabled);
    assert.equal(await f.page.locator('#paymentAmount').inputValue(), '25760'); assert.equal(detailReads, 2); assert.equal(chargeReads, 0);
  } finally { release?.(); await f.close(); }
});

test('arrears can prepare a scoped received-payment form but never create or approve a payment on navigation', { skip: !chromePath }, async () => {
  const f = await fixture(); let writes = 0;
  try {
    const before = await f.database.query('SELECT count(*)::int AS count FROM payments');
    await f.page.goto(f.app.base + '/pages/morosidad.html?community_id=' + f.community); await f.page.waitForLoadState('networkidle');
    f.page.on('request', request => { if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await f.page.locator(`tr[data-property-id="${f.unit}"]`).getByTitle('Ver detalle').click();
    await f.page.locator('#arrearsRegisterPayment').click(); await f.page.waitForURL(url => url.pathname === '/pages/payments.html');
    await f.page.locator('#paymentModal').waitFor({ state: 'visible' });
    await f.page.waitForFunction(() => !(document.getElementById('paymentSaveBtn') as HTMLButtonElement).disabled);
    assert.equal(await f.page.locator('#paymentPropertyId').inputValue(), f.unit);
    assert.equal(await f.page.locator('#paymentAmount').inputValue(), '38640');
    assert.equal(writes, 0); assert.deepEqual(await f.database.query('SELECT count(*)::int AS count FROM payments'), before);
    assert.equal(new URL(f.page.url()).searchParams.has('register'),false);
    await f.page.reload();await f.page.waitForLoadState('networkidle');
    assert.equal(await f.page.locator('#paymentModal').isVisible(),false,'Reload must not reopen a consumed registration intent');
  } finally { await f.close(); }
});

test('a failed payment snapshot blocks synthetic submits and a closed editor discards its delayed response',{skip:!chromePath},async()=>{
  const f=await fixture();let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});let delayed=false;let writes=0;
  try{
    await f.page.goto(f.app.base+'/pages/payments.html?community_id='+f.community);await f.page.waitForLoadState('networkidle');
    const before=await f.database.query('SELECT to_jsonb(p) AS row FROM payments p ORDER BY id');
    await f.page.route(`**/api/payments/${f.payment.id}`,async route=>{
      if(route.request().method()!=='GET'){writes++;return route.continue();}
      if(!delayed)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({success:false,error:'Isolated payment snapshot failure'})});
      await held;await route.continue().catch(()=>{});
    });
    const row=f.page.locator(`tr[data-payment-id="${f.payment.id}"]`);await row.getByTitle('Editar',{exact:true}).click();
    await f.page.waitForFunction(()=>document.getElementById('paymentFormStatus')?.textContent?.includes('No se pudo cargar'));
    assert.equal(await f.page.locator('#paymentSaveBtn').isDisabled(),true);
    await f.page.evaluate(async unit=>{
      (document.getElementById('paymentAmount') as HTMLInputElement).value='1000';
      (document.getElementById('paymentPropertyId') as HTMLSelectElement).value=unit;
      await(window as any).handlePaymentSubmit({preventDefault(){}});
    },f.unit);
    assert.equal(writes,0);await f.page.locator('#paymentCloseBtn').click();delayed=true;
    await row.getByTitle('Editar',{exact:true}).click();await f.page.locator('#paymentCloseBtn').click();release();await f.page.waitForLoadState('networkidle');
    assert.equal(await f.page.locator('#paymentModal').isVisible(),false);assert.equal(await f.page.locator('#paymentAmount').inputValue(),'');
    assert.deepEqual(await f.database.query('SELECT to_jsonb(p) AS row FROM payments p ORDER BY id'),before);
  }finally{release();await f.close();}
});

test('professional financial records never rewrite uploaded bank PDF bytes or their stored metadata',async()=>{
  const previous=process.env.UPLOAD_DIR;
  const directory=await mkdtemp(path.join(process.platform==='win32'?path.join(os.tmpdir(),'opencode'):os.tmpdir(),'collection-bank-original-'));
  process.env.UPLOAD_DIR=directory;let f:Awaited<ReturnType<typeof fixture>>|undefined;
  try{
    f=await fixture();const original=await new Promise<Buffer>(resolve=>{const doc=new PDFDocument();const parts:Buffer[]=[];doc.on('data',chunk=>parts.push(Buffer.from(chunk)));doc.on('end',()=>resolve(Buffer.concat(parts)));doc.text('Original bank proof must remain unchanged');doc.end();});
    const form=new FormData();form.set('folder','receipts');form.set('file',new Blob([new Uint8Array(original)],{type:'application/pdf'}),'bank-original.pdf');
    const uploaded=await f.app.fetch('/api/upload',{method:'POST',headers:{'X-Community-ID':f.community,'Idempotency-Key':randomUUID()},body:form});assert.equal(uploaded.status,201);const file=await uploaded.json();
    assert.equal((await f.request('/api/payments/'+f.payment.id,'PUT',{receipt_url:file.fileUrl})).status,200);
    const expense=await f.request('/api/expenses','POST',{amount:5000,description:'Expense with original proof',receipt_url:file.fileUrl});assert.equal(expense.status,201);
    const metadata=await f.database.query('SELECT * FROM files ORDER BY id');
    for(const route of [`/api/payments/${f.payment.id}/receipt.pdf`,`/api/expenses/${expense.body.data.id}/receipt.pdf`]){
      const result=await f.app.fetch(route,{headers:{'X-Community-ID':f.community}});assert.equal(result.status,200);assert.notDeepEqual(Buffer.from(await result.arrayBuffer()),original);
    }
    const downloaded=await f.app.fetch(file.fileUrl,{headers:{'X-Community-ID':f.community}});assert.equal(downloaded.status,200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),original);assert.deepEqual(await f.database.query('SELECT * FROM files ORDER BY id'),metadata);
  }finally{await f?.close();await rm(directory,{recursive:true,force:true});if(previous===undefined)delete process.env.UPLOAD_DIR;else process.env.UPLOAD_DIR=previous;}
});
