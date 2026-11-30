import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright-core';
import { createApp } from '../scr/app.js';
import { createSmtpMailer } from '../scr/auth/mailer.js';
import type { Database } from '../scr/config/database.js';
import { TestDatabase, startTestApp } from './helpers.js';

const { chapters, explainControl, explainField, manualControlLabel } = await import(new URL('../../docs/manual/user-manual-content.mjs', import.meta.url).href);
const { manualUiInventory } = await import(new URL('../scripts/manual-ui.mjs', import.meta.url).href);
const { buildUserManual } = await import(new URL('../scripts/build-user-manual.mjs', import.meta.url).href);
const root = fileURLToPath(new URL('../../', import.meta.url));
const pdfUrl = new URL('../../frontend/manual/condominio-manual-de-uso.pdf', import.meta.url);
const route = '/manual/condominio-manual-de-uso.pdf';
const normalize = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim();
let parsed: Promise<{ pages: number; text: string; outlines: any[]; outside: number }> | undefined;
function parsedManual() {
  return parsed ||= (async () => {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(await readFile(pdfUrl)), isEvalSupported: false, useSystemFonts: false });
    try {
      const pdf = await task.promise; const text = []; let outside = 0;
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number); const content = await page.getTextContent();
        for (const item of content.items as any[]) {
          if (!item.str) continue;
          text.push(item.str);
          if (item.transform[4] < 15 || item.transform[4] + item.width > page.view[2] - 12
            || item.transform[5] < 15 || item.transform[5] > page.view[3] - 15) outside++;
        }
      }
      return { pages: pdf.numPages, text: normalize(text.join(' ')), outlines: await pdf.getOutline() || [], outside };
    } finally { await task.destroy(); }
  })();
}

test('the manual documents every live HTML screen static action and input without executing application scripts', async () => {
  const inventory = await manualUiInventory(root);
  assert.equal(new Set(chapters.filter((entry: any) => entry.page).map((entry: any) => entry.page)).size, inventory.length);
  assert.equal(inventory.length, 25);
  let controls = 0; let fields = 0;
  for (const page of inventory) {
    const entry = chapters.find((item: any) => item.page === page.page); assert.ok(entry, page.page);
    for (const control of page.controls) { assert.ok(explainControl(control, entry), `${page.page}: ${control.id || control.label}`); controls++; }
    for (const field of page.fields) { assert.ok(explainField(field, entry), `${page.page}: ${field.id}`); fields++; }
    assert.ok(!page.fields.some((field: any) => field.id === 'payslipNotes'), 'Commented-out controls are not operating features');
  }
  assert.ok(controls >= 329); assert.ok(fields >= 236);
});

test('each manual chapter has a clear audience a practical case a result and a four-stage diagram', () => {
  assert.equal(new Set(chapters.map((entry: any) => entry.id)).size, chapters.length);
  for (const entry of chapters) {
    assert.ok(entry.audience && entry.purpose && entry.group, entry.id);
    assert.equal(entry.flow.length, 4, entry.id);
    assert.ok(entry.useCase.scenario && entry.useCase.result, entry.id);
    assert.ok(entry.useCase.steps.length >= 4, entry.id);
  }
  assert.equal(chapters.find((entry: any) => entry.id === 'reports').rows.length, 30);
});

test('the downloadable PDF has searchable Spanish content matching every chapter field and static control', async () => {
  const pdf = await parsedManual(); const inventory = await manualUiInventory(root);
  assert.ok(pdf.pages >= 30); assert.equal(pdf.outlines.length, chapters.length);
  assert.ok(pdf.text.includes('Encuentre su tarea')); assert.ok(pdf.text.includes('Esquema del recorrido'));
  for (const entry of chapters) assert.ok(pdf.text.includes(normalize(entry.title)), entry.title);
  for (const page of inventory) {
    const entry = chapters.find((item: any) => item.page === page.page);
    for (const field of page.fields) assert.ok(pdf.text.includes(normalize(explainField(field, entry).label.replace(/\s*\*$/, ''))), `${page.page}: ${field.id}`);
    for (const control of page.controls) assert.ok(pdf.text.includes(normalize(manualControlLabel(control.label))), `${page.page}: ${control.label}`);
  }
  assert.ok(pdf.text.includes('modalidad gratuita')); assert.ok(pdf.text.includes('solo después de comprobar'));
});

test('manual text stays inside the printable page and all chapters have usable destinations', async () => {
  const pdf = await parsedManual(); assert.equal(pdf.outside, 0);
  for (const outline of pdf.outlines) assert.ok(outline.dest, outline.title);
  assert.equal([...pdf.text.matchAll(/Esquema del recorrido/g)].length, chapters.length);
});

test('the manual names conditional account state document and labor actions exactly as operators see them', async () => {
  const pdf = await parsedManual();
  for (const label of ['Desactivar cuenta', 'Suspender confirmación', 'Aprobar Tesorero', 'Aprobar Secretario', 'Rechazar cargo',
    'Permitir confirmación de correo', 'Retirar selección', 'Guardar estado', 'Cancelar programación', 'Reintentar cobros',
    'Constancia de pago aprobado', 'Configurar comunidad seleccionada', 'Configurar comunidad en uso', 'Ver / imprimir / guardar como PDF']) {
    assert.ok(pdf.text.includes(normalize(label)), label);
  }
});

