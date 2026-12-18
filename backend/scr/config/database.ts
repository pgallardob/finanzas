import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import dotenv from "dotenv";
import { HttpError } from "../http/errors.js";
import { getIdentity } from '../auth/context.js';
import { dataAccess, trustedSchema } from './communityScope.js';

dotenv.config({ quiet: true });

export type Row = Record<string, any>;
export interface Queryable {
  query<T extends Row = Row>(text: string, values?: unknown[]): Promise<T[]>;
}
export interface Database extends Queryable {
  transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Dates stay YYYY-MM-DD across time zones; reject lossy bigint conversion.
pg.types.setTypeParser(1082, value => value);
pg.types.setTypeParser(20, value => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error("Database integer exceeds the safe range");
  return number;
});

export class PostgresDatabase implements Database {
  private pool?: pg.Pool;
  constructor(private readonly connectionString = process.env.DATABASE_URL) {}

  private getPool() {
    if (!this.connectionString) {
      throw new HttpError(503, "Base de datos no configurada. Configure DATABASE_URL en backend/.env.");
    }
    if (!this.pool) {
      let url: URL;
      try { url = new URL(this.connectionString); }
      catch { throw new HttpError(503, 'DATABASE_URL no tiene un formato válido.'); }
      if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
        throw new HttpError(503, "DATABASE_URL debe ser una conexión PostgreSQL.");
      }
      if (url.hostname.endsWith('.neon.tech')) url.searchParams.set('sslmode', 'verify-full');
      this.pool = new pg.Pool({
        connectionString: url.toString(), max: 5, connectionTimeoutMillis: 10000,
        idleTimeoutMillis: 30000, statement_timeout: 15000,
      });
      this.pool.on('error', () => console.error('Idle database connection failed'));
    }
    return this.pool;
  }

  async query<T extends Row = Row>(text: string, values: unknown[] = []): Promise<T[]> {
    return (await this.getPool().query<T>(text, values)).rows;
  }

  async transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T> {
    const client = await this.getPool().connect();
    try {
      await client.query('BEGIN');
      const result = await work({ query: async (text, values = []) => (await client.query(text, values)).rows });
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async close() { await this.pool?.end(); }
}

const context = new AsyncLocalStorage<Database>();
const defaultDatabase = new PostgresDatabase();
export const withDatabase = <T>(database: Database, work: () => T): T => context.run(database, work);
async function auditedTransaction<T>(work: (client: Queryable) => Promise<T>, control = false): Promise<T> {
  const user = getIdentity()?.user;
  const access = dataAccess();
  if (!control && access?.mode === 'control' && !access.community) throw new HttpError(409, 'Seleccione una comunidad autorizada', 'COMMUNITY_SELECTION_REQUIRED');
  const schema = control ? 'public' : access?.community?.schema || 'public';
  return (context.getStore() ?? defaultDatabase).transaction(async client => {
    if (!control && (access?.mode === 'isolated' || access?.mode === 'legacy')) {
      const identity = getIdentity();
      if (!user || !identity) throw new HttpError(401, 'Debe iniciar sesión');
      const [profile] = await client.query(`SELECT p.role FROM public.profiles p JOIN public.auth_sessions s ON s.profile_id=p.id
        WHERE p.id=$1 AND s.id=$2 AND s.expires_at>now() AND p.active AND p.disabled_at IS NULL FOR SHARE OF p,s`, [user.id, identity.sessionId]);
      if (!profile || profile.role !== user.role) throw new HttpError(401, 'La sesión cambió; vuelva a ingresar');
      if (access.mode === 'isolated' && user.role !== 'super_admin' && !(await client.query(`SELECT community_id FROM public.profile_communities
        WHERE profile_id=$1 AND community_id=$2 AND active FOR SHARE`, [user.id, access.community!.id])).length) {
        throw new HttpError(403, 'No tiene acceso a esta comunidad', 'COMMUNITY_ACCESS_DENIED');
      }
    }
    // SET LOCAL is transaction-bound and cannot leak actors through a pooled connection.
    await client.query("SELECT set_config('search_path', $1, true)", [`pg_catalog, ${trustedSchema(schema)}, pg_temp`]);
    if (user) await client.query("SELECT set_config('app.user_id', $1, true)", [user.id]);
    return work(client);
  });
}
export const db: Database = {
  query: (text, values) => getIdentity() || dataAccess() ? auditedTransaction(client => client.query(text, values))
    : (context.getStore() ?? defaultDatabase).query(text, values),
  transaction: auditedTransaction,
  close: () => (context.getStore() ?? defaultDatabase).close(),
};
// Identity, registry and grants never resolve through a community's data schema.
export const controlDb: Database = {
  query: (text, values) => auditedTransaction(client => client.query(text, values), true),
  transaction: work => auditedTransaction(work, true),
  close: () => (context.getStore() ?? defaultDatabase).close(),
};
