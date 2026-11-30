import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { validateClientConfiguration, validateRenderConfiguration } from '../scr/config/clientInstallation.js';
import { createApp } from '../scr/app.js';
import { createSmtpMailer } from '../scr/auth/mailer.js';
import type { Database } from '../scr/config/database.js';

const root = path.join(os.tmpdir(), 'render-code-fixture');
const data = path.join(os.tmpdir(), 'render-data-fixture');
const environment = {
  NODE_ENV: 'production', RENDER: 'true', PORT: '10000',
  RENDER_EXTERNAL_URL: 'https://condominio-fixture.onrender.com', PRIVATE_STORAGE_CONFIRMED: 'true',
  DATABASE_URL: 'postgresql://fixture:PRIVATE_FIXTURE_SECRET@fixture.neon.tech/fixture?sslmode=verify-full',
  UPLOAD_DIR: path.join(data, 'uploads'), CERTIFICATE_SIGNING_DIRECTORY: path.join(data, 'signatures'),
};

test('Render derives its HTTPS origin and public binding without weakening the private installation profile', () => {
  const configured = validateRenderConfiguration(environment, root);
  assert.equal(configured.origin, environment.RENDER_EXTERNAL_URL);
  assert.equal(configured.host, '0.0.0.0');
  assert.equal(configured.port, 10000);
  assert.equal('HOST' in environment, false, 'Validation must not change the caller environment');
  assert.throws(() => validateClientConfiguration({ ...environment, HOST: '0.0.0.0', APP_BASE_URL: configured.origin }, root),
    (error: any) => error.code === 'CLIENT_LOCAL_PROXY_REQUIRED');
});

test('Render accepts an explicit custom origin and operator-provided port', () => {
  const configured = validateRenderConfiguration({ ...environment, APP_BASE_URL: 'https://residentes.fixture.cl', PORT: '12345' }, root);
  assert.equal(configured.origin, 'https://residentes.fixture.cl');
  assert.equal(configured.port, 12345);
});

test('Render emit-only mode needs no persistent disk but still requires HTTPS and a compatible SMTP port', () => {
  const free = { ...environment, DOCUMENT_STORAGE_MODE: 'emit-only', PRIVATE_STORAGE_CONFIRMED: '', UPLOAD_DIR: '', CERTIFICATE_SIGNING_DIRECTORY: '' };
  const configured = validateRenderConfiguration(free, root);
  assert.equal(configured.storageMode, 'emit-only'); assert.equal(configured.host, '0.0.0.0');
  assert.equal(validateRenderConfiguration({ ...free, SMTP_HOST: 'smtp-relay.brevo.com', SMTP_PORT: '2525' }, root).port, 10000);
  for (const port of ['25', '465', '587']) assert.throws(() => validateRenderConfiguration({ ...free, SMTP_HOST: 'smtp-relay.brevo.com', SMTP_PORT: port }, root),
    (error: any) => error.code === 'RENDER_SMTP_PORT_BLOCKED');
  assert.throws(() => validateRenderConfiguration({ ...free, RENDER_EXTERNAL_URL: 'http://fixture.cl' }, root),
    (error: any) => error.code === 'CLIENT_HTTPS_ORIGIN_REQUIRED');
  assert.throws(() => validateRenderConfiguration({ ...free, DOCUMENT_STORAGE_MODE: 'unverified' }, root),
    (error: any) => error.code === 'DOCUMENT_STORAGE_MODE_INVALID');
});

