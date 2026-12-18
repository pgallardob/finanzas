import { checkClientDatabase, validateRenderConfiguration } from './config/clientInstallation.js';

try {
  if (process.argv.length > 2) throw new Error('Unexpected startup arguments');
  process.env.NODE_ENV ||= 'production';
  const configuration = validateRenderConfiguration(process.env);
  process.env.HOST = configuration.host;
  process.env.PORT = String(configuration.port);
  process.env.APP_BASE_URL = configuration.origin;
  process.env.DOCUMENT_STORAGE_MODE = configuration.storageMode;
  await checkClientDatabase();
  await import('./server.js');
} catch (error: any) {
  console.error('Render startup refused; review the private deployment configuration.', { code: error.code || error.name });
  process.exitCode = 1;
}
