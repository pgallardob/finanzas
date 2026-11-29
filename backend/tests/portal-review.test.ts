import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });
async function fixture(withBrowser = true, fixedTime?: string) {
  const previousUploads = process.env.UPLOAD_DIR; const directory = await mkdtemp(path.join(process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir(), 'portal-review-'));
  process.env.UPLOAD_DIR = directory;
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Portal review community', type: 'houses', unit_count: 12 }); assert.equal(configured.status, 200);
  const community = configured.body.data.community.id; const units = configured.body.data.units;
  const request = async (url: string, method = 'GET', data?: unknown) => {
    const response = await app.fetch(url, { method, headers: { 'X-Community-ID': community, 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) }); return { status: response.status, body: await response.json() };
  };
  const charges = [];
  for (const [index, amount] of [[0,10000],[1,20000],[2,999999]]) {
    const charge = await request('/api/charges', 'POST', { property_id: units[index].id, period: '2099-01', due_date: '2099-01-31', amount }); assert.equal(charge.status, 201); charges.push(charge.body.data);
  }
  const email = randomUUID() + '@example.invalid'; const password = 'Portal-review-initial-2026';
  const created = await request('/api/users', 'POST', { full_name: 'Portal resident', email, password, role: 'user', community_ids: [community], property_ids: [units[0].id,units[1].id,units[9].id] }); assert.equal(created.status, 201);
  const login = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); assert.equal(login.status, 200); const initial = await login.json();
  const changed = await fetch(app.base + '/api/auth/change-password', { method: 'POST', headers: { Cookie: login.headers.get('set-cookie')!.split(';')[0], 'X-CSRF-Token': initial.data.csrfToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: password, newPassword: 'Portal-review-personal-2026' }) }); assert.equal(changed.status, 200);
  const cookie = changed.headers.get('set-cookie')!.split(';')[0];
  const context = withBrowser ? await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' }) : null;
  if (context) { const [name,value] = cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]); await context.route('https://**/*', route => route.abort()); }
  const page = context ? await context.newPage() : null;
  if (fixedTime) await page!.clock.setFixedTime(new Date(fixedTime));
  const goto = async () => { await page!.goto(app.base + '/pages/portal.html?community_id=' + community); await page!.waitForLoadState('networkidle'); };
  return { database, app, community, units, charges, request, directory, userId: created.body.data.id, context, page: page!, goto, close: async () => {
    await context?.close(); await app.close(); await database.close(); await rm(directory, { recursive: true, force: true });
    if (previousUploads === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = previousUploads;
  } };
}
async function snapshot(f: Awaited<ReturnType<typeof fixture>>) {
  return Promise.all(['profiles','profile_properties','profile_communities','charges','payments','payment_details','files','certificates','audit_logs'].map(table => f.database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));
}
async function fillPayment(f: Awaited<ReturnType<typeof fixture>>, receipt = false) {
  await f.page.locator('#myProperty').selectOption(f.units[0].id); await f.page.locator('#myAmount').fill('4321'); await f.page.locator('#myMethod').selectOption('efectivo');
  await f.page.locator('#myPaymentDate').fill('2099-01-10'); await f.page.locator('#myReference').fill('Resident payment reference'); await f.page.locator('#myChargeChoices input').check();
  if (receipt) await f.page.locator('#myReceipt').setInputFiles({ name: 'receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nPortal review receipt\n%%EOF') });
}
test('charges stay discoverable while folded and clearing a payment removes only the complete local draft', {skip:!chromePath}, async()=>{
  const f=await fixture(true,'2026-11-25T01:30:00Z');let writes=0;
  try{
    await f.goto();const before=await snapshot(f);f.page.on('request',request=>{if(!['GET','HEAD','OPTIONS'].includes(request.method()))writes++;});
    assert.equal(await f.page.locator('#myChargesDisclosure').getAttribute('open'),null);assert.equal(await f.page.locator('#myChargesCount').innerText(),'2');assert.equal(await f.page.locator('#myChargesDisclosure>summary').isVisible(),true);
    await f.page.locator('#myChargesDisclosure>summary').click();assert.equal(await f.page.locator('#myChargesBody').isVisible(),true);await f.page.locator('#refreshPortalBtn').click();await f.page.waitForFunction(()=>document.getElementById('portalDataNotice')?.dataset.state==='ready');assert.equal(await f.page.locator('#myChargesDisclosure').getAttribute('open'),'');
    await fillPayment(f,true);const storage=await f.page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage).sort()));assert.equal(await f.page.locator('#clearPortalPaymentBtn').getAttribute('type'),'button');await f.page.locator('#clearPortalPaymentBtn').click();
    for(const id of ['myProperty','myAmount','myMethod','myReference'])assert.equal(await f.page.locator('#'+id).inputValue(),'');
    assert.equal(await f.page.locator('#myPaymentDate').inputValue(),'2026-11-24');assert.equal(await f.page.locator('#myReceipt').evaluate((input:HTMLInputElement)=>input.files!.length),0);assert.equal(await f.page.locator('#myChargeChoices input').count(),0);
    assert.equal(await f.page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage).sort())),storage);assert.deepEqual(await snapshot(f),before);assert.equal(writes,0);assert.equal(await f.page.locator('#myBalance').innerText(),'$30.000');
    for(const width of [320,390,768,1280]){await f.page.setViewportSize({width,height:844});assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      for(const selector of ['#myChargesDisclosure>summary','#clearPortalPaymentBtn']){const control=f.page.locator(selector);await control.evaluate(node=>node.scrollIntoView({block:'center'}));const bounds=await control.evaluate(node=>{const r=node.getBoundingClientRect();const target=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{height:r.height,clear:!!target&&(target===node||node.contains(target))};});assert.ok(bounds.height>=44);assert.equal(bounds.clear,true);}
    }
  }finally{await f.close();}
});
test('clearing an uncertain payment retains the operation key and the same draft can still confirm one original payment', {skip:!chromePath},async()=>{
  const f=await fixture();const keys:string[]=[];
  try{
    await f.goto();await fillPayment(f);await f.page.route('**/api/portal/payments',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}keys.push(route.request().headers()['idempotency-key']);if(keys.length===1){await route.fetch();await route.abort('failed');}else await route.continue();});
    await f.page.locator('#submitPortalPaymentBtn').click();await f.page.waitForFunction(()=>document.getElementById('portalPaymentError')?.textContent?.includes('Reintente este mismo'));
    const storage=await f.page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage).sort()));await f.page.locator('#clearPortalPaymentBtn').click();assert.equal(await f.page.locator('#myAmount').inputValue(),'');assert.equal(await f.page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage).sort())),storage);assert.equal(await f.page.locator('#portalOperationNotice').getAttribute('data-state'),'warning');assert.match(await f.page.locator('#portalPaymentError').innerText(),/Reintente este mismo/);
    await f.goto();await fillPayment(f);await f.page.locator('#clearPortalPaymentBtn').click();assert.equal(await f.page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage).sort())),storage,'A key retained before reload must not be discarded by Clear');
    await fillPayment(f);await f.page.locator('#submitPortalPaymentBtn').click();await f.page.waitForFunction(()=>document.getElementById('myPaymentsBody')?.textContent?.includes('4.321'));
    assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count,1);
  }finally{await f.close();}
});
test('clear cannot discard a draft while its payment request is in flight', {skip:!chromePath},async()=>{
  const f=await fixture();let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});let started!:()=>void;const waiting=new Promise<void>(resolve=>{started=resolve;});
  try{
    await f.goto();await fillPayment(f);await f.page.route('**/api/portal/payments',async route=>{if(route.request().method()==='POST'){started();await held;}await route.continue();});await f.page.locator('#submitPortalPaymentBtn').click();await waiting;
    assert.equal(await f.page.locator('#clearPortalPaymentBtn').isDisabled(),true);await f.page.locator('#clearPortalPaymentBtn').evaluate(button=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));
    assert.equal(await f.page.locator('#myAmount').inputValue(),'4321');assert.equal(await f.page.locator('#myProperty').inputValue(),f.units[0].id);assert.equal(await f.page.locator('#myReference').inputValue(),'Resident payment reference');release();
    await f.page.waitForFunction(()=>document.getElementById('myPaymentsBody')?.textContent?.includes('4.321'));assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count,1);
  }finally{release();await f.close();}
});
test('initial failed portal reads are explicit, keep balances unknown and recover without enabling an unverified payment', { skip: !chromePath }, async () => {
  const f = await fixture(); let fail = true;
  try {
    const before = await snapshot(f); await f.page.route('**/api/portal/charges', route => fail ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated portal read unavailable' }) }) : route.continue());
    await f.goto(); assert.equal(await f.page.locator('#portalDataNotice').count(), 1); assert.equal(await f.page.locator('#portalDataNotice').getAttribute('data-state'), 'error');
    assert.equal(await f.page.locator('#myBalance').innerText(), '—'); assert.equal(await f.page.locator('#portalPaymentForm button[type="submit"]').isDisabled(), true); assert.equal(await f.page.locator('#refreshPortalBtn').isEnabled(), true);
    fail = false; await f.page.locator('#refreshPortalBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#myBalance').innerText(), '$30.000'); assert.doesNotMatch(await f.page.locator('#myChargesBody').innerText(), /999\.999/); assert.deepEqual(await snapshot(f), before);
  } finally { await f.close(); }
});
test('portal refresh preserves the complete payment draft and sorts selectors naturally without selecting financial defaults', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  try {
    await f.goto(); const options = await f.page.locator('#myProperty option').allTextContents(); assert.deepEqual(options.map(option=>option.split(' — ')[0]), ['Seleccione una opción','1','2','10']);
    assert.ok(options.slice(1).every(option=>option.includes('Ocupación sin especificar')&&option.includes('Situación comercial sin especificar')));assert.equal(await f.page.locator('#myMethod').inputValue(), '');
    await fillPayment(f, true); await f.page.route('**/api/portal/properties', async route => { await held; await route.continue(); });
    await f.page.locator('#refreshPortalBtn').click(); await f.page.locator('#myReference').fill('Edited during refresh'); release();
    await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state === 'ready'); assert.equal(await f.page.locator('#myProperty').inputValue(), f.units[0].id); assert.equal(await f.page.locator('#myAmount').inputValue(), '4321');
    assert.equal(await f.page.locator('#myMethod').inputValue(), 'efectivo'); assert.equal(await f.page.locator('#myPaymentDate').inputValue(), '2099-01-10'); assert.equal(await f.page.locator('#myReference').inputValue(), 'Edited during refresh'); assert.equal(await f.page.locator('#myChargeChoices input').isChecked(), true);
    assert.equal(await f.page.locator('#myReceipt').evaluate((input: HTMLInputElement) => input.files![0].name), 'receipt.pdf'); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 0);
  } finally { release(); await f.close(); }
});
test('failed refresh marks the last portal snapshot unverified and denial clears personal rows and the receipt draft', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await fillPayment(f, true); assert.equal(await f.page.locator('#refreshPortalBtn').count(), 1);
    await f.page.route('**/api/portal/charges', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated stale portal snapshot' }) }));
    await f.page.locator('#refreshPortalBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state === 'error'); assert.equal(await f.page.locator('#myBalance').innerText(), '$30.000'); assert.equal(await f.page.locator('#portalPaymentForm button[type="submit"]').isDisabled(), true);
    await f.page.unroute('**/api/portal/charges'); await f.page.route('**/api/portal/properties', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated portal access removed' }) }));
    await f.page.locator('#refreshPortalBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalNotice')?.textContent?.includes('autorización'));
    assert.equal(await f.page.locator('#myBalance').innerText(), '—'); assert.equal(await f.page.locator('#myProperty option').count(), 1); assert.equal(await f.page.locator('#myAmount').inputValue(), ''); assert.equal(await f.page.locator('#myReceipt').evaluate((input: HTMLInputElement) => input.files!.length), 0); assert.doesNotMatch(await f.page.locator('#myChargesBody').innerText(), /10\.000|20\.000/);
  } finally { await f.close(); }
});
test('the portal initial payment date is local and is not overwritten by a read refresh', { skip: !chromePath }, async () => {
  const f = await fixture(true, '2026-11-25T01:30:00Z');
  try {
    await f.goto(); assert.equal(await f.page.locator('#myPaymentDate').inputValue(), '2026-11-24');
    await f.page.locator('#myPaymentDate').fill('2026-11-20'); await f.page.locator('#refreshPortalBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state === 'ready'); assert.equal(await f.page.locator('#myPaymentDate').inputValue(), '2026-11-20');
  } finally { await f.close(); }
});
test('a keyed payment receipt upload confirms the same private file and refuses changed bytes without creating another file', async () => {
  const f = await fixture(false);
  try {
    const key = randomUUID(); const upload = async (letter: string) => {
      const body = new FormData(); body.set('folder', 'receipts'); body.set('file', new Blob([`%PDF-1.7\nPortal receipt ${letter}\n%%EOF`], { type: 'application/pdf' }), 'receipt.pdf');
      const response = await f.app.fetch('/api/upload', { method: 'POST', headers: { 'X-Community-ID': f.community, 'Idempotency-Key': key }, body }); return { status: response.status, body: await response.json() };
    };
    const first = await upload('A'); assert.equal(first.status, 201); const repeated = await upload('A'); assert.equal(repeated.status, 201); assert.equal(repeated.body.fileId, first.body.fileId); assert.equal((await upload('B')).status, 409);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1);
  } finally { await f.close(); }
});

