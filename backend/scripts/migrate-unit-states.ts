import { readFile } from 'node:fs/promises';
import { PostgresDatabase } from '../scr/config/database.js';
import { unitStateUpgradeSql } from './unit-state-sql.js';

const database = new PostgresDatabase(process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL);
try {
  const [current] = await database.query('SELECT max(version) AS version FROM schema_migrations');
  if (![3, 4].includes(current?.version)) throw new Error('Upgrade requires schema version 3 or 4');
  if (!process.argv.includes('--apply')) {
    console.log(`Schema ${current.version}. Read-only check; no changes applied. Use --apply only after authorization.`);
  } else {
    const schema = await readFile(new URL('../../schema.sql', import.meta.url), 'utf8');
    await database.query(unitStateUpgradeSql(schema));
    console.log('Unit state schema version 4 applied. Existing values, accounts and financial records were preserved.');
  }
} catch (error: any) {
  console.error('Unit state upgrade failed. No credentials are logged.', { code: error.code ?? error.name });
  process.exitCode = 1;
} finally { await database.close(); }
