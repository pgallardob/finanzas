import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { TestDatabase, startTestApp, TEST_ADMIN } from './helpers.js';
import { startSmtpInbox, actionLink } from './smtp-helper.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });

test('fresh client registration and recovery use the exact username while sharing the administrator mailbox', { skip: !chromePath }, async () => {
  const database = new TestDatabase(); await database.setup();
  const smtp = await startSmtpInbox(); const app = await startTestApp(database, { admin: true, mailer: smtp.mailer });
  const page = await browser.newPage({ locale: 'es-CL' });
  try {
    const root = await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]);
    await page.route('https://**/*', route => route.abort());
    await page.goto(app.base + '/register.html'); await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('#registerUsername').isVisible(), true);
    await page.locator('#registerUsername').fill('browser.treasury');
    await page.locator('#registerName').fill('Client account fixture'); await page.locator('#registerEmail').fill(TEST_ADMIN.email);
    await page.locator('#registerRole').selectOption('treasurer');
    await page.locator('#registerPassword').fill('Browser-username-password-2026'); await page.locator('#registerRepeat').fill('Browser-username-password-2026');
    await page.locator('#registerSubmit').click();
    await page.waitForFunction(() => document.getElementById('registerMessage')?.textContent?.includes('usuarios distintos'));
    await app.drainMail(); assert.equal(smtp.messages.length, 1);
    const link = actionLink(smtp.messages[0]); await page.goto(app.base + link.pathname + link.hash);
    await page.locator('#verifyEmailButton').click();
    await page.waitForFunction(() => document.getElementById('verifyMessage')?.textContent?.includes('Correo confirmado'));
    await page.goto(app.base + '/login.html'); await page.locator('#loginEmail').fill('browser.treasury');
    await page.locator('#loginPassword').fill('Browser-username-password-2026'); await page.locator('#loginSubmit').click();
    await page.waitForURL('**/pages/portal.html');
    assert.equal((await page.request.get(app.base + '/api/auth/me')).ok(), true);
    await page.goto(app.base + '/forgot-password.html'); await page.locator('#forgotEmail').fill('browser.treasury');
    await page.locator('#forgotForm button[type="submit"]').click();
    await page.waitForFunction(() => document.getElementById('forgotMessage')?.textContent?.includes('instrucciones'));
    await app.drainMail(); assert.equal(smtp.messages.length, 2);
    assert.match(smtp.messages[1].text || '', /browser\.treasury/);
    assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]), root);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
  } finally { await page.close(); await app.close(); await smtp.close(); await database.close(); }
});

test('account management displays and edits usernames without changing role definitions or the original root', { skip: !chromePath }, async () => {
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const page = await browser.newPage();
  try {
    const before = await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]);
    const policies = await database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code');
    const created = await app.request('/api/users', 'POST', { username: 'managed.fixture', email: TEST_ADMIN.email,
      full_name: 'Managed fixture', password: 'Managed-fixture-password-2026', role: 'treasurer' });
    assert.equal(created.status, 201);
    const [name, value] = app.cookie.split('='); await page.context().addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    await page.goto(app.base + '/pages/users.html');
    await page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready');
    const row = page.locator('#managedUsersBody tr').filter({ hasText: 'managed.fixture' });
    await row.getByRole('button', { name: 'Editar', exact: true }).click();
    assert.equal(await page.locator('#managedUsername').inputValue(), 'managed.fixture');
    await page.locator('#managedUsername').fill('managed.renamed'); await page.locator('#saveManagedUserBtn').click();
    await page.waitForFunction(() => document.getElementById('managedUsersBody')?.textContent?.includes('managed.renamed'));
    assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]), before);
    assert.deepEqual(await database.query('SELECT * FROM role_permissions ORDER BY role_code,permission_code'), policies);
  } finally { await page.close(); await app.close(); await database.close(); }
});
