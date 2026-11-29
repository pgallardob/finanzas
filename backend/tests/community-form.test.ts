import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });

async function fixture() {
  const database = new TestDatabase(); await database.setup();
  const app = await startTestApp(database, { admin: true });
  const current = await app.request('/api/community', 'PUT', { name: 'Original test community', type: 'houses', unit_count: 2 });
  assert.equal(current.status, 200); const id = current.body.data.community.id;
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const errors: string[] = []; const writes: string[] = []; const reads: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/')) (request.method() === 'GET' ? reads : writes).push(path);
  });
  await page.goto(app.base + '/pages/community.html?community_id=' + id);
  await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready');
  return { database, app, page, id, errors, reads, writes,
    close: async () => { await context.close(); await app.close(); await database.close(); } };
}

test('150 floors use two manual capacity inputs, save the exact floor array and never expand the original community', { skip: !chromePath }, async () => {
  const f = await fixture(); const { page } = f;
  try {
    await page.locator('#newCommunityBtn').click(); await page.locator('#communityType').selectOption('building');
    assert.equal(await page.locator('#communityFloorCount').inputValue(), '');
    assert.equal(await page.locator('#communityDepartmentsPerFloor').inputValue(), '');
    await page.locator('#communityName').fill('Tall building'); await page.locator('#communityBuildingName').fill('Tower T');
    await page.locator('#communityFloorCount').fill('150'); await page.locator('#communityDepartmentsPerFloor').fill('4');
    assert.equal(await page.locator('.community-floor-override').count(), 0);
    assert.match(await page.locator('#communityPreview').textContent() || '', /600 posiciones/);
    await page.locator('#communityFloorCount').fill('201');
    assert.equal(await page.locator('#communityForm').evaluate((form: HTMLFormElement) => form.checkValidity()), false);
    await page.locator('#communityFloorCount').fill('150'); await page.locator('#communityDepartmentsPerFloor').fill('100');
    await page.locator('#saveCommunityBtn').click(); assert.equal(f.writes.length, 0);
    assert.match(await page.locator('#communityError').textContent() || '', /cantidades/);
    await page.locator('#communityDepartmentsPerFloor').fill('4');
    await page.locator('#communityForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Comunidad registrada'));
    const row = (await f.app.request('/api/communities')).body.data.communities.find((value: any) => value.name === 'Tall building');
    assert.deepEqual(row.floor_counts, Array(150).fill(4)); assert.equal(row.unit_count, 600);
    assert.deepEqual(f.writes, ['/api/communities']); assert.equal(await page.locator('.community-floor-override').count(), 0);
    assert.equal(await page.locator('#communityDepartmentsPerFloor').inputValue(), '4');
    await page.locator('#addCommunityFloorOverride').click();
    await page.locator('[data-floor-override]').selectOption('1'); await page.locator('[data-floor-departments]').fill('8');
    await page.locator('#saveCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Comunidad registrada') && !(document.getElementById('saveCommunityBtn') as HTMLButtonElement)?.disabled);
    assert.equal(await page.locator('#communityDepartmentsPerFloor').inputValue(), '4');
    assert.equal(await page.locator('.community-floor-override').count(), 1, 'A special first floor must not recreate 149 adjustment rows after saving');
    assert.equal(await page.locator('[data-floor-override]').inputValue(), '1'); assert.equal(await page.locator('[data-floor-departments]').inputValue(), '8');
    const reopened = (await f.app.request('/api/communities')).body.data.communities.find((value: any) => value.id === row.id);
    assert.deepEqual(reopened.floor_counts, [8, ...Array(149).fill(4)]);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.properties'))[0].count, 2);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.charges'))[0].count, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test('saved nonuniform floors remain exact and invalid or duplicate adjustments cannot be submitted', { skip: !chromePath }, async () => {
  const f = await fixture(); const { page } = f;
  try {
    const saved = await f.app.request('/api/communities', 'POST', { name: 'Different floors', type: 'building', building_name: 'D', floor_counts: [2, 3, 1] });
    assert.equal(saved.status, 201); const id = saved.body.data.community.id;
    await page.locator('#reloadCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready');
    await page.locator('#communityRegistryPicker').selectOption(id);
    await page.locator('#communityRegistryList article').filter({ hasText: 'Different floors' }).getByRole('button', { name: 'Ver / editar registro', exact: true }).click();
    assert.equal(await page.locator('#communityDepartmentsPerFloor').inputValue(), '2');
    assert.deepEqual(await page.locator('[data-floor-override]').evaluateAll(nodes => nodes.map(node => (node as HTMLSelectElement).value)), ['2', '3']);
    assert.deepEqual(await page.locator('[data-floor-departments]').evaluateAll(nodes => nodes.map(node => (node as HTMLInputElement).value)), ['3', '1']);
    await page.locator('#saveCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Comunidad registrada'));
    let row = (await f.app.request('/api/communities')).body.data.communities.find((value: any) => value.id === id);
    assert.deepEqual(row.floor_counts, [2, 3, 1]);
    await page.locator('#communityFloorCount').fill('2');
    assert.equal(await page.locator('[data-floor-override]').last().inputValue(), '3', 'Shrinking must not silently delete a saved adjustment');
    assert.equal(await page.locator('#communityForm').evaluate((form: HTMLFormElement) => form.checkValidity()), false);
    await page.locator('#communityFloorCount').fill('4');
    await page.locator('.community-floor-override').last().getByRole('button', { name: 'Quitar ajuste' }).click();
    await page.locator('#addCommunityFloorOverride').click();
    assert.equal(await page.locator('[data-floor-override]').last().inputValue(), '');
    assert.deepEqual(await page.locator('[data-floor-override]').last().locator('option').allTextContents(), ['Seleccione una opción', 'Piso 1', 'Piso 2', 'Piso 3', 'Piso 4']);
    await page.locator('[data-floor-override]').last().selectOption('2'); await page.locator('[data-floor-departments]').last().fill('5');
    assert.equal(await page.locator('#communityForm').evaluate((form: HTMLFormElement) => form.checkValidity()), false);
    const writesBefore = f.writes.length; await page.locator('#saveCommunityBtn').click(); assert.equal(f.writes.length, writesBefore);
    await page.locator('[data-floor-override]').last().selectOption('4'); await page.locator('#saveCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Comunidad registrada') && !(document.getElementById('saveCommunityBtn') as HTMLButtonElement)?.disabled);
    row = (await f.app.request('/api/communities')).body.data.communities.find((value: any) => value.id === id);
    assert.deepEqual(row.floor_counts, [2, 3, 2, 5]);
    assert.equal((await f.database.query('SELECT unit_count FROM public.communities WHERE id=$1', [f.id]))[0].unit_count, 2);
    assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test('clear and back never write data, while reload confirms discarded edits, announces fresh data and preserves a new-form context', { skip: !chromePath }, async () => {
  const f = await fixture(); const { page } = f;
  try {
    await page.locator('#newCommunityBtn').click(); await page.locator('#communityName').fill('Unsaved building');
    await page.locator('#communityType').selectOption('building'); await page.locator('#communityBuildingName').fill('X');
    await page.locator('#communityFloorCount').fill('150'); await page.locator('#communityDepartmentsPerFloor').fill('4');
    const readsBeforeClear = f.reads.length; await page.locator('#clearCommunityBtn').click();
    for (const id of ['communityName', 'communityType', 'communityFloorCount', 'communityDepartmentsPerFloor', 'communityBuildingName']) assert.equal(await page.locator('#' + id).inputValue(), '');
    assert.equal(f.reads.length, readsBeforeClear); assert.equal(f.writes.length, 0);
    assert.match(await page.locator('#communityStatus').textContent() || '', /No se borraron/);
    await page.locator('#communityName').fill('Unsaved again');
    page.once('dialog', dialog => dialog.dismiss()); await page.locator('#backCommunityBtn').click();
    assert.ok(page.url().includes('/pages/community.html')); assert.equal(await page.locator('#communityName').inputValue(), 'Unsaved again');
    page.once('dialog', dialog => dialog.dismiss()); await page.locator('#reloadCommunityBtn').click();
    assert.equal(await page.locator('#communityName').inputValue(), 'Unsaved again'); assert.equal(f.reads.length, readsBeforeClear);
    page.once('dialog', dialog => dialog.accept()); await page.locator('#reloadCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#communityName').inputValue(), '');
    assert.match(await page.locator('#communityFormTitle').textContent() || '', /Registrar nueva/);
    assert.match(await page.locator('#communityStatus').textContent() || '', /Datos guardados y listado recargados.*No se guardaron cambios/);
    assert.equal(f.reads.length, readsBeforeClear + 3, 'Reload refreshes the context selector as well as the saved configuration and registry');
    await page.locator('#cancelCommunityRegistrationBtn').click();
    await f.database.query('UPDATE public.communities SET name=$1 WHERE id=$2', ['Updated saved name', f.id]);
    await page.locator('#reloadCommunityBtn').click();
    await page.waitForFunction(() => (document.getElementById('communityName') as HTMLInputElement)?.value === 'Updated saved name');
    await page.locator('#communityName').fill('Keep draft on failure');
    await page.route('**/api/community', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Controlled reload failure' }) }));
    page.once('dialog', dialog => dialog.accept()); await page.locator('#reloadCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'error');
    assert.equal(await page.locator('#communityName').inputValue(), 'Keep draft on failure'); assert.equal(await page.locator('#saveCommunityBtn').isDisabled(), true);
    await page.unroute('**/api/community'); page.once('dialog', dialog => dialog.accept()); await page.locator('#reloadCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#communityName').inputValue(), 'Updated saved name');
    await page.locator('#communityName').fill('Unsaved before leaving'); page.once('dialog', dialog => dialog.accept());
    await page.locator('#backCommunityBtn').click(); await page.waitForURL('**/index.html');
    assert.equal(f.writes.length, 0); assert.equal((await f.database.query('SELECT name FROM public.communities WHERE id=$1', [f.id]))[0].name, 'Updated saved name');
    assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test('saving visibly confirms the result and lists the pending community before explicit preparation enables switching', { skip: !chromePath }, async () => {
  const f = await fixture(); const { page } = f;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const originalStock = await f.database.query('SELECT to_jsonb(p) AS row FROM public.properties p ORDER BY id');
    await page.locator('#newCommunityBtn').click();
    const name = 'New <img src=x onerror="window.__saveXss=1"> community';
    await page.locator('#communityName').fill(name); await page.locator('#communityType').selectOption('houses'); await page.locator('#communityUnitCount').fill('3');
    await page.locator('#saveCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communitySaveFeedback')?.dataset.state === 'success' && !(document.getElementById('saveCommunityBtn') as HTMLButtonElement)?.disabled);
    assert.equal(await page.locator('#communitySaveFeedbackTitle').textContent(), 'Comunidad guardada correctamente');
    assert.ok((await page.locator('#communitySaveFeedbackMessage').textContent())?.includes(name));
    assert.equal(await page.locator('#communitySaveFeedback').isVisible(), true);
    const visibility = await page.locator('#communitySaveFeedbackTitle').evaluate(node => {
      const title = node.getBoundingClientRect(); const bar = document.getElementById('communityScopeBar')!.getBoundingClientRect();
      return { top: title.top, bottom: title.bottom, bar: bar.bottom, footer: document.getElementById('appFooter')!.getBoundingClientRect().top };
    });
    assert.ok(visibility.top >= visibility.bar && visibility.bottom <= visibility.footer, 'The save acknowledgment must not remain offscreen or behind fixed controls');
    assert.equal(await page.locator('.toast-success').textContent(), 'Comunidad guardada correctamente');
    assert.equal(await page.locator('#communitySaveFeedback img').count(), 0); assert.equal(await page.evaluate(() => (window as any).__saveXss), undefined);
    const row = (await f.app.request('/api/communities')).body.data.communities.find((value: any) => value.name === name);
    const option = page.locator(`#workingCommunity option[value="${row.id}"]`);
    assert.match(await option.textContent() || '', /pendiente de preparar/); assert.equal(await option.isDisabled(), true);
    assert.equal(await page.locator('#workingCommunity').inputValue(), f.id); assert.deepEqual(f.writes, ['/api/communities']);
    await page.evaluate(id => (window as any).AppAuth.chooseCommunity(id), row.id);
    assert.equal(await page.locator('#workingCommunity').inputValue(), f.id, 'Pending display metadata cannot become an authorized working context');
    assert.deepEqual(await f.database.query('SELECT to_jsonb(p) AS row FROM public.properties p ORDER BY id'), originalStock);
    page.once('dialog', dialog => dialog.accept()); await page.locator('#prepareSavedCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communitySaveFeedbackTitle')?.textContent === 'Comunidad preparada para trabajar' && !(document.getElementById('workSavedCommunityBtn') as HTMLButtonElement)?.disabled);
    assert.equal(await page.locator('[data-community-toast]').count(), 1, 'A preparation result replaces the preceding save toast rather than overlapping it');
    assert.equal(await option.isDisabled(), false); assert.equal(await option.textContent(), name);
    assert.equal(await page.locator('#workingCommunity').inputValue(), f.id, 'Preparation must not switch the current tab automatically');
    assert.deepEqual(f.writes, ['/api/communities', `/api/communities/${row.id}/prepare`]);
    page.once('dialog', dialog => dialog.accept()); await page.locator('#workSavedCommunityBtn').click();
    await page.waitForURL('**community_id=' + row.id); await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#workingCommunity').inputValue(), row.id);
    const stock = await page.evaluate(async () => (await (await (window as any).authenticatedFetch('/api/properties')).json()).data);
    assert.equal(stock.length, 3); assert.ok(stock.every((value: any) => value.community_id === row.id));
    assert.deepEqual(await f.database.query('SELECT to_jsonb(p) AS row FROM public.properties p ORDER BY id'), originalStock);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.profiles'))[0].count, 1); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test('a committed registration remains visibly saved when refreshing the selector fails and reload recovers without another creation', { skip: !chromePath }, async () => {
  const f = await fixture(); const { page } = f;
  try {
    await page.locator('#newCommunityBtn').click(); await page.locator('#communityName').fill('Saved with refresh outage');
    await page.locator('#communityType').selectOption('houses'); await page.locator('#communityUnitCount').fill('3');
    await page.route('**/api/community-access', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Controlled selector outage' }) }));
    await page.locator('#saveCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communitySaveFeedback')?.dataset.state === 'warning' && !(document.getElementById('saveCommunityBtn') as HTMLButtonElement)?.disabled);
    assert.equal(await page.locator('#communitySaveFeedbackTitle').textContent(), 'Comunidad guardada correctamente');
    assert.match(await page.locator('#communitySaveFeedbackMessage').textContent() || '', /quedó guardada.*Recargar datos guardados/);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.communities'))[0].count, 2);
    const row = (await f.app.request('/api/communities')).body.data.communities.find((value: any) => value.name === 'Saved with refresh outage');
    assert.equal(await page.locator(`#workingCommunity option[value="${row.id}"]`).count(), 0);
    await page.unroute('**/api/community-access'); await page.locator('#reloadCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator(`#workingCommunity option[value="${row.id}"]`).isDisabled(), true);
    assert.equal(await page.locator('#communityName').inputValue(), 'Saved with refresh outage');
    assert.deepEqual(f.writes, ['/api/communities']); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test('failed registration shows an error rather than success, preserves the draft and can be retried once', { skip: !chromePath }, async () => {
  const f = await fixture(); const { page } = f;
  try {
    await page.locator('#newCommunityBtn').click(); await page.locator('#communityName').fill('Retryable registration');
    await page.locator('#communityType').selectOption('houses'); await page.locator('#communityUnitCount').fill('3');
    await page.route('**/api/communities', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Controlled save outage' }) }));
    await page.locator('#saveCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communitySaveFeedback')?.dataset.state === 'error' && !(document.getElementById('saveCommunityBtn') as HTMLButtonElement)?.disabled);
    assert.equal(await page.locator('#communitySaveFeedbackTitle').textContent(), 'No se pudo confirmar el guardado');
    assert.equal(await page.locator('#communityName').inputValue(), 'Retryable registration'); assert.equal(await page.locator('.toast-success').count(), 0);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.communities'))[0].count, 1);
    await page.unroute('**/api/communities'); await page.locator('#saveCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communitySaveFeedback')?.dataset.state === 'success' && !(document.getElementById('saveCommunityBtn') as HTMLButtonElement)?.disabled);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.communities'))[0].count, 2);
    assert.deepEqual(f.writes, ['/api/communities', '/api/communities']); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});
