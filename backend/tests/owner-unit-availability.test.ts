import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });

async function fixture(allAssigned: boolean) {
  const database = new TestDatabase();
  await database.setup();
  const app = await startTestApp(database, { admin: true });
  try {
    const configured = await app.request('/api/community', 'PUT', { name: 'Owner availability fixture', type: 'houses', unit_count: 3 });
    assert.equal(configured.status, 200);
    const community = configured.body.data.community.id;
    const units = configured.body.data.units;
    const request = (url: string, data: unknown) => app.fetch(url, { method: 'POST', headers: {
      'X-Community-ID': community, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    assert.equal((await request('/api/owners', { rut: 'owner-a', full_name: 'Fixture owner A', property_ids: allAssigned ? units.map((unit: any) => unit.id) : [units[1].id] })).status, 201);
    if (!allAssigned) assert.equal((await request('/api/owners', { rut: 'owner-b', full_name: 'Fixture owner B', property_ids: [units[2].id] })).status, 201);
    const page = await browser.newPage({ locale: 'es-CL', viewport: { width: 1280, height: 900 } });
    const [name, value] = app.cookie.split('=');
    await page.context().addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    const writes: string[] = [];
    page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url()); });
    await page.goto(app.base + '/pages/owners.html?community_id=' + community);
    await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    return { database, app, page, units, writes, close: async () => { await page.close(); await app.close(); await database.close(); } };
  } catch (error) { await app.close(); await database.close(); throw error; }
}

async function snapshot(database: TestDatabase) {
  return Promise.all(['properties', 'owners', 'charges', 'payments', 'profile_properties', 'profile_communities', 'audit_logs']
    .map(table => database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));
}

test('owner identifier shows assigned units as disabled references with a clear full-catalog explanation and no writes', { skip: !chromePath }, async () => {
  const f = await fixture(true);
  try {
    const before = await snapshot(f.database);
    await f.page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    await f.page.locator('#ownerName').fill('Unsaved owner draft');
    await f.page.getByRole('button', { name: 'Registrar unidad', exact: true }).click();
    const options = await f.page.locator('#ownerNewUnitNumber option').evaluateAll(nodes => nodes.map(node => ({
      label: (node as HTMLOptionElement).text, disabled: (node as HTMLOptionElement).disabled
    })));
    assert.equal(options.length, 4);
    assert.equal(options[0].label, 'Seleccione una opción');
    assert.ok(options.slice(1).every(option => option.disabled && option.label.includes('ya asignada')));
    assert.equal(await f.page.locator('#ownerNewUnitNumber').inputValue(), '');
    assert.match(await f.page.locator('#ownerUnitAvailabilityNotice').innerText(), /Todas las unidades activas ya tienen propietario/);
    assert.equal(await f.page.locator('#registerOwnerUnitBtn').isDisabled(), true);
    assert.equal(await f.page.locator('#ownerNewUnitOccupancy').isDisabled(), true);
    assert.equal(await f.page.locator('#ownerNewUnitCommercial').isDisabled(), true);
    await f.page.evaluate(id => {
      (document.getElementById('ownerNewUnitNumber') as HTMLSelectElement).value = id;
      (document.getElementById('ownerNewUnitOccupancy') as HTMLSelectElement).value = 'vacant';
      (document.getElementById('ownerNewUnitCommercial') as HTMLSelectElement).value = 'not_listed';
      document.getElementById('registerOwnerUnitBtn')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }, f.units[0].id);
    await f.page.waitForFunction(() => !!document.getElementById('ownerFormError')?.textContent);
    for (const width of [320, 390, 1280]) {
      await f.page.setViewportSize({ width, height: 900 });
      assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (process.env.UI_EVIDENCE_DIRECTORY) {
        await mkdir(process.env.UI_EVIDENCE_DIRECTORY, { recursive: true });
        await f.page.screenshot({ path: path.join(process.env.UI_EVIDENCE_DIRECTORY, `owners-full-${width}.png`) });
      }
    }
    await f.page.getByRole('button', { name: 'Cancelar registro de unidad', exact: true }).click();
    assert.equal(await f.page.locator('#ownerName').inputValue(), 'Unsaved owner draft');
    assert.deepEqual(f.writes, []);
    assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});

test('owner edit keeps its own units selectable while another owners units stay disabled and free units remain available', { skip: !chromePath }, async () => {
  const f = await fixture(false);
  try {
    const before = await snapshot(f.database);
    await f.page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    await f.page.getByRole('button', { name: 'Registrar unidad', exact: true }).click();
    assert.equal(await f.page.locator('#ownerNewUnitNumber').inputValue(), '');
    assert.equal(await f.page.locator('#ownerNewUnitNumber option:enabled:not([value=""])').count(), 1);
    assert.equal(await f.page.locator('#ownerNewUnitNumber option:disabled').count(), 2);
    assert.equal(await f.page.locator('#registerOwnerUnitBtn').isEnabled(), true);
    await f.page.locator('#ownerModal').getByRole('button', { name: 'Cancelar', exact: true }).click();
    await f.page.getByRole('button', { name: 'Editar Fixture owner A', exact: true }).click();
    await f.page.getByRole('button', { name: 'Registrar unidad', exact: true }).click();
    assert.equal(await f.page.locator('#ownerNewUnitNumber option:enabled:not([value=""])').count(), 2);
    assert.equal(await f.page.locator('#ownerNewUnitNumber option:disabled').count(), 1);
    assert.equal(await f.page.locator('#ownerNewUnitNumber').inputValue(), '');
    assert.equal(await f.page.locator(`#ownerUnitChoices input[value="${f.units[1].id}"]`).isChecked(), true);
    assert.deepEqual(f.writes, []);
    assert.deepEqual(await snapshot(f.database), before);
  } finally { await f.close(); }
});
