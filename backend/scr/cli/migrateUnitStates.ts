import { readFile } from 'node:fs/promises';
import { PostgresDatabase } from '../config/database.js';
import { upgradeUnitStateCatalog } from '../config/unitStateSchema.js';

export async function runUnitStateMigration(args = process.argv.slice(2)) {
  const database = new PostgresDatabase(process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL);
  try {
    const apply = args.includes('--apply');
    const index = args.indexOf('--confirm');
    const confirmation = index >= 0 ? args[index + 1] : undefined;
    const allowed = new Set(['--apply', '--confirm', '--backup-confirmed', '--maintenance-confirmed', confirmation]);
    if (args.some(value => !allowed.has(value)) || apply && (!/^[a-f0-9]{64}$/.test(confirmation || '')
      || !args.includes('--backup-confirmed') || !args.includes('--maintenance-confirmed'))) throw new Error('MIGRATION_CONFIRMATIONS_REQUIRED');
    const source = await readFile(new URL('../../../schema.sql', import.meta.url), 'utf8');
    const result = await upgradeUnitStateCatalog(database, source, apply ? confirmation : undefined);
    const { protectedDigest: _privateDigest, ...publicPlan } = result;
    console.log(JSON.stringify({ mode: apply ? 'reviewed-apply' : 'read-only', ...publicPlan }));
  } catch (error: any) {
    console.error('Unit-state catalog migration blocked. No credentials or records are logged.', { code: error.code || error.name });
    process.exitCode = 1;
  } finally { await database.close(); }
}