test('Render refuses unconfirmed storage unsafe origins invalid ports and private-data overlap without logging secrets', () => {
  for (const bad of [
    { RENDER: '' }, { PRIVATE_STORAGE_CONFIRMED: '' }, { PRIVATE_STORAGE_CONFIRMED: 'false' },
    { NODE_ENV: 'development' }, { HOST: '127.0.0.1' }, { PORT: '0' }, { PORT: '65536' }, { PORT: '3.5' }, { PORT: 'not-a-port' },
    { RENDER_EXTERNAL_URL: 'http://condominio-fixture.onrender.com' }, { APP_BASE_URL: 'https://user:secret@fixture.cl' },
    { UPLOAD_DIR: path.join(root, 'uploads') }, { CERTIFICATE_SIGNING_DIRECTORY: path.join(data, 'uploads/private') },
    { DATABASE_URL: 'postgresql://fixture:PRIVATE_FIXTURE_SECRET@remote.fixture.cl/fixture?sslmode=require' },
  ]) {
    assert.throws(() => validateRenderConfiguration({ ...environment, ...bad }, root), (error: any) => {
      assert.ok(error.code); assert.ok(!error.message.includes('PRIVATE_FIXTURE_SECRET')); return true;
    });
  }
});

test('the Render binding serves the existing frontend and API together while unauthenticated and foreign-origin access stay denied', async () => {
  let queries = 0;
  const database: Database = { query: async () => { queries++; throw new Error('Unexpected fixture SQL'); },
    transaction: async () => { queries++; throw new Error('Unexpected fixture SQL'); }, close: async () => {} };
  const configuration = validateRenderConfiguration(environment, root);
  const server = createApp(database, { mailer: createSmtpMailer({}) }).listen(0, configuration.host);
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  try {
    assert.equal((await (await fetch(origin + '/ping')).json() as any).success, true);
    const login = await fetch(origin + '/login.html');
    assert.equal(login.status, 200); assert.ok((await login.text()).includes('Administrador Condominio'));
    assert.equal((await fetch(origin + '/js/auth.js')).status, 200);
    const expectedLogo = await readFile(new URL('../../frontend/img/community-logo-default.svg', import.meta.url), 'utf8');
    const previousMode = process.env.DOCUMENT_STORAGE_MODE;
    try {
      for (const mode of ['full', 'emit-only']) {
        process.env.DOCUMENT_STORAGE_MODE = mode;
        for (const route of ['/img/community-logo-default.svg', '/assets/community-logo-default.svg']) {
          const logo = await fetch(origin + route);
          assert.equal(logo.status, 200); assert.match(logo.headers.get('content-type')!, /image\/svg\+xml/);
          assert.equal(await logo.text(), expectedLogo);
        }
        assert.equal((await fetch(origin + '/img/.env')).status, 404);
      }
    } finally { if (previousMode === undefined) delete process.env.DOCUMENT_STORAGE_MODE; else process.env.DOCUMENT_STORAGE_MODE = previousMode; }
    assert.equal((await fetch(origin + '/api/users')).status, 401);
    const foreign = await fetch(origin + '/api/auth/login', { method: 'POST', headers: {
      Origin: 'https://foreign.fixture.cl', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(foreign.status, 403);
    assert.equal(queries, 0, 'The HTTP smoke test must not query a configured real database');
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('compiled Render startup fails closed before connecting or listening when deployment approval is absent',
  { skip: !process.env.CLIENT_PACKAGE_TEST_ROOT }, async () => {
    const sentinel = 'PRIVATE_FIXTURE_MUST_NOT_BE_LOGGED';
    await assert.rejects(promisify(execFile)(process.execPath,
      [path.join(process.env.CLIENT_PACKAGE_TEST_ROOT!, 'backend/dist/render-server.js')], {
        timeout: 15000, env: { ...process.env, NODE_ENV: 'production', RENDER: 'true', DOCUMENT_STORAGE_MODE: 'full', PRIVATE_STORAGE_CONFIRMED: '',
          DATABASE_URL: sentinel, DIRECT_DATABASE_URL: '', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' },
      }), (error: any) => {
        assert.equal(error.code, 1);
        const output = String(error.stdout) + String(error.stderr);
        assert.ok(output.includes('RENDER_PERSISTENT_STORAGE_REQUIRED'));
        assert.ok(!output.includes(sentinel)); assert.ok(!output.includes('running at')); return true;
      });
  });
