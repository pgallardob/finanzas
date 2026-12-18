import { HttpError } from '../http/errors.js';

export const accountUuid = (value: string) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
export const searchSql = (expression: string) => `translate(lower(${expression}), 'áéíóúüñ', 'aeiouun')`;
export const searchValue = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function readPageQuery(query: Record<string, unknown>, extra: string[], defaultSize: number) {
  const allowed = ['page', 'page_size', 'search', 'community_id', ...extra];
  if (Object.keys(query).some(key => !allowed.includes(key))) throw new HttpError(400, 'Filtro de consulta no válido');
  const string = (key: string, max = 200) => {
    const value = query[key];
    if (value === undefined) return '';
    if (typeof value !== 'string' || value.length > max) throw new HttpError(400, 'Filtro de consulta no válido');
    return value.trim();
  };
  const integer = (key: string, fallback: number, max: number) => {
    if (query[key] === undefined) return fallback;
    const value = string(key, 7);
    if (!/^[1-9][0-9]*$/.test(value) || Number(value) > max) throw new HttpError(400, 'Paginación no válida');
    return Number(value);
  };
  return { page: integer('page', 1, 1000000), page_size: integer('page_size', defaultSize, 50), search: string('search'), string };
}
