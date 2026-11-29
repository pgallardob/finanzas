import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright-core';
import { TestDatabase, startTestApp } from './helpers.js';
import { startSmtpInbox, emailToken } from './smtp-helper.js';
import { verifyPassword } from '../scr/auth/passwords.js';

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((value): value is string => !!value && existsSync(value));
const initialPassword = 'Password-controls-initial-2026';
const changedPassword = 'Password-controls-changed-2026';
let browser: Browser;
before(async () => { if (chromePath) browser = await chromium.launch({ executablePath: chromePath, headless: true }); });
after(async () => { await browser?.close(); });

async function fixture() {
  const database = new TestDatabase(); await database.setup();
  const smtp = await startSmtpInbox(); const app = await startTestApp(database, { admin: true, mailer: smtp.mailer });
  const community = await app.request('/api/community', 'PUT', { name: 'Password fixture', type: 'houses', unit_count: 1 });
  assert.equal(community.status, 200);
  const created = await app.request('/api/users', 'POST', { username: 'password.fixture', email: 'password-fixture@example.invalid',
    full_name: 'Password fixture', password: initialPassword, role: 'treasurer', community_ids: [community.body.data.community.id] });
  assert.equal(created.status, 201);
  return { database, smtp, app, target: created.body.data, close: async () => { await app.close(); await smtp.close(); await database.close(); } };
}

async function login(page: Page, base: string) {
  await page.goto(base + '/login.html'); await page.locator('#loginEmail').fill('password.fixture');
  await page.locator('#loginPassword').fill(initialPassword); await page.locator('#loginSubmit').click();
  await page.waitForURL('**/change-password.html'); await page.locator('#currentPassword').waitFor({ state: 'visible' });
}
async function horizontal(page: Page, first: string, second: string) {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const a = await page.locator(first).boundingBox(); const b = await page.locator(second).boundingBox();
    assert.ok(a && b); assert.ok(Math.abs(a.y - b.y) <= 1, `Buttons must share one row at ${width}px`);
    assert.ok(a.x + a.width <= b.x + 1); assert.ok(a.x >= 0 && b.x + b.width <= width);
    assert.ok(a.height >= 44 && b.height >= 44);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
}

test('every password field has the shared eye control and local control assets', async () => {
  const root = new URL('../../frontend/', import.meta.url);
  const files = [...(await readdir(root)).filter(file => file.endsWith('.html')),
    ...(await readdir(new URL('pages/', root))).filter(file => file.endsWith('.html')).map(file => 'pages/' + file)];
  let fields = 0;
  for (const file of files) {
    const source = await readFile(new URL(file, root), 'utf8');
    for (const input of source.matchAll(/<input\b[^>]*type="password"[^>]*>/g)) {
      const id = /\bid="([^"]+)"/.exec(input[0])?.[1]; assert.ok(id, file);
      assert.ok(source.includes(`data-password-target="${id}"`), `${file}: ${id} must have an eye`);
      assert.ok(source.includes('/js/password-visibility.js'), file); assert.ok(source.includes('/css/password-controls.css'), file); fields++;
    }
  }
  assert.equal(fields, 11);
});

test('first login has three eyes horizontal actions and non-native mismatch and success feedback after redirect', { skip: !chromePath }, async () => {
  const f = await fixture(); const page = await browser.newPage(); let dialogs = 0; let changes = 0;
  page.on('dialog', async dialog => { dialogs++; await dialog.dismiss(); });
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/auth/change-password') changes++; });
  try {
    await login(page, f.app.base);
    for (const id of ['currentPassword', 'newPassword', 'repeatPassword']) {
      const input = page.locator('#' + id); const eye = page.locator(`[data-password-target="${id}"]`);
      await input.fill(initialPassword); assert.equal(await eye.getAttribute('type'), 'button');
      assert.equal(await eye.getAttribute('aria-controls'), id); await eye.click();
      assert.equal(await input.getAttribute('type'), 'text'); assert.equal(await eye.getAttribute('aria-pressed'), 'true');
      await eye.click(); assert.equal(await input.getAttribute('type'), 'password');
    }
    await horizontal(page, '#passwordForm button[type="submit"]', '#logoutBtn');
    await page.locator('#currentPassword').fill(initialPassword); await page.locator('#newPassword').fill(changedPassword);
    await page.locator('#repeatPassword').fill('Different-confirmation-2026');
    await page.locator('#passwordForm button[type="submit"]').click();
    await page.locator('#passwordFeedbackNotification[data-state="error"]').waitFor();
    assert.match(await page.locator('#passwordError').innerText(), /no coinciden/); assert.equal(changes, 0);
    await page.locator('#repeatPassword').fill(changedPassword);
    await page.locator('#passwordForm button[type="submit"]').click(); await page.waitForURL('**/index.html');
    await page.locator('#passwordFeedbackNotification[data-state="success"]').waitFor();
    assert.match(await page.locator('#passwordFeedbackNotification').innerText(), /Contraseña cambiada con éxito/);
    assert.equal(await page.locator('#passwordFeedbackNotification').getAttribute('role'), 'status');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('condominio:password-change-notice')), null);
    const [row] = await f.database.query('SELECT password_hash,must_change_password FROM profiles WHERE id=$1', [f.target.id]);
    assert.equal(await verifyPassword(changedPassword, row.password_hash), true); assert.equal(row.must_change_password, false);
    assert.equal(changes, 1); assert.equal(dialogs, 0);
  } finally { await page.close(); await f.close(); }
});

