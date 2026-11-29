import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpError } from '../http/errors.js';

export interface CommunityScope { id: string; name: string; schema: string }
interface DataAccess { mode: 'legacy' | 'isolated' | 'bootstrap' | 'control'; community?: CommunityScope }
const storage = new AsyncLocalStorage<DataAccess>();
export const withCommunityScope = <T>(access: DataAccess, work: () => T): T => storage.run(access, work);
export const dataAccess = () => storage.getStore();
export const communityScope = () => storage.getStore()?.community;
export function trustedSchema(name: string): string {
  if (name !== 'public' && !/^community_[a-f0-9]{32}$/.test(name)) throw new HttpError(503, 'Configuración de aislamiento no válida');
  return `"${name}"`;
}
export function dataTable(name: string): string {
  if (!/^[a-z_]+$/.test(name)) throw new Error('Invalid internal table');
  const access = dataAccess();
  if (access?.mode === 'control' && !access.community) throw new HttpError(409, 'Seleccione una comunidad autorizada', 'COMMUNITY_SELECTION_REQUIRED');
  return `${trustedSchema(access?.community?.schema || 'public')}."${name}"`;
}
