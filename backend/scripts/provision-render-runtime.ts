import { readFile, mkdir, open, stat, unlink, lstat, realpath } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PostgresDatabase } from '../scr/config/database.js';
import { checkClientDatabase } from '../scr/config/clientInstallation.js';
import { createRuntimeRole, publicRuntimeRolePlan, runtimeRolePlan, RUNTIME_ROLE } from '../scr/config/runtimeRole.js';

const database = new PostgresDatabase();
const credentialFile = fileURLToPath(new URL('../private/render/runtime.env', import.meta.url));
let reserved = false; let credentialWritten = false;
let stage = 'preview';
try {
  const args = process.argv.slice(2); const index = args.indexOf('--expect'); const expected = index >= 0 ? args[index + 1] : undefined;
  const apply = args.includes('--apply'); const resume = args.includes('--reuse-private-credential');
  const allowed = new Set(['--apply', '--expect', expected, '--authorization-confirmed', '--reuse-private-credential']);
  if (args.some(value => !allowed.has(value)) || apply && (!expected || !/^[a-f0-9]{64}$/.test(expected) || !args.includes('--authorization-confirmed'))) {
    throw Object.assign(new Error('Invalid provisioning approval'), { code: 'RUNTIME_ROLE_CONFIRMATION_REQUIRED' });
  }
  const source = await readFile(new URL('../../schema.sql', import.meta.url), 'utf8');
  if (!apply) {
    const plan = await database.transaction(async client => { await client.query('SET TRANSACTION READ ONLY'); return runtimeRolePlan(client, source); });
    console.log(JSON.stringify({ mode: 'read-only', ...publicRuntimeRolePlan(plan) }));
  } else {
    stage = 'private-output';
    const directory = fileURLToPath(new URL('../private/render/', import.meta.url));
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const ignored = execFileSync('git', ['check-ignore', '--no-index', '--', credentialFile], { encoding: 'utf8', windowsHide: true });
    if (!ignored.trim()) throw Object.assign(new Error('Credential path must be ignored'), { code: 'RUNTIME_ROLE_PRIVATE_PATH_REQUIRED' });
    if (resume) {
      const info = await lstat(credentialFile);
      if (!info.isFile() || info.isSymbolicLink() || info.size > 16384 || (await realpath(credentialFile)).toLowerCase() !== credentialFile.toLowerCase()) {
        throw Object.assign(new Error('Unsafe private credential path'), { code: 'RUNTIME_ROLE_PRIVATE_CREDENTIAL_INVALID' });
      }
    } else { const reservation = await open(credentialFile, 'wx', 0o600); await reservation.close(); reserved = true; }
    if (process.platform === 'win32') execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File',
      fileURLToPath(new URL('./protect-runtime-credential.ps1', import.meta.url)), '-Path', credentialFile, ...(resume ? ['-VerifyOnly'] : [])], { stdio: 'pipe', windowsHide: true });
    let runtimeConnection = ''; let existingPassword: string | undefined; let originalPrivateContents: string | undefined;
    if (resume) {
      const contents = await readFile(credentialFile, 'utf8');
      originalPrivateContents = contents;
      runtimeConnection = contents.split(/\r?\n/).find(line => line.startsWith('DATABASE_URL='))?.slice('DATABASE_URL='.length) || '';
      const connection = new URL(runtimeConnection); const original = new URL(process.env.DATABASE_URL!);
      if (connection.username !== RUNTIME_ROLE || connection.host !== original.host || connection.pathname !== original.pathname) {
        throw Object.assign(new Error('Private credential belongs to another target'), { code: 'RUNTIME_ROLE_PRIVATE_CREDENTIAL_INVALID' });
      }
      existingPassword = decodeURIComponent(connection.password);
    }
    stage = 'create-and-commit';
    const result = await createRuntimeRole(database, source, expected!, async password => {
      if (resume) {
        if (password !== existingPassword || await readFile(credentialFile, 'utf8') !== originalPrivateContents) {
          throw Object.assign(new Error('Private credential changed'), { code: 'RUNTIME_ROLE_PRIVATE_CREDENTIAL_INVALID' });
        }
        credentialWritten = true; return;
      }
      const connection = new URL(process.env.DATABASE_URL!); connection.username = RUNTIME_ROLE; connection.password = password;
      connection.searchParams.delete('user'); connection.searchParams.delete('password');
      if (connection.hostname.endsWith('.neon.tech')) connection.searchParams.set('sslmode', 'verify-full');
      runtimeConnection = connection.toString();
      const file = await open(credentialFile, 'r+');
      try { await file.writeFile('DATABASE_URL=' + runtimeConnection + '\nDOCUMENT_STORAGE_MODE=emit-only\nSMTP_PORT=2525\nSMTP_SECURE=false\n', 'utf8'); await file.sync(); credentialWritten = true; }
      finally { await file.close(); }
    }, existingPassword);
    stage = 'verify-readiness';
    const readiness = await checkClientDatabase(new PostgresDatabase(runtimeConnection));
    stage = 'verify-identity';
    const verified = new PostgresDatabase(runtimeConnection);
    try {
      const [identity] = await verified.query('SELECT current_user AS current_role,session_user AS login_role');
      if (identity.current_role !== RUNTIME_ROLE || identity.login_role !== RUNTIME_ROLE) throw Object.assign(new Error('Unexpected runtime identity'), { code: 'RUNTIME_ROLE_IDENTITY_REQUIRED' });
    } finally { await verified.close(); }
    console.log(JSON.stringify({ mode: 'applied', ...result, readiness, credentialFile, credentialReused: resume, secretsPrinted: false }));
  }
} catch (error: any) {
  console.error('Runtime SQL account operation blocked; no credential values are logged.', { code: error.code || error.name, stage,
    privateCredentialWritten: credentialWritten, provisioningMayHaveCommitted: credentialWritten });
  process.exitCode = 1;
} finally {
  await database.close();
  if (reserved && !credentialWritten && (await stat(credentialFile)).size === 0) await unlink(credentialFile);
}
