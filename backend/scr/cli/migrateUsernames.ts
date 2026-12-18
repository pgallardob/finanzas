import { readFile } from 'node:fs/promises';
import { PostgresDatabase } from '../config/database.js';
import { applyUsernameMigration, usernameMigrationPlan } from '../config/usernameSchema.js';

export async function runUsernameMigration(args = process.argv.slice(2)) {
  const apply = args.includes('--apply');
  const expected = args.includes('--expect') ? args[args.indexOf('--expect') + 1] : '';
  const allowed = new Set(['--apply', '--expect', '--backup-confirmed', '--maintenance-confirmed', expected]);
  const database = new PostgresDatabase(process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL);
  try {
    if (args.some(value => !allowed.has(value)) || apply && (!/^[a-f0-9]{64}$/.test(expected)
      || !args.includes('--backup-confirmed') || !args.includes('--maintenance-confirmed'))) throw new Error('MIGRATION_CONFIRMATIONS_REQUIRED');
    const source = await readFile(new URL('../../../schema.sql', import.meta.url), 'utf8');
    const result = await database.transaction(async client => {
      if (!apply) {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        return { ...await usernameMigrationPlan(client), changed: false };
      }
      return applyUsernameMigration(client, source, expected);
    });
    const { protectedDigest: _privateDigest, ...publicPlan } = result;
    console.log(JSON.stringify({ mode: apply ? 'reviewed-apply' : 'read-only', ...publicPlan }));
  } catch (error: any) {
    console.error('Username migration blocked. Preview first; no credentials or personal records are logged.', { code: error.code || error.name });
    process.exitCode = 1;
  } finally { await database.close(); }
}
