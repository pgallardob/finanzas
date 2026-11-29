import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });

async function fixture(floors: number[]) {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Building charge fixture A', type: 'building', building_name: 'Torre única', floor_counts: floors });
  assert.equal(configured.status, 200); const id = configured.body.data.community.id;
  async function request(url: string, method = 'GET', body?: unknown, community = id) {
    const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': community }, body: body === undefined ? undefined : JSON.stringify(body) });
    const result = await response.json(); assert.ok(response.ok, JSON.stringify(result)); return result.data;
  }
  const units = (await request('/api/properties')) as any[];
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const errors: string[] = []; const writes: any[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', event => { if (event.method() === 'POST' && new URL(event.url()).pathname === '/api/charges') writes.push(event.postDataJSON()); });
  return { database, app, page, id, units, request, errors, writes,
    open: async () => { await page.goto(app.base + '/pages/charges.html?community_id=' + id); await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready'); },
    close: async () => { await context.close(); await app.close(); await database.close(); } };
}

async function fillMoney(page: Page, amount = '1000') {
  await page.locator('#chargePeriod').fill('2099-01'); await page.locator('#chargeAmount').fill(amount);
  await page.locator('#chargeInterest').fill('0'); await page.locator('#chargeLateFee').fill('0'); await page.locator('#chargeDueDate').fill('2099-01-31');
}

test('building charges cascade by tower, floor and department with unique UUIDs, reset children and lock the saved location', { skip: !chromePath }, async () => {
  const f = await fixture([12, 1, 3, 1, 1, 1, 1, 1, 1, 1]); const { page } = f;
  try {
    // Repeated transport rows must never duplicate physical choices or merge
    // genuinely different departments just because their short numbers match.
    await page.route('**/api/properties?*', async route => {
      const response = await route.fetch(); const body = await response.json();
      await route.fulfill({ response, json: { ...body, data: [...body.data, ...body.data] } });
    });
    await f.open(); await page.locator('#newChargeBtn').click();
    assert.deepEqual(await page.locator('#chargeBuilding option').allTextContents(), ['Seleccione una opción', 'Torre única']);
    assert.equal(await page.locator('#chargeBuilding').inputValue(), ''); assert.equal(await page.locator('#chargeFloor').isDisabled(), true);
    assert.equal(await page.locator('#chargePropertyId').isDisabled(), true); assert.equal(await page.locator('#chargePropertyLabel').textContent(), 'Departamento *');
    await page.locator('#chargeBuilding').selectOption('Torre única');
    assert.deepEqual(await page.locator('#chargeFloor option').allTextContents(), ['Seleccione una opción', ...Array.from({ length: 10 }, (_, index) => String(index + 1))]);
    await page.locator('#chargeFloor').selectOption('1');
    assert.deepEqual(await page.locator('#chargePropertyId option').allTextContents(), ['Seleccione una opción', ...Array.from({ length: 12 }, (_, index) => String(index + 1))]);
    const twelfth = f.units.find(unit => unit.unit_key === 'floor:1:department:12');
    const secondFloor = f.units.find(unit => unit.unit_key === 'floor:2:department:1');
    await page.locator('#chargePropertyId').selectOption(twelfth.id); await page.locator('#chargeFloor').selectOption('2');
    assert.equal(await page.locator('#chargePropertyId').inputValue(), '');
    assert.deepEqual(await page.locator('#chargePropertyId option').allTextContents(), ['Seleccione una opción', '1']);
    await page.locator('#chargePropertyId').selectOption(secondFloor.id); await page.locator('#chargeBuilding').selectOption('');
    assert.equal(await page.locator('#chargeFloor').inputValue(), ''); assert.equal(await page.locator('#chargePropertyId').inputValue(), '');
    assert.equal(await page.locator('#chargeFloor').isDisabled(), true); assert.equal(await page.locator('#chargePropertyId').isDisabled(), true);
    await page.locator('#chargeBuilding').selectOption('Torre única'); await page.locator('#chargeFloor').selectOption('2'); await fillMoney(page);
    await page.locator('#chargePropertyId').evaluate((node: HTMLSelectElement, id) => { node.add(new Option('12', id)); node.value = id; }, twelfth.id);
    await page.locator('#chargeForm button[type="submit"]').click();
    assert.match(await page.locator('#chargeFormError').textContent() || '', /unidad válida/); assert.deepEqual(f.writes, []);
    await page.locator('#chargeFloor').selectOption('2'); await page.locator('#chargePropertyId').selectOption(secondFloor.id);
    await page.locator('#chargeForm button[type="submit"]').click();
    await page.waitForFunction(() => document.getElementById('chargeModal')?.hidden && document.getElementById('chargesStatus')?.dataset.state === 'ready');
    assert.equal(f.writes.length, 1); assert.equal(f.writes[0].property_id, secondFloor.id);
    assert.equal(Object.hasOwn(f.writes[0], 'floor'), false); assert.equal(Object.hasOwn(f.writes[0], 'tower'), false);
    const charge = (await f.request('/api/charges'))[0]; assert.equal(charge.property_id, secondFloor.id); assert.equal(charge.total, 1000);
    await f.request('/api/properties/' + secondFloor.id, 'PUT', { active: false });
    await page.locator('#refreshChargesBtn').click(); await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready');
    await page.evaluate(id => (window as any).editCharge(id), charge.id);
    assert.equal(await page.locator('#chargeBuilding').inputValue(), 'Torre única'); assert.equal(await page.locator('#chargeFloor').inputValue(), '2');
    assert.equal(await page.locator('#chargePropertyId').inputValue(), secondFloor.id);
    for (const id of ['chargeBuilding', 'chargeFloor', 'chargePropertyId']) assert.equal(await page.locator('#' + id).isDisabled(), true);
    assert.equal(await page.locator('#chargeAmount').inputValue(), '1000'); await page.keyboard.press('Escape');
    // Simulate a historical soft-deleted catalog row in this isolated engine;
    // the charge must retain its original UUID even when the ordinary list omits it.
    await f.database.query('UPDATE public.properties SET deleted_at=now() WHERE id=$1', [secondFloor.id]);
    await page.locator('#refreshChargesBtn').click(); await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready');
    await page.evaluate(id => (window as any).editCharge(id), charge.id);
    assert.equal(await page.locator('#chargeFloor').inputValue(), '2'); assert.equal(await page.locator('#chargePropertyId').inputValue(), secondFloor.id);
    await page.locator('#chargeConcept').fill('Historical unit retained'); await page.locator('#chargeForm button[type="submit"]').click();
    await page.waitForFunction(() => document.getElementById('chargeModal')?.hidden && document.getElementById('chargesStatus')?.dataset.state === 'ready');
    const historical = await f.request('/api/charges/' + charge.id); assert.equal(historical.property_id, secondFloor.id); assert.equal(historical.total, 1000);
    await page.locator('#newChargeBtn').click();
    for (const id of ['chargeBuilding', 'chargeFloor', 'chargePropertyId']) assert.equal(await page.locator('#' + id).inputValue(), '');
    await page.locator('#chargeBuilding').selectOption('Torre única');
    assert.equal(await page.locator('#chargeFloor option[value="2"]').count(), 0, 'A floor with no active departments is not selectable for a new charge');
    await page.keyboard.press('Escape'); await page.locator('#generateChargesBtn').click();
    assert.equal(await page.locator('#generationUnitChoices input').count(), f.units.length - 1, 'Duplicate transport rows must not double the batch choices');
    assert.equal(await page.locator('#generationUnitChoices input:checked').count(), 0); await page.keyboard.press('Escape');
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.properties'))[0].count, f.units.length); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test('identical tower and department numbers in different communities never share options, drafts or charge targets', { skip: !chromePath }, async () => {
  const f = await fixture([2, 1]); const { page } = f;
  try {
    const other = await f.app.request('/api/communities', 'POST', { name: 'Building charge fixture B', type: 'building', building_name: 'Torre única', floor_counts: [1, 3] });
    assert.equal(other.status, 201); const id = other.body.data.community.id;
    assert.equal((await f.app.request(`/api/communities/${id}/prepare`, 'POST')).status, 200);
    const otherUnits = await f.request('/api/properties', 'GET', undefined, id);
    await f.open(); await page.locator('#newChargeBtn').click(); await page.locator('#chargeBuilding').selectOption('Torre única'); await page.locator('#chargeFloor').selectOption('1');
    const original = f.units.find(unit => unit.unit_key === 'floor:1:department:2');
    await page.locator('#chargePropertyId').selectOption(original.id); await fillMoney(page, '1111'); await page.keyboard.press('Escape');
    page.once('dialog', dialog => dialog.accept()); await page.locator('#workingCommunity').selectOption(id);
    await page.waitForURL('**community_id=' + id); await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready');
    await page.locator('#newChargeBtn').click();
    for (const field of ['chargeBuilding', 'chargeFloor', 'chargePropertyId', 'chargeAmount', 'chargePeriod']) assert.equal(await page.locator('#' + field).inputValue(), '');
    await page.locator('#chargeBuilding').selectOption('Torre única'); await page.locator('#chargeFloor').selectOption('1');
    assert.deepEqual(await page.locator('#chargePropertyId option').allTextContents(), ['Seleccione una opción', '1']);
    assert.equal(await page.locator(`#chargePropertyId option[value="${original.id}"]`).count(), 0);
    await page.locator('#chargeFloor').selectOption('2');
    assert.deepEqual(await page.locator('#chargePropertyId option').allTextContents(), ['Seleccione una opción', '1', '2', '3']);
    const target = otherUnits.find((unit: any) => unit.unit_key === 'floor:2:department:3');
    await page.locator('#chargePropertyId').selectOption(target.id); await fillMoney(page, '2222'); await page.locator('#chargeForm button[type="submit"]').click();
    await page.waitForFunction(() => document.getElementById('chargeModal')?.hidden && document.getElementById('chargesStatus')?.dataset.state === 'ready');
    assert.equal(f.writes.length, 1); assert.equal(f.writes[0].property_id, target.id); assert.equal(f.writes[0].amount, 2222);
    assert.equal((await f.request('/api/charges', 'GET', undefined, id))[0].property_id, target.id);
    assert.equal((await f.request('/api/charges')).length, 0); assert.equal((await f.database.query('SELECT id FROM public.communities WHERE is_current'))[0].id, f.id);
    assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});
