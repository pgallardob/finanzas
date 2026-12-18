import { validateClientConfiguration, checkClientDatabase } from './config/clientInstallation.js';

try {
  process.env.NODE_ENV ||= 'production';
  validateClientConfiguration(process.env);
  await checkClientDatabase();
  await import('./server.js');
} catch (error: any) {
  console.error('Client server startup refused; review the private installation configuration.', { code: error.code || error.name });
  process.exitCode = 1;
}
