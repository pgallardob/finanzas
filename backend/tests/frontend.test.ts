import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import { readFile, readdir, mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { parse } from 'acorn';
import { chromium, type Browser, type Page, type Locator } from 'playwright-core';
import { startTestApp, LegacyTestDatabase as TestDatabase, TEST_ADMIN } from './helpers.js';
import { startSmtpInbox, actionLink } from './smtp-helper.js';
import { createSmtpMailer } from '../scr/auth/mailer.js';
import { seedReviewData } from '../scripts/review-data-fixture.js';

const frontend = new URL('../../frontend/', import.meta.url);
const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((candidate): candidate is string => !!candidate && existsSync(candidate));
const database = new TestDatabase();
let app: Awaited<ReturnType<typeof startTestApp>>;
let browser: Browser;
let smtp: Awaited<ReturnType<typeof startSmtpInbox>>;
let paymentId: string;
let payslipId: string;
let fixturePropertyId: string;
let browserUserSequence = 0;
const browserInitialPassword = 'Browser-initial-password-2026';
const browserChangedPassword = 'Browser-changed-password-2026';
const malicious = `O'Connor <img src=x onerror="window.__xss=1">`;
let testUploadDir: string;
const oldUploadDir = process.env.UPLOAD_DIR;

before(async () => {
  if (!chromePath) return;
  const root = process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir();
  await mkdir(root, { recursive: true });
  testUploadDir = await mkdtemp(path.join(root, 'condominio-browser-test-'));
  process.env.UPLOAD_DIR = testUploadDir;
  await database.setup();
  await database.query('INSERT INTO owners(rut, full_name) VALUES ($1, $2)', ['owner-test', malicious]);
  const [property] = await database.query("INSERT INTO properties(unit_number, owner_rut) VALUES ('001', 'owner-test') RETURNING id");
  fixturePropertyId = property.id;
  const [charge] = await database.query("INSERT INTO charges(property_id, period, amount, due_date) VALUES ($1, '2025-01-01', 100000, '2025-01-31') RETURNING id", [property.id]);
  const [pay] = await database.query("INSERT INTO payments(property_id, amount) VALUES ($1, 30000) RETURNING id", [property.id]);
  paymentId = pay.id;
  await database.query('INSERT INTO payment_details(payment_id, charge_id, amount) VALUES ($1, $2, 30000)', [pay.id, charge.id]);
  await database.query('INSERT INTO employees(rut, full_name, salary) VALUES ($1, $2, 800000)', ['employee-test', malicious]);
  const [slip] = await database.query("INSERT INTO payslips(employee_rut, period, base_salary, bonuses) VALUES ('employee-test', '2025-01-01', 500000, 10000) RETURNING id");
  payslipId = slip.id;
  await database.query('INSERT INTO providers(rut, name) VALUES ($1, $2)', ['provider-test', malicious]);
  await database.query("INSERT INTO expenses(provider_rut, description, amount, expense_date, status) VALUES ('provider-test', $1, 5000, current_date, 'paid')", [malicious]);
  smtp = await startSmtpInbox();
  app = await startTestApp(database, { admin: true, mailer: smtp.mailer });
  browser = await chromium.launch({ executablePath: chromePath, headless: true });
});
after(async () => {
  await browser?.close(); await app?.close(); await database.close();
  await smtp?.close();
  if (testUploadDir) await rm(testUploadDir, { recursive: true, force: true });
  if (oldUploadDir === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = oldUploadDir;
});

async function pageFor(url: string): Promise<Page> {
  const page = await browser.newPage({ locale: 'es-CL', timezoneId: 'America/Santiago' });
  await authenticatePage(page);
  // Only styling CDN resources are blocked. Chart.js and every API call are real,
  // served locally, and the database is isolated from configured Neon credentials.
  await page.route('https://**/*', route => route.abort());
  await page.goto(app.base + url);
  await page.waitForLoadState('networkidle');
  return page;
}

async function authenticatePage(page: Page) {
  const [name, value] = app.cookie.split('=');
  await page.context().addCookies([{ name, value, url: app.base, httpOnly: true, sameSite: 'Lax' }]);
}

async function unitOptionLabels(page: Page, selector: string) {
  const labels = await page.locator(selector + ' option').allTextContents();
  assert.equal(labels[0], 'Seleccione una opción');
  for (const label of labels.slice(1)) assert.ok(label.includes(' — '), 'Each unit option must retain its identifier and expose its state summary');
  return labels.map((label, index) => index ? label.slice(0, label.indexOf(' — ')) : label);
}

test('active frontend JavaScript parses and contains no duplicate function declarations', async () => {
  for (const filename of await readdir(new URL('js/', frontend))) {
    if (!filename.endsWith('.js')) continue;
    const source = await readFile(new URL(`js/${filename}`, frontend), 'utf8');
    const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'script' });
    const names = ast.body.filter(node => node.type === 'FunctionDeclaration').map(node => node.id!.name);
    assert.equal(new Set(names).size, names.length, `${filename}: duplicate function`);
  }
});

test('every local HTML dependency and navigation target exists', async () => {
  const files = ['index.html', 'login.html', 'change-password.html', 'register.html', 'forgot-password.html', 'reset-password.html', 'verify-email.html',
    ...(await readdir(new URL('pages/', frontend))).map(name => 'pages/' + name)];
  for (const file of files) {
    const html = await readFile(new URL(file, frontend), 'utf8');
    for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^(https?:|#|mailto:|data:)/.test(match[1]) || match[1].startsWith('/vendor/')) continue;
      const relative = match[1].startsWith('/') ? new URL(match[1].slice(1), frontend) : new URL(match[1], new URL(file, frontend));
      assert.ok(existsSync(relative), `${file}: missing ${match[1]}`);
    }
  }
});

test('all application pages include the shared footer assets once and preserve personalized credits', async () => {
  const files = ['index.html', 'login.html', 'change-password.html', 'register.html', 'forgot-password.html', 'reset-password.html', 'verify-email.html',
    ...(await readdir(new URL('pages/', frontend))).filter(name => name.endsWith('.html')).map(name => 'pages/' + name)];
  assert.equal(files.length, 25);
  for (const file of files) {
    const html = await readFile(new URL(file, frontend), 'utf8');
    assert.equal([...html.matchAll(/src="\/js\/footer\.js"/g)].length, 1, `${file}: shared footer script required once`);
    assert.equal([...html.matchAll(/href="\/css\/footer\.css"/g)].length, 1, `${file}: shared footer style required once`);
  }
  const personalized = '&copy; 2026 Administrador Condominio. Todos los derechos reservados. Desarrollado por P.Gallardo.';
  for (const file of ['index.html', 'pages/dashboard.html']) assert.ok((await readFile(new URL(file, frontend), 'utf8')).includes(personalized), `${file}: personal credit must remain unchanged`);
});

test('shared helpers escape HTML/inline arguments, CSV formulas and local dates without mutating records', async () => {
  const source = await readFile(new URL('js/shared.js', frontend), 'utf8');
  const context = vm.createContext({ URL, window: { location: { origin: 'http://localhost:3001' } } });
  vm.runInContext(source, context);
  assert.equal(vm.runInContext(`escapeHtml('<img onerror="x">')`, context), '&lt;img onerror=&quot;x&quot;&gt;');
  assert.equal(vm.runInContext(`csvCell('=1+1')`, context), '"\'=1+1"');
  assert.equal(vm.runInContext(`csvCell('a;b\\nc')`, context), '"a;b\nc"');
  assert.equal(vm.runInContext(`documentUrl('javascript:alert(1)')`, context), '');
  assert.equal(vm.runInContext(`documentUrl('/uploads/test.pdf')`, context), 'http://localhost:3001/uploads/test.pdf');
});

test('all twenty-five pages load without JavaScript errors, undefined handlers or stored markup execution', { skip: !chromePath }, async () => {
  const issues: string[] = [];
  for (const url of ['/', '/pages/dashboard.html', '/pages/owners.html', '/pages/properties.html', '/pages/charges.html',
    '/pages/payments.html', '/pages/employees.html', '/pages/payslips.html', '/pages/expenses.html',
    '/pages/egresos.html', '/pages/morosidad.html', '/pages/history.html', '/pages/reports.html',
    '/pages/users.html', '/pages/certificates.html', '/pages/portal.html', '/login.html', '/change-password.html',
    '/register.html', '/forgot-password.html', '/reset-password.html', '/verify-email.html', '/pages/community.html', '/pages/certificate-settings.html', '/pages/certificate-archive.html']) {
    const page = await browser.newPage();
    await authenticatePage(page);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.url().startsWith(app.base + '/api/') && response.status() >= 400) {
        errors.push(`API ${response.status()}: ${new URL(response.url()).pathname}`);
      }
    });
    await page.route('https://**/*', route => route.abort());
    await page.goto(app.base + url); await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('footer').count(), 1, `${url}: one shared footer`);
    const footer = await page.locator('#appFooter').evaluate(element => ({ position: getComputedStyle(element).position, bottom: element.getBoundingClientRect().bottom, viewport: innerHeight }));
    assert.equal(footer.position, 'fixed', `${url}: footer must remain fixed`);
    assert.ok(Math.abs(footer.bottom - footer.viewport) < 1, `${url}: footer must meet the viewport bottom`);
    const missing = await page.evaluate(() => [...document.querySelectorAll('*')].flatMap(element =>
      [...element.attributes].filter(attribute => attribute.name.startsWith('on')).flatMap(attribute => {
        const name = /^\s*([\w$]+(?:\.[\w$]+)*)\(/.exec(attribute.value)?.[1];
        const handler = name?.split('.').reduce((value: any, key) => value?.[key], window as any);
        return name && typeof handler !== 'function' ? [name] : [];
      })));
    if (errors.length) issues.push(`${url}: ${errors.join(', ')}`);
    if (missing.length) issues.push(`${url}: undefined handlers ${missing.join(', ')}`);
    if (await page.evaluate(() => (window as any).__xss)) issues.push(`${url}: stored HTML executed`);
    await page.close();
  }
  assert.deepEqual(issues, []);
});

