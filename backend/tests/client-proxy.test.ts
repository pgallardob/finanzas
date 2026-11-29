import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createApp } from '../scr/app.js';
import { createSmtpMailer } from '../scr/auth/mailer.js';
import type { Database } from '../scr/config/database.js';

test('only the explicit loopback proxy mode separates real client rate limits and ignores forged farther hops', async () => {
  let queries = 0;
  const database: Database = {
    query: async () => { queries++; return []; },
    transaction: async () => { throw new Error('Unexpected fixture SQL'); }, close: async () => {}
  };
  for (const trusted of [false, true]) {
    const app = createApp(database, { mailer: createSmtpMailer({}), trustLoopbackProxy: trusted });
    const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    const request = (forwarded: string) => fetch(base + '/api/auth/login', { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-Forwarded-For': forwarded }, body: JSON.stringify({ email: 'invalid-email', password: 'Invalid-fixture-password-2026' }) });
    try {
      for (let number = 1; number <= 15; number++) {
        assert.equal((await request(trusted ? '192.0.2.1' : `192.0.2.${number}`)).status, 401);
      }
      assert.equal((await request(trusted ? '198.51.100.90, 192.0.2.1' : '198.51.100.90')).status, 429);
      assert.equal((await request('192.0.2.2')).status, trusted ? 401 : 429);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
  }
  assert.equal(queries, 0, 'The fixture must not connect to a configured real database');
});