test('the checked-in manual is reproducible from the current source and UI inventory', async () => {
  const result = await buildUserManual(); const stored = await readFile(pdfUrl);
  assert.equal(createHash('sha256').update(result.bytes).digest('hex'), createHash('sha256').update(stored).digest('hex'));
  assert.equal(result.screens, 25); assert.equal(result.chapters, 30);
});

test('the exact public manual downloads in both storage modes without database access and supports HEAD', async () => {
  let queries = 0;
  const database: Database = { query: async () => { queries++; throw new Error('Unexpected SQL'); }, transaction: async () => { queries++; throw new Error('Unexpected SQL'); }, close: async () => {} };
  const server = createApp(database, { mailer: createSmtpMailer({}) }).listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const before = process.env.DOCUMENT_STORAGE_MODE; const expected = await readFile(pdfUrl);
  try {
    for (const mode of ['full', 'emit-only']) {
      process.env.DOCUMENT_STORAGE_MODE = mode;
      const response = await fetch(origin + route, { credentials: 'omit' });
      assert.equal(response.status, 200); assert.match(response.headers.get('content-type')!, /application\/pdf/);
      assert.equal(response.headers.get('content-disposition'), 'attachment; filename="condominio-manual-de-uso.pdf"');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
      const head = await fetch(origin + route, { method: 'HEAD' }); assert.equal(head.status, 200);
      assert.equal(Number(head.headers.get('content-length')), expected.length); assert.equal((await head.arrayBuffer()).byteLength, 0);
    }
    assert.equal(queries, 0);
  } finally { if (before === undefined) delete process.env.DOCUMENT_STORAGE_MODE; else process.env.DOCUMENT_STORAGE_MODE = before; await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('the manual route does not expose a directory arbitrary PDFs source documents or private files', async () => {
  let queries = 0;
  const database: Database = { query: async () => { queries++; throw new Error('Unexpected SQL'); }, transaction: async () => { queries++; throw new Error('Unexpected SQL'); }, close: async () => {} };
  const server = createApp(database, { mailer: createSmtpMailer({}) }).listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  try {
    for (const filename of ['/manual/', '/manual/.env', '/manual/customer.pdf', '/manual/user-manual-content.mjs', '/manual/../backend/.env']) assert.equal((await fetch(origin + filename)).status, 404, filename);
    assert.equal((await fetch(origin + route, { method: 'POST' })).status, 404); assert.equal(queries, 0);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

const chromePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value): value is string => !!value && existsSync(value));
test('login home and resident portal offer a working manual download without changing the shared footer', { skip: !chromePath }, async () => {
  const before = process.env.DOCUMENT_STORAGE_MODE; process.env.DOCUMENT_STORAGE_MODE = 'emit-only';
  const database = new TestDatabase(); await database.setup(); const app = await startTestApp(database, { admin: true });
  const browser = await chromium.launch({ executablePath: chromePath!, headless: true });
  try {
    const configured = await app.request('/api/community', 'PUT', { name: 'Manual fixture', type: 'houses', unit_count: 1 }); assert.equal(configured.status, 200);
    const publicContext = await browser.newContext({ viewport: { width: 390, height: 844 } }); const publicPage = await publicContext.newPage();
    await publicPage.goto(app.base + '/login.html');
    const downloadEvent = publicPage.waitForEvent('download'); await publicPage.getByRole('link', { name: 'Manual de uso (PDF)', exact: true }).click();
    const download = await downloadEvent; assert.equal(download.suggestedFilename(), 'condominio-manual-de-uso.pdf');
    assert.deepEqual(await readFile((await download.path())!), await readFile(pdfUrl));
    assert.equal(await publicPage.locator('footer').count(), 1);
    assert.match(await publicPage.locator('#appFooter').innerText(), /P\.Gallardo/);
    assert.equal(await publicPage.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const adminContext = await browser.newContext(); await adminContext.addCookies([{ name: app.cookie.split('=')[0], value: app.cookie.split('=').slice(1).join('='), url: app.base }]);
    const page = await adminContext.newPage();
    for (const filename of ['/index.html', '/pages/portal.html']) {
      await page.goto(app.base + filename); await page.getByRole('link', { name: 'Manual de uso (PDF)', exact: true }).waitFor();
      const event = page.waitForEvent('download'); await page.getByRole('link', { name: 'Manual de uso (PDF)', exact: true }).click();
      assert.equal((await event).suggestedFilename(), 'condominio-manual-de-uso.pdf');
      assert.equal(await page.locator('footer').count(), 1); assert.match(await page.locator('#appFooter').innerText(), /P\.Gallardo/);
    }
  } finally { await browser.close(); await app.close(); await database.close(); if (before === undefined) delete process.env.DOCUMENT_STORAGE_MODE; else process.env.DOCUMENT_STORAGE_MODE = before; }
});
