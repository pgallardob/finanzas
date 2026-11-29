import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { mkdir, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { TestDatabase } from '../helpers.js';

const directory = process.argv[2]; const marker = process.argv[3]; const compiled = process.argv[4];
process.env.UPLOAD_DIR = directory;
const moduleUrl = (name: string) => compiled ? pathToFileURL(path.join(compiled, 'backend/dist', name + '.js')).href : new URL('../../scr/' + name + '.js', import.meta.url).href;
const { createApp } = await import(moduleUrl('app'));
const { withDatabase } = await import(moduleUrl('config/database'));
const { bootstrapAdmin } = await import(moduleUrl('services/usersService'));
const { createSmtpMailer } = await import(moduleUrl('auth/mailer'));
const database = new TestDatabase();
let server: any;
try {
  await database.setup();
  await withDatabase(database, () => bootstrapAdmin({ username: 'client.owner', full_name: 'Owner fixture',
    email: 'same-owner@example.invalid', password: 'Independent-fixture-password-2026' }));
  const application = createApp(database, { mailer: createSmtpMailer({}) });
  server = application.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'client.owner', password: 'Independent-fixture-password-2026' }) });
  const session = await login.json(); if (!login.ok) throw new Error('Fixture login failed');
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const configured = await fetch(base + '/api/community', { method: 'PUT', headers: { Cookie: cookie,
    'X-CSRF-Token': session.data.csrfToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Independent ' + marker, type: 'houses', unit_count: 1 }) });
  const configuration = await configured.json(); if (!configured.ok) throw new Error('Fixture configuration failed');
  const community = configuration.data.community.id;
  const created = await fetch(base + '/api/owners', { method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': session.data.csrfToken,
    'X-Community-ID': community, 'Content-Type': 'application/json' }, body: JSON.stringify({ rut: 'same-fixture-rut', full_name: 'Private owner ' + marker }) });
  if (!created.ok) throw new Error('Fixture owner failed');
  const form = new FormData(); form.set('folder', 'receipts'); form.set('file', new Blob(['%PDF-1.7\nPrivate document ' + marker + '\n%%EOF'], { type: 'application/pdf' }), 'fixture.pdf');
  const uploaded = await fetch(base + '/api/upload', { method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': session.data.csrfToken,
    'X-Community-ID': community, 'Idempotency-Key': randomUUID() }, body: form });
  const file = await uploaded.json(); if (!uploaded.ok) throw new Error('Fixture upload failed');
  const [record] = await database.query('SELECT id,path FROM files ORDER BY created_at DESC LIMIT 1');
  const fixedPath = 'receipts/11111111-1111-4111-8111-111111111111.pdf';
  await mkdir(path.join(directory, 'receipts'), { recursive: true });
  await rename(path.join(directory, record.path), path.join(directory, fixedPath));
  await database.query('UPDATE files SET path=$1 WHERE id=$2', [fixedPath, record.id]);
  process.send?.({ base, cookie, community, profile: session.data.user.id, file: '/uploads/' + fixedPath });
  process.on('message', async message => {
    if (message === 'close') {
      await application.locals.authMailQueue.drain();
      await new Promise<void>(resolve => server.close(() => resolve())); await database.close(); process.disconnect?.();
    }
  });
} catch (error: any) {
  process.send?.({ error: error.code || error.message || error.name });
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await database.close(); process.exitCode = 1; process.disconnect?.();
}