test('overlapping portal refreshes use one read flight and never change stored business data', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let reads = 0;
  try {
    await f.goto(); const before = await snapshot(f); await f.page.route('**/api/portal/properties', async route => { reads++; await held; await route.continue(); });
    await f.page.locator('#refreshPortalBtn').click(); assert.equal(await f.page.locator('#submitPortalPaymentBtn').isDisabled(), true);
    await f.page.evaluate(() => { for (let n = 0; n < 3; n++) document.getElementById('refreshPortalBtn')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    release(); await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state === 'ready'); assert.equal(reads, 1); assert.deepEqual(await snapshot(f), before);
  } finally { release(); await f.close(); }
});
test('a lost receipt-upload response is retried with one file and one pending payment rather than an orphan duplicate', { skip: !chromePath }, async () => {
  const f = await fixture(); let uploads = 0; let payments = 0;
  try {
    await f.goto(); await fillPayment(f, true);
    await f.page.route('**/api/upload', async route => { uploads++; if (uploads === 1) { await route.fetch(); await route.abort('failed'); } else await route.continue(); });
    f.page.on('request', request => { if (new URL(request.url()).pathname === '/api/portal/payments' && request.method() === 'POST') payments++; });
    await f.page.locator('#submitPortalPaymentBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalPaymentError')?.textContent?.includes('Reintente este mismo'));
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1); assert.equal(payments, 0);
    await f.page.locator('#submitPortalPaymentBtn').click(); await f.page.waitForFunction(() => document.getElementById('myPaymentsBody')?.textContent?.includes('4.321'));
    assert.equal(uploads, 2); assert.equal(payments, 1); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
    assert.equal((await f.database.query('SELECT status FROM payments'))[0].status, 'pending'); assert.equal((await f.request('/api/charges/' + f.charges[0].id)).body.data.balance, 10000);
  } finally { await f.close(); }
});
test('an incomplete successful payment response keeps its operation key across reload until a genuine replay confirms the same payment', { skip: !chromePath }, async () => {
  const f = await fixture(); const keys: string[] = [];
  try {
    await f.goto(); await fillPayment(f);
    await f.page.route('**/api/portal/payments', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) { await route.fetch(); await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ success: true, data: { status: 'pending' } }) }); } else await route.continue();
    });
    await f.page.locator('#submitPortalPaymentBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalPaymentError')?.textContent?.includes('confirmación completa'));
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
    await f.goto(); await fillPayment(f); await f.page.locator('#submitPortalPaymentBtn').click(); await f.page.waitForFunction(() => document.getElementById('myPaymentsBody')?.textContent?.includes('4.321'));
    assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
  } finally { await f.close(); }
});
test('a confirmed payment remains successful when the subsequent portal read fails and no duplicate is submitted', { skip: !chromePath }, async () => {
  const f = await fixture(); let submitted = false; let posts = 0;
  try {
    await f.goto(); await fillPayment(f);
    await f.page.route('**/api/portal/payments', async route => {
      if (route.request().method() === 'POST') { submitted = true; posts++; await route.continue(); }
      else if (submitted) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated failed post-payment read' }) }); else await route.continue();
    });
    await f.page.locator('#submitPortalPaymentBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state === 'error');
    assert.equal(await f.page.locator('#portalOperationNotice').getAttribute('data-state'), 'success'); assert.match(await f.page.locator('#portalOperationNotice').innerText(), /Pago informado correctamente/); assert.equal(await f.page.locator('#submitPortalPaymentBtn').isDisabled(), true);
    assert.equal(posts, 1); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1);
  } finally { await f.close(); }
});
test('withdrawn unit access removes its draft and receipt instead of selecting another unit or changing records', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await fillPayment(f, true);
    await f.database.query('DELETE FROM profile_properties WHERE profile_id=$1 AND property_id=$2', [f.userId,f.units[0].id]);
    await f.page.locator('#refreshPortalBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#myProperty').inputValue(), ''); assert.equal(await f.page.locator('#myAmount').inputValue(), ''); assert.equal(await f.page.locator('#myReceipt').evaluate((input: HTMLInputElement) => input.files!.length), 0); assert.equal(await f.page.locator('#myBalance').innerText(), '$20.000');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 0); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 0);
  } finally { await f.close(); }
});
test('a malformed successful response containing an unassigned charge never becomes a displayed zero or foreign balance', { skip: !chromePath }, async () => {
  const f = await fixture(); let mode = 'foreign';
  try {
    await f.page.route('**/api/portal/charges', async route => {
      const response = await route.fetch(); const body = await response.json();
      if (mode === 'foreign') body.data.push({ ...f.charges[2], unit_number: 'Neighbour private unit', status: 'pending', paid_amount: 0 });
      else if (mode === 'unknown-status') body.data[0].status = 'constructor'; else body.data[0].balance = 0;
      await route.fulfill({ response, body: JSON.stringify(body) });
    });
    await f.goto(); assert.equal(await f.page.locator('#portalDataNotice').getAttribute('data-state'), 'error'); assert.equal(await f.page.locator('#myBalance').innerText(), '—'); assert.doesNotMatch(await f.page.locator('#myChargesBody').innerText(), /999\.999|Neighbour/); assert.equal(await f.page.locator('#submitPortalPaymentBtn').isDisabled(), true);
    for (mode of ['unknown-status','incorrect-balance']) {
      await f.page.locator('#refreshPortalBtn').click(); await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state !== 'loading');
      assert.equal(await f.page.locator('#portalDataNotice').getAttribute('data-state'),'error', mode); assert.equal(await f.page.locator('#myBalance').innerText(),'—', mode); assert.equal(await f.page.locator('#submitPortalPaymentBtn').isDisabled(),true);
    }
  } finally { await f.close(); }
});
test('a missing private receipt reports a local download error without leaving the portal or changing its payment', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    await f.goto(); await fillPayment(f, true); await f.page.locator('#submitPortalPaymentBtn').click(); await f.page.waitForFunction(() => document.getElementById('myPaymentsBody')?.textContent?.includes('4.321')); const url = f.page.url(); const before = await snapshot(f);
    await f.page.route('**/uploads/receipts/**', route => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'No se encontró el comprobante privado' }) }));
    await f.page.locator('#myPaymentsDisclosure > summary').click();
    await f.page.getByRole('button', { name: 'Adjunto original', exact: true }).click(); await f.page.waitForFunction(() => document.getElementById('documentPreviewStatus')?.dataset.state === 'error'); assert.equal(f.page.url(), url); assert.deepEqual(await snapshot(f), before);
  } finally { await f.close(); }
});