test('temporary-password modal masks on close respects disabled fields and shows reset success without native alerts', { skip: !chromePath }, async () => {
  const f = await fixture(); const page = await browser.newPage(); let dialogs = 0;
  page.on('dialog', async dialog => { dialogs++; await dialog.dismiss(); });
  try {
    const [name, value] = f.app.cookie.split('='); await page.context().addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.goto(f.app.base + '/pages/users.html');
    await page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready');
    const row = page.locator('#managedUsersBody tr').filter({ hasText: 'password.fixture' });
    await row.getByRole('button', { name: 'Editar', exact: true }).click();
    await page.locator('#managedAccountActions').getByRole('button', { name: 'Restablecer contraseña', exact: true }).click();
    const eye = page.locator('[data-password-target="resetTemporaryPassword"]');
    await page.locator('#resetTemporaryPassword').fill(changedPassword); await eye.click();
    assert.equal(await page.locator('#resetTemporaryPassword').getAttribute('type'), 'text');
    await page.evaluate(() => { (document.getElementById('resetTemporaryPassword') as HTMLInputElement).disabled = true; });
    await page.waitForFunction(() => (document.querySelector('[data-password-target="resetTemporaryPassword"]') as HTMLButtonElement).disabled);
    assert.equal(await page.locator('#resetTemporaryPassword').getAttribute('type'), 'password');
    await page.evaluate(() => { (document.getElementById('resetTemporaryPassword') as HTMLInputElement).disabled = false; });
    await horizontal(page, '#saveManagedPasswordBtn', '#cancelPasswordReset');
    await page.locator('#cancelPasswordReset').click();
    await page.locator('#managedAccountActions').getByRole('button', { name: 'Restablecer contraseña', exact: true }).click();
    assert.equal(await page.locator('#resetTemporaryPassword').inputValue(), '');
    assert.equal(await eye.getAttribute('aria-pressed'), 'false');
    await page.locator('#resetTemporaryPassword').fill(changedPassword); await page.locator('#saveManagedPasswordBtn').click();
    await page.locator('#passwordFeedbackNotification[data-state="success"]').waitFor();
    assert.match(await page.locator('#passwordFeedbackNotification').innerText(), /Contraseña restablecida con éxito/);
    assert.equal(await page.locator('#resetPasswordDialog').isVisible(), false); assert.equal(dialogs, 0);
  } finally { await page.close(); await f.close(); }
});

test('recovery shows mismatch without consuming its token and success with masked cleared fields', { skip: !chromePath }, async () => {
  const f = await fixture(); const page = await browser.newPage(); let resets = 0; let dialogs = 0;
  page.on('dialog', async dialog => { dialogs++; await dialog.dismiss(); });
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/auth/reset-password') resets++; });
  try {
    await f.app.request('/api/auth/forgot-password', 'POST', { username: 'password.fixture' }); await f.app.drainMail();
    assert.equal(f.smtp.messages.length, 1);
    await page.goto(f.app.base + '/reset-password.html#token=' + emailToken(f.smtp.messages[0]));
    await page.locator('#resetPassword').fill(changedPassword); await page.locator('#resetRepeat').fill('Wrong-confirmation-2026');
    await page.locator('#resetSubmit').click(); await page.locator('#passwordFeedbackNotification[data-state="error"]').waitFor();
    assert.equal(resets, 0);
    await page.locator('#resetRepeat').fill(changedPassword); await page.locator('[data-password-target="resetPassword"]').click();
    await page.locator('#resetSubmit').click(); await page.locator('#passwordFeedbackNotification[data-state="success"]').waitFor();
    assert.equal(await page.locator('#resetPassword').getAttribute('type'), 'password');
    assert.equal(await page.locator('#resetPassword').inputValue(), ''); assert.equal(resets, 1); assert.equal(dialogs, 0);
    assert.match(await page.locator('#resetMessage').innerText(), /contraseña/i);
  } finally { await page.close(); await f.close(); }
});

