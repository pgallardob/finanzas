import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { testTemporaryRoot } from './temporaryDirectory.js';

const { collectTestFiles, isolatedTestEnvironment } = await import(new URL('../scripts/run-tests.mjs', import.meta.url).href);

test('the full runner discovers nested test files without treating helpers as test cases', async () => {
  const directory = await mkdtemp(path.join(testTemporaryRoot, 'runner-discovery-'));
  try {
    await mkdir(path.join(directory, 'nested'));
    for (const name of ['first.test.ts', 'nested/second.spec.js', 'helper.ts']) await writeFile(path.join(directory, name), '');
    assert.deepEqual(await collectTestFiles(directory), [path.join(directory, 'first.test.ts'), path.join(directory, 'nested/second.spec.js')].sort());
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the full runner child cannot inherit installation database mail or signing credentials', () => {
  const original = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DATABASE_URL: 'PRIVATE_DATABASE_FIXTURE', SMTP_PASS: 'PRIVATE_MAIL_FIXTURE', CERTIFICATE_SIGNING_MASTER_KEY: 'PRIVATE_SIGNING_FIXTURE' };
  const isolated = isolatedTestEnvironment(original, testTemporaryRoot, path.resolve(testTemporaryRoot, 'source'));
  assert.equal(original.DATABASE_URL, 'PRIVATE_DATABASE_FIXTURE');
  assert.match(isolated.DATABASE_URL, /@127\.0\.0\.1:1\//);
  for (const name of ['DIRECT_DATABASE_URL', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'CERTIFICATE_SIGNING_MASTER_KEY', 'NODE_OPTIONS']) assert.equal(isolated[name], '');
  const child = spawnSync(process.execPath, ['-e', "process.stdout.write(JSON.stringify({smtp:process.env.SMTP_PASS,signing:process.env.CERTIFICATE_SIGNING_MASTER_KEY,local:process.env.DATABASE_URL.includes('@127.0.0.1:1/')}))"], { env: isolated, encoding: 'utf8', windowsHide: true });
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), { smtp: '', signing: '', local: true });
});