test('footer stays at the viewport bottom for every role, survives scroll and resizing, and never covers final controls', { skip: !chromePath }, async () => {
  const expected = '© 2026 Administrador Condominio. Todos los derechos reservados. Desarrollado por P.Gallardo.';
  const routes = {
    super_admin: ['/index.html', '/change-password.html', '/pages/dashboard.html', '/pages/owners.html', '/pages/properties.html', '/pages/charges.html',
      '/pages/payments.html', '/pages/employees.html', '/pages/payslips.html', '/pages/expenses.html', '/pages/egresos.html', '/pages/morosidad.html',
      '/pages/history.html', '/pages/reports.html', '/pages/users.html', '/pages/certificates.html', '/pages/portal.html', '/pages/community.html', '/pages/certificate-settings.html', '/pages/certificate-archive.html'],
    treasurer: ['/index.html', '/change-password.html', '/pages/dashboard.html', '/pages/owners.html', '/pages/properties.html', '/pages/charges.html',
      '/pages/payments.html', '/pages/employees.html', '/pages/payslips.html', '/pages/expenses.html', '/pages/egresos.html', '/pages/morosidad.html',
      '/pages/history.html', '/pages/reports.html', '/pages/certificates.html'],
    secretary: ['/index.html', '/change-password.html', '/pages/owners.html', '/pages/properties.html', '/pages/certificates.html'],
    user: ['/change-password.html', '/pages/portal.html', '/pages/certificates.html']
  };
  for (const [role, pages] of Object.entries(routes)) {
    const email = await browserAccount(role, role === 'user' ? [fixturePropertyId] : []);
    const page = await anonymousPage();
    try {
      await signIn(page, email, browserInitialPassword); await changeInitialPassword(page);
      const writes: string[] = []; const errors: string[] = [];
      page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url()); });
      page.on('pageerror', error => errors.push(error.message));
      for (const pathname of pages) {
        await page.setViewportSize({ width: 1280, height: 900 }); await page.goto(app.base + pathname); await page.waitForLoadState('networkidle');
        assert.equal(new URL(page.url()).pathname, pathname, `${role}: authorized footer page must load`);
        assert.equal(await page.locator('footer').count(), 1); assert.equal((await page.locator('#appFooter').textContent())?.trim(), expected);
        await page.evaluate(() => {
          const footer = document.getElementById('appFooter')!;
          const spacer = document.createElement('div'); spacer.style.height = '1600px'; spacer.setAttribute('data-footer-test', '');
          const button = document.createElement('button'); button.id = 'footerScrollEnd'; button.type = 'button'; button.textContent = 'Footer scroll test control';
          button.addEventListener('click', () => { (window as any).__footerControlClicked = true; });
          document.body.insertBefore(spacer, footer); document.body.insertBefore(button, footer);
        });
        for (const offset of [0, 500, 100000]) {
          await page.evaluate(top => scrollTo(0, top), offset);
          await page.waitForFunction(() => Math.abs(document.getElementById('appFooter')!.getBoundingClientRect().bottom - innerHeight) < 1);
          const box = await page.locator('#appFooter').boundingBox(); assert.ok(box && box.y >= 0 && Math.abs(box.y + box.height - 900) < 1, `${role} ${pathname}: fixed during scroll`);
        }
        await page.locator('#footerScrollEnd').click();
        assert.equal(await page.evaluate(() => (window as any).__footerControlClicked), true);
        const last = await page.evaluate(() => ({ button: document.getElementById('footerScrollEnd')!.getBoundingClientRect().bottom, footer: document.getElementById('appFooter')!.getBoundingClientRect().top }));
        assert.ok(last.button <= last.footer + 1, `${role} ${pathname}: last control must be above the footer`);
      }
      for (const [width, height] of [[390, 844], [320, 640]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(() => parseFloat(getComputedStyle(document.body).paddingBottom) >= document.getElementById('appFooter')!.getBoundingClientRect().height - 1);
        await page.locator('#footerScrollEnd').click();
        const box = await page.locator('#appFooter').boundingBox(); assert.ok(box && Math.abs(box.x) < 1 && Math.abs(box.width - width) < 1 && Math.abs(box.y + box.height - height) < 1);
        const last = await page.evaluate(() => ({ button: document.getElementById('footerScrollEnd')!.getBoundingClientRect().bottom, footer: document.getElementById('appFooter')!.getBoundingClientRect().top }));
        assert.ok(last.button <= last.footer + 1, `${role}: mobile final control remains clear`);
      }
      await page.locator('#appFooter').evaluate(footer => { (footer as HTMLElement).style.fontSize = '20px'; });
      await page.waitForFunction(() => parseFloat(getComputedStyle(document.body).paddingBottom) >= document.getElementById('appFooter')!.getBoundingClientRect().height - 1);
      await page.addScriptTag({ url: app.base + '/js/footer.js' }); assert.equal(await page.locator('footer').count(), 1, 'Repeated initialization must not duplicate the footer');
      assert.deepEqual(errors, []); assert.deepEqual(writes, [], 'Footer rendering, scrolling and resizing must never write API data');
    } finally { await page.close(); }
  }
});

test('dashboard year, refresh, retry and navigation controls use real isolated data without changing amounts', { skip: !chromePath }, async () => {
  const isolated = new TestDatabase();
  let local: Awaited<ReturnType<typeof startTestApp>> | undefined;
  let page: Page | undefined;
  try {
    await isolated.setup();
    const [unit] = await isolated.query("INSERT INTO properties(unit_number) VALUES ('U-01') RETURNING id");
    await isolated.query("INSERT INTO properties(unit_number) VALUES ('U-02')");
    await isolated.query("INSERT INTO charges(property_id,period,amount,due_date) VALUES ($1,'2024-01-01',40000,'2024-01-31')", [unit.id]);
    await isolated.query("INSERT INTO payments(property_id,amount,payment_date,status) VALUES ($1,30000,'2024-01-15','approved')", [unit.id]);
    await isolated.query("INSERT INTO expenses(description,amount,expense_date,status) VALUES ('Fixture expense',9000,'2024-01-15','paid')");
    local = await startTestApp(isolated, { admin: true });
    page = await browser.newPage();
    const [name, value] = local.cookie.split('=');
    await page.context().addCookies([{ name, value, url: local.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    const writes: string[] = [];
    page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(new URL(request.url()).pathname); });
    await page.goto(local.base + '/pages/dashboard.html'); await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('#dashboardYear').count(), 1, 'Dashboard must expose a working year control');
    await page.waitForFunction(() => document.getElementById('dashboardStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#totalProperties').textContent(), '2');
    assert.equal(await page.locator('#debtorCount').textContent(), '1 unidad en mora');
    assert.match(await page.locator('#alertsList').textContent() || '', /Cobro vencido/);
    assert.match(await page.locator('#alertsList').textContent() || '', /U-01/);
    assert.equal(await page.locator('#pendingPaymentsCount').textContent(), '0');
    await page.locator('#dashboardYear').fill('2024'); await page.locator('#refreshDashboard').click();
    await page.waitForFunction(() => document.getElementById('dashboardStatus')?.dataset.state === 'ready');
    const annual = await page.locator('#incomeExpenseChart').evaluate(canvas => (window as any).Chart.getChart(canvas).data.datasets.map((dataset: any) => dataset.data[0]));
    assert.deepEqual(annual, [30000, 9000]);
    assert.match(await page.locator('#annualChartTitle').textContent() || '', /2024/);
    assert.match(await page.locator('#dashboardScope').textContent() || '', /mes actual/);
    await isolated.query("INSERT INTO payments(property_id,amount,payment_date,status) VALUES ($1,7000,'2024-01-20','approved')", [unit.id]);
    await page.locator('#refreshDashboard').click();
    await page.waitForFunction(() => document.getElementById('dashboardStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#incomeExpenseChart').evaluate(canvas => (window as any).Chart.getChart(canvas).data.datasets[0].data[0]), 37000);
    assert.equal(await page.evaluate(() => Object.keys((window as any).Chart.instances).length), 4);
    const amounts = await page.locator('#monthlyIncome,#monthlyExpenses,#totalDebt,#monthlyBalance').allTextContents();
    await page.route('**/api/dashboard/kpis', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Fixture outage' }) }));
    await page.locator('#refreshDashboard').click();
    await page.waitForFunction(() => document.getElementById('dashboardStatus')?.dataset.state === 'error');
    assert.deepEqual(await page.locator('#monthlyIncome,#monthlyExpenses,#totalDebt,#monthlyBalance').allTextContents(), amounts);
    assert.equal(await page.locator('#refreshDashboard').isEnabled(), true);
    await page.unroute('**/api/dashboard/kpis'); await page.locator('#refreshDashboard').click();
    await page.waitForFunction(() => document.getElementById('dashboardStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#connectionNotice').count(), 0);
    await page.locator('#dashboardYear').fill('2023'); await page.locator('#refreshDashboard').click();
    await page.waitForFunction(() => document.getElementById('dashboardStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#annualChartEmpty').isVisible(), true);
    const reads: string[] = [];
    page.on('request', request => { if (request.url().includes('/api/dashboard/')) reads.push(request.url()); });
    await page.locator('#dashboardYear').fill('1800'); await page.locator('#refreshDashboard').click();
    await page.waitForLoadState('networkidle'); assert.equal(reads.length, 0);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForFunction(() => [...document.querySelectorAll('.dashboard-chart canvas')].every(canvas =>
        Math.abs(canvas.getBoundingClientRect().width - canvas.parentElement!.clientWidth) < 1)).catch(async error => {
          console.error('Dashboard resize diagnostic', width, await page!.evaluate(() => [...document.querySelectorAll('.dashboard-chart canvas')].map(canvas => ({
            id: canvas.id, canvasWidth: canvas.getBoundingClientRect().width, parentWidth: canvas.parentElement!.clientWidth,
            parentStyle: getComputedStyle(canvas.parentElement!).cssText, canvasStyle: (canvas as HTMLElement).style.cssText,
            chartWidth: (window as any).Chart.getChart(canvas)?.width, bodyWidth: document.documentElement.scrollWidth, viewport: innerWidth
          }))));
          throw error;
        });
      const layout = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth,
        overflow: [...document.querySelectorAll('body *')].filter(element => element.getBoundingClientRect().right > innerWidth + 1).map(element => element.id || element.className) }));
      assert.ok(layout.scrollWidth <= width, `${width}: horizontal overflow ${JSON.stringify(layout)}`);
      for (const selector of ['#dashboardYear', '#refreshDashboard', '#logoutBtn', '.dashboard-header a']) {
        const box = await page.locator(selector).boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width, `${width}: ${selector} outside viewport`);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const [selector, target] of [
      ['a:has(#monthlyIncome)', '/pages/payments.html'], ['a:has(#monthlyExpenses)', '/pages/egresos.html'],
      ['a:has(#totalDebt)', '/pages/morosidad.html'], ['a:has(#monthlyBalance)', '/pages/reports.html'],
      ['a:has(#totalProperties)', '/pages/properties.html'], ['a:has(#pendingPaymentsCount)', '/pages/payments.html'],
      ['.dashboard-section-heading a', '/pages/morosidad.html']
    ]) {
      await page.locator(selector).click(); await page.waitForURL(url => url.pathname === target);
      const origin: URL = new URL(new URL(page.url()).searchParams.get('return_to')!, local.base);
      assert.equal(origin.pathname, '/pages/dashboard.html'); assert.equal(origin.searchParams.get('year'), '2023');
      await page.getByRole('link', { name: 'Volver', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/pages/dashboard.html');
      await page.waitForFunction(() => document.getElementById('dashboardStatus')?.dataset.state === 'ready');
      assert.equal(await page.locator('#dashboardYear').inputValue(), '2023');
    }
    assert.deepEqual(writes, [], 'Dashboard refresh and year selection must not modify records');
    await page.getByRole('link', { name: 'Volver', exact: true }).click(); await page.waitForURL('**/index.html');
    await page.goto(local.base + '/pages/dashboard.html'); await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Salir', exact: true }).click(); await page.waitForURL('**/login.html');
    assert.deepEqual(writes, ['/api/auth/logout']);
  } finally {
    await page?.close(); await local?.close(); await isolated.close();
  }
});

