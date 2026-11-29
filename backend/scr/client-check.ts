import { validateClientConfiguration, checkClientDatabase } from './config/clientInstallation.js';

try {
  validateClientConfiguration(process.env);
  const database = await checkClientDatabase();
  console.log(JSON.stringify({ configurationAccepted: true, ...database, changesApplied: false,
    notice: 'Read-only configuration check only; verify proxy TLS, storage permissions, backups and restoration separately.' }));
} catch (error: any) {
  console.error('Client installation check failed; no private configuration is logged.', { code: error.code || error.name });
  process.exitCode = 1;
}
