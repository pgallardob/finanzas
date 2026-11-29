import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));

test('charge forms have no manual status control while list filters and approved-payment state transitions remain server-owned', { skip: !chromePath }, async () => {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  try {
    const configured = await app.request('/api/community', 'PUT', { name: 'Status review fixture', type: 'houses', unit_count: 2 }); assert.equal(configured.status, 200);
    const id = configured.body.data.community.id; const units = configured.body.data.units;
    async function request(url: string, method = 'GET', body?: unknown) {
      const response = await app.fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Community-ID': id }, body: body === undefined ? undefined : JSON.stringify(body) });
      const result = await response.json(); assert.ok(response.ok, JSON.stringify(result)); return result.data;
    }
    const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
    const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
    await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
    const errors: string[] = []; const writes: any[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', event => { if (event.method() === 'POST' && new URL(event.url()).pathname === '/api/charges') writes.push(event.postDataJSON()); });
    await page.goto(app.base + '/pages/charges.html?community_id=' + id);
    await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready');
    await page.locator('#newChargeBtn').click();
    assert.equal(await page.locator('#chargeStatus').count(), 0);
    assert.equal(await page.locator('#chargeForm [name="status"]').count(), 0);
    assert.deepEqual(await page.locator('#chargeForm select').evaluateAll(nodes => nodes.filter(node => node.getClientRects().length).map(node => node.id)), ['chargePropertyId']);
    assert.match(await page.locator('#chargeStatusExplanation').textContent() || '', /No se elige manualmente/);
    assert.equal(await page.locator('#filterStatus').count(), 1, 'The status filter is useful and must remain available');
    await page.locator('#chargePropertyId').selectOption(units[0].id); await page.locator('#chargePeriod').fill('2099-01');
    await page.locator('#chargeAmount').fill('1000'); await page.locator('#chargeInterest').fill('0'); await page.locator('#chargeLateFee').fill('0'); await page.locator('#chargeDueDate').fill('2099-01-31');
    await page.locator('#chargeForm button[type="submit"]').click();
    await page.waitForFunction(() => document.getElementById('chargeModal')?.hidden && document.getElementById('chargesStatus')?.dataset.state === 'ready');
    assert.equal(writes.length, 1); assert.equal(Object.hasOwn(writes[0], 'status'), false);
    const charge = (await request('/api/charges'))[0]; assert.equal(charge.status, 'pending'); assert.equal(charge.balance, 1000);
    const row = page.locator(`tr[data-id="${charge.id}"]`); assert.equal(await row.locator('td').nth(10).textContent(), 'Pendiente');
    const overdue = await request('/api/charges', 'POST', { property_id: units[1].id, period: '2000-01', amount: 1000, interest: 10, late_fee: 5, due_date: '2000-01-31', status: 'paid', total: 1 });
    assert.equal(overdue.status, 'overdue'); assert.equal(overdue.total, 1015, 'Client status/total cannot override the accounting result');
    async function refresh() {
      await page.locator('#refreshChargesBtn').click(); await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready');
    }
    const first = await request('/api/payments', 'POST', { property_id: units[0].id, amount: 400, details: [{ charge_id: charge.id, amount: 400 }] });
    assert.equal((await request('/api/charges/' + charge.id)).status, 'pending', 'An unapproved payment does not change the charge status');
    await request(`/api/payments/${first.id}/approve`, 'POST'); await refresh();
    assert.equal(await row.locator('td').nth(10).textContent(), 'Parcial');
    await page.locator('#filterStatus').selectOption('partial'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await page.locator('#chargesTableBody tr[data-id]').count(), 1);
    const second = await request('/api/payments', 'POST', { property_id: units[0].id, amount: 600, details: [{ charge_id: charge.id, amount: 600 }] });
    await request(`/api/payments/${second.id}/approve`, 'POST'); await refresh();
    await page.locator('#filterStatus').selectOption('paid'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await row.locator('td').nth(10).textContent(), 'Pagado');
    await row.getByRole('button', { name: 'Editar cobro de unidad ' + units[0].unit_number, exact: true }).click();
    assert.equal(await page.locator('#chargeModalTitle').textContent(), 'Editar cobro'); assert.equal(await page.locator('#chargeStatus').count(), 0);
    assert.equal(await page.locator('#chargeAmount').inputValue(), '1000'); await page.keyboard.press('Escape');
    await request(`/api/payments/${first.id}/reject`, 'POST', { reason: 'Isolated status reversal check' });
    assert.equal((await request('/api/charges/' + charge.id)).status, 'partial');
    await request(`/api/payments/${second.id}/reject`, 'POST', { reason: 'Isolated status reversal check' });
    const unchanged = await request('/api/charges/' + charge.id, 'PUT', { status: 'paid', concept: 'Status remains server-owned' });
    assert.equal(unchanged.status, 'pending'); assert.equal(unchanged.balance, 1000); assert.equal(unchanged.total, 1000);
    await page.getByRole('button', { name: 'Limpiar', exact: true }).click(); await refresh();
    assert.equal(await row.locator('td').nth(10).textContent(), 'Pendiente');
    assert.equal(await page.locator(`tr[data-id="${overdue.id}"]`).locator('td').nth(10).textContent(), 'Vencido');
    await page.locator('#newChargeBtn').click(); assert.equal(await page.locator('#chargeStatus').count(), 0);
    assert.equal(await page.locator('#chargeAmount').inputValue(), ''); await page.keyboard.press('Escape');
    assert.deepEqual(errors, []); await context.close();
  } finally { await browser.close(); await app.close(); await database.close(); }
});