test('owners controls persist multiple units, combine filters and export or print the correct tab', { skip: !chromePath }, async () => {
  const isolated = new TestDatabase();
  let local: Awaited<ReturnType<typeof startTestApp>> | undefined;
  let page: Page | undefined;
  try {
    await isolated.setup();
    for (let number = 1; number <= 7; number++) await isolated.query('INSERT INTO owners(rut,full_name,active) VALUES ($1,$2,$3)',
      [`directory-${number}`, `Owner ${number}`, number !== 7]);
    const units = [];
    for (let number = 1; number <= 4; number++) units.push((await isolated.query('INSERT INTO properties(unit_number,owner_rut) VALUES ($1,$2) RETURNING id',
      [`U-0${number}`, number <= 2 ? 'directory-1' : null]))[0]);
    await isolated.query("INSERT INTO tenants(rut,full_name,property_number) VALUES ('tenant-fixture','Tenant Fixture','T-01')");
    local = await startTestApp(isolated, { admin: true });
    page = await browser.newPage();
    const [name, value] = local.cookie.split('=');
    await page.context().addCookies([{ name, value, url: local.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    await page.addInitScript(() => { window.print = () => { (window.parent as any).__directoryPrint = document.body.textContent; }; });
    const errors: string[] = [];
    const writes: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(new URL(request.url()).pathname); });
    await page.goto(local.base + '/pages/owners.html');
    await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#ownersTableBody tr').count(), 5);
    assert.equal(await page.locator('#totalRecords').textContent(), '7 registros');
    assert.match(await page.locator('#ownersTableBody tr').first().textContent() || '', /U-01, U-02/);
    const allDownloadEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Exportar CSV', exact: true }).click();
    const allCsv = await allDownloadEvent;
    assert.match(await readFile((await allCsv.path())!, 'utf8'), /Owner 7/, 'Export must include filtered rows beyond the visible page');
    await page.getByRole('button', { name: '2', exact: true }).click();
    assert.equal(await page.locator('#paginationInfo').textContent(), 'Mostrando 6-7 de 7 registros');
    await page.locator('#filterName').fill('missing'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await page.locator('#totalRecords').textContent(), '0 registros');
    assert.equal(await page.locator('#paginationContainer button').count(), 0);
    await page.getByRole('button', { name: 'Limpiar', exact: true }).click();
    await page.locator('#filterRut').fill('directory-1'); await page.locator('#filterName').fill(' owner '); await page.locator('#filterProperty').fill('u-02');
    await page.locator('#filterName').press('Enter');
    assert.equal(await page.locator('#totalRecords').textContent(), '1 registros');
    let downloadEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Exportar CSV', exact: true }).click();
    const ownersCsv = await downloadEvent;
    assert.equal(ownersCsv.suggestedFilename(), 'propietarios.csv');
    assert.match(await readFile((await ownersCsv.path())!, 'utf8'), /U-01, U-02/);
    await page.getByRole('button', { name: 'Imprimir', exact: true }).click();
    await page.waitForFunction(() => (window as any).__directoryPrint?.includes('U-01, U-02'));
    await page.getByRole('tab', { name: 'Arrendatarios', exact: true }).click();
    assert.equal(await page.locator('#listTitle').textContent(), 'Lista de Arrendatarios');
    downloadEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Exportar CSV', exact: true }).click();
    const tenantsCsv = await downloadEvent;
    const tenantText = await readFile((await tenantsCsv.path())!, 'utf8');
    assert.equal(tenantsCsv.suggestedFilename(), 'arrendatarios.csv');
    assert.match(tenantText, /Tenant Fixture/); assert.doesNotMatch(tenantText, /Owner/);
    await page.getByRole('button', { name: 'Imprimir', exact: true }).click();
    await page.waitForFunction(() => (window as any).__directoryPrint?.includes('Tenant Fixture'));
    assert.doesNotMatch(await page.evaluate(() => (window as any).__directoryPrint), /Owner/);
    await page.getByRole('tab', { name: 'Propietarios', exact: true }).click();
    await page.locator('#filterStatus').selectOption('inactive'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.match(await page.locator('#ownersTableBody').textContent() || '', /Owner 7/);
    await page.getByRole('button', { name: 'Limpiar', exact: true }).click();
    assert.deepEqual(writes, [], 'Viewing, filtering, paging and reports must not write records');
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#ownerModal').evaluate(element => element.classList.contains('active')), false);
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    await page.locator('#ownerModal').click({ position: { x: 2, y: 2 } });
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    await page.locator('#ownerRut').fill('directory-new'); await page.locator('#ownerName').fill('New Owner');
    await page.locator('#ownerStatus').selectOption('active');
    await page.locator(`#ownerUnitChoices input[value="${units[2].id}"]`).check();
    await page.locator(`#ownerUnitChoices input[value="${units[3].id}"]`).check();
    await page.locator('#ownerForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => !document.getElementById('ownerModal')?.classList.contains('active') && document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.deepEqual(writes, ['/api/owners'], 'Double submit must create only one atomic owner request');
    await page.reload(); await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    let saved = (await local.request('/api/owners/directory-new')).body.data;
    assert.equal(saved.properties.length, 2);
    await page.locator('#filterRut').fill('directory-new'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await page.getByRole('button', { name: 'Editar New Owner', exact: true }).click();
    assert.equal(await page.locator('#ownerUnitChoices input:checked').count(), 2);
    await page.locator('#ownerName').fill('Updated Owner'); await page.locator('#ownerStatus').selectOption('inactive');
    await page.locator('#ownerForm button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('ownerModal')?.classList.contains('active') && document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.equal(await page.getByRole('button', { name: 'Eliminar Updated Owner', exact: true }).isDisabled(), false);
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    await page.locator('#ownerRut').fill('directory-new'); await page.locator('#ownerName').fill('Duplicate');
    await page.locator('#ownerStatus').selectOption('active');
    await page.locator('#ownerForm button[type="submit"]').click();
    await page.waitForFunction(() => !!document.getElementById('ownerFormError')?.textContent);
    assert.equal(await page.locator('#ownerModal').evaluate(element => element.classList.contains('active')), true);
    assert.equal(await page.locator('#ownerName').inputValue(), 'Duplicate');
    await page.locator('#ownerModal').getByRole('button', { name: 'Cancelar', exact: true }).click();
    await page.getByRole('button', { name: 'Editar Updated Owner', exact: true }).click();
    assert.equal(await page.locator('#ownerStatus').inputValue(), 'inactive');
    await page.locator('#ownerStatus').selectOption('active');
    for (const unit of units.slice(2)) await page.locator(`#ownerUnitChoices input[value="${unit.id}"]`).uncheck();
    await page.locator('#ownerForm button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('ownerModal')?.classList.contains('active') && document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.equal((await local.request('/api/owners/directory-new')).body.data.active, true);
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('button', { name: 'Eliminar Updated Owner', exact: true }).click();
    assert.equal((await local.request('/api/owners/directory-new')).status, 200);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Eliminar Updated Owner', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('ownersTableBody')?.textContent?.includes('Updated Owner') && document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.equal((await local.request('/api/owners/directory-new')).status, 404);
    await page.route('**/api/owners', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Fixture outage' }) }));
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'error');
    await page.unroute('**/api/owners'); await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#connectionNotice').count(), 0);
    await page.route('**/api/auth/me', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Fixture auth outage' }) }));
    await page.reload();
    await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'error');
    assert.equal(await page.locator('#refreshDirectory').isEnabled(), true);
    await page.unroute('**/api/auth/me'); await page.reload();
    await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.deepEqual(errors, []);
    assert.equal((await isolated.query('SELECT count(*)::integer AS count FROM charges'))[0].count, 0);
  } finally { await page?.close(); await local?.close(); await isolated.close(); }
});

test('empty owner unit selection registers independent states and every updated select starts sorted and unselected', { skip: !chromePath }, async () => {
  const isolated = new TestDatabase();
  let local: Awaited<ReturnType<typeof startTestApp>> | undefined;
  let page: Page | undefined;
  try {
    await isolated.setup(); local = await startTestApp(isolated, { admin: true });
    page = await browser.newPage();
    const [name, value] = local.cookie.split('=');
    await page.context().addCookies([{ name, value, url: local.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    const errors: string[] = []; const writes: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.method() === 'POST') writes.push(new URL(request.url()).pathname); });
    await page.goto(local.base + '/pages/owners.html');
    await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    assert.match(await page.locator('#ownerUnitChoices').textContent() || '', /El catálogo de la comunidad aún no está configurado/);
    const selectConvention = await page.evaluate(() => [...document.querySelectorAll('select')].every(select => {
      const labels = [...select.options].slice(1).map(option => option.text);
      const sorted = [...labels].sort(new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true }).compare);
      return select.value === '' && select.options[0].value === '' && select.options[0].text === 'Seleccione una opción'
        && JSON.stringify(labels) === JSON.stringify(sorted);
    }));
    assert.equal(selectConvention, true);
    const reordered = await page.evaluate(() => {
      const select = document.createElement('select');
      (window as any).FormSelects.populate(select, [{ value: 'z', label: 'Zeta' }, { value: 'a', label: 'Ana' }, { value: 'al', label: 'Álvaro' }], 'z');
      return { labels: [...select.options].map(option => option.text), selected: select.value };
    });
    assert.deepEqual(reordered, { labels: ['Seleccione una opción', 'Álvaro', 'Ana', 'Zeta'], selected: 'z' });
    assert.equal(await page.locator('#showOwnerUnitRegistration').isDisabled(), true);
    await page.locator('#ownerModal').getByRole('button', { name: 'Cancelar', exact: true }).click();
    await page.goto(local.base + '/pages/community.html');
    await page.waitForFunction(() => !document.getElementById('saveCommunityBtn')?.hasAttribute('disabled'));
    assert.equal(await page.locator('#communityType').inputValue(), ''); assert.equal(await page.locator('#communityUnitCount').inputValue(), '');
    await page.locator('#communityName').fill('Comunidad de prueba'); await page.locator('#communityType').selectOption('houses');
    await page.locator('#communityUnitCount').fill('3'); await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Configuración guardada'));
    const catalog = (await local.request('/api/properties')).body.data;
    assert.deepEqual(catalog.map((unit: any) => unit.unit_number), ['1', '2', '3']);
    await page.goto(local.base + '/pages/owners.html'); await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    await page.locator('#ownerRut').fill('empty-owner'); await page.locator('#ownerName').fill('Retained Name');
    await page.locator('#ownerStatus').selectOption('active');
    await page.getByRole('button', { name: 'Registrar unidad', exact: true }).click();
    await page.locator('#ownerNewUnitNumber').selectOption(catalog[0].id);
    await page.locator('#ownerNewUnitOccupancy').selectOption('rented'); await page.locator('#ownerNewUnitCommercial').selectOption('for_sale');
    await page.locator('#ownerForm button[type="submit"]').click();
    assert.deepEqual(writes, [], 'Pending unit fields must not be silently discarded by Owner Save');
    const registeredResponse = page.waitForResponse(response => response.url().endsWith(`/api/properties/${catalog[0].id}`) && response.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Preparar y seleccionar unidad', exact: true }).click();
    const registered = await registeredResponse;
    assert.equal(registered.status(), 200, await registered.text());
    await page.waitForFunction(() => document.querySelectorAll('#ownerUnitChoices input:checked').length === 1 || !!document.getElementById('ownerFormError')?.textContent);
    assert.equal(await page.locator('#ownerUnitChoices input:checked').count(), 1, await page.locator('#ownerFormError').textContent() || errors.join(', '));
    assert.equal(await page.locator('#ownerName').inputValue(), 'Retained Name');
    assert.match(await page.locator('#ownerUnitChoices').textContent() || '', /Arrendada.*En venta/);
    assert.equal((await local.request('/api/owners')).body.data.length, 0, 'Registering inventory must not create a phantom owner');
    const first = (await local.request('/api/properties')).body.data[0];
    assert.equal(first.owner_rut, null); assert.equal(first.occupancy_status, 'rented'); assert.equal(first.commercial_status, 'for_sale');
    await page.locator('#ownerForm button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('ownerModal')?.classList.contains('active') && document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.equal((await local.request('/api/owners/empty-owner')).body.data.properties[0].commercial_status, 'for_sale');
    await local.request('/api/owners/empty-owner', 'PUT', { property_ids: catalog.map((unit: any) => unit.id) });
    await page.reload(); await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    assert.match(await page.locator('#ownersTableBody').textContent() || '', /Arrendada.*En venta/);
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click();
    assert.match(await page.locator('#ownerUnitChoices').textContent() || '', /Todas las unidades activas ya tienen otro propietario/);
    await page.getByRole('button', { name: 'Registrar unidad', exact: true }).click();
    assert.equal(await page.locator('#ownerNewUnitNumber option').count(), 4, 'Occupied catalog units remain visible as disabled references');
    assert.equal(await page.locator('#ownerNewUnitNumber option[value]:not([value=""]):not(:disabled)').count(), 0);
    assert.equal(await page.locator('#registerOwnerUnitBtn').isDisabled(), true);
    assert.match(await page.locator('#ownerUnitAvailabilityNotice').innerText(), /Todas las unidades activas ya tienen propietario/);
    assert.equal(await page.locator('#ownerNewUnitOccupancy').isDisabled(), true);
    assert.equal(await page.locator('#ownerNewUnitCommercial').isDisabled(), true);
    await page.locator('#registerOwnerUnitBtn').evaluate(button => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await page.waitForFunction(() => document.getElementById('ownerFormError')?.textContent?.includes('Seleccione'));
    assert.equal((await local.request('/api/properties', 'POST', { unit_number: '4' })).status, 409);
    await page.locator('#ownerModal').getByRole('button', { name: 'Cancelar', exact: true }).click();
    const inventory = (await local.request('/api/properties')).body.data;
    assert.equal(inventory.length, 3);
    assert.equal((await local.request('/api/owners')).body.data.length, 1);
    await page.goto(local.base + '/pages/properties.html'); await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Seleccionar unidad', exact: true }).click();
    assert.equal(await page.locator('#propertyOccupancy').inputValue(), '');
    assert.equal(await page.locator('#propertyCommercial').inputValue(), '');
    assert.equal(await page.locator('#ownerRut').inputValue(), '');
    await page.locator('#unitNumber').selectOption(catalog[2].id); await page.locator('#ownerRut').selectOption(''); await page.locator('#propertyStatus').selectOption('true');
    await page.locator('#propertyOccupancy').selectOption('vacant'); await page.locator('#propertyCommercial').selectOption('for_rent_and_sale');
    const postCount = writes.filter(url => url === '/api/properties').length;
    await page.locator('#propertyForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => !document.getElementById('propertyModal')?.classList.contains('active') && document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    assert.equal(writes.filter(url => url === '/api/properties').length, postCount, 'Catalog selection must not create additional physical rows');
    const third = (await local.request('/api/properties')).body.data.find((unit: any) => unit.unit_number === '3');
    assert.equal(third.owner_rut, null);
    await page.locator(`tr[data-id="${third.id}"] button[title="Editar"]`).click();
    assert.equal(await page.locator('#propertyOccupancy').inputValue(), 'vacant');
    assert.equal(await page.locator('#propertyCommercial').inputValue(), 'for_rent_and_sale');
    await page.locator('#propertyStatus').selectOption('false'); await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.waitForFunction(id => !document.getElementById('propertyModal')?.classList.contains('active') && document.querySelector(`tr[data-id="${id}"] [data-state-code="inactive"]`)?.textContent === 'Inhabilitada', third.id);
    assert.equal((await local.request(`/api/properties/${third.id}`)).body.data.active, false);
    await page.route('**/api/health', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { schemaVersion: 3, unitStatesReady: false } }) }));
    await page.goto(local.base + '/pages/owners.html'); await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    await page.getByRole('button', { name: 'Nuevo Propietario', exact: true }).click(); await page.getByRole('button', { name: 'Registrar unidad', exact: true }).click();
    assert.equal(await page.locator('#registerOwnerUnitBtn').isDisabled(), true);
    assert.equal(await page.locator('#ownerUnitSchemaNotice').isVisible(), true);
    await page.unroute('**/api/health');
    await page.route('**/api/health', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Fixture health outage' }) }));
    await page.goto(local.base + '/pages/properties.html'); await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Seleccionar unidad', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('propertyModal')?.classList.contains('active'));
    assert.equal(await page.locator('#propertyOccupancy').isDisabled(), true);
    assert.equal(await page.locator('#propertyCommercial').isDisabled(), true);
    await page.locator('#propertySchemaNotice').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#propertySchemaNotice').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally { await page?.close(); await local?.close(); await isolated.close(); }
});

test('unit management combines filters, prints every filtered row, preserves history and recovers from failed reads', { skip: !chromePath }, async () => {
  const isolated = new TestDatabase();
  let local: Awaited<ReturnType<typeof startTestApp>> | undefined;
  let page: Page | undefined;
  try {
    await isolated.setup();
    await isolated.query("INSERT INTO owners(rut,full_name) VALUES ('12345678-5','Ángela Torres'),('owner-markup',$1)", ['<img src=x onerror="window.parent.__unitXss=1">']);
    const units = [];
    for (let number = 1; number <= 7; number++) units.push((await isolated.query(`INSERT INTO properties(unit_number,owner_rut,occupancy_status,commercial_status,active)
      VALUES ($1,$2,$3,$4,$5) RETURNING id`, [`U-0${number}`, number === 3 ? 'owner-markup' : number === 4 ? null : '12345678-5',
        number === 4 ? null : number === 2 ? 'owner_occupied' : 'rented', number === 4 ? null : number === 2 ? 'not_listed' : 'for_sale', number !== 6]))[0]);
    await isolated.query("INSERT INTO charges(property_id,period,amount,due_date) VALUES ($1,'2026-01-01',45000,'2026-01-31')", [units[0].id]);
    await isolated.query("INSERT INTO tenants(rut,full_name,property_number) VALUES ('unit-reference','Tenant Reference','U-02')");
    local = await startTestApp(isolated, { admin: true });
    page = await browser.newPage();
    const [name, value] = local.cookie.split('=');
    await page.context().addCookies([{ name, value, url: local.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    await page.addInitScript(() => { window.print = () => { (window.parent as any).__unitPrint = {
      title: document.title, text: document.body.textContent, rows: document.querySelectorAll('tbody tr').length,
      buttons: document.querySelectorAll('button').length, images: document.querySelectorAll('img').length }; }; });
    const errors: string[] = []; const writes: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(new URL(request.url()).pathname); });
    await page.goto(local.base + '/pages/properties.html');
    await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#propertiesTableBody tr').count(), 5);
    assert.equal(await page.locator('#totalRecords').textContent(), '7 registros');
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('select')].every(select => {
      const labels = [...select.options].slice(1).map(option => option.text);
      return select.options[0].text === 'Seleccione una opción' && select.value === ''
        && JSON.stringify(labels) === JSON.stringify([...labels].sort(new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true }).compare));
    })), true);
    const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Exportar CSV', exact: true }).click();
    const csv = await downloaded;
    assert.equal(csv.suggestedFilename(), 'unidades.csv');
    const exported = await readFile((await csv.path())!, 'utf8');
    assert.equal(exported.charCodeAt(0), 0xfeff, 'Preserve UTF-8 detection for accented names in spreadsheet applications');
    assert.match(exported, /U-07/, 'CSV must include rows beyond the visible page');
    await page.getByRole('button', { name: 'Imprimir', exact: true }).click();
    await page.waitForFunction(() => !!(window as any).__unitPrint);
    let printed = await page.evaluate(() => (window as any).__unitPrint);
    assert.equal(printed.rows, 7); assert.equal(printed.buttons, 0); assert.equal(printed.images, 0);
    assert.match(printed.text, /U-07/); assert.equal(await page.evaluate(() => (window as any).__unitXss), undefined);
    await page.getByRole('button', { name: '2', exact: true }).click();
    assert.equal(await page.locator('#paginationInfo').textContent(), 'Mostrando 6-7 de 7 registros');
    await page.locator('#filterUnit').fill('u-01'); await page.locator('#filterOwnerRut').fill('12.345.678-5');
    await page.locator('#filterOwnerName').fill(' angela '); await page.locator('#filterPropertyOccupancy').selectOption('rented');
    await page.locator('#filterPropertyCommercial').selectOption('for_sale'); await page.locator('#filterPropertyActive').selectOption('true');
    await page.locator('#filterOwnerName').press('Enter');
    assert.equal(await page.locator('#totalRecords').textContent(), '1 registros');
    await page.getByRole('button', { name: 'Imprimir', exact: true }).click();
    await page.waitForFunction(() => (window as any).__unitPrint?.rows === 1);
    printed = await page.evaluate(() => (window as any).__unitPrint);
    assert.match(printed.text, /U-01/); assert.doesNotMatch(printed.text, /U-07/);
    await page.locator('#filterOwnerName').fill('missing'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.equal(await page.locator('#totalRecords').textContent(), '0 registros');
    assert.equal(await page.locator('#paginationInfo').textContent(), 'Sin registros');
    assert.equal(await page.locator('#paginationContainer button').count(), 0);
    await page.getByRole('button', { name: 'Limpiar', exact: true }).click();
    await page.locator('#filterPropertyOccupancy').selectOption('unspecified'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    assert.match(await page.locator('#propertiesTableBody').textContent() || '', /U-04/);
    assert.equal(await page.locator('#totalRecords').textContent(), '1 registros');
    await page.getByRole('button', { name: 'Limpiar', exact: true }).click();
    assert.equal(await page.locator('#newPropertyBtn').isDisabled(), true, 'Legacy inventory must be configured before registering catalog metadata');
    await page.locator(`tr[data-id="${units[0].id}"] button[title="Editar"]`).click();
    await page.locator('#propertyCommercial').selectOption('not_listed');
    await page.evaluate(() => document.getElementById('refreshPropertiesBtn')?.focus());
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    assert.deepEqual(writes, [] as string[], 'Read operations, reports and cancelled forms must not write');
    await page.locator('#filterPropertyActive').selectOption('false'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await page.locator(`tr[data-id="${units[5].id}"] button[title="Editar"]`).click();
    assert.equal(await page.locator('#propertyStatus').inputValue(), 'false');
    await page.locator('#propertyStatus').selectOption('true'); await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('propertyModal')?.classList.contains('active') && document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#totalRecords').textContent(), '0 registros', 'Save must preserve filters and update empty counts');
    assert.equal((await local.request(`/api/properties/${units[5].id}`)).body.data.active, true);
    await page.getByRole('button', { name: 'Limpiar', exact: true }).click();
    assert.equal(writes.includes('/api/owners'), false, 'Unit management must not silently create owner contacts');
    assert.equal((await local.request(`/api/properties/${units[1].id}`, 'PUT', { unit_number: 'U-02A' })).status, 200, 'Legacy API renaming remains a migration bridge only');
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    assert.equal((await local.request('/api/tenants/unit-reference')).body.data.property_number, 'U-02A');
    await page.locator('#filterUnit').fill('U-07'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    page.once('dialog', dialog => dialog.dismiss()); await page.locator(`tr[data-id="${units[6].id}"] button[title="Eliminar"]`).click();
    assert.equal((await local.request(`/api/properties/${units[6].id}`)).status, 200);
    page.once('dialog', dialog => dialog.accept()); await page.locator(`tr[data-id="${units[6].id}"] button[title="Eliminar"]`).click();
    await page.waitForFunction(() => document.getElementById('totalRecords')?.textContent === '0 registros' && document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    assert.equal((await local.request(`/api/properties/${units[6].id}`)).status, 404);
    await page.locator('#filterUnit').fill('U-01'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    page.once('dialog', dialog => dialog.accept()); await page.locator(`tr[data-id="${units[0].id}"] button[title="Eliminar"]`).click();
    await page.waitForFunction(() => !!document.getElementById('propertyActionError')?.textContent);
    assert.equal((await local.request(`/api/properties/${units[0].id}`)).body.data.active, true);
    const rowsBefore = await page.locator('#propertiesTableBody').textContent();
    await page.route('**/api/properties?include_inactive=true', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Fixture unit outage' }) }));
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'error');
    assert.equal(await page.locator('#propertiesTableBody').textContent(), rowsBefore);
    await page.unroute('**/api/properties?include_inactive=true'); await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#filterUnit').inputValue(), 'U-01');
    await page.route('**/api/owners', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Fixture owner outage' }) }));
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'warning');
    await page.locator(`tr[data-id="${units[0].id}"] button[title="Editar"]`).click();
    assert.equal(await page.locator('#ownerRut').isDisabled(), true);
    await page.locator('#propertyOccupancy').selectOption('vacant'); await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('propertyModal')?.classList.contains('active'));
    assert.equal((await local.request(`/api/properties/${units[0].id}`)).body.data.owner_rut, '12345678-5');
    await page.unroute('**/api/owners'); await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    assert.equal((await isolated.query('SELECT balance FROM charge_balances WHERE property_id = $1', [units[0].id]))[0].balance, 45000);
    assert.equal((await isolated.query('SELECT count(*)::integer AS count FROM profiles'))[0].count, 1);
    assert.equal((await isolated.query('SELECT count(*)::integer AS count FROM profile_properties'))[0].count, 0);
    await page.getByRole('link', { name: 'Volver', exact: true }).click(); await page.waitForURL('**/index.html');
    await page.goto(local.base + '/pages/properties.html'); await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    await page.getByRole('button', { name: 'Salir', exact: true }).click(); await page.waitForURL('**/login.html');
    assert.deepEqual(errors, []);
  } finally { await page?.close(); await local?.close(); await isolated.close(); }
});

test('superadmin enters capacities manually, maps legacy units and preserves legal owner through tenant moves and archival', { skip: !chromePath }, async () => {
  const isolated = new TestDatabase(); let local: Awaited<ReturnType<typeof startTestApp>> | undefined; let page: Page | undefined;
  try {
    await isolated.setup(); const fixtures = await seedReviewData(isolated); local = await startTestApp(isolated, { admin: true });
    page = await browser.newPage(); const [name, value] = local.cookie.split('=');
    await page.context().addCookies([{ name, value, url: local.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(local.base + '/pages/community.html'); await page.waitForFunction(() => !document.getElementById('saveCommunityBtn')?.hasAttribute('disabled'));
    assert.equal(await page.locator('#communityName').inputValue(), ''); assert.equal(await page.locator('#communityType').inputValue(), '');
    assert.equal(await page.locator('#communityUnitCount').inputValue(), '');
    await page.locator('#communityName').fill('Condominio de revisión'); await page.locator('#communityType').selectOption('houses');
    await page.locator('#communityUnitCount').fill('5');
    const ids = fixtures.owners.flatMap(owner => owner.units).map(unit => unit.id);
    for (let index = 0; index < ids.length; index++) {
      const select: Locator = page.locator(`[data-property-mapping="${ids[index]}"]`);
      assert.equal(await select.inputValue(), '');
      await select.selectOption(`house:${index + 1}`);
    }
    await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Configuración guardada'));
    assert.equal((await local.request('/api/community')).body.data.community.unit_count, 5);
    await page.goto(local.base + '/pages/properties.html'); await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    const thirdRow = page.locator(`tr[data-id="${fixtures.tenant.property_id}"]`);
    assert.match(await thirdRow.textContent() || '', /prueba2 apellido2[\s\S]*prueba3 apellido3/);
    assert.match(await thirdRow.textContent() || '', /PRUEBA/);
    await page.getByRole('button', { name: 'Seleccionar unidad', exact: true }).click();
    assert.deepEqual(await unitOptionLabels(page, '#unitNumber'), ['Seleccione una opción', '1', '2', '3', '4', '5']);
    const fourth = (await local.request('/api/properties')).body.data.find((unit: any) => unit.unit_number === '4');
    await page.locator('#unitNumber').selectOption(fourth.id);
    await page.locator('#propertyOccupancy').selectOption('vacant'); await page.locator('#propertyCommercial').selectOption('not_listed');
    const count = (await isolated.query('SELECT count(*)::integer AS count FROM properties'))[0].count;
    await page.locator('#propertyForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => !document.getElementById('propertyModal')?.classList.contains('active'));
    assert.equal((await isolated.query('SELECT count(*)::integer AS count FROM properties'))[0].count, count);
    await page.goto(local.base + '/pages/owners.html'); await page.waitForFunction(() => document.getElementById('directoryStatus')?.dataset.state === 'ready');
    await page.getByRole('tab', { name: 'Arrendatarios', exact: true }).click();
    await page.getByRole('button', { name: 'Editar prueba3 apellido3', exact: true }).click();
    assert.equal(await page.locator('#tenantPropertyNumber').inputValue(), fixtures.tenant.property_id);
    assert.equal(await page.locator('#tenantOccupancyStart').isDisabled(), true);
    await page.locator('#tenantPropertyNumber').selectOption(ids[1]);
    assert.equal(await page.locator('#tenantOccupancyStart').isDisabled(), false);
    await page.locator('#tenantOccupancyStart').fill('2026-11-13');
    await page.locator('#tenantForm button[type="submit"]').click();
    await page.waitForFunction(() => !document.getElementById('tenantModal')?.classList.contains('active') && document.getElementById('directoryStatus')?.dataset.state === 'ready');
    const second = (await local.request(`/api/properties/${ids[1]}`)).body.data;
    assert.equal(second.current_tenant.full_name, 'prueba3 apellido3'); assert.equal(second.owners.full_name, 'prueba2 apellido2');
    assert.equal((await local.request(`/api/properties/${ids[2]}`)).body.data.occupancy_status, 'vacant');
    page.once('dialog', dialog => dialog.accept()); await page.getByRole('button', { name: 'Eliminar prueba3 apellido3', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('ownersTableBody')?.textContent?.includes('prueba3 apellido3') && document.getElementById('directoryStatus')?.dataset.state === 'ready');
    await page.getByRole('button', { name: 'Ver historial de bajas', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('contactArchivesList')?.textContent?.includes('prueba3 apellido3'));
    assert.equal((await local.request(`/api/properties/${ids[1]}`)).body.data.owners.full_name, 'prueba2 apellido2');
    assert.equal((await local.request(`/api/properties/${ids[1]}`)).body.data.occupancy_status, 'vacant');
    assert.equal((await isolated.query('SELECT count(*)::integer AS count FROM charges'))[0].count, 0);
    assert.deepEqual(errors, []);
  } finally { await page?.close(); await local?.close(); await isolated.close(); }
});

test('building setup uses a manual common count and optional floor-specific adjustments', { skip: !chromePath }, async () => {
  const isolated = new TestDatabase(); let local: Awaited<ReturnType<typeof startTestApp>> | undefined; let page: Page | undefined;
  try {
    await isolated.setup(); local = await startTestApp(isolated, { admin: true }); page = await browser.newPage();
    const [name, value] = local.cookie.split('='); await page.context().addCookies([{ name, value, url: local.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    await page.goto(local.base + '/pages/community.html'); await page.waitForFunction(() => !document.getElementById('saveCommunityBtn')?.hasAttribute('disabled'));
    await page.locator('#communityName').fill('Comunidad edificio'); await page.locator('#communityType').selectOption('building');
    assert.equal(await page.locator('#communityFloorCount').inputValue(), '');
    await page.locator('#communityBuildingName').fill('B'); await page.locator('#communityFloorCount').fill('2');
    assert.equal(await page.locator('#communityDepartmentsPerFloor').inputValue(), '');
    assert.equal(await page.locator('.community-floor-override').count(), 0);
    await page.locator('#communityDepartmentsPerFloor').fill('2');
    await page.locator('#addCommunityFloorOverride').click();
    await page.locator('[data-floor-override]').selectOption('2'); await page.locator('[data-floor-departments]').fill('1');
    await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Configuración guardada'));
    await page.goto(local.base + '/pages/properties.html'); await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'ready');
    await page.getByRole('button', { name: 'Seleccionar unidad', exact: true }).click();
    assert.deepEqual(await unitOptionLabels(page, '#unitNumber'), ['Seleccione una opción',
      'Edificio B · Piso 1 · Departamento 1', 'Edificio B · Piso 1 · Departamento 2', 'Edificio B · Piso 2 · Departamento 1']);
  } finally { await page?.close(); await local?.close(); await isolated.close(); }
});

test('SuperAdmin can find, create and edit independent community registrations without replacing the operating community', { skip: !chromePath }, async () => {
  const isolated = new TestDatabase(); let local: Awaited<ReturnType<typeof startTestApp>> | undefined; let page: Page | undefined;
  try {
    await isolated.setup(); const people = await seedReviewData(isolated); local = await startTestApp(isolated, { admin: true });
    const assignments = people.owners.flatMap(owner => owner.units).map((unit, index) => ({ property_id: unit.id, unit_key: `house:${index + 1}` }));
    assert.equal((await local.request('/api/community', 'PUT', { name: 'Comunidad en uso', type: 'houses', unit_count: 3, assignments })).status, 200);
    const currentBefore = (await local.request('/api/community')).body.data;
    const propertiesBefore = await isolated.query('SELECT to_jsonb(p) AS row FROM properties p ORDER BY id');
    page = await browser.newPage(); const [name, value] = local.cookie.split('=');
    await page.context().addCookies([{ name, value, url: local.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    const errors: string[] = []; const writes: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(new URL(request.url()).pathname); });
    await page.goto(local.base + '/index.html'); await page.getByRole('link', { name: 'Administrar comunidades', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('newCommunityBtn')?.hasAttribute('disabled'));
    assert.equal(await page.locator('#communityName').inputValue(), 'Comunidad en uso'); assert.equal(await page.locator('#communityUnitCount').inputValue(), '3');
    await page.getByRole('button', { name: 'Nueva comunidad', exact: true }).click();
    for (const id of ['communityName', 'communityType', 'communityUnitCount', 'communityFloorCount', 'communityBuildingName']) assert.equal(await page.locator('#' + id).inputValue(), '', id);
    assert.equal(await page.locator('#communityMappings').isVisible(), false);
    await page.locator('#communityName').fill('Casas Álamo'); await page.locator('#communityType').selectOption('houses'); await page.locator('#communityUnitCount').fill('5');
    await page.locator('#communityForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Comunidad registrada') && !document.getElementById('saveCommunityBtn')?.hasAttribute('disabled'));
    assert.deepEqual(writes, ['/api/communities'], 'Double submit must create exactly one registration');
    assert.match(await page.locator('#operatingCommunityInfo').textContent() || '', /Comunidad en uso/);
    assert.equal(await page.locator('#communityName').inputValue(), 'Casas Álamo');
    await page.locator('#communityUnitCount').fill('7'); await page.getByRole('button', { name: 'Guardar datos de comunidad', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('saveCommunityBtn')?.hasAttribute('disabled') && document.getElementById('communityRegistryList')?.textContent?.includes('Unidades: 7'));
    await page.getByRole('button', { name: 'Volver a comunidad en uso', exact: true }).click();
    assert.equal(await page.locator('#communityName').inputValue(), 'Comunidad en uso'); assert.equal(await page.locator('#communityUnitCount').inputValue(), '3');
    const beforeCancel = writes.length;
    await page.getByRole('button', { name: 'Nueva comunidad', exact: true }).click(); await page.locator('#communityName').fill('Unsaved');
    await page.getByRole('button', { name: 'Volver a comunidad en uso', exact: true }).click(); assert.equal(writes.length, beforeCancel);
    await page.getByRole('button', { name: 'Nueva comunidad', exact: true }).click();
    const buildingName = 'Edificio <img src=x onerror="window.__communityXss=1">';
    await page.locator('#communityName').fill(buildingName); await page.locator('#communityType').selectOption('building');
    await page.locator('#communityBuildingName').fill('B'); await page.locator('#communityFloorCount').fill('2');
    assert.equal(await page.locator('#communityDepartmentsPerFloor').inputValue(), '');
    await page.locator('#communityDepartmentsPerFloor').fill('1');
    await page.locator('#addCommunityFloorOverride').click();
    await page.locator('[data-floor-override]').selectOption('2'); await page.locator('[data-floor-departments]').fill('3');
    await page.getByRole('button', { name: 'Crear comunidad', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('communityStatus')?.textContent?.includes('Comunidad registrada') && !document.getElementById('saveCommunityBtn')?.hasAttribute('disabled'));
    const registry = (await local.request('/api/communities')).body.data.communities;
    assert.equal(registry.length, 3); assert.equal(registry.find((row: any) => row.name === 'Casas Álamo').unit_count, 7);
    assert.deepEqual(registry.find((row: any) => row.name === buildingName).floor_counts, [1, 3]);
    assert.equal(await page.locator('#communityRegistryList img').count(), 0); assert.equal(await page.evaluate(() => (window as any).__communityXss), undefined);
    assert.equal((await page.locator('#communityRegistryPicker option').allTextContents()).filter(label => label.includes('pendiente de preparar')).length, 2);
    assert.equal(await page.locator('#communityRegistryList article').count(), 1, 'Only the selected registry record is expanded');
    await page.getByRole('button', { name: 'Nueva comunidad', exact: true }).click();
    await page.locator('#communityName').fill('CASAS ÁLAMO'); await page.locator('#communityType').selectOption('houses'); await page.locator('#communityUnitCount').fill('9');
    await page.getByRole('button', { name: 'Crear comunidad', exact: true }).click(); await page.waitForFunction(() => document.getElementById('communityError')?.textContent?.includes('Ya existe'));
    assert.equal(await page.locator('#communityName').inputValue(), 'CASAS ÁLAMO');
    assert.deepEqual((await local.request('/api/community')).body.data, currentBefore);
    assert.deepEqual(await isolated.query('SELECT to_jsonb(p) AS row FROM properties p ORDER BY id'), propertiesBefore);
    assert.equal((await isolated.query('SELECT count(*)::integer AS count FROM profiles'))[0].count, 1);
    assert.equal((await isolated.query('SELECT count(*)::integer AS count FROM charges'))[0].count, 0);
    await page.route('**/api/communities', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Injected unavailable registry' }) }));
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Recargar datos guardados', exact: true }).click(); await page.waitForFunction(() => document.getElementById('communityRegistryStatus')?.textContent?.includes('No se pudo actualizar'));
    assert.equal(await page.locator('#newCommunityBtn').isDisabled(), true);
    await page.unroute('**/api/communities'); await page.getByRole('button', { name: 'Recargar datos guardados', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('newCommunityBtn')?.hasAttribute('disabled'));
    await page.route('**/api/community', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Injected unavailable current community' }) }));
    await page.getByRole('button', { name: 'Recargar datos guardados', exact: true }).click(); await page.waitForFunction(() => document.getElementById('communityError')?.textContent?.includes('Injected unavailable'));
    assert.equal(await page.locator('#saveCommunityBtn').isDisabled(), true); assert.equal(await page.locator('#newCommunityBtn').isDisabled(), true);
    await page.unroute('**/api/community'); await page.getByRole('button', { name: 'Recargar datos guardados', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('newCommunityBtn')?.hasAttribute('disabled'));
    await page.getByRole('link', { name: 'Continuar revisión: Gastos Comunes de la comunidad en uso', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#chargeCommunityName').textContent(), 'Comunidad en uso');
    await page.getByRole('button', { name: 'Nuevo cobro', exact: true }).click();
    assert.deepEqual(await unitOptionLabels(page, '#chargePropertyId'), ['Seleccione una opción', '1', '2', '3']);
    await page.keyboard.press('Escape'); assert.deepEqual(errors, []);
  } finally { await page?.close(); await local?.close(); await isolated.close(); }
});

test('editing a payslip preserves saved salary and closing resets create mode', { skip: !chromePath }, async () => {
  const page = await pageFor(`/pages/payslips.html?edit=${payslipId}`);
  assert.equal(await page.locator('#payslipBase').inputValue(), '500000');
  assert.equal(await page.locator('#payslipTotal').inputValue(), '510000');
  await page.evaluate(() => (window as any).closeModal('payslipModal'));
  await page.evaluate(() => (window as any).openPayslipModal());
  assert.equal(await page.locator('#payslipForm').getAttribute('data-edit-id'), null);
  assert.equal(await page.locator('#payslipEmployee').isEnabled(), true);
  await page.close();
});

test('payment edit restores allocations and partial amount changes produce exact details', { skip: !chromePath }, async () => {
  const page = await pageFor('/pages/payments.html');
  await page.evaluate(id => (window as any).editPayment(id), paymentId);
  assert.equal(await page.locator('#pendingChargesList input:checked').count(), 1);
  assert.equal(await page.locator('#paymentAmount').inputValue(), '30000');
  await page.locator('#paymentAmount').fill('15000');
  const details = await page.evaluate(() => (0, eval)('selectedCharges'));
  assert.equal(details.length, 1); assert.equal(details[0].amount, 15000);
  await page.close();
});

test('charge filtering no longer calls a missing pagination function', { skip: !chromePath }, async () => {
  const page = await pageFor('/pages/charges.html');
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.locator('#filterPeriod').fill('2025-01');
  await page.evaluate(() => (window as any).applyFilters());
  assert.equal(await page.locator('#chargesTableBody tr').count(), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('common charges use manual community values, explicit unit selection, full filtered reports and safe retry', { skip: !chromePath }, async () => {
  const isolated = new TestDatabase(); let local: Awaited<ReturnType<typeof startTestApp>> | undefined; let page: Page | undefined;
  try {
    await isolated.setup(); const people = await seedReviewData(isolated); local = await startTestApp(isolated, { admin: true });
    const assignments = people.owners.flatMap(owner => owner.units).map((unit, index) => ({ property_id: unit.id, unit_key: `house:${index + 1}` }));
    const configured = await local.request('/api/community', 'PUT', { name: 'Comunidad para gastos', type: 'houses', unit_count: 7, assignments });
    assert.equal(configured.status, 200); const units = configured.body.data.units;
    const charges = [];
    for (let index = 0; index < 6; index++) {
      const response = await local.request('/api/charges', 'POST', { property_id: units[index].id, period: '2020-01', amount: 10001 + index,
        interest: 0, late_fee: 2, due_date: '2020-01-31', concept: index === 0 ? '<img src=x onerror="window.__chargeXss=1">' : `Concept ${index + 1}` });
      assert.equal(response.status, 201); charges.push(response.body.data);
    }
    page = await browser.newPage(); const [name, value] = local.cookie.split('=');
    await page.context().addCookies([{ name, value, url: local.base, httpOnly: true, sameSite: 'Lax' }]);
    await page.route('https://**/*', route => route.abort());
    const errors: string[] = []; const writes: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(new URL(request.url()).pathname); });
    await page.goto(local.base + '/pages/charges.html'); await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready');
    assert.equal(await page.locator('#chargesTableBody tr').count(), 5); assert.equal(await page.locator('#totalChargeRecords').textContent(), '6 registros');
    assert.equal(await page.evaluate(() => (window as any).__chargeXss), undefined);
    assert.equal(await page.locator('#filterStatus').inputValue(), '');
    const downloadEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Exportar CSV', exact: true }).click();
    const download = await downloadEvent; const csv = await readFile((await download.path())!, 'utf8');
    assert.match(csv, /Concept 6/); assert.match(csv, /"Total";"Abonos";"Saldo"/);
    await page.evaluate('window.open = () => ({ document: { write: html => { window.__chargePrint = html; }, close: () => {} }, print: () => {} })');
    await page.getByRole('button', { name: 'Imprimir', exact: true }).click();
    const report = await page.evaluate(() => (window as any).__chargePrint);
    assert.deepEqual(errors, []);
    assert.match(report, /Concept 6/); assert.match(report, /&lt;img/); assert.doesNotMatch(report, /<button|<img/);
    await page.locator('#filterPeriod').fill('2020-01'); await page.locator('#filterOwnerRut').fill('PRUEBA-PROP-002');
    await page.locator('#filterOwnerName').fill('PRUEBA2'); await page.locator('#filterProperty').fill('3'); await page.locator('#filterStatus').selectOption('overdue');
    await page.getByRole('button', { name: 'Filtrar', exact: true }).click(); assert.equal(await page.locator('#totalChargeRecords').textContent(), '1 registros');
    await page.getByRole('button', { name: 'Limpiar', exact: true }).click(); assert.deepEqual(writes, []);
    await page.getByRole('button', { name: 'Nuevo cobro', exact: true }).click();
    for (const selector of ['#chargePropertyId', '#chargeAmount', '#chargeInterest', '#chargeLateFee', '#chargeDueDate', '#chargePeriod']) assert.equal(await page.locator(selector).inputValue(), '');
    assert.deepEqual(await unitOptionLabels(page, '#chargePropertyId'), ['Seleccione una opción', '1', '2', '3', '4', '5', '6', '7']);
    await page.keyboard.press('Escape'); assert.equal(await page.locator('#chargeModal').isVisible(), false); assert.deepEqual(writes, []);
    await page.getByRole('button', { name: 'Nuevo cobro', exact: true }).click();
    await page.locator('#chargePropertyId').selectOption(units[6].id); await page.locator('#chargePeriod').fill('2026-06');
    await page.locator('#chargeAmount').fill('34567'); await page.locator('#chargeInterest').fill('0'); await page.locator('#chargeLateFee').fill('0');
    await page.locator('#chargeDueDate').fill('2026-06-19');
    await page.locator('#chargeForm').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => document.getElementById('chargeModal')?.hidden && document.getElementById('chargesStatus')?.dataset.state === 'ready');
    assert.deepEqual(writes, ['/api/charges']);
    const seventh = (await local.request('/api/charges')).body.data.find((charge: any) => charge.property_id === units[6].id);
    assert.equal(seventh.amount, 34567); assert.equal(seventh.total, 34567);
    await page.getByRole('button', { name: 'Nuevo cobro', exact: true }).click();
    await page.locator('#chargePropertyId').selectOption(units[6].id); await page.locator('#chargePeriod').fill('2026-06');
    await page.locator('#chargeAmount').fill('88888'); await page.locator('#chargeInterest').fill('0'); await page.locator('#chargeLateFee').fill('0'); await page.locator('#chargeDueDate').fill('2026-06-20');
    await page.locator('#chargeForm button[type="submit"]').click(); await page.waitForFunction(() => !!document.getElementById('chargeFormError')?.textContent);
    assert.equal(await page.locator('#chargeAmount').inputValue(), '88888'); assert.equal(await page.locator('#chargeModal').isVisible(), true);
    assert.equal((await local.request(`/api/charges/${seventh.id}`)).body.data.amount, 34567); await page.keyboard.press('Escape');
    await page.evaluate(id => (window as any).editCharge(id), charges[0].id);
    assert.equal(await page.locator('#chargeAmount').inputValue(), '10001'); assert.equal(await page.locator('#chargeLateFee').inputValue(), '2');
    assert.equal(await page.locator('#chargePropertyId').isDisabled(), true); await page.keyboard.press('Escape');
    await page.evaluate(id => (window as any).applyInterest(id), charges[0].id);
    assert.equal(await page.locator('#interestRate').inputValue(), ''); await page.locator('#interestRate').fill('1.5');
    await page.locator('#interestForm button[type="submit"]').click(); await page.waitForFunction(() => document.getElementById('interestModal')?.hidden && document.getElementById('chargesStatus')?.dataset.state === 'ready');
    const updated = (await local.request(`/api/charges/${charges[0].id}`)).body.data; assert.equal(updated.interest, 150); assert.equal(updated.total, 10153);
    await page.getByRole('button', { name: 'Generar mes', exact: true }).click();
    assert.equal(await page.locator('#genAmount').inputValue(), ''); assert.equal(await page.locator('#generationUnitChoices input:checked').count(), 0);
    await page.locator('#genPeriod').fill('2026-07'); await page.locator('#genAmount').fill('45678'); await page.locator('#genDueDate').fill('2026-07-23');
    await page.locator('#generateChargeForm button[type="submit"]').click(); await page.waitForFunction(() => document.getElementById('generateChargeError')?.textContent?.includes('Seleccione'));
    await page.locator(`#generationUnitChoices input[value="${units[1].id}"]`).check(); page.once('dialog', dialog => dialog.accept());
    await page.locator('#generateChargeForm button[type="submit"]').click(); await page.waitForFunction(() => document.getElementById('generateModal')?.hidden && document.getElementById('chargesStatus')?.dataset.state === 'ready');
    const july = (await local.request('/api/charges')).body.data.filter((charge: any) => charge.period === '2026-07-01');
    assert.equal(july.length, 1); assert.equal(july[0].property_id, units[1].id); assert.equal(july[0].amount, 45678);
    await page.locator('#filterProperty').fill('2'); await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    const visible = await page.locator('#chargesTableBody').textContent();
    await page.route('**/api/charges', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Injected unavailable fixture' }) }));
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click(); await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'error');
    assert.equal(await page.locator('#chargesTableBody').textContent(), visible); assert.equal(await page.locator('#filterProperty').inputValue(), '2');
    await page.unroute('**/api/charges'); await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready'); assert.deepEqual(errors, []);
    await page.getByRole('link', { name: 'Volver', exact: true }).click(); await page.waitForURL('**/index.html');
  } finally { await page?.close(); await local?.close(); await isolated.close(); }
});

test('history details and canonical module links keep stored markup inert without inline editors', { skip: !chromePath }, async () => {
  const page = await pageFor('/pages/history.html');
  for (const type of ['payment', 'expense', 'owner', 'property', 'employee', 'payslip', 'charge']) {
    await page.evaluate(async kind => {
      const names: Record<string, string> = { payment: 'allPayments', expense: 'allExpenses', owner: 'allOwners',
        property: 'allProperties', employee: 'allEmployees', payslip: 'allPayslips', charge: 'allCharges' };
      const rows = (0, eval)(names[kind]);
      const id = rows[0].id || rows[0].rut;
      await (window as any).viewDetail(kind, id);
      const link = document.getElementById('historyManageLink') as HTMLAnchorElement;
      if (!link?.getAttribute('href')?.startsWith('/pages/')) throw new Error('Missing canonical module link');
      (window as any).closeModal('detailModal');
    }, type);
    assert.equal(await page.evaluate(() => (window as any).__xss), undefined, `${type}: stored HTML executed`);
  }
  assert.equal(await page.locator('#editModal,#modalEditBtn,#modalDeleteBtn').count(), 0);
  assert.equal(await page.evaluate(() => typeof (window as any).saveEdit), 'undefined');
  assert.equal(await page.evaluate(() => typeof (window as any).deleteItem), 'undefined');
  await page.close();
});

async function anonymousPage() {
  const page = await browser.newPage();
  await page.route('https://**/*', route => route.abort());
  return page;
}
async function signIn(page: Page, email: string, password: string) {
  await page.goto(app.base + '/login.html'); await page.waitForLoadState('networkidle');
  await page.locator('#loginEmail').fill(email); await page.locator('#loginPassword').fill(password);
  await Promise.all([page.waitForURL(url => url.pathname !== '/login.html'), page.locator('#loginSubmit').click()]);
  await page.waitForLoadState('networkidle');
}
async function browserAccount(role: string, properties: string[] = []) {
  const email = `browser-${role}-${++browserUserSequence}@example.invalid`;
  const result = await app.request('/api/users', 'POST', { email, full_name: `Browser ${role}`, password: browserInitialPassword, role, property_ids: properties });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return email;
}
async function changeInitialPassword(page: Page) {
  assert.equal(new URL(page.url()).pathname, '/change-password.html');
  await page.locator('#currentPassword').fill(browserInitialPassword);
  await page.locator('#newPassword').fill(browserChangedPassword);
  await page.locator('#repeatPassword').fill(browserChangedPassword);
  await Promise.all([page.waitForURL(url => url.pathname !== '/change-password.html'), page.locator('#passwordForm button[type="submit"]').click()]);
  await page.waitForLoadState('networkidle');
}

test('real browser login and logout establish and revoke an HttpOnly session', { skip: !chromePath }, async () => {
  const page = await anonymousPage();
  await signIn(page, TEST_ADMIN.email, TEST_ADMIN.password);
  assert.equal(new URL(page.url()).pathname, '/index.html');
  assert.ok((await page.context().cookies()).some(cookie => cookie.name === 'condominio_session' && cookie.httpOnly));
  assert.match(await page.locator('#userName').textContent() || '', /Super admin/);
  await Promise.all([page.waitForURL('**/login.html'), page.locator('#logoutBtn').click()]);
  assert.equal((await page.request.get(app.base + '/api/auth/me')).status(), 401);
  await page.goto(app.base + '/pages/payments.html'); assert.equal(new URL(page.url()).pathname, '/login.html');
  await page.close();
});

test('resident login forces a password change then permits only a scoped pending payment', { skip: !chromePath }, async () => {
  const email = await browserAccount('user', [fixturePropertyId]);
  const page = await anonymousPage();
  await signIn(page, email, browserInitialPassword);
  await changeInitialPassword(page);
  assert.equal(new URL(page.url()).pathname, '/pages/portal.html');
  await page.locator('#myProperty').selectOption(fixturePropertyId);
  await page.locator('#myAmount').fill('15000');
  await page.locator('#myMethod').selectOption('transferencia');
  await page.locator('#myChargeChoices input').first().check();
  await page.locator('#portalPaymentForm button[type="submit"]').click();
  await page.waitForFunction(() => document.getElementById('myPaymentsBody')?.textContent?.includes('15.000'));
  assert.match(await page.locator('#myPaymentsBody').textContent() || '', /Pendiente de aprobación/);
  assert.equal((await page.request.get(app.base + '/api/users')).status(), 403);
  const result = await page.request.get(app.base + '/api/portal/payments');
  const data = (await result.json()).data;
  assert.equal(data.length, 1); assert.equal(data[0].amount, 15000); assert.equal(data[0].status, 'pending');
  assert.equal((await page.goto(app.base + '/pages/payments.html'))?.status(), 403);
  await page.close();
});

test('secretary homepage hides finance while server-side rules also deny direct finance URLs', { skip: !chromePath }, async () => {
  const email = await browserAccount('secretary');
  const page = await anonymousPage(); await signIn(page, email, browserInitialPassword); await changeInitialPassword(page);
  assert.equal(await page.locator('a[href="pages/payments.html"]').isVisible(), false);
  assert.equal(await page.locator('a[href="pages/certificates.html"]').isVisible(), true);
  assert.equal((await page.request.get(app.base + '/api/employees')).status(), 403);
  assert.equal((await page.request.get(app.base + '/api/payments')).status(), 403);
  assert.equal((await page.goto(app.base + '/pages/charges.html'))?.status(), 403);
  await page.close();
});

test('treasurer administrative listings are read-only in the browser and the API', { skip: !chromePath }, async () => {
  const email = await browserAccount('treasurer');
  const page = await anonymousPage(); await signIn(page, email, browserInitialPassword); await changeInitialPassword(page);
  await page.goto(app.base + '/pages/owners.html'); await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('#btnNewOwner').isVisible(), false);
  assert.equal(await page.locator('button[onclick^="editOwner"]').first().isVisible(), false);
  const response = await page.evaluate(async () => {
    const result = await (window as any).authenticatedFetch('/api/owners', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rut: 'forbidden', full_name: 'Forbidden' }) });
    return result.status;
  });
  assert.equal(response, 403);
  await page.goto(app.base + '/pages/properties.html');
  await page.waitForFunction(() => document.getElementById('propertiesStatus')?.dataset.state === 'ready');
  assert.equal(await page.locator('#newPropertyBtn').isVisible(), false);
  assert.equal(await page.locator('button[onclick^="editProperty"]').first().isVisible(), false);
  await page.evaluate(() => (window as any).openPropertyModal());
  assert.equal(await page.locator('#propertyModal').evaluate(element => element.classList.contains('active')), false);
    const unitWrite = await page.evaluate(async () => (await (window as any).authenticatedFetch('/api/properties', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unit_number: 'forbidden-unit' }) })).status);
  assert.equal(unitWrite, 403);
  await page.goto(app.base + '/pages/charges.html'); await page.waitForFunction(() => document.getElementById('chargesStatus')?.dataset.state === 'ready');
  assert.equal(await page.locator('#newChargeBtn').isVisible(), false); assert.equal(await page.locator('#generateChargesBtn').isVisible(), false);
  await page.evaluate(() => (window as any).openChargeModal()); assert.equal(await page.locator('#chargeModal').isVisible(), false);
  const commonChargeWrite = await page.evaluate(async () => (await (window as any).authenticatedFetch('/api/charges', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: 99999 }) })).status);
  assert.equal(commonChargeWrite, 403);
  await page.close();
});

test('super admin creates a least-privilege assigned account through the users screen', { skip: !chromePath }, async () => {
  const page = await pageFor('/pages/users.html');
  assert.equal(await page.locator('#managedRole').inputValue(), '');
  await page.locator('#managedRole').selectOption('user');
  await page.locator('#managedName').fill('UI-created resident');
  await page.locator('#managedEmail').fill('ui-resident@example.invalid');
  await page.locator('#managedPassword').fill(browserInitialPassword);
  await page.locator(`#managedProperties input[value="${fixturePropertyId}"]`).check();
  await page.locator('#userForm button[type="submit"]').click();
  await page.waitForFunction(() => document.getElementById('managedUsersBody')?.textContent?.includes('ui-resident@example.invalid'));
  const response = await app.request('/api/users');
  const user = response.body.data.find((row: any) => row.email === 'ui-resident@example.invalid');
  assert.equal(user.role, 'user'); assert.equal(user.must_change_password, true); assert.equal(user.properties[0].id, fixturePropertyId);
  await page.close();
});

test('certificate screen publishes, downloads and revokes a private PDF without executing its title', { skip: !chromePath }, async () => {
  const page = await pageFor('/pages/certificate-archive.html');
  await page.locator('#certificateProperty').selectOption(fixturePropertyId);
  await page.locator('#certificateType').selectOption('residency');
  await page.locator('#certificateTitle').fill('<img src=x onerror="window.__certificateXss=1">');
  await page.locator('#certificateFile').setInputFiles({ name: 'certificate.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nTest certificate\n%%EOF') });
  await page.locator('#certificateForm button[type="submit"]').click();
  await page.waitForFunction(() => document.getElementById('certificatesBody')?.textContent?.includes('Publicado'));
  assert.equal(await page.evaluate(() => (window as any).__certificateXss), undefined);
  const link = await page.locator('#certificatesBody a').first().getAttribute('href');
  const download = await page.request.get(app.base + link); assert.equal(download.status(), 200);
  assert.match(download.headers()['content-disposition'], /attachment/);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#certificatesBody button').first().click();
  await page.waitForFunction(() => document.getElementById('certificatesBody')?.textContent?.includes('Revocado'));
  await page.close();
});

test('the login eye reveals and hides the password without submitting, and only obsolete storage is cleared', { skip: !chromePath }, async () => {
  const page = await anonymousPage();
  await page.addInitScript(() => {
    localStorage.setItem('token', 'retired-login-token'); localStorage.setItem('user', 'retired-user-cache');
    localStorage.setItem('theme', 'keep-my-preference'); sessionStorage.setItem('token', 'retired-session-token');
  });
  await page.goto(app.base + '/login.html'); await page.waitForLoadState('networkidle');
  await page.locator('#loginPassword').fill('Visibility-test-password-2026');
  await page.getByRole('button', { name: 'Mostrar contraseña', exact: true }).click();
  assert.equal(await page.locator('#loginPassword').getAttribute('type'), 'text');
  assert.equal(await page.locator('#loginPassword').inputValue(), 'Visibility-test-password-2026');
  await page.getByRole('button', { name: 'Ocultar contraseña', exact: true }).click();
  assert.equal(await page.locator('#loginPassword').getAttribute('type'), 'password');
  assert.equal(new URL(page.url()).pathname, '/login.html');
  const storage = await page.evaluate(() => ({ token: localStorage.getItem('token'), user: localStorage.getItem('user'),
    session: sessionStorage.getItem('token'), theme: localStorage.getItem('theme') }));
  assert.deepEqual(storage, { token: null, user: null, session: null, theme: 'keep-my-preference' });
  assert.equal(await page.getByRole('link', { name: '¿Olvidaste tu contraseña?' }).count(), 1);
  assert.equal(await page.getByRole('link', { name: 'Regístrate aquí' }).count(), 1);
  await page.close();
});

test('public auth content is centered and password controls fit desktop and mobile screens', { skip: !chromePath }, async () => {
  const publicApp = await startTestApp(database, { mailer: createSmtpMailer({}) });
  const page = await anonymousPage();
  let submissions = 0;
  page.on('request', request => { if (request.method() === 'POST') submissions++; });
  const containedControl = async (id: string) => {
    const geometry = await page.evaluate(target => {
      const input = document.getElementById(target)!;
      const button = document.querySelector<HTMLButtonElement>(`[data-password-target="${target}"]`)!;
      const [field, control, icon] = [input, button, button.querySelector('svg')!].map(element => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        return { left, right, top, bottom };
      });
      const style = getComputedStyle(button);
      return { field, button: control, icon,
        outline: style.outlineStyle === 'none' ? 0 : Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)),
        focusVisible: button.matches(':focus-visible'), overflow: document.documentElement.scrollWidth > innerWidth };
    }, id);
    for (const edge of ['left', 'top'] as const) {
      assert.ok(geometry.button[edge] - geometry.outline >= geometry.field[edge] - .5, `${id}: ${edge} focus outline overflows the field`);
      assert.ok(geometry.icon[edge] >= geometry.button[edge] - .5, `${id}: icon overflows its button`);
    }
    for (const edge of ['right', 'bottom'] as const) {
      assert.ok(geometry.button[edge] + geometry.outline <= geometry.field[edge] + .5, `${id}: ${edge} focus outline overflows the field`);
      assert.ok(geometry.icon[edge] <= geometry.button[edge] + .5, `${id}: icon overflows its button`);
    }
    assert.equal(geometry.overflow, false, `${id}: page overflows the viewport`);
    return geometry;
  };
  try {
    for (const [width, height] of [[1280, 720], [781, 605], [390, 844], [375, 812], [390, 640], [375, 667], [320, 900]]) {
      await page.setViewportSize({ width, height });
      for (const pathname of ['/login.html', '/register.html', '/reset-password.html', '/forgot-password.html']) {
        await page.goto(publicApp.base + pathname); await page.waitForLoadState('networkidle');
        for (const button of await page.locator('[data-password-target]').all()) {
          const id = (await button.getAttribute('data-password-target'))!;
          const input = page.locator(`#${id}`);
          await input.fill('Visibility-only-password-'.padEnd(128, 'x'));
          await button.hover(); await containedControl(id);
          await button.click();
          assert.equal(await input.getAttribute('type'), 'text'); await containedControl(id);
          await button.click(); assert.equal(await input.getAttribute('type'), 'password');
          await input.focus(); await page.keyboard.press('Tab');
          const focused = await containedControl(id);
          assert.equal(focused.focusVisible, true); assert.ok(focused.outline > 0, 'Keyboard focus must stay visible');
          await page.keyboard.press('Space');
          assert.equal(await input.getAttribute('type'), 'text'); await containedControl(id);
          await page.keyboard.press('Enter');
          assert.equal(await input.getAttribute('type'), 'password'); await containedControl(id);
          assert.equal((await input.inputValue()).length, 128);
          assert.equal(await button.getAttribute('aria-pressed'), 'false');
        }
        assert.equal(await page.locator('.form-label, .form-input').evaluateAll(elements =>
          elements.every(element => getComputedStyle(element).textAlign === 'center')), true, `${pathname}: fields and labels must be centered`);
        assert.equal(await page.locator('.auth-links').evaluate(element => getComputedStyle(element).justifyContent), 'center');
        for (const selector of ['.auth-title', '.auth-intro', '.auth-small']) {
          assert.equal(await page.locator(selector).evaluateAll(elements => elements.every(element => getComputedStyle(element).textAlign === 'center')), true, `${pathname}: ${selector} must be centered`);
        }
        if (pathname === '/register.html') {
          for (const role of ['user', 'treasurer', 'secretary']) {
            await page.locator('#registerRole').selectOption(role);
            assert.equal(await page.locator('#rolePreview ul').isVisible(), false);
            const fit = await page.evaluate(() => ({ page: document.documentElement.scrollHeight, viewport: innerHeight,
              top: document.querySelector('.auth-card')!.getBoundingClientRect().top,
              bottom: document.querySelector('.auth-card')!.getBoundingClientRect().bottom,
              footerTop: document.getElementById('appFooter')!.getBoundingClientRect().top }));
            assert.ok(fit.page <= fit.viewport + 1, `${role}: registration must fit ${width}x${height} without scrolling`);
            assert.ok(fit.top >= 0 && fit.bottom <= fit.footerTop + 1, 'The entire registration card must be visible above the footer');
            await page.locator('#rolePreview summary').click();
            assert.equal(await page.locator('#rolePreview ul').isVisible(), true);
            assert.ok(await page.locator('#rolePreview li').count() > 0, 'Every role must retain its full permission list');
            await page.locator('#rolePreview summary').press('Enter');
            assert.equal(await page.locator('#rolePreview ul').isVisible(), false);
          }
        }
        if (pathname === '/login.html') {
          assert.equal(await page.locator('h1').textContent(), 'Administrador Condominio');
          assert.equal(await page.title(), 'Ingresar - Administrador Condominio');
          assert.equal(await page.locator('.auth-intro').textContent(), 'Bienvenido a tu comunidad. Inicia sesión para continuar.');
          assert.equal(await page.locator('#loginMessage').textContent(), 'Ya puedes iniciar sesión con tu cuenta. Si necesitas registrarte o recuperar tu contraseña, contacta al administrador para habilitar el correo.');
          assert.equal(await page.locator('.auth-status').evaluate(element => getComputedStyle(element).textAlign), 'center');
        }
      }
    }
    await page.setViewportSize({ width: 781, height: 605 });
    await page.goto(publicApp.base + '/register.html'); await page.waitForLoadState('networkidle');
    await page.setViewportSize({ width: 390, height: 640 });
    await page.waitForFunction(() => document.documentElement.scrollHeight <= innerHeight + 1
      && document.querySelector('.auth-card')!.getBoundingClientRect().bottom <= document.getElementById('appFooter')!.getBoundingClientRect().top);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(publicApp.base + '/register.html'); await page.waitForLoadState('networkidle');
    await page.locator('#registerSubmit').scrollIntoViewIfNeeded();
    assert.notEqual(await page.locator('body').evaluate(element => getComputedStyle(element).overflowY), 'hidden');
    const submitBounds = await page.locator('#registerSubmit').boundingBox();
    assert.ok(submitBounds && submitBounds.y >= -1 && submitBounds.y + submitBounds.height <= 569, 'Short screens must still allow reaching the submit button');
    assert.equal(submissions, 0, 'Password visibility controls must never submit a form');
  } finally {
    await page.close(); await publicApp.close();
  }
});

test('signup acknowledgment explains one account per email without exposing or changing an existing administrator', { skip: !chromePath }, async () => {
  const page = await anonymousPage();
  try {
    const before = await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]);
    const messages = smtp.messages.length;
    await page.goto(app.base + '/register.html'); await page.waitForLoadState('networkidle');
    await page.locator('#registerRole').selectOption('treasurer');
    await page.locator('#registerName').fill('Attempted staff registration');
    await page.locator('#registerEmail').fill(TEST_ADMIN.email);
    await page.locator('#registerPassword').fill('Another-browser-password-2026');
    await page.locator('#registerRepeat').fill('Another-browser-password-2026');
    await page.locator('#registerSubmit').click();
    await page.waitForFunction(() => document.getElementById('registerMessage')?.textContent?.includes('instrucciones'));
    const notice = await page.locator('#registerMessage').innerText();
    assert.match(notice, /Cada correo identifica una sola cuenta/);
    assert.match(notice, /no crea otra cuenta ni cambia su contraseña o cargo/);
    assert.match(notice, /utilice otro correo/);
    assert.ok(!notice.includes(TEST_ADMIN.email) && !notice.includes('super_admin'));
    assert.equal(await page.locator('#registerPassword').inputValue(), '');
    assert.equal(await page.locator('#registerRepeat').inputValue(), '');
    await app.drainMail();
    assert.equal(smtp.messages.length, messages);
    assert.deepEqual(await database.query('SELECT * FROM profiles WHERE id=$1', [app.adminId]), before);
    assert.equal(await page.getByRole('link', { name: 'Ya tengo una cuenta', exact: true }).isVisible(), true);
  } finally { await page.close(); }
});

test('public signup previews permissions, verifies email over SMTP and requires admin approval for treasury', { skip: !chromePath }, async () => {
  const page = await anonymousPage(); const address = 'browser-public-treasurer@example.invalid';
  const publicPassword = 'Public-browser-password-2026';
  await page.goto(app.base + '/register.html'); await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('#registerRole option[value="super_admin"]').count(), 0);
  await page.locator('#registerRole').selectOption('treasurer');
  await page.locator('#rolePreview summary').click();
  assert.equal(await page.locator('#rolePreview ul').isVisible(), true);
  assert.match(await page.locator('#rolePreview').textContent() || '', /Consultar información financiera/);
  await page.locator('#registerName').fill('Public treasury applicant'); await page.locator('#registerEmail').fill(address);
  await page.locator('#registerPassword').fill(publicPassword); await page.locator('#registerRepeat').fill(publicPassword);
  await page.locator('#registerSubmit').click();
  await page.waitForFunction(() => document.getElementById('registerMessage')?.textContent?.includes('instrucciones'));
  await app.drainMail();
  const mail = smtp.messages.find(message => message.subject?.startsWith('Verifique') && !Array.isArray(message.to) && message.to?.text.includes(address))!;
  assert.ok(mail); const verification = actionLink(mail);
  await page.goto(app.base + verification.pathname + verification.hash);
  await page.locator('#verifyEmailButton').click();
  await page.waitForFunction(() => document.getElementById('verifyMessage')?.textContent?.includes('Correo confirmado'));
  assert.equal(new URL(page.url()).hash, '');
  await signIn(page, address, publicPassword); assert.equal(new URL(page.url()).pathname, '/pages/portal.html');
  assert.match(await page.locator('#portalNotice').textContent() || '', /pendiente de aprobación/);
  assert.equal((await page.request.get(app.base + '/api/expenses')).status(), 403);
    const admin = await pageFor('/pages/users.html');
    const row = admin.locator('#managedUsersBody tr').filter({ hasText: address });
    await row.getByRole('button', { name: 'Editar', exact: true }).click();
    await admin.waitForFunction(() => document.getElementById('usersDataNotice')?.dataset.state === 'ready');
    admin.once('dialog', dialog => dialog.accept()); await admin.locator('#managedAccountActions').getByRole('button', { name: 'Aprobar Tesorero' }).click();
  await admin.waitForFunction(value => [...document.querySelectorAll('#managedUsersBody tr')].some(row => row.textContent?.includes(value) && !row.textContent?.includes('Pendiente de aprobación')), address);
  assert.equal((await page.request.get(app.base + '/api/auth/me')).status(), 401);
  await signIn(page, address, publicPassword); assert.equal(new URL(page.url()).pathname, '/index.html');
  assert.equal((await page.request.get(app.base + '/api/expenses')).status(), 200);
  assert.equal((await page.request.get(app.base + '/api/users')).status(), 403);
  await page.close(); await admin.close();
});

test('browser recovery consumes a real SMTP link, revokes the old session and accepts the new password', { skip: !chromePath }, async () => {
  const address = await browserAccount('user'); const existing = await anonymousPage();
  await signIn(existing, address, browserInitialPassword); await changeInitialPassword(existing);
  const page = await anonymousPage(); await page.goto(app.base + '/forgot-password.html');
  await page.locator('#forgotEmail').fill(address); await page.locator('#forgotForm button').click();
  await page.waitForFunction(() => document.getElementById('forgotMessage')?.textContent?.includes('instrucciones'));
  await app.drainMail();
  const mail = smtp.messages.find(message => message.subject?.startsWith('Restablecer') && !Array.isArray(message.to) && message.to?.text.includes(address))!;
  assert.ok(mail); const link = actionLink(mail); const navigation = await page.goto(app.base + link.pathname + link.hash);
  assert.equal(navigation?.headers()['referrer-policy'], 'no-referrer');
  assert.equal(new URL(page.url()).hash, '');
  const password = 'Recovered-through-browser-2026';
  await page.locator('#resetPassword').fill(password); await page.locator('#resetRepeat').fill(password);
  await page.locator('#resetSubmit').click();
  await page.waitForFunction(() => document.getElementById('resetMessage')?.textContent?.includes('Contraseña actualizada'));
  assert.equal((await existing.request.get(app.base + '/api/auth/me')).status(), 401);
  assert.equal((await page.request.get(app.base + '/api/auth/me')).status(), 401, 'Reset must not automatically log in');
  await signIn(page, address, password); assert.equal(new URL(page.url()).pathname, '/pages/portal.html');
  await page.close(); await existing.close();
});
