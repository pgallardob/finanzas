import express from 'express';
import { fileURLToPath } from 'node:url';
import { posix } from 'node:path';
import { db, withDatabase, type Database } from './config/database.js';
import { errorHandler, HttpError } from './http/errors.js';
import { handle } from './http/handlers.js';
import { authorizeFile, sendPrivateFile } from './services/filesService.js';
import { getIdentity, can } from './auth/context.js';
import { requireCommunityScope } from './auth/communityMiddleware.js';
import { availableCommunities } from './services/communityAccessService.js';
import { controlDb } from './config/database.js';
import { auditableTables } from './auth/auditAccess.js';
import { dataAccess } from './config/communityScope.js';
import certificateIssuanceRoutes from './routes/certificateIssuance.js';
import { captureRequestOperation } from './http/operation.js';
import { attachIdentity, requireCsrf, requireLogin, requireCurrentPassword, requirePermission } from './auth/middleware.js';
import { createAuthRouter } from './routes/auth.js';
import { createSmtpMailer, type AuthMailer } from './auth/mailer.js';
import { AuthMailQueue } from './auth/mailQueue.js';
import userRoutes from './routes/users.js';
import portalRoutes from './routes/portal.js';
import certificateRoutes from './routes/certificates.js';
import ownerRoutes from './routes/owners.js';
import communityRoutes from './routes/community.js';
import communityRegistryRoutes from './routes/communityRegistry.js';
import propertyRoutes from './routes/properties.js';
import tenantRoutes from './routes/tenants.js';
import chargeRoutes from './routes/charges.js';
import paymentRoutes from './routes/payments.js';
import expenseRoutes from './routes/expenses.js';
import providerRoutes from './routes/providers.js';
import employeeRoutes from './routes/employees.js';
import payslipRoutes from './routes/payslips.js';
import dashboardRoutes from './routes/dashboard.js';
import arrearsRoutes from './routes/arrears.js';
import expenseCategoryRoutes from './routes/expenseCategories.js';
import employeeDocumentRoutes from './routes/employeeDocuments.js';
import uploadRoutes from './routes/upload.js';
import reportRoutes from './routes/reports.js';
import { getUnitStates } from './services/unitStatesService.js';