test('the portal preserves canonical legacy balances even when recorded approved allocations exceed a charge total', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    const [payment] = await f.database.query("INSERT INTO payments(property_id,amount,status) VALUES($1,15000,'approved') RETURNING id", [f.units[0].id]);
    await f.database.query('INSERT INTO payment_details(payment_id,charge_id,amount) VALUES($1,$2,15000)', [payment.id,f.charges[0].id]); const before = await snapshot(f);
    await f.goto(); assert.equal(await f.page.locator('#portalDataNotice').getAttribute('data-state'), 'ready'); assert.equal(await f.page.locator('#myBalance').innerText(), '$20.000');
    await f.page.locator('#myChargesDisclosure>summary').click();
    const row = f.page.locator('#myChargesBody tr').filter({ has: f.page.locator('td', { hasText: '$15.000' }) }); assert.equal(await row.count(), 1); assert.match(await row.innerText(), /Pagado/); assert.deepEqual(await snapshot(f), before);
  } finally { await f.close(); }
});

test('the portal locks the selected community during hashing, upload and post-save reads without duplicate effects', { skip: !chromePath }, async () => {
  const f = await fixture(); let releaseUpload!: () => void; let releaseRead!: () => void;
  const uploadHeld = new Promise<void>(resolve => { releaseUpload = resolve; }); const readHeld = new Promise<void>(resolve => { releaseRead = resolve; });
  let uploadStarted!: () => void; let readStarted!: () => void; const uploading = new Promise<void>(resolve => { uploadStarted = resolve; }); const refreshing = new Promise<void>(resolve => { readStarted = resolve; }); let submitted = false;
  try {
    const next = await f.request('/api/communities', 'POST', { name: 'Other portal community', type: 'houses', unit_count: 1 }); assert.equal(next.status, 201); const other = next.body.data.community.id;
    assert.equal((await f.app.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    await f.database.query('INSERT INTO profile_communities(profile_id,community_id) VALUES($1,$2)', [f.userId,other]); await f.goto(); await fillPayment(f, true);
    await f.page.evaluate(`(() => {
      const original = SubtleCrypto.prototype.digest;
      let release; const hold = new Promise(resolve => { release = resolve; });
      window.__releasePortalHash = release;
      SubtleCrypto.prototype.digest = async function(...args) { await hold; return original.apply(this,args); };
    })()`);
    await f.page.route('**/api/upload', async route => { uploadStarted(); await uploadHeld; await route.continue(); });
    await f.page.route('**/api/portal/payments', async route => { if (route.request().method() === 'POST') submitted = true; else if (submitted) { readStarted(); await readHeld; } await route.continue(); });
    const url = f.page.url(); await f.page.locator('#submitPortalPaymentBtn').click();
    const cannotSwitch = async () => {
      await f.page.locator('#workingCommunity').selectOption(other); assert.equal(f.page.url(), url); assert.equal(await f.page.locator('#workingCommunity').inputValue(), f.community);
      assert.equal(await f.page.locator('#myAmount').isDisabled(), true); assert.equal(await f.page.locator('#refreshPortalBtn').isDisabled(), true);
      assert.match(await f.page.locator('body').innerText(), /Espere a que termine la operación/);
    };
    await cannotSwitch(); await f.page.evaluate('window.__releasePortalHash()'); await uploading; await cannotSwitch(); releaseUpload(); await refreshing; await cannotSwitch(); releaseRead();
    await f.page.waitForFunction(() => document.getElementById('portalDataNotice')?.dataset.state === 'ready' && !(document.getElementById('myAmount') as HTMLInputElement)?.disabled);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM payments'))[0].count, 1); assert.equal((await f.database.query('SELECT count(*)::int AS count FROM files'))[0].count, 1); assert.equal(await f.page.locator('#workingCommunity').inputValue(), f.community);
  } finally { releaseUpload(); releaseRead(); await f.close(); }
});

test('private portal downloads preserve original bytes, coalesce repeat clicks and keep certificate titles inert', { skip: !chromePath }, async () => {
  const f = await fixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let requests = 0;
  try {
    const bytes = Buffer.from('%PDF-1.7\nOriginal private portal certificate\n%%EOF'); const body = new FormData(); body.set('folder','certificates'); body.set('file', new Blob([bytes], { type:'application/pdf' }), 'original.pdf');
    const upload = await f.app.fetch('/api/upload', { method:'POST', headers:{ 'X-Community-ID':f.community, 'Idempotency-Key':randomUUID() }, body }); assert.equal(upload.status,201); const file = await upload.json();
    const title = '<img src=x onerror="window.__portalTitleExecuted=1">'; const created = await f.request('/api/certificates','POST',{ property_id:f.units[0].id, file_id:file.fileId, certificate_type:'residency', title }); assert.equal(created.status,201);
    await f.goto(); await f.page.locator('#myCertificatesDisclosure > summary').click(); const before = await snapshot(f); assert.match(await f.page.locator('#myCertificates').innerText(), /<img src=x/); assert.equal(await f.page.evaluate('window.__portalTitleExecuted'), undefined);
    await f.page.route('**/api/portal/certificates/*/download*', async route => { requests++; assert.equal(route.request().headers()['x-community-id'], f.community); assert.equal(new URL(route.request().url()).searchParams.get('community_id'),f.community); await held; await route.continue(); });
    const downloadPromise = f.page.waitForEvent('download'); await f.page.getByRole('button',{ name:'Descargar PDF', exact:true }).click();
    await f.page.locator('#myCertificates button[data-portal-document]').evaluate(button => { for (let i=0;i<3;i++) button.dispatchEvent(new MouseEvent('click',{ bubbles:true })); }); release(); const download = await downloadPromise; const stream = await download.createReadStream(); const chunks = []; for await (const chunk of stream!) chunks.push(chunk);
    assert.deepEqual(Buffer.concat(chunks),bytes); assert.equal(await download.failure(),null); assert.equal(requests,1); assert.deepEqual(await snapshot(f),before);
  } finally { release(); await f.close(); }
});

test('opening Mi cuenta as superadmin never invents resident grants or exposes unassigned community charges', { skip: !chromePath }, async () => {
  const f = await fixture();
  try {
    const [name,value] = f.app.cookie.split('='); await f.context!.clearCookies(); await f.context!.addCookies([{ name,value,url:f.app.base,httpOnly:true,sameSite:'Lax' }]); const before = await snapshot(f);
    await f.goto(); assert.equal(await f.page.locator('#portalDataNotice').getAttribute('data-state'),'ready'); assert.equal(await f.page.locator('#myBalance').innerText(),'$0');
    assert.match(await f.page.locator('#portalNotice').innerText(),/no tiene unidades asignadas/); assert.equal(await f.page.locator('#myProperty option').count(),1); assert.equal(await f.page.locator('#submitPortalPaymentBtn').isDisabled(),true); assert.equal(await f.page.locator('#portalBackBtn').isVisible(),true); assert.deepEqual(await snapshot(f),before);
  } finally { await f.close(); }
});
