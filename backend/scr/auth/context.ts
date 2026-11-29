import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpError } from '../http/errors.js';

export type Role = 'super_admin' | 'community_admin' | 'treasurer' | 'secretary' | 'user';
export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  username: string | null;
  role: Role;
  role_name: string;
  permissions: string[];
  must_change_password: boolean;
  registration_source: 'admin' | 'self';
  requested_role: 'treasurer' | 'secretary' | 'user' | null;
  role_request_status: 'none' | 'pending' | 'approved' | 'rejected';
  email_verified_at: string | null;
}
export interface Identity { user: AuthUser; sessionId: string; csrfToken: string }
const context = new AsyncLocalStorage<Identity>();
export const withIdentity = <T>(identity: Identity, work: () => T): T => context.run(identity, work);
export const getIdentity = () => context.getStore();
export const currentUser = () => {
  const user = getIdentity()?.user;
  if (!user) throw new HttpError(401, 'Debe iniciar sesión');
  return user;
};
export const can = (user: AuthUser, permission: string) => user.role === 'super_admin' || user.permissions.includes(permission);
export const demand = (permission: string) => {
  const user = currentUser();
  if (!can(user, permission)) throw new HttpError(403, 'No tiene permiso para realizar esta operación');
  return user;
};
