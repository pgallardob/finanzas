import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';
import type { Queryable } from '../scr/config/database.js';

class TracedDatabase extends TestDatabase {
  statements: string[] = [];
  override transaction<T>(work: (client: Queryable) => Promise<T>) {
    return super.transaction(client => work({ query: (text, values) => {
      this.statements.push(text);
      return client.query(text, values);
    } }));
  }
}
const database = new TracedDatabase();
const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let app: Awaited<ReturnType<typeof startTestApp>>;
let browser: Browser;
let community: string;
before(async () => {
  await database.setup();
  app = await startTestApp(database, { admin: true });
  const configured = await app.request('/api/community', 'PUT', { name: 'Loading review fixture', type: 'houses', unit_count: 2 });
  assert.equal(configured.status, 200);
  community = configured.body.data.community.id;
  if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => { await browser?.close(); await app?.close(); await database.close(); });

async function openPage(url: string): Promise<Page> {
  const page = await browser.newPage({ locale: 'es-CL', viewport: { width: 1280, height: 900 } });
  const [name, value] = app.cookie.split('=');
  await page.context().addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
  await page.route('https://**/*', route => route.abort());
  await page.goto(app.base + url + '?community_id=' + community);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return page;
}

test('identity is read once per request without leaking internal session fields or retaining revoked sessions', async t => {
  database.statements = [];
  const result = await app.request('/api/auth/me');
  assert.equal(result.status, 200);
  const reads = database.statements.filter(sql => /\bFROM (?:public\.)?(?:profiles|auth_sessions)\b/.test(sql));
  t.diagnostic(`Identity data reads: ${reads.length}`);
  assert.equal(reads.length, 1, 'Read the session and current permissions in one snapshot, not two transactions');
  assert.equal(result.body.data.user.id, app.adminId);
  assert.equal('session_id' in result.body.data.user, false);
  assert.equal('csrf_token' in result.body.data.user, false);
  assert.equal('password_hash' in result.body.data.user, false);
  const login = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'fixture-admin@example.invalid', password: 'Test-only-admin-password-2026' }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  await database.query('DELETE FROM auth_sessions WHERE id <> (SELECT id FROM auth_sessions WHERE token_hash = $1)',
    [(await import('../scr/auth/sessions.js')).tokenHash(app.cookie.split('=')[1])]);
  assert.equal((await fetch(app.base + '/api/auth/me', { headers: { Cookie: cookie } })).status, 401);
  assert.equal((await app.request('/api/auth/me')).status, 200);
});

test('an explicit community request authorizes only its target without listing the entire registry', async t => {
  database.statements = [];
  const result = await app.fetch('/api/owners', { headers: { 'X-Community-ID': community } });
  assert.equal(result.status, 200);
  const catalogReads = database.statements.filter(sql => /AS operation_ready/.test(sql));
  t.diagnostic(`Full registry reads for a scoped request: ${catalogReads.length}`);
  assert.equal(catalogReads.length, 0);
  assert.ok(database.statements.some(sql => /c\.id=\$1 AND c\.isolation_ready/.test(sql)), 'Target authorization must still run');
  assert.equal((await app.request('/api/owners')).status, 409, 'An explicit selection is still mandatory');
  assert.equal((await app.fetch('/api/owners', { headers: { 'X-Community-ID': '00000000-0000-4000-8000-000000000000' } })).status, 403);
});

