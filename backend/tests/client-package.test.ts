import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { testTemporaryRoot } from './temporaryDirectory.js';
import path from 'node:path';
import { validateClientConfiguration } from '../scr/config/clientInstallation.js';

const { packageClient } = await import(new URL('../scripts/package-client.mjs', import.meta.url).href);
const { verifyRelease } = await import(new URL('../../deploy/verify-release.mjs', import.meta.url).href);
const tempRoot = testTemporaryRoot;
async function fixture() {
  const root = await mkdtemp(path.join(tempRoot, 'client-package-test-')); const source = path.join(root, 'source');
  const inputs: Record<string, string> = {
    'backend/package.json': JSON.stringify({ name: 'fixture', version: '1.0.0', type: 'module', dependencies: {}, devDependencies: {} }),
    'backend/pnpm-lock.yaml': 'lockfileVersion: 9.0\n', 'schema.sql': '-- Fixture empty database schema\n',
    'backend/dist/client-server.js': 'export {};', 'backend/dist/client-admin.js': 'export {};', 'backend/dist/client-check.js': 'export {};',
    'backend/dist/client-migrate.js': 'export {};',
    'backend/dist/client-usernames.js': 'export {};',
    'backend/dist/client-unit-states.js': 'export {};',
    'backend/assets/fonts/OFL.txt': 'Fixture font license', 'frontend/login.html': '<title>Fixture</title>',
    'backend/assets/LICENSE.pem': 'PRIVATE_FIXTURE_SENTINEL', 'backend/assets/private-key.js': 'PRIVATE_FIXTURE_SENTINEL',
    'frontend/js/login.js': '/* Fixture */', 'frontend/img/community-logo-default.svg': '<svg xmlns="http://www.w3.org/2000/svg"><title>Fixture logo</title></svg>',
    'frontend/manual/condominio-manual-de-uso.pdf': '%PDF-1.7\nPublic user guide fixture',
    'frontend/manual/customer.pdf': 'PRIVATE_FIXTURE_SENTINEL', 'frontend/unreviewed.pdf': 'PRIVATE_FIXTURE_SENTINEL',
    'deploy/INSTALL.md': 'Fixture installation instructions',
    'deploy/client.env.example': 'DATABASE_URL=CONFIGURE_PRIVATELY\n',
    '.env': 'PRIVATE_FIXTURE_SENTINEL', 'backend/.env': 'PRIVATE_FIXTURE_SENTINEL', 'conecnueva.txt': 'PRIVATE_FIXTURE_SENTINEL',
    'backend/uploads/private.pdf': 'PRIVATE_FIXTURE_SENTINEL', 'backend/private/secret.p12': 'PRIVATE_FIXTURE_SENTINEL',
    'frontend/.env': 'PRIVATE_FIXTURE_SENTINEL', 'frontend/Private/secret.js': 'PRIVATE_FIXTURE_SENTINEL',
    'frontend/credential.JSON': 'PRIVATE_FIXTURE_SENTINEL'
  };
  for (const [file, contents] of Object.entries(inputs)) {
    const target = path.join(source, file); await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, contents);
  }
  await writeFile(path.join(source, 'deploy/verify-release.mjs'), await readFile(new URL('../../deploy/verify-release.mjs', import.meta.url)));
  return { root, source, output: path.join(root, 'release'), close: () => rm(root, { recursive: true, force: true }) };
}

