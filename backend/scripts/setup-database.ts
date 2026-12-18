import { readFile } from 'node:fs/promises';
import { PostgresDatabase } from '../scr/config/database.js';

const database = new PostgresDatabase(process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL);
try {
  const sql = await readFile(new URL('../../schema.sql', import.meta.url), 'utf8');
  await database.query(sql);
  console.log('Schema version 5 installed. Community type and quantities must be entered manually by the superadmin. No accounts, inventory or financial records were seeded.');
} catch (error: any) {
  console.error('Database setup failed. Check the connection and use a new empty database.', { code: error.code ?? error.name });
  process.exitCode = 1;
} finally {
  await database.close();
}