test('page styles and icons are local resources, not blocking remote scripts or fonts', async () => {
  const root = new URL('../../frontend/', import.meta.url);
  const files = ['index.html', 'login.html', 'change-password.html', 'register.html', 'forgot-password.html', 'reset-password.html', 'verify-email.html',
    ...(await readdir(new URL('pages/', root))).filter(file => file.endsWith('.html')).map(file => 'pages/' + file)];
  assert.equal(files.length, 25);
  for (const file of files) {
    const html = await readFile(new URL(file, root), 'utf8');
    assert.equal(/<(?:script|link)\b[^>]*(?:src|href)="https?:\/\//.test(html), false, file);
  }
});

test('decorative icons never add private-use glyphs to control names when the local font is loaded', { skip: !chromePath }, async () => {
  const root = new URL('../../frontend/', import.meta.url);
  for (const folder of ['', 'pages/', 'js/']) {
    for (const file of (await readdir(new URL(folder, root))).filter(file => /\.(html|js)$/.test(file))) {
      const source = await readFile(new URL(folder + file, root), 'utf8');
      for (const icon of source.matchAll(/<i\b[^>]*\bclass="bi\b[^>]*>/g)) {
        assert.ok(icon[0].includes('aria-hidden="true"'), `${folder}${file}: decorative icon must not become part of the control name`);
      }
    }
  }
  const page = await openPage('/pages/owners.html');
  try {
    assert.equal(await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Exportar CSV', exact: true }).count(), 1);
    assert.equal(await page.getByRole('link', { name: 'Volver', exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    await page.locator('#ownerName').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#ownerModal').evaluate(node => node.classList.contains('active')), true);
    assert.equal(await page.locator('#ownerModal').isVisible(), true);
  } finally { await page.close(); }
});

test('home cards keep every destination and permission, show icons offline and stay compact at mobile and desktop widths', { skip: !chromePath }, async t => {
  const page = await openPage('/index.html');
  try {
    const requests: string[] = []; const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) requests.push(request.url()); });
    assert.equal(await page.locator('.card-hover').count(), 15);
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('/api/dashboard/alerts'))), false, 'Home has no alerts panel to query');
    assert.equal(await page.locator('.card-hover i.bi').count(), 15, 'Every existing destination needs a decorative icon');
    assert.equal(await page.locator('a[href="pages/portal.html"]').getAttribute('data-permission'), 'portal.read');
    assert.equal(await page.locator('a[href="pages/users.html"]').getAttribute('data-permission'), 'users.manage');
    assert.equal(await page.locator('a[href="pages/certificates.html"]').getAttribute('data-permission'), 'certificates.read');
    assert.equal(await page.evaluate(() => document.fonts.check('24px bootstrap-icons')), true);
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 }).catch(async () => {
        assert.fail(`${width}: page overflow ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('body *')]
          .filter(node => node.getBoundingClientRect().right > innerWidth + 1).map(node => ({ tag: node.tagName, id: node.id, className: node.className }))))}`);
      });
      const cards = await page.locator('.card-hover').evaluateAll(nodes => nodes.map(node => ({
        height: node.getBoundingClientRect().height, icon: getComputedStyle(node.querySelector('i')!, '::before').content
      })));
      assert.ok(cards.every(card => card.height >= 100 && card.height <= 175), `${width}: compact cards ${JSON.stringify(cards)}`);
      assert.ok(cards.every(card => card.icon !== 'none' && card.icon !== 'normal'));
      if (process.env.UI_EVIDENCE_DIRECTORY) {
        await mkdir(process.env.UI_EVIDENCE_DIRECTORY, { recursive: true });
        await page.screenshot({ path: path.join(process.env.UI_EVIDENCE_DIRECTORY, `home-${width}.png`), fullPage: true });
      }
    }
    await page.locator('a[href="pages/portal.html"]').click();
    await page.waitForURL(url => url.pathname === '/pages/portal.html');
    const destination = new URL(page.url());
    assert.equal(destination.searchParams.get('community_id'), community);
    assert.equal(new URL(destination.searchParams.get('return_to')!, app.base).pathname, '/index.html');
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    t.diagnostic('15 card destinations, four widths, local icon font, preserved permission attributes and read-only navigation checked');
  } finally { await page.close(); }
});

test('table icon actions and community header controls have visible button boundaries without enabling disabled actions', { skip: !chromePath }, async () => {
  const page = await openPage('/pages/community.html');
  try {
    assert.equal(await page.locator('#logoutBtn').evaluate(node => getComputedStyle(node).borderTopStyle), 'solid');
    await page.evaluate(() => {
      const table = document.createElement('table');
      table.innerHTML = '<tbody><tr><td><button title="Fixture action" type="button"><i class="bi bi-eye"></i></button><button title="Disabled fixture action" type="button" disabled><i class="bi bi-trash"></i></button></td></tr></tbody>';
      document.querySelector('main')!.appendChild(table);
    });
    for (const selector of ['button[title="Fixture action"]', 'button[title="Disabled fixture action"]']) {
      const button = page.locator(selector);
      assert.equal(await button.evaluate(node => getComputedStyle(node).borderTopStyle), 'solid');
      assert.ok((await button.boundingBox())!.height >= 36);
    }
    assert.equal(await page.locator('button[title="Disabled fixture action"]').isDisabled(), true);
    await page.locator('button[title="Fixture action"]').focus();
    assert.equal(await page.locator('button[title="Fixture action"]').evaluate(node => getComputedStyle(node).outlineStyle), 'solid');
  } finally { await page.close(); }
});
