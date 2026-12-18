import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgresDatabase, type Database } from './database.js';
import { usernameAccessReady } from '../auth/usernames.js';
import { HttpError } from '../http/errors.js';
import { documentStorageMode } from './documentStorage.js';

const fail = (code: string) => new HttpError(503, 'La configuración privada de esta instalación requiere revisión.', code);
const inside = (parent: string, child: string) => {
  const relative = path.relative(parent, child);
  return relative === '' || !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
};

function validateProductionConfiguration(env: NodeJS.ProcessEnv, codeRoot: string, profile: 'private' | 'render', requireStorage = true) {
  if (env.NODE_ENV !== 'production') throw fail('CLIENT_PRODUCTION_REQUIRED');
  let origin: URL; let connection: URL;
  try { origin = new URL(env.APP_BASE_URL || ''); } catch { throw fail('CLIENT_HTTPS_ORIGIN_REQUIRED'); }
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash
    || origin.hostname.endsWith('.invalid')) throw fail('CLIENT_HTTPS_ORIGIN_REQUIRED');
  if (profile === 'private' && !['127.0.0.1', 'localhost', '::1'].includes(env.HOST || '127.0.0.1')) throw fail('CLIENT_LOCAL_PROXY_REQUIRED');
  if (profile === 'render' && env.HOST !== '0.0.0.0') throw fail('RENDER_PUBLIC_BIND_REQUIRED');
  try { connection = new URL(env.DATABASE_URL || ''); } catch { throw fail('CLIENT_DATABASE_REQUIRED'); }
  if (!['postgres:', 'postgresql:'].includes(connection.protocol) || !connection.username || !connection.password
    || connection.hostname.includes('client_db_host') || connection.username === 'CLIENT_DB_USER'
    || connection.pathname.includes('CLIENT_DB_NAME') || connection.password.includes('CHANGE_PRIVATELY')) throw fail('CLIENT_DATABASE_REQUIRED');
  const localDatabase = ['127.0.0.1', 'localhost', '[::1]'].includes(connection.hostname);
  if (!localDatabase && !connection.hostname.endsWith('.neon.tech') && connection.searchParams.get('sslmode') !== 'verify-full') {
    throw fail('CLIENT_VERIFIED_DATABASE_TLS_REQUIRED');
  }
  const uploads = env.UPLOAD_DIR || ''; const signatures = env.CERTIFICATE_SIGNING_DIRECTORY || '';
  if (requireStorage && (!path.isAbsolute(uploads) || !path.isAbsolute(signatures) || inside(uploads, signatures) || inside(signatures, uploads)
    || inside(codeRoot, uploads) || inside(codeRoot, signatures))) throw fail('CLIENT_PRIVATE_STORAGE_REQUIRED');
  return { origin: origin.origin, uploads, signatures };
}

export function validateClientConfiguration(env: NodeJS.ProcessEnv, codeRoot = fileURLToPath(new URL('../../../', import.meta.url))) {
  return validateProductionConfiguration(env, codeRoot, 'private');
}

export function validateRenderConfiguration(env: NodeJS.ProcessEnv, codeRoot = fileURLToPath(new URL('../../../', import.meta.url))) {
  if (env.RENDER !== 'true') throw fail('RENDER_ENVIRONMENT_REQUIRED');
  const storageMode = documentStorageMode(env);
  if (storageMode === 'full' && env.PRIVATE_STORAGE_CONFIRMED !== 'true') throw fail('RENDER_PERSISTENT_STORAGE_REQUIRED');
  if (storageMode === 'emit-only' && env.SMTP_HOST && [25, 465, 587].includes(Number(env.SMTP_PORT || 587))) throw fail('RENDER_SMTP_PORT_BLOCKED');
  const port = Number(env.PORT || 10000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw fail('RENDER_PORT_REQUIRED');
  const configured = { ...env, HOST: env.HOST || '0.0.0.0', APP_BASE_URL: env.APP_BASE_URL || env.RENDER_EXTERNAL_URL };
  return { ...validateProductionConfiguration(configured, codeRoot, 'render', storageMode === 'full'), host: configured.HOST, port, storageMode };
}

export async function checkClientDatabase(database: Database = new PostgresDatabase()) {
  try {
    return await database.transaction(async client => {
      await client.query('SET TRANSACTION READ ONLY');
      const [role] = await client.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user');
      if (!role || role.rolsuper || role.rolcreatedb || role.rolcreaterole || role.rolbypassrls) throw fail('CLIENT_RESTRICTED_DATABASE_ROLE_REQUIRED');
      const [version] = await client.query('SELECT max(version) AS version FROM public.schema_migrations');
      if (![9,10].includes(Number(version.version)) || !await usernameAccessReady(client)) throw fail('CLIENT_USERNAME_SCHEMA_REQUIRED');
      return { schemaVersion: Number(version.version), restrictedDatabaseRole: true };
    });
  } finally { await database.close(); }
}
