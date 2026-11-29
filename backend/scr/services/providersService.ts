import { db } from '../config/database.js';
import { requireRecord, text } from '../http/handlers.js';
import { ACTIVE, fields, insert, softDelete, update } from './repository.js';
import { getExpensesByProvider } from './expensesService.js';

const columns = ['rut', 'name', 'email', 'phone', 'address', 'active'];
export const getAllProviders = () => db.query(`SELECT * FROM providers WHERE ${ACTIVE} ORDER BY name, rut`);
export const getProviderByRut = async (rut: string) => {
  const provider = requireRecord((await db.query('SELECT * FROM providers WHERE rut = $1 AND deleted_at IS NULL', [rut]))[0], 'Proveedor');
  return { ...provider, expenses: await getExpensesByProvider(rut) };
};
export const createProvider = async (input: Record<string, unknown>) => {
  const data = fields(input, columns);
  data.rut = text(data.rut, 'RUT');
  data.name = text(data.name, 'Nombre');
  return insert('providers', data);
};
export const updateProvider = (rut: string, input: Record<string, unknown>) => update('providers', 'rut', rut, fields(input, columns));
export const deleteProvider = (rut: string) => softDelete('providers', 'rut', rut, { active: false });
export const getProviderExpenses = getExpensesByProvider;
