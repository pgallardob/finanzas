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

async function fixture(count: number) {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const original = await app.request('/api/community', 'PUT', { name: 'Comunidad 1', type: 'houses', unit_count: 2 });
  assert.equal(original.status, 200); const id = original.body.data.community.id;
  // Only this isolated in-memory engine receives the volume fixture. No new
  // namespaces, accounts or finance are needed to test registry presentation.
  await database.query(`INSERT INTO public.communities(name,type,unit_count,is_current,created_by)
    SELECT 'Comunidad '||number,'houses',3,false,$1 FROM generate_series(2,$2::integer) AS series(number)`, [app.adminId, count]);
  const context = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  const [name, value] = app.cookie.split('='); await context.addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await context.route('https://**/*', route => route.abort()); const page = await context.newPage();
  const errors: string[] = []; const requests: string[] = []; const writes: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return;
    requests.push(path); if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(path);
  });
  return { database, app, page, id, errors, requests, writes,
    open: async () => { await page.goto(app.base + '/pages/community.html?community_id=' + id); await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready'); },
    close: async () => { await context.close(); await app.close(); await database.close(); } };
}

test('500 registry records use a searchable natural-order dropdown and at most one detail card without changing context or an unsaved form', { skip: !chromePath }, async () => {
  const f = await fixture(500); const { page } = f;
  try {
    const malicious = 'Ñuñoa Álamo 500 <img src=x onerror="window.__registryXss=1">';
    const [last] = await f.database.query('UPDATE public.communities SET name=$1 WHERE name=$2 RETURNING id', [malicious, 'Comunidad 500']);
    const [second] = await f.database.query("SELECT id FROM public.communities WHERE name='Comunidad 2'");
    const stock = await f.database.query('SELECT to_jsonb(p) AS row FROM public.properties p ORDER BY id'); await f.open();
    assert.equal(await page.locator('#communityRegistryPicker').inputValue(), '');
    assert.equal(await page.locator('#communityRegistryState').inputValue(), '');
    assert.equal(await page.locator('#communityRegistryPicker option').count(), 501);
    assert.equal(await page.locator('#communityRegistryList article').count(), 0);
    assert.match(await page.locator('#communityRegistryCount').textContent() || '', /500 de 500/);
    const labels = (await page.locator('#communityRegistryPicker option').allTextContents()).slice(0, 11).map(label => label.split(' — ')[0]);
    assert.deepEqual(labels, ['Seleccione una opción', ...Array.from({ length: 10 }, (_, index) => 'Comunidad ' + (index + 1))]);
    assert.ok(await page.locator('.community-registry').evaluate(node => node.getBoundingClientRect().height < 650), '500 entries must not produce 500 expanded cards');
    const readsBefore = f.requests.length;
    await page.locator('#communityRegistrySearch').fill('  NUNOA   ALAMO 500 ');
    assert.match(await page.locator('#communityRegistryCount').textContent() || '', /1 de 500/);
    assert.equal(await page.locator('#communityRegistryPicker option').count(), 2);
    await page.locator('#communityRegistryPicker').selectOption(last.id);
    assert.equal(await page.locator('#communityRegistryList article').count(), 1);
    assert.ok((await page.locator('#communityRegistryList').textContent())?.includes(malicious));
    assert.equal(await page.locator('#communityRegistryList img').count(), 0); assert.equal(await page.evaluate(() => (window as any).__registryXss), undefined);
    assert.equal(await page.locator('#workingCommunity').inputValue(), f.id); assert.equal(await page.locator('#communityName').inputValue(), 'Comunidad 1');
    await page.locator('#communityRegistryState').selectOption('prepared');
    assert.match(await page.locator('#communityRegistryCount').textContent() || '', /0 de 500/);
    assert.equal(await page.locator('#communityRegistryPicker').isDisabled(), true); assert.equal(await page.locator('#communityRegistryList article').count(), 0);
    await page.locator('#communityRegistrySearch').fill('');
    assert.equal(await page.locator('#communityRegistryPicker option').count(), 2);
    await page.locator('#clearCommunityRegistryFilters').click(); await page.locator('#communityRegistryState').selectOption('pending');
    assert.match(await page.locator('#communityRegistryCount').textContent() || '', /499 de 500/);
    await page.locator('#communityRegistryPicker').selectOption(last.id);
    assert.equal(f.requests.length, readsBefore, 'Searching, filtering and inspecting do not query or mutate the server');
    await page.locator('#communityRegistryList').getByRole('button', { name: 'Ver / editar registro', exact: true }).click();
    await page.locator('#communityName').fill('Borrador del registro 500');
    await page.locator('#communityRegistrySearch').fill('Comunidad 2'); await page.locator('#communityRegistryPicker').selectOption(second.id);
    assert.equal(await page.locator('#communityName').inputValue(), 'Borrador del registro 500', 'Browsing a different card must not replace the form being edited');
    assert.equal(await page.locator('#workingCommunity').inputValue(), f.id); assert.equal(f.writes.length, 0);
    await page.locator('#saveCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communitySaveFeedback')?.dataset.state === 'success' && !(document.getElementById('saveCommunityBtn') as HTMLButtonElement)?.disabled);
    assert.equal(await page.locator('#communityRegistryPicker').inputValue(), last.id, 'A saved record is revealed even when the preceding search did not match it');
    assert.equal(await page.locator('#communityRegistrySearch').inputValue(), ''); assert.equal(await page.locator('#communityRegistryState').inputValue(), 'pending');
    assert.equal((await f.database.query('SELECT name FROM public.communities WHERE id=$1', [second.id]))[0].name, 'Comunidad 2');
    assert.equal((await f.database.query('SELECT name FROM public.communities WHERE id=$1', [last.id]))[0].name, 'Borrador del registro 500');
    assert.deepEqual(f.writes, [`/api/communities/${last.id}`]);
    assert.deepEqual(await f.database.query('SELECT to_jsonb(p) AS row FROM public.properties p ORDER BY id'), stock);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.profiles'))[0].count, 1); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test('the pending link presets its filter, preparation updates that filter and reload retains a selected prepared record through an outage', { skip: !chromePath }, async () => {
  const f = await fixture(3); const { page } = f;
  try {
    const [pending] = await f.database.query("SELECT id FROM public.communities WHERE name='Comunidad 2'"); await f.open();
    await page.locator('#pendingCommunitiesLink').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready');
    assert.equal(new URL(page.url()).searchParams.get('registry'), 'pending');
    assert.equal(await page.locator('#communityRegistryState').inputValue(), 'pending');
    assert.match(await page.locator('#communityRegistryCount').textContent() || '', /2 de 3/);
    await page.locator('#communityRegistrySearch').fill('Comunidad 2'); await page.locator('#communityRegistryPicker').selectOption(pending.id);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#communityRegistryList').getByRole('button', { name: 'Preparar operación independiente', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('communitySaveFeedbackTitle')?.textContent === 'Comunidad preparada para trabajar' && !(document.getElementById('workSavedCommunityBtn') as HTMLButtonElement)?.disabled);
    assert.equal(await page.locator('#communityRegistryState').inputValue(), 'pending');
    assert.equal(await page.locator('#communityRegistryPicker').inputValue(), '');
    assert.equal(await page.locator(`#communityRegistryPicker option[value="${pending.id}"]`).count(), 0);
    assert.equal(await page.locator('#workingCommunity').inputValue(), f.id);
    assert.match(await page.locator('#communitySaveFeedbackMessage').textContent() || '', /Comunidad 2/);
    await page.locator('#communityRegistryState').selectOption('prepared'); await page.locator('#communityRegistryPicker').selectOption(pending.id);
    await page.route('**/api/communities', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Controlled registry refresh outage' }) }));
    await page.locator('#reloadCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'warning');
    assert.equal(await page.locator('#communityRegistryPicker').isDisabled(), true);
    assert.equal(await page.locator('#communityRegistryPicker').inputValue(), pending.id, 'A failed refresh must not reclassify a known prepared record or discard the inspection selection');
    assert.equal(await page.locator('#communityRegistrySearch').inputValue(), 'Comunidad 2'); assert.equal(await page.locator('#communityRegistryState').inputValue(), 'prepared');
    await page.unroute('**/api/communities'); await page.locator('#reloadCommunityBtn').click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#communityRegistryPicker').inputValue(), pending.id); assert.equal(await page.locator('#communityRegistryList article').count(), 1);
    const requestsBefore = f.requests.length; await page.locator('#pendingCommunitiesLink').click();
    assert.equal(await page.locator('#communityRegistryState').inputValue(), 'pending'); assert.equal(await page.locator('#communityRegistrySearch').inputValue(), '');
    assert.equal(await page.locator('#communityRegistryPicker').inputValue(), '');
    assert.match(await page.locator('#communityRegistryCount').textContent() || '', /1 de 3/);
    assert.equal(f.requests.length, requestsBefore, 'The pending link resets the local filter even when its target URL is already open');
    assert.deepEqual(f.writes, [`/api/communities/${pending.id}/prepare`]); assert.equal(await page.locator('#workingCommunity').inputValue(), f.id);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM public.properties'))[0].count, 2); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});
