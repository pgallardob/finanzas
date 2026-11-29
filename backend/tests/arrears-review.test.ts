import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });

async function fixture() {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Arrears review fixture', type: 'houses', unit_count: 12 }); assert.equal(configured.status, 200);
  const community = configured.body.data.community.id; const units = configured.body.data.units;
  async function request(url: string, method = 'GET', input?: unknown, scope = community) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': scope }, body: input === undefined ? undefined : JSON.stringify(input) });
    return { status: response.status, body: await response.json() };
  }
  const owner = await request('/api/owners', 'POST', { rut: 'arrears-fixture-owner', full_name: 'Óscar "Fixture" <img src=x onerror="window.__arrearsXss=1">',
    phone: '=1+1', email: 'fixture@example.invalid', property_ids: units.slice(0, 11).map((p: any) => p.id) }); assert.equal(owner.status, 201, JSON.stringify(owner.body));
  const charges = [];
  for (let index = 0; index < units.length; index++) {
    const charge = await request('/api/charges', 'POST', { property_id: units[index].id, period: '2025-01', amount: (index + 1) * 1000, due_date: '2025-01-31' });
    assert.equal(charge.status, 201); charges.push(charge.body.data);
  }
  assert.equal((await request('/api/charges', 'POST', { property_id: units[0].id, period: '2025-02', amount: 500, due_date: '2025-02-28' })).status, 201);
  const approved = await request('/api/payments', 'POST', { property_id: units[0].id, amount: 500, payment_date: '2025-02-01', details: [{ charge_id: charges[0].id, amount: 300 }] }); assert.equal(approved.status, 201);
  assert.equal((await request('/api/payments/' + approved.body.data.id + '/approve', 'POST')).status, 200);
  assert.equal((await request('/api/payments', 'POST', { property_id: units[1].id, amount: 1000, details: [{ charge_id: charges[1].id, amount: 1000 }] })).status, 201);
  const ledger = async () => (await request('/api/charges')).body.data.map((c: any) => [c.id, c.total, c.paid_amount, c.balance, c.status]).sort();
  return { database, app, community, units, request, ledger, close: async () => { await app.close(); await database.close(); } };
}

async function pageFixture(open = true) {
  const f = await fixture(); const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago', acceptDownloads: true });
  const [name, value] = f.app.cookie.split('='); await context.addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage(); const writes: string[] = [];
  context.on('request', request => { if (request.url().startsWith(f.app.base + '/api/') && !['GET','HEAD','OPTIONS'].includes(request.method())) writes.push(request.method()); });
  const goto = async () => {
    await page.goto(f.app.base + '/pages/morosidad.html?community_id=' + f.community);
    await page.waitForFunction("typeof allArrears !== 'undefined' && allArrears.length === 12");
  };
  if (open) await goto();
  return { ...f, context, page, writes, goto, close: async () => { await context.close(); await f.close(); } };
}

test('canonical arrears preserve remaining-debt rules, count overdue periods and ignore pending/unallocated money', async () => {
  const f = await fixture();
  try {
    const all = await f.request('/api/arrears'); assert.equal(all.status, 200);
    assert.equal(all.body.data.total_debtors, 12); assert.equal(all.body.data.total_debt, 78200);
    assert.equal(all.body.data.arrears.find((p: any) => p.property_id === f.units[0].id).total_debt, 1200);
    assert.equal(all.body.data.arrears.find((p: any) => p.property_id === f.units[1].id).total_debt, 2000);
    const two = await f.request('/api/arrears?minMonths=2&sortBy=debt'); assert.equal(two.body.data.arrears.length, 1);
    assert.equal(two.body.data.arrears[0].property_id, f.units[0].id);
    assert.equal((await f.request('/api/arrears?minMonths=0')).status, 400);
    assert.equal((await f.request('/api/arrears?sortBy=invalid')).status, 400);
    assert.equal((await f.request('/api/arrears/property/' + f.units[0].id)).body.data.total_debt, 1200);
  } finally { await f.close(); }
});

