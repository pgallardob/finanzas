import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { HttpError } from '../http/errors.js';
import { can, currentUser, getIdentity, withIdentity } from './context.js';
import { identityForToken, SESSION_COOKIE } from './sessions.js';

export const attachIdentity: RequestHandler = async (req, _res, next) => {
  const value = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(SESSION_COOKIE + '='))?.slice(SESSION_COOKIE.length + 1);
  if (!value) { next(); return; }
  const identity = await identityForToken(value);
  if (identity) withIdentity(identity, next); else next();
};
export const requireLogin: RequestHandler = (_req, _res, next) => { currentUser(); next(); };
export const requireCurrentPassword: RequestHandler = (_req, _res, next) => {
  if (currentUser().must_change_password) throw new HttpError(403, 'Debe cambiar su contraseña inicial para continuar', 'PASSWORD_CHANGE_REQUIRED');
  next();
};
export const requirePermission = (read: string, write = read): RequestHandler => (req, _res, next) => {
  if (!can(currentUser(), req.method === 'GET' || req.method === 'HEAD' ? read : write)) {
    throw new HttpError(403, 'No tiene permiso para realizar esta operación');
  }
  next();
};
export const requireAnyPermission = (...permissions: string[]): RequestHandler => (_req, _res, next) => {
  const user = currentUser();
  if (!permissions.some(permission => can(user, permission))) throw new HttpError(403, 'No tiene permiso para realizar esta operación');
  next();
};
export const requireCsrf: RequestHandler = (req, _res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const expected = getIdentity()?.csrfToken;
    const actual = req.get('X-CSRF-Token');
    if (!expected || !actual || !/^[\w-]{43}$/.test(actual) || actual.length !== expected.length
      || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) throw new HttpError(403, 'La verificación de seguridad de la sesión falló');
  }
  next();
};
// Bounded, per-process throttling. Distributed limits belong to deployment setup.
export function authenticationLimiter(limit = 15, windowMs = 15 * 60 * 1000): RequestHandler {
  const buckets = new Map<string, { count: number; expires: number }>();
  return (req, res, next) => {
    const now = Date.now();
    for (const [key, value] of buckets) if (value.expires <= now) buckets.delete(key);
    const key = req.ip || 'unknown';
    let bucket = buckets.get(key);
    if (!bucket) {
      if (buckets.size >= 10000) throw new HttpError(429, 'Demasiados intentos; vuelva a intentar más tarde');
      bucket = { count: 0, expires: now + windowMs }; buckets.set(key, bucket);
    }
    if (++bucket.count > limit) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.expires - now) / 1000)));
      throw new HttpError(429, 'Demasiados intentos; vuelva a intentar más tarde');
    }
    next();
  };
}