test('registration mismatch uses the same on-screen feedback and sends no registration request', { skip: !chromePath }, async () => {
  const f = await fixture(); const page = await browser.newPage(); let registrations = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/auth/register') registrations++; });
  try {
    await page.goto(f.app.base + '/register.html'); await page.locator('#registerUsername').waitFor({ state: 'visible' });
    await page.locator('#registerName').fill('Mismatch fixture'); await page.locator('#registerUsername').fill('mismatch.fixture');
    await page.locator('#registerEmail').fill('mismatch@example.invalid'); await page.locator('#registerPassword').fill(initialPassword);
    await page.locator('#registerRepeat').fill(changedPassword); await page.locator('#registerSubmit').click();
    await page.locator('#passwordFeedbackNotification[data-state="error"]').waitFor(); assert.equal(registrations, 0);
    assert.match(await page.locator('#registerError').innerText(), /no coinciden/);
  } finally { await page.close(); await f.close(); }
});

test('blocked notice storage keeps a successful change visible with a Continue link instead of losing feedback', { skip: !chromePath }, async () => {
  const f = await fixture(); const page = await browser.newPage();
  try {
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) { if (key === 'condominio:password-change-notice') throw new DOMException('Blocked fixture'); return set.call(this, key, value); };
    });
    await login(page, f.app.base); await page.locator('#currentPassword').fill('Wrong-current-password-2026');
    await page.locator('#newPassword').fill(changedPassword); await page.locator('#repeatPassword').fill(changedPassword);
    await page.locator('#passwordForm button[type="submit"]').click(); await page.locator('#passwordFeedbackNotification[data-state="error"]').waitFor();
    assert.equal(await page.locator('#passwordForm').isVisible(), true);
    await page.locator('#currentPassword').fill(initialPassword); await page.locator('#passwordForm button[type="submit"]').click();
    await page.locator('#passwordFeedbackNotification[data-state="success"]').waitFor();
    assert.equal(new URL(page.url()).pathname, '/change-password.html'); assert.equal(await page.locator('#passwordForm').isVisible(), false);
    await page.getByRole('link', { name: 'Continuar', exact: true }).click(); await page.waitForURL('**/index.html');
  } finally { await page.close(); await f.close(); }
});

test('an administrator resetting their own password sees success on login and the revoked directory is cleared', { skip: !chromePath }, async () => {
  const f = await fixture(); const page = await browser.newPage(); const dialogs: string[] = [];
  page.on('dialog', async dialog => { dialogs.push(dialog.type()); if (dialog.type() === 'confirm') await dialog.accept(); else await dialog.dismiss(); });
  try {
    const [name, value] = f.app.cookie.split('='); await page.context().addCookies([{ name, value, url: f.app.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.goto(f.app.base + '/pages/users.html');
    await page.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready');
    await page.locator('#managedUsersBody tr').filter({ hasText: 'Test administrator' }).getByRole('button', { name: 'Editar', exact: true }).click();
    await page.locator('#managedAccountActions').getByRole('button', { name: 'Restablecer contraseña', exact: true }).click();
    await page.locator('#resetTemporaryPassword').fill('Admin-self-reset-fixture-2026'); await page.locator('#saveManagedPasswordBtn').click();
    await page.waitForURL('**/login.html'); await page.locator('#passwordFeedbackNotification[data-state="success"]').waitFor();
    assert.match(await page.locator('#passwordFeedbackNotification').innerText(), /Contraseña restablecida con éxito/);
    assert.deepEqual(dialogs, ['confirm']); assert.equal((await f.app.request('/api/auth/me')).status, 401);
  } finally { await page.close(); await f.close(); }
});