test('arrears refresh preserves search, can widen a previously narrowed minimum, and retains data after an error', { skip: !chromePath }, async () => {
  const f = await pageFixture();
  try {
    await f.page.locator('#filterText').fill('12'); await f.page.evaluate(() => (window as any).applyFilters());
    assert.equal(await f.page.locator('#arrearsTableBody tr').count(), 1);
    assert.equal(await f.page.locator('#totalDebtors').innerText(), '12', 'The explicitly community-wide summary must not change with a local text filter');
    await f.page.evaluate(() => (window as any).loadArrears());
    assert.equal(await f.page.locator('#arrearsTableBody tr').count(), 1, 'Refresh must keep the visible text filter applied');
    await f.page.locator('#filterText').fill(''); await f.page.locator('#filterMonths').selectOption('2'); await f.page.evaluate(() => (window as any).applyFilters());
    await f.page.evaluate(() => (window as any).loadArrears());
    await f.page.locator('#filterMonths').selectOption('1'); await f.page.evaluate(() => (window as any).applyFilters());
    assert.match(await f.page.locator('#paginationInfo').innerText(), /12/);
    let fail = true; let calls = 0;
    await f.page.route('**/api/arrears?*', async route => { calls++; if (fail) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated arrears outage' }) }); else await route.continue(); });
    const before = await f.ledger();
    await f.page.evaluate(() => (window as any).loadArrears());
    assert.equal(await f.page.locator('#arrearsStatus').getAttribute('data-state'), 'error');
    assert.equal(await f.page.locator('#arrearsTableBody tr').count(), 10);
    assert.equal(await f.page.locator('#exportArrearsBtn').isDisabled(), true);
    fail = false; calls = 0;
    await f.page.evaluate(async () => { const app = window as any; await Promise.all([app.loadArrears(), app.loadArrears(), app.loadArrears()]); });
    assert.equal(calls, 1); assert.equal(await f.page.locator('#arrearsStatus').getAttribute('data-state'), 'ready');
    assert.deepEqual(await f.ledger(), before); assert.deepEqual(f.writes, []);
  } finally { await f.close(); }
});

test('arrears print and CSV include every filtered row, omit actions and safely handle a blocked print window', { skip: !chromePath }, async () => {
  const f = await pageFixture();
  try {
    await f.page.evaluate(`(() => {
      window.__printed = []; window.__reportToasts = [];
      window.showToast = message => window.__reportToasts.push(message);
      window.open = () => { let html = ''; return { document: { write: value => { html += value; }, close() {} },
        focus() {}, print: () => window.__printed.push(html), closed: false }; };
      window.printData(); window.printData(); window.printData();
    })()`);
    await f.page.waitForFunction(() => (window as any).__printed.length === 1);
    const printed = await f.page.evaluate(() => { const html = (window as any).__printed[0]; const doc = new DOMParser().parseFromString(html, 'text/html');
      return { count: doc.querySelectorAll('tbody tr').length, buttons: doc.querySelectorAll('button,[onclick]').length, text: doc.body.textContent }; });
    assert.equal(printed.count, 12); assert.equal(printed.buttons, 0); assert.match(printed.text!, /Óscar/);
    await f.page.evaluate('window.open = () => null; window.printData();');
    await f.page.waitForFunction(() => (window as any).__reportToasts.some((text: string) => text.includes('ventana')));
    let downloads = 0; f.page.on('download', () => downloads++); const downloading = f.page.waitForEvent('download');
    await f.page.evaluate(() => { const app = window as any; app.exportData(); app.exportData(); app.exportData(); });
    const download = await downloading; const csv = await readFile((await download.path())!, 'utf8');
    await f.page.waitForFunction(() => !(document.getElementById('exportArrearsBtn') as HTMLButtonElement).disabled);
    assert.equal(downloads, 1); assert.equal(csv.charCodeAt(0), 0xfeff); assert.equal(csv.trim().split('\n').length, 13);
    assert.match(csv, /"Unidad"/); assert.match(csv, /'=1\+1/); assert.match(csv, /""Fixture""/); assert.deepEqual(f.writes, []);
  } finally { await f.close(); }
});

test('arrears detail is accessible, keeps escaped contacts, restores focus and never pretends to send notifications', { skip: !chromePath }, async () => {
  const f = await pageFixture();
  try {
    const before = await f.ledger(); const trigger = f.page.locator('#arrearsTableBody button[title="Ver detalle"]').first();
    assert.equal(await f.page.locator('#detailModal').getAttribute('role'), 'dialog');
    await trigger.click(); await f.page.waitForSelector('#detailModal.active');
    assert.match(await f.page.locator('#detailContent').innerText(), /Unidad/);
    assert.equal(await f.page.evaluate(() => (window as any).__arrearsXss), undefined);
    assert.equal(await f.page.locator('button[onclick="sendNotification()"]').isEnabled(), true);
    await f.page.locator('button[onclick="sendNotification()"]').click();
    await f.page.waitForFunction(() => document.getElementById('arrearsNoticeStatus')?.textContent?.includes('ficticio'));
    assert.equal(await f.page.locator('#sendArrearsNoticeBtn').isDisabled(), true);
    assert.equal(await f.page.locator('#arrearsNoticePreview img').count(), 0);
    await f.page.keyboard.press('Escape'); assert.equal(await f.page.locator('#detailModal').isVisible(), true);
    await f.page.keyboard.press('Escape'); assert.equal(await f.page.locator('#detailModal').evaluate(node => node.classList.contains('active')), false);
    assert.equal(await f.page.evaluate(() => document.body.style.overflow), '');
    assert.equal(await trigger.evaluate(node => document.activeElement === node), true);
    await trigger.click(); await f.page.locator('#detailModal').click({ position: { x: 1, y: 1 } });
    assert.equal(await f.page.evaluate(() => document.body.style.overflow), '');
    assert.deepEqual(await f.ledger(), before); assert.deepEqual(f.writes, []);
  } finally { await f.close(); }
});

test('a first arrears read failure shows unavailable data rather than a zero debt and retries without writes', { skip: !chromePath }, async () => {
  const f = await pageFixture(false);
  try {
    let fail = true;
    await f.page.route('**/api/arrears?*', route => fail ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated initial outage' }) }) : route.continue());
    await f.page.goto(f.app.base + '/pages/morosidad.html?community_id=' + f.community);
    await f.page.waitForFunction(() => document.getElementById('arrearsStatus')?.dataset.state === 'error');
    assert.equal(await f.page.locator('#totalDebt').innerText(), '—'); assert.equal(await f.page.locator('#printArrearsBtn').isDisabled(), true);
    fail = false; await f.page.locator('#retryArrearsBtn').click();
    await f.page.waitForFunction(() => document.getElementById('arrearsStatus')?.dataset.state === 'ready');
    assert.equal(await f.page.locator('#totalDebtors').innerText(), '12'); assert.deepEqual(f.writes, []);
  } finally { await f.close(); }
});

test('arrears browser tabs and reports remain in their selected communities with identical unit labels', { skip: !chromePath }, async () => {
  const f = await pageFixture(); let second: Page | undefined;
  try {
    const added = await f.request('/api/communities', 'POST', { name: 'Independent arrears fixture', type: 'houses', unit_count: 2 }); assert.equal(added.status, 201);
    const other = added.body.data.community.id; assert.equal((await f.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    const unit = (await f.request('/api/properties', 'GET', undefined, other)).body.data[0];
    assert.equal((await f.request('/api/charges', 'POST', { property_id: unit.id, period: '2025-01', amount: 9999, due_date: '2025-01-31' }, other)).status, 201);
    second = await f.context.newPage(); await second.goto(f.app.base + '/pages/morosidad.html?community_id=' + other);
    await second.waitForFunction("typeof allArrears !== 'undefined' && allArrears.length === 1");
    assert.equal(await f.page.evaluate(() => (window as any).AppAuth.communityId), f.community);
    assert.equal(await second.evaluate(() => (window as any).AppAuth.communityId), other);
    assert.equal(await second.locator('#totalDebtors').innerText(), '1'); assert.equal(await f.page.locator('#totalDebtors').innerText(), '12');
    assert.doesNotMatch(await second.locator('#arrearsTableBody').innerText(), /Óscar/);
    assert.equal((await f.request('/api/arrears/property/' + f.units[0].id, 'GET', undefined, other)).status, 404);
    assert.deepEqual(f.writes, []);
  } finally { await second?.close(); await f.close(); }
});

test('arrears as-of date comes from the database and due-today charges do not become overdue early', async () => {
  const f = await fixture();
  try {
    const [{ today, tomorrow }] = await f.database.query('SELECT current_date::text AS today, (current_date+1)::text AS tomorrow');
    assert.equal((await f.request('/api/charges', 'POST', { property_id: f.units[0].id, period: '2099-01', amount: 333, due_date: today })).status, 201);
    assert.equal((await f.request('/api/charges', 'POST', { property_id: f.units[1].id, period: '2099-02', amount: 444, due_date: tomorrow })).status, 201);
    const result = await f.request('/api/arrears?as_of=2099-12-31');
    assert.equal(result.status, 200); assert.equal(result.body.data.as_of, today);
    assert.equal(result.body.data.total_debt, 78200); assert.equal(result.body.data.total_debtors, 12);
    assert.equal((await f.request('/api/arrears/stats')).body.data.as_of, today);
  } finally { await f.close(); }
});

test('RUT selection includes a known owner without arrears and displays the server date without changing balances', { skip: !chromePath }, async () => {
  const f = await pageFixture();
  try {
    const rut = '22.222.222-2'; const unit = f.units[11];
    assert.equal((await f.request('/api/owners', 'POST', { rut, full_name: 'Owner without overdue debt', property_ids: [unit.id] })).status, 201);
    const charge = (await f.request('/api/charges')).body.data.find((c: any) => c.property_id === unit.id);
    const paid = await f.request('/api/payments', 'POST', { property_id: unit.id, amount: charge.balance, details: [{ charge_id: charge.id, amount: charge.balance }] });
    assert.equal(paid.status, 201); assert.equal((await f.request('/api/payments/' + paid.body.data.id + '/approve', 'POST')).status, 200);
    await f.page.evaluate(() => (window as any).loadArrears());
    assert.equal(await f.page.locator('#filterRut').count(), 1); assert.equal(await f.page.locator('#filterRut').inputValue(), '');
    assert.equal(await f.page.locator('#filterRut option').first().innerText(), 'Seleccione una opción');
    const options = await f.page.locator('#filterRut option').evaluateAll(nodes => nodes.map((node: any) => node.value)); assert.equal(options.includes(rut), true);
    await f.page.locator('#filterRut').selectOption('arrears-fixture-owner');
    assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'overdue'); assert.match(await f.page.locator('#paginationInfo').innerText(), /11/);
    const before = await f.ledger(); const [{ today }] = await f.database.query('SELECT current_date::text AS today'); const [year, month, day] = today.split('-');
    await f.page.evaluate(`(() => { const ActualDate = Date; window.Date = class extends ActualDate { constructor(...args) { super(...(args.length ? args : ['2044-09-09T12:00:00Z'])); } }; })()`);
    await f.page.locator('#filterRut').selectOption(rut);
    assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'clear');
    assert.match(await f.page.locator('#rutQueryStatus').innerText(), new RegExp(`no registra morosidades a la fecha ${day}-${month}-${year}`));
    assert.doesNotMatch(await f.page.locator('#rutQueryStatus').innerText(), /2044/);
    assert.equal(await f.page.locator('#arrearsTableBody tr[data-property-id]').count(), 0);
    await f.page.evaluate(() => (window as any).loadArrears()); assert.equal(await f.page.locator('#filterRut').inputValue(), rut);
    assert.equal(await f.page.evaluate(() => (window as any).__arrearsXss), undefined); assert.deepEqual(await f.ledger(), before); assert.deepEqual(f.writes, []);
  } finally { await f.close(); }
});

test('RUT queries never claim no arrears when other filters hide debt or a refresh is loading or failed', { skip: !chromePath }, async () => {
  const f = await pageFixture(); let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  let observed!: () => void; const started = new Promise<void>(resolve => { observed = resolve; });
  try {
    assert.equal(await f.page.locator('#filterRut').count(), 1);
    await f.page.locator('#filterRut').selectOption('arrears-fixture-owner');
    await f.page.locator('#filterMonths').selectOption('12'); await f.page.evaluate(() => (window as any).applyFilters());
    assert.equal(await f.page.locator('#arrearsTableBody tr[data-property-id]').count(), 0);
    assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'overdue');
    assert.match(await f.page.locator('#rutQueryStatus').innerText(), /otros filtros/);
    assert.doesNotMatch(await f.page.locator('#rutQueryStatus').innerText(), /no registra morosidades/);
    await f.page.route('**/api/arrears?*', async route => { observed(); await held; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated RUT refresh outage' }) }); });
    await f.page.evaluate(() => { void (window as any).loadArrears(); }); await started;
    assert.equal(await f.page.locator('#arrearsStatus').getAttribute('data-state'), 'loading');
    assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'unavailable');
    release(); await f.page.waitForFunction(() => document.getElementById('arrearsStatus')?.dataset.state === 'error');
    assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'unavailable');
    assert.doesNotMatch(await f.page.locator('#rutQueryStatus').innerText(), /no registra morosidades/); assert.deepEqual(f.writes, []);
  } finally { release(); await f.close(); }
});

test('RUT directory failures or missing server dates cannot produce a dated debt-free claim', { skip: !chromePath }, async () => {
  const f = await pageFixture();
  try {
    assert.equal((await f.request('/api/owners', 'POST', { rut: '33.333.333-3', full_name: 'Registered owner without units' })).status, 201);
    await f.page.evaluate(() => (window as any).loadArrears());
    assert.equal(await f.page.locator('#filterRut').count(), 1); await f.page.locator('#filterRut').selectOption('33.333.333-3');
    assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'clear');
    await f.page.route('**/api/owners', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Isolated directory outage' }) }));
    await f.page.evaluate(() => (window as any).loadArrears());
    assert.equal(await f.page.locator('#filterRut').isDisabled(), true); assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'unavailable');
    assert.doesNotMatch(await f.page.locator('#rutQueryStatus').innerText(), /no registra morosidades/);
    await f.page.unroute('**/api/owners'); await f.page.evaluate(() => (window as any).loadArrears());
    assert.equal(await f.page.locator('#filterRut').inputValue(), '33.333.333-3');
    await f.page.route('**/api/arrears?*', async route => { const response = await route.fetch(); const body = await response.json(); delete body.data.as_of; await route.fulfill({ response, json: body }); });
    await f.page.evaluate(() => (window as any).loadArrears());
    assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'unavailable');
    await f.page.locator('#filterRut').selectOption('arrears-fixture-owner');
    assert.equal(await f.page.locator('#exportArrearsBtn').isDisabled(), true);
    const attempted = await f.page.evaluate(`(() => { let attempts = 0; window.open = () => { attempts++; return null; };
      URL.createObjectURL = () => { attempts++; throw new Error('Unexpected report'); };
      window.exportData(); window.printData(); return attempts; })()`);
    assert.equal(attempted, 0, 'Unknown RUT/date state must also block direct report handlers'); assert.deepEqual(f.writes, []);
  } finally { await f.close(); }
});

test('RUT choices retain historical debt references and never borrow another community catalog or debt-free result', { skip: !chromePath }, async () => {
  const f = await pageFixture(); let second: Page | undefined;
  try {
    assert.equal(await f.page.locator('#filterRut').count(), 1);
    assert.equal((await f.request('/api/owners/arrears-fixture-owner', 'DELETE')).status, 200);
    await f.page.evaluate(() => (window as any).loadArrears());
    await f.page.locator('#filterRut').selectOption('arrears-fixture-owner'); assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'overdue');
    const added = await f.request('/api/communities', 'POST', { name: 'Independent RUT review fixture', type: 'houses', unit_count: 1 }); assert.equal(added.status, 201);
    const other = added.body.data.community.id; assert.equal((await f.request('/api/communities/' + other + '/prepare', 'POST')).status, 200);
    assert.equal((await f.request('/api/owners', 'POST', { rut: 'arrears-fixture-owner', full_name: 'Independent owner without arrears' }, other)).status, 201);
    assert.equal((await f.request('/api/owners', 'POST', { rut: '88.888.888-8', full_name: 'Other community only' }, other)).status, 201);
    second = await f.context.newPage(); await second.goto(f.app.base + '/pages/morosidad.html?community_id=' + other);
    await second.waitForFunction(() => document.getElementById('arrearsStatus')?.dataset.state === 'ready');
    await second.locator('#filterRut').selectOption('arrears-fixture-owner'); assert.equal(await second.locator('#rutQueryStatus').getAttribute('data-state'), 'clear');
    assert.equal(await f.page.locator('#rutQueryStatus').getAttribute('data-state'), 'overdue');
    assert.equal((await f.page.locator('#filterRut option').evaluateAll(nodes => nodes.map((n: any) => n.value))).includes('88.888.888-8'), false);
    assert.equal(await f.page.evaluate(() => (window as any).AppAuth.communityId), f.community); assert.deepEqual(f.writes, []);
  } finally { await second?.close(); await f.close(); }
});
