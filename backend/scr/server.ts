import { createApp } from './app.js';
import { db } from './config/database.js';

const port = Number(process.env.PORT || 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535');
const host = process.env.HOST || '127.0.0.1';
const application = createApp(undefined, { trustLoopbackProxy: process.env.NODE_ENV === 'production' });
const server = application.listen(port, host, () => console.log(`Administrador Condominio running at http://${host}:${port}`));
server.on('error', error => { console.error('Server startup failed', { code: (error as NodeJS.ErrnoException).code }); process.exitCode = 1; });
const shutdown = () => server.close(() => {
  void application.locals.authMailQueue.drain().then(() => db.close()).then(() => process.exit(0));
});
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