test('portable release copies only reviewed runtime inputs and its manifest detects later corruption', async () => {
  const f = await fixture();
  try {
    const packaged = await packageClient(f.source, f.output, { archive: false });
    assert.equal(packaged.includesClientData, false);
    assert.equal((await verifyRelease(f.output)).verified, true);
    const manifest = JSON.parse(await readFile(path.join(f.output, 'release-manifest.json'), 'utf8'));
    assert.ok(manifest.files.some((file: any) => file.path === 'backend/package.json'));
    assert.ok(manifest.files.some((file: any) => file.path === 'frontend/img/community-logo-default.svg'));
    assert.ok(manifest.files.some((file: any) => file.path === 'frontend/manual/condominio-manual-de-uso.pdf'));
    assert.ok(!manifest.files.some((file: any) => /customer\.pdf|unreviewed\.pdf/.test(file.path)));
    assert.equal(await readFile(path.join(f.output, 'frontend/img/community-logo-default.svg'), 'utf8'),
      '<svg xmlns="http://www.w3.org/2000/svg"><title>Fixture logo</title></svg>');
    for (const file of manifest.files) assert.ok(!(await readFile(path.join(f.output, file.path), 'utf8')).includes('PRIVATE_FIXTURE_SENTINEL'));
    assert.equal(JSON.parse(await readFile(path.join(f.output, 'backend/package.json'), 'utf8')).scripts.start, 'node dist/client-server.js');
    assert.equal(JSON.parse(await readFile(path.join(f.output, 'backend/package.json'), 'utf8')).scripts['db:migrate:unit-states-catalog'], 'node dist/client-unit-states.js');
    await writeFile(path.join(f.output, 'frontend/login.html'), '<title>Modified</title>');
    await assert.rejects(verifyRelease(f.output), /Invalid release file|integrity/);
  } finally { await f.close(); }
});

test('packaging refuses existing output and links into other directories instead of overwriting or copying them', async () => {
  const f = await fixture();
  try {
    await mkdir(f.output); await writeFile(path.join(f.output, 'user-owned.txt'), 'Keep this file');
    await assert.rejects(packageClient(f.source, f.output, { archive: false }));
    assert.equal(await readFile(path.join(f.output, 'user-owned.txt'), 'utf8'), 'Keep this file');
    const outside = path.join(f.root, 'outside'); await mkdir(outside); await writeFile(path.join(outside, 'secret.js'), 'PRIVATE_FIXTURE_SENTINEL');
    await symlink(outside, path.join(f.source, 'frontend/unreviewed-link'), process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(packageClient(f.source, path.join(f.root, 'linked-release'), { archive: false }), /Symbolic links/);
  } finally { await f.close(); }
});

test('release verifier rejects traversal entries before trying to read outside the release', async () => {
  const f = await fixture();
  try {
    await packageClient(f.source, f.output, { archive: false });
    const target = path.join(f.output, 'release-manifest.json'); const manifest = JSON.parse(await readFile(target, 'utf8'));
    manifest.files.push({ path: '../outside-private.txt', bytes: 0, sha256: '0'.repeat(64) });
    await writeFile(target, JSON.stringify(manifest));
    await assert.rejects(verifyRelease(f.output), /Unsafe release inventory/);
  } finally { await f.close(); }
});

test('production client preflight requires HTTPS private external storage and exclusive database configuration without leaking secrets', () => {
  const root = path.join(tempRoot, 'fixture-installation'); const data = path.join(tempRoot, 'fixture-data');
  const env = { NODE_ENV: 'production', HOST: '127.0.0.1', APP_BASE_URL: 'https://fixture.example.com',
    DATABASE_URL: 'postgresql://fixture:PRIVATE_FIXTURE_SECRET@127.0.0.1/fixture',
    UPLOAD_DIR: path.join(data, 'uploads'), CERTIFICATE_SIGNING_DIRECTORY: path.join(data, 'signatures') };
  assert.equal(validateClientConfiguration(env, root).origin, 'https://fixture.example.com');
  for (const bad of [{ APP_BASE_URL: 'http://fixture.example.com' }, { HOST: '0.0.0.0' }, { NODE_ENV: 'development' },
    { UPLOAD_DIR: path.join(root, 'uploads') }, { CERTIFICATE_SIGNING_DIRECTORY: path.join(data, 'uploads/private') },
    { DATABASE_URL: 'postgresql://fixture:PRIVATE_FIXTURE_SECRET@remote.example.com/fixture?sslmode=require' }]) {
    assert.throws(() => validateClientConfiguration({ ...env, ...bad }, root), (error: any) => {
      assert.ok(!error.message.includes('PRIVATE_FIXTURE_SECRET')); assert.ok(error.code); return true;
    });
  }
});
