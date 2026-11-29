import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { TestDatabase,schema } from './helpers.js';
import { checkClientDatabase } from '../scr/config/clientInstallation.js';

const run = promisify(execFile);
test('production preflight refuses a privileged SQL role without changing the schema', async () => {
  const database = new TestDatabase(); await database.setup();
  await assert.rejects(checkClientDatabase(database), (error: any) => error.code === 'CLIENT_RESTRICTED_DATABASE_ROLE_REQUIRED');
});

test('production preflight accepts schemas nine and ten under a real restricted SQL role using read-only checks', async () => {
 for(const version of[9,10]){
  const database = new TestDatabase();
  if(version===9)await database.engine.exec((await schema()).replace(/-- BEGIN EXTENDED UNIT STATES UPGRADE[\s\S]+?-- END EXTENDED UNIT STATES UPGRADE/,''));else await database.setup();
  await database.engine.exec(`CREATE ROLE runtime_fixture NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO runtime_fixture;
    GRANT SELECT ON public.schema_migrations TO runtime_fixture;
    SET ROLE runtime_fixture;`);
  const result = await checkClientDatabase(database);
  assert.equal(result.schemaVersion, version); assert.equal(result.restrictedDatabaseRole, true);
 }
});

test('packaged commands reject password arguments incomplete migration approval and unsafe startup without logging input secrets',
  { skip: !process.env.CLIENT_PACKAGE_TEST_ROOT }, async () => {
    const root = process.env.CLIENT_PACKAGE_TEST_ROOT!;
    const sentinel = 'PRIVATE_FIXTURE_MUST_NOT_BE_LOGGED';
    for (const [entry, args] of [
      ['client-admin.js', ['--password', sentinel]],
      ['client-migrate.js', ['--apply', '--expect', '0'.repeat(64)]],
      ['client-unit-states.js', ['--password', sentinel]],
      ['client-unit-states.js', ['--apply', '--confirm', '0'.repeat(64)]],
      ['client-server.js', []]
    ] as Array<[string, string[]]>) {
      let failed = false;
      try {
        await run(process.execPath, [path.join(root, 'backend/dist', entry), ...args], { cwd: path.join(root, 'backend'), timeout: 15000,
          env: { ...process.env, DATABASE_URL: '', DIRECT_DATABASE_URL: '', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '',
            NODE_ENV: 'production', APP_BASE_URL: 'http://unsafe.example.invalid', UPLOAD_DIR: '', CERTIFICATE_SIGNING_DIRECTORY: '' } });
      } catch (error: any) {
        failed = true;
        assert.equal(error.code, 1);
        const output = String(error.stdout) + String(error.stderr);
        assert.ok(!output.includes(sentinel)); assert.ok(!output.includes('running at'));
      }
      assert.equal(failed, true, `${entry}: unsafe execution must be rejected`);
    }
  });
