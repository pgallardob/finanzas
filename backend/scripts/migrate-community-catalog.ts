import { readFile } from 'node:fs/promises';
import { PostgresDatabase } from '../scr/config/database.js';
import { communityCatalogUpgradeSql } from './community-catalog-sql.js';
const database = new PostgresDatabase(process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL);
try {
  const [current] = await database.query('SELECT max(version) AS version FROM schema_migrations');
  if (![4, 5].includes(current?.version)) throw new Error('Community catalog upgrade requires schema 4 or 5');
  if (!process.argv.includes('--apply')) console.log(`Schema ${current.version}. Read-only check; no configuration or quantities were assigned.`);
  else {
    const schema = await readFile(new URL('../../schema.sql', import.meta.url), 'utf8');
    await database.query(communityCatalogUpgradeSql(schema));
    console.log('Community catalog schema 5 applied. The superadmin must configure its type and quantities manually.');
  }
} catch (error: any) {
  console.error('Community catalog upgrade failed; no credentials logged.', { code: error.code ?? error.name }); process.exitCode = 1;
} finally { await database.close(); }
