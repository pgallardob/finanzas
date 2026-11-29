import { PostgresDatabase } from './config/database.js';
import { usernameAccessReady, usernameSelection } from './auth/usernames.js';

// Trusted local operator command. No public endpoint, email addresses, hashes,
// tokens or passwords are printed. Useful before migrating legacy logins.
const database = new PostgresDatabase();
try {
  const result = await database.transaction(async client => {
    await client.query('SET TRANSACTION READ ONLY');
    const ready = await usernameAccessReady(client);
    const accounts = await client.query(`SELECT ${ready ? usernameSelection() : "'u_' || replace(p.id::text, '-', '')"} AS username,
      p.role,p.active,(p.disabled_at IS NOT NULL) AS suspended FROM public.profiles p ORDER BY p.role,p.id`);
    return { mode: 'read-only', usernameLoginReady: ready, usernamesArePreview: !ready, accounts };
  });
  console.log(JSON.stringify(result));
} catch (error: any) {
  console.error('Account login listing blocked; no private configuration is logged.', { code: error.code || error.name });
  process.exitCode = 1;
} finally { await database.close(); }