export function createApp(database?: Database, options: { mailer?: AuthMailer; trustLoopbackProxy?: boolean } = {}) {
  const app = express();
  if (options.trustLoopbackProxy) app.set('trust proxy', 'loopback');
  const mailQueue = new AuthMailQueue();
  const mailer = options.mailer ?? createSmtpMailer();
  app.locals.authMailQueue = mailQueue;
  app.disable('x-powered-by');
  if (database) app.use((_req, _res, next) => withDatabase(database, next));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    next();
  });
  app.use('/api', (req, _res, next) => {
    const origin = req.get('origin');
    if (origin && origin !== `http://${req.get('host')}` && origin !== `https://${req.get('host')}`) {
      throw new HttpError(403, 'Origen no permitido. Abra la aplicación desde el mismo servidor.');
    }
    next();
  });
  app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.use(express.json({ limit: '1mb' }));
  app.get('/ping', (_req, res) => res.json({ success: true, message: 'pong' }));
  app.get('/api', (_req, res) => res.json({ success: true, message: 'API Finanzas Condominio funcionando' }));
  app.get('/api/health', handle(async () => {
    const rows = await controlDb.query('SELECT version FROM public.schema_migrations ORDER BY version DESC LIMIT 1');
    const version = rows[0]?.version;
    if (![3, 4, 5, 6, 7, 8, 9, 10].includes(version)) throw new HttpError(503, 'Cargue una versión compatible de schema.sql antes de usar la aplicación');
    return { database: 'connected', schemaVersion: version, unitStatesReady: version >= 4, extendedUnitStatesReady: version >= 10, communitySchemaReady: version >= 5, communityIsolationReady: version >= 6, employeeLaborReady: version >= 7, certificateIssuanceReady: version >= 8 };
  }));
  app.use('/api', attachIdentity);
  app.use('/api/auth', createAuthRouter(mailer, mailQueue));
  app.use('/api', requireLogin, requireCsrf, requireCurrentPassword);
  app.get('/api/community-access', handle(() => availableCommunities()));
  app.use('/api', requireCommunityScope);
  app.use('/api', captureRequestOperation);
  app.get('/api/unit-states', handle(req => getUnitStates(req.query)));
  app.use('/api/users', requirePermission('users.manage'), userRoutes);
  app.use('/api/portal', portalRoutes);
  app.use('/api/certificates', certificateRoutes);
  app.use('/api/certificate-issuance', certificateIssuanceRoutes);
  app.use('/api/owners', requirePermission('owners.read', 'owners.write'), ownerRoutes);
  app.use('/api/community', requirePermission('properties.read', 'properties.write'), communityRoutes);
  app.use('/api/communities', requirePermission('users.manage'), communityRegistryRoutes);
  app.use('/api/properties', requirePermission('properties.read', 'properties.write'), propertyRoutes);
  app.use('/api/tenants', requirePermission('tenants.read', 'tenants.write'), tenantRoutes);
  app.use('/api/charges', requirePermission('finance.read', 'finance.write'), chargeRoutes);
  app.use('/api/payments', requirePermission('finance.read', 'finance.write'), paymentRoutes);
  app.use('/api/expenses', requirePermission('finance.read', 'finance.write'), expenseRoutes);
  app.use('/api/providers', requirePermission('finance.read', 'finance.write'), providerRoutes);
  app.use('/api/employees', requirePermission('staff.read', 'staff.write'), employeeRoutes, employeeDocumentRoutes);
  app.use('/api/payslips', requirePermission('staff.read', 'staff.write'), payslipRoutes);
  app.use('/api/dashboard', requirePermission('finance.read'), dashboardRoutes);
  app.use('/api/arrears', requirePermission('finance.read','finance.write'), arrearsRoutes(mailer));
  app.use('/api/expense-categories', requirePermission('finance.read'), expenseCategoryRoutes);
  app.use('/api/reports', requirePermission('finance.read'), reportRoutes);
  app.use('/api/upload', requirePermission('files.upload'), uploadRoutes);
  app.get('/api/audit', requirePermission('audit.read'), handle(() => {
    const user = getIdentity()!.user;
    if (user.role === 'super_admin' && dataAccess()?.mode === 'legacy') return db.query('SELECT * FROM audit_logs ORDER BY created_at DESC,id LIMIT 200');
    return db.query(`SELECT * FROM audit_logs WHERE table_name=ANY($1::text[]) ORDER BY created_at DESC,id LIMIT 200`,
    [auditableTables(user)]);
  }));
  app.use('/api', () => { throw new HttpError(404, 'Ruta API no encontrada'); });
   app.get('/uploads/:folder/:file', attachIdentity, requireLogin, requireCurrentPassword, requireCommunityScope, async (req, res) => {
    await sendPrivateFile(res, await authorizeFile(`${req.params.folder}/${req.params.file}`));
  });
  const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url));
  app.get('/vendor/chart.umd.js', (_req, res) => res.sendFile(fileURLToPath(new URL('../node_modules/chart.js/dist/chart.umd.js', import.meta.url))));
  const pagePermissions: Record<string, string> = {
    '/pages/owners.html': 'owners.read', '/pages/properties.html': 'properties.read',
    '/pages/dashboard.html': 'finance.read', '/pages/charges.html': 'finance.read', '/pages/payments.html': 'finance.read',
    '/pages/expenses.html': 'finance.read', '/pages/egresos.html': 'finance.read', '/pages/morosidad.html': 'finance.read',
    '/pages/history.html': 'finance.read', '/pages/reports.html': 'finance.read',
    '/pages/employees.html': 'staff.read', '/pages/payslips.html': 'staff.read',
    '/pages/users.html': 'users.manage', '/pages/certificates.html': 'certificates.read', '/pages/portal.html': 'portal.read',
    '/pages/community.html': 'users.manage',
    '/pages/certificate-settings.html': 'users.manage', '/pages/certificate-archive.html': 'certificates.read',
  };
  const publicPages = new Set(['/register.html', '/forgot-password.html', '/reset-password.html', '/verify-email.html', '/login.html']);
  const privatePages = new Set(['/', '/index.html', '/change-password.html', ...Object.keys(pagePermissions)]);
  app.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) { next(); return; }
    let pathname: string;
    try { pathname = posix.normalize(decodeURIComponent(req.path).replace(/\\/g, '/')).toLowerCase(); }
    catch { throw new HttpError(400, 'Ruta no válida'); }
    if (pathname.includes('\0')) throw new HttpError(400, 'Ruta no válida');
    if (!publicPages.has(pathname) && !privatePages.has(pathname)) { next(); return; }
    res.setHeader('Cache-Control', 'no-store');
    const servePage = () => {
      if (req.path !== pathname) {
        const queryIndex = req.url.indexOf('?');
        res.redirect(302, pathname + (queryIndex < 0 ? '' : req.url.slice(queryIndex)));
        return;
      }
      if (pathname === '/pages/certificate-settings.html') {
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
        res.setHeader('Referrer-Policy', 'no-referrer');
      }
      if (['/pages/portal.html','/pages/certificates.html'].includes(pathname)) {
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
        res.setHeader('Referrer-Policy','no-referrer');
      }
      res.sendFile(pathname === '/' ? 'index.html' : pathname.slice(1), { root: frontend, dotfiles: 'deny', cacheControl: false }, error => {
        if (error) next(error);
      });
    };
    if (publicPages.has(pathname)) {
      res.setHeader('Referrer-Policy', 'no-referrer');
      servePage();
      return;
    }
    attachIdentity(req, res, error => {
      if (error) { next(error); return; }
      const user = getIdentity()?.user;
      if (!user) { res.redirect('/login.html'); return; }
      if (user.must_change_password && pathname !== '/change-password.html') { res.redirect('/change-password.html'); return; }
      if (user.role === 'user' && ['/', '/index.html'].includes(pathname)) { res.redirect('/pages/portal.html'); return; }
      const permitted = pathname === '/pages/certificates.html' ? can(user, 'certificates.read') || can(user, 'portal.certificates') : !pagePermissions[pathname] || can(user, pagePermissions[pathname]);
      if (!permitted) { res.status(403).type('text').send('Acceso no autorizado'); return; }
      servePage();
    });
  });
  app.use('/css', express.static(fileURLToPath(new URL('../../frontend/css/', import.meta.url)), { dotfiles: 'deny' }));
  app.use('/js', express.static(fileURLToPath(new URL('../../frontend/js/', import.meta.url)), { dotfiles: 'deny' }));
  app.get('/manual/condominio-manual-de-uso.pdf', (_req, res, next) => {
    res.setHeader('Content-Disposition', 'attachment; filename="condominio-manual-de-uso.pdf"');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.sendFile(fileURLToPath(new URL('../../frontend/manual/condominio-manual-de-uso.pdf', import.meta.url)), error => {
      if (error) next(error);
    });
  });
  app.get(['/img/community-logo-default.svg', '/assets/community-logo-default.svg'], (_req, res) => res.sendFile(fileURLToPath(new URL('../../frontend/img/community-logo-default.svg', import.meta.url))));
  app.use((_req, res) => res.status(404).type('text').send('Página no encontrada'));
  app.use(errorHandler);
  return app;
}
