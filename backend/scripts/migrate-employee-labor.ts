import { readFile } from 'node:fs/promises';
import { PostgresDatabase } from '../scr/config/database.js';
import { applyLaborSchema, laborMigrationPlan } from '../scr/config/laborSchema.js';

const database = new PostgresDatabase(process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL);
try {
  const source = await readFile(new URL('../../schema.sql', import.meta.url), 'utf8');
  if (!process.argv.includes('--apply')) {
    const plan = await laborMigrationPlan(database);
    console.log(JSON.stringify({ schemaVersion: plan.version, preparedNamespaces: plan.namespaces.length, alreadyApplied: plan.alreadyApplied, mode: 'read-only', changesApplied: false }));
  } else {
    await database.transaction(async client => {
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query('LOCK TABLE public.communities IN SHARE ROW EXCLUSIVE MODE');
      const plan = await laborMigrationPlan(client);
      if (plan.alreadyApplied) return;
      for (const schema of plan.namespaces) await applyLaborSchema(client, source, schema);
      await client.query('INSERT INTO public.schema_migrations(version) VALUES (7) ON CONFLICT DO NOTHING');
    });
    console.log('Schema 7 labor structure installed. Existing identities, salaries, financial rows and documents were not changed.');
  }
} catch (error: any) { console.error('Employee labor upgrade failed; no credentials or personal data logged.', { code: error.code || error.name }); process.exitCode = 1; }
finally { await database.close(); }
