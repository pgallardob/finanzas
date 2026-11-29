import { PGlite } from '@electric-sql/pglite';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { createApp } from '../scr/app.js';
import { withDatabase, type Database, type Queryable, type Row } from '../scr/config/database.js';
import { bootstrapAdmin } from '../scr/services/usersService.js';
import { createSmtpMailer, type AuthMailer } from '../scr/auth/mailer.js';

export const TEST_ADMIN = { email: 'fixture-admin@example.invalid', full_name: 'Test administrator', password: 'Test-only-admin-password-2026' };

export const schema = () => readFile(new URL('../../schema.sql', import.meta.url), 'utf8');
export const schema8 = async () => (await schema()).replace(/-- BEGIN USERNAME ACCESS UPGRADE[\s\S]+?-- END USERNAME ACCESS UPGRADE/, '');
// Keep the already-reviewed v5 compatibility contract explicit; v6 isolation has
// its own adversarial suite using the canonical TestDatabase below.
export const legacySchema = async () => (await schema8()).replace(/-- BEGIN CERTIFICATE ISSUANCE UPGRADE[\s\S]+?-- END CERTIFICATE ISSUANCE UPGRADE/, '').replace(/-- BEGIN EMPLOYEE LABOR UPGRADE[\s\S]+?-- END EMPLOYEE LABOR UPGRADE/, '')
  .replace(/-- BEGIN COMMUNITY ISOLATION UPGRADE[\s\S]+?-- END COMMUNITY ISOLATION UPGRADE/, '');

export class TestDatabase implements Database {
  readonly engine = new PGlite({ parsers: { 1082: value => value } });
  async query<T extends Row = Row>(text: string, values: unknown[] = []): Promise<T[]> {
    return (await this.engine.query<T>(text, values)).rows;
  }
  transaction<T>(work: (client: Queryable) => Promise<T>) {
    return this.engine.transaction(tx => work({ query: async (text, values = []) => (await tx.query<any>(text, values)).rows }));
  }
  close() { return this.engine.close(); }
  async setup() { await this.engine.exec(await schema()); }
  async reset() {
    // This engine is a new, in-memory test database. Never use a configured URL.
    const [migration] = await this.query('SELECT max(version) AS version FROM schema_migrations');
    await this.engine.exec(`TRUNCATE ${migration.version >= 5 ? 'person_archives, communities,' : ''} owners, properties, tenants, tenant_history, charges, payments, payment_details,
      providers, expenses, employees, employee_contracts, employee_licenses, payslips, files, audit_logs CASCADE`);
  }
}

export class LegacyTestDatabase extends TestDatabase {
  async setup() { await this.engine.exec(await legacySchema()); }
}

export async function startTestApp(database: Database, options: { admin?: boolean; mailer?: AuthMailer } = {}) {
  const application = createApp(database, { mailer: options.mailer ?? createSmtpMailer({}) });
  const server = application.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let cookie = '';
  let csrfToken = '';
  let adminId = '';
  try {
    if (options.admin) {
      const admin = await withDatabase(database, () => bootstrapAdmin(TEST_ADMIN));
      adminId = admin.id;
      const response = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(TEST_ADMIN) });
      const result = await response.json();
      if (!response.ok) throw new Error(`Test administrator login failed: ${JSON.stringify(result)}`);
      cookie = response.headers.get('set-cookie')!.split(';')[0];
      csrfToken = result.data.csrfToken;
    }
  } catch (error) {
    await new Promise<void>(resolve => server.close(() => resolve()));
    throw error;
  }
  const authenticatedFetch = (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if ((init.method || 'GET').toUpperCase() === 'POST' && /\/api\/(?:(?:portal\/)?payments|expenses|payslips(?:\/generate)?|employees\/[^/]+\/(?:licenses|contract-drafts|vacations|payrolls))\/?$/.test(url) && !headers.has('Idempotency-Key')) headers.set('Idempotency-Key', randomUUID());
    if (cookie) headers.set('Cookie', cookie);
    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes((init.method ?? 'GET').toUpperCase())) headers.set('X-CSRF-Token', csrfToken);
    return fetch(url.startsWith('http') ? url : base + url, { ...init, headers });
  };
  return {
    base, cookie, csrfToken, adminId, fetch: authenticatedFetch,
    drainMail: () => application.locals.authMailQueue.drain() as Promise<void>,
    close: async () => {
      await application.locals.authMailQueue.drain();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
    request: async (url: string, method = 'GET', body?: unknown) => {
      const response = await authenticatedFetch(base + url, { method, headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    },
  };
}
