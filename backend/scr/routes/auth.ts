import { Router, type Response } from 'express';
import { getIdentity } from '../auth/context.js';
import { authenticationLimiter, requireCsrf, requireLogin } from '../auth/middleware.js';
import * as service from '../auth/sessions.js';
import { handle } from '../http/handlers.js';
import { createEmailActions } from '../auth/emailActions.js';
import type { AuthMailer } from '../auth/mailer.js';
import type { AuthMailQueue } from '../auth/mailQueue.js';
import { usernameAccessReady } from '../auth/usernames.js';
import { documentCapabilities } from '../config/documentStorage.js';

const cookieOptions = () => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/' });
function deliverSession(res: Response, session: Awaited<ReturnType<typeof service.createSession>>) {
  res.cookie(service.SESSION_COOKIE, session.token, { ...cookieOptions(), maxAge: service.SESSION_MILLISECONDS });
  res.json({ success: true, data: { user: session.user, csrfToken: session.csrfToken, capabilities: documentCapabilities() } });
}

export function createAuthRouter(mailer: AuthMailer, queue: AuthMailQueue) {
  const router: ReturnType<typeof Router> = Router();
  const email = createEmailActions(mailer, queue);
  router.get('/status', handle(async () => ({ initialized: await service.isInitialized(), emailConfigured: mailer.configured,
    usernameLoginReady: await usernameAccessReady(), capabilities: documentCapabilities() })));
  router.get('/registration-options', handle(() => email.options()));
  router.post('/register', authenticationLimiter(5), handle(req => email.register(req.body), 202));
  router.post('/resend-verification', authenticationLimiter(5), handle(req => email.resend(req.body)));
  router.post('/verify-email', authenticationLimiter(15), handle(req => email.verify(req.body)));
  router.post('/forgot-password', authenticationLimiter(5), handle(req => email.forgot(req.body)));
  router.post('/reset-password', authenticationLimiter(10), async (req, res) => {
    const result = await email.reset(req.body);
    res.clearCookie(service.SESSION_COOKIE, cookieOptions());
    res.json({ success: true, data: result });
  });
  router.post('/login', authenticationLimiter(), async (req, res) => deliverSession(res, await service.login(req.body)));
  router.get('/me', requireLogin, handle(async () => ({ user: getIdentity()!.user, csrfToken: getIdentity()!.csrfToken, capabilities: documentCapabilities() })));
  router.post('/logout', requireLogin, requireCsrf, async (_req, res) => {
    await service.logout();
    res.clearCookie(service.SESSION_COOKIE, cookieOptions());
    res.json({ success: true, data: true });
  });
  router.post('/change-password', requireLogin, requireCsrf, authenticationLimiter(10), async (req, res) => {
    deliverSession(res, await service.changePassword(req.body));
  });
  return router;
}
