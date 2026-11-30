import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function collectTestFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectTestFiles(filename));
    else if (entry.isFile() && /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry.name)) files.push(filename);
  }
  return files.sort();
}

export function isolatedTestEnvironment(base, directory, projectRoot) {
  return { ...base, NODE_ENV: 'test', NODE_OPTIONS: '',
    DATABASE_URL: 'postgresql://fixture:isolated-test-only@127.0.0.1:1/isolated_suite', DIRECT_DATABASE_URL: '',
    SMTP_HOST: '', SMTP_PORT: '', SMTP_SECURE: '', SMTP_USER: '', SMTP_PASS: '', MAIL_FROM: '',
    APP_BASE_URL: 'http://127.0.0.1:1', DOCUMENT_STORAGE_MODE: 'full',
    UPLOAD_DIR: path.join(directory, 'uploads'), CERTIFICATE_SIGNING_DIRECTORY: path.join(directory, 'signatures'),
    CERTIFICATE_SIGNING_MASTER_KEY: '', CLIENT_PACKAGE_TEST_ROOT: projectRoot };
}

async function runFullSuite() {
  if (process.argv.length !== 2) throw new Error('The full suite does not accept filters; run targeted checks explicitly with Node.');
  const backend = fileURLToPath(new URL('../', import.meta.url));
  const parent = path.join(os.tmpdir(), 'condominio-tests');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(path.join(parent, 'full-suite-'));
  try {
    await mkdir(path.join(directory, 'uploads')); await mkdir(path.join(directory, 'signatures'));
    const files = await collectTestFiles(path.join(backend, 'tests'));
    if (!files.length) throw new Error('No test files were found.');
    console.log(`Running the full suite: ${files.length} test files; installation connections and mail disabled.`);
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-concurrency=1', ...files], {
      cwd: backend, env: isolatedTestEnvironment(process.env, directory, path.resolve(backend, '..')), stdio: 'inherit', windowsHide: true,
    });
    if (result.error) throw result.error;
    return result.status ?? 1;
  } finally { await rm(directory, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.exitCode = await runFullSuite(); }
  catch (error) { console.error('Full test suite could not complete.', { code: error.code || error.name }); process.exitCode = 1; }
}
