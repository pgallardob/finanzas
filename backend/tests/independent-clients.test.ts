import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

interface Client { base: string; cookie: string; community: string; profile: string; file: string; process: ChildProcess }
async function launch(directory: string, marker: string): Promise<Client> {
  const args = [directory, marker, ...(process.env.CLIENT_PACKAGE_TEST_ROOT ? [process.env.CLIENT_PACKAGE_TEST_ROOT] : [])];
  const child = fork(fileURLToPath(new URL('./fixtures/independent-client.ts', import.meta.url)), args, {
    execArgv: ['--import', 'tsx'], stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env,
      DATABASE_URL: '', DIRECT_DATABASE_URL: '', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', MAIL_FROM: '',
      CERTIFICATE_SIGNING_MASTER_KEY: '', CERTIFICATE_SIGNING_DIRECTORY: directory + '-signatures', APP_BASE_URL: 'http://127.0.0.1:3001' }
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => { if (code) reject(new Error('Isolated client worker exited')); });
    child.once('message', (message: any) => {
      if (message.error) reject(new Error('Isolated worker preparation failed: ' + message.error));
      else resolve({ ...message, process: child });
    });
  });
}
async function stop(client: Client | undefined) {
  if (!client || client.process.exitCode !== null || !client.process.connected) return;
  const closed = once(client.process, 'exit'); client.process.send('close'); await closed;
}

test('independent client processes separate databases sessions owners and private files even with identical usernames and document paths', { timeout: 120000 }, async () => {
  const directory = await mkdtemp(path.join(process.platform === 'win32' ? path.join(os.tmpdir(), 'opencode') : os.tmpdir(), 'independent-clients-'));
  let a: Client | undefined; let b: Client | undefined;
  try {
    a = await launch(path.join(directory, 'a'), 'A'); b = await launch(path.join(directory, 'b'), 'B');
    assert.notEqual(a.profile, b.profile); assert.notEqual(a.community, b.community); assert.equal(a.file, b.file);
    for (const [client, marker] of [[a, 'A'], [b, 'B']] as const) {
      const owners = await fetch(client.base + '/api/owners', { headers: { Cookie: client.cookie, 'X-Community-ID': client.community } });
      assert.equal(owners.status, 200); const body = await owners.json();
      assert.equal(body.data[0].full_name, 'Private owner ' + marker);
      const document = await fetch(client.base + client.file, { headers: { Cookie: client.cookie, 'X-Community-ID': client.community } });
      assert.equal(document.status, 200); assert.match(await document.text(), new RegExp('Private document ' + marker));
    }
    assert.equal((await fetch(b.base + '/api/auth/me', { headers: { Cookie: a.cookie } })).status, 401);
    assert.equal((await fetch(a.base + '/api/auth/me', { headers: { Cookie: b.cookie } })).status, 401);
    assert.equal((await fetch(a.base + '/api/owners', { headers: { Cookie: a.cookie, 'X-Community-ID': b.community } })).status, 403);
    assert.equal((await fetch(b.base + b.file, { headers: { Cookie: a.cookie, 'X-Community-ID': b.community } })).status, 401);
  } finally { await stop(a); await stop(b); await rm(directory, { recursive: true, force: true }); }
});
