import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { getIdentity } from '../auth/context.js';
import { communityScope } from '../config/communityScope.js';
import { HttpError } from './errors.js';

interface RequestOperation { key?: string; replayed: boolean }
const storage = new AsyncLocalStorage<RequestOperation>();
export const requestOperation = () => storage.getStore();
export const captureRequestOperation: RequestHandler = (req, _res, next) => {
  const key = req.get('Idempotency-Key');
  if (key !== undefined && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key)) throw new HttpError(400, 'Clave de operación no válida', 'INVALID_IDEMPOTENCY_KEY');
  storage.run({ key: key?.toLowerCase(), replayed: false }, next);
};

// A creation operation has one stable, opaque UUID in its actor/community scope.
// The existing primary key enforces uniqueness across connections and restarts.
export function creationOperationId(resource: 'payments' | 'payment-receipts' | 'expenses' | 'expense-receipts' | 'license-files' | 'employee-licenses' | 'employee-contract-drafts' | 'employee-vacations' | 'payslips' | 'payslip-generations' | 'payslip-files' | 'users' | 'user-password-resets' | 'certificates' | 'certificate-files' | 'community-logo-files' | 'arrears-notifications'): string | undefined {
  const key = requestOperation()?.key; if (!key) return undefined;
  const actor = getIdentity()?.user;
  if (!actor) throw new HttpError(401, 'Debe iniciar sesión');
  const bytes = createHash('sha256').update(JSON.stringify([`${resource}.create.v1`, actor.id, communityScope()?.id || 'legacy-public', key])).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 128; bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
// Keep the existing payment namespace and UUID derivation unchanged.
export const paymentOperationId = () => creationOperationId('payments');
