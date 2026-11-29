import { readFile } from 'node:fs/promises';
import { PostgresDatabase } from '../scr/config/database.js';
import { communityIsolationUpgradeSql } from './community-isolation-sql.js';

const database = new PostgresDatabase(process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL);
try {
  const [current] = await database.query('SELECT max(version) AS version FROM public.schema_migrations');
  if (![5, 6].includes(current?.version)) throw new Error('Community isolation requires schema 5 or 6');
  if (!process.argv.includes('--apply')) console.log(`Schema ${current.version}. Read-only check; no communities, grants or business data were changed.`);
  else {
    const schema = await readFile(new URL('../../schema.sql', import.meta.url), 'utf8');
    await database.query(communityIsolationUpgradeSql(schema));
    console.log('Schema 6 isolation metadata installed. Existing business rows and identifiers stayed in place; no other community was prepared or granted automatically.');
  }
} catch (error: any) {
  console.error('Community isolation upgrade failed; no credentials logged.', { code: error.code ?? error.name }); process.exitCode = 1;
} finally { await database.close(); }
