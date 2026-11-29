import { db, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { date, money, requireRecord } from '../http/handlers.js';
import { fields, insert, softDelete, update } from './repository.js';
import { getIdentity } from '../auth/context.js';
import { dataAccess } from '../config/communityScope.js';
import { creationOperationId, requestOperation } from '../http/operation.js';
import { requireDocumentStorage } from '../config/documentStorage.js';

const columns = ['provider_rut', 'category_id', 'amount', 'description', 'expense_date', 'receipt_url'];
const selection = `SELECT e.*, current_date::text AS as_of,
  (SELECT full_name FROM public.profiles actor WHERE actor.id=e.created_by) AS recorded_by,
  to_jsonb(p) AS providers, to_jsonb(c) AS expense_categories
  FROM expenses e LEFT JOIN providers p ON p.rut = e.provider_rut
  LEFT JOIN expense_categories c ON c.id = e.category_id WHERE e.deleted_at IS NULL`;

export const getAllExpenses = () => db.query(`${selection} ORDER BY e.expense_date DESC, e.id`);
export { selection as expenseSelection };
export const getExpenseById = async (id: string) => requireRecord((await db.query(`${selection} AND e.id = $1`, [id]))[0], 'Egreso');
function inputData(input: Record<string, unknown>) {
  const data = fields(input, columns);
  if (data.amount !== undefined) money(data.amount, 'Monto');
  if (data.expense_date !== undefined) data.expense_date = date(data.expense_date, 'Fecha');
  if (typeof data.category_id === 'string') data.category_id = data.category_id.toLowerCase();
  return data;
}

async function validateReceipt(client: Queryable, data: Row) {
  if (data.receipt_url == null) return;
  requireDocumentStorage();
  if (typeof data.receipt_url !== 'string' || !/^\/uploads\/(expenses|receipts|general)\/[a-f0-9-]{36}\.(pdf|png|jpg)$/.test(data.receipt_url)) {
    throw new HttpError(400, 'Use un comprobante cargado en esta comunidad');
  }
  if (!(await client.query('SELECT id FROM files WHERE path=$1', [data.receipt_url.slice('/uploads/'.length)])).length) throw new HttpError(400, 'Comprobante no disponible en esta comunidad');
}

const optional = (value: unknown) => value == null || value === '' ? null : value;
function replayExpense(existing: Row | undefined, data: Row, actorId: string | undefined) {
  if (!existing || existing.created_by !== actorId) throw new HttpError(409, 'Este intento ya corresponde a otro registro. Revise el listado.', 'IDEMPOTENCY_CONFLICT');
  if (existing.deleted_at) throw new HttpError(409, 'Este intento ya fue registrado y el egreso fue dado de baja. No se creó otro.', 'IDEMPOTENCY_ARCHIVED');
  if (existing.amount !== data.amount || (data.expense_date !== undefined && existing.expense_date !== data.expense_date)
    || ['provider_rut', 'category_id', 'description', 'receipt_url'].some(key => optional(existing[key]) !== optional(data[key]))) {
    throw new HttpError(409, 'Este intento ya corresponde a un egreso con otros datos. Revise el listado antes de registrar otro.', 'IDEMPOTENCY_CONFLICT');
  }
  const operation = requestOperation(); if (operation) operation.replayed = true;
  return existing;
}

export const createExpense = (input: Record<string, unknown>) => db.transaction(async client => {
  const data = inputData(input);
  money(data.amount, 'Monto');
  const actor = getIdentity()?.user; const operationId = creationOperationId('expenses');
  if (dataAccess()?.mode === 'isolated' && !operationId) throw new HttpError(400, 'Falta la clave de operación. Recargue la página antes de registrar el egreso.', 'IDEMPOTENCY_KEY_REQUIRED');
  if (operationId) {
    const [existing] = await client.query('SELECT * FROM expenses WHERE id=$1 FOR UPDATE', [operationId]);
    if (existing) return replayExpense(existing, data, actor?.id);
  }
  await validateReceipt(client, data);
  if (operationId) {
    const [created] = await client.query(`INSERT INTO expenses(id,provider_rut,category_id,amount,description,expense_date,receipt_url,status,created_by)
      VALUES($1,$2,$3,$4,$5,coalesce($6::date,current_date),$7,'pending',$8) ON CONFLICT(id) DO NOTHING RETURNING *`,
    [operationId, data.provider_rut ?? null, data.category_id ?? null, data.amount, data.description ?? null, data.expense_date ?? null, data.receipt_url ?? null, actor!.id]);
    if (created) return created;
    return replayExpense((await client.query('SELECT * FROM expenses WHERE id=$1 FOR UPDATE', [operationId]))[0], data, actor?.id);
  }
  return insert('expenses', { ...data, status: 'pending', ...(actor ? { created_by: actor.id } : {}) }, client);
});

function validateState(current: Row, next: unknown) {
  if (!['pending', 'approved', 'paid'].includes(String(next))) throw new HttpError(400, 'Estado de egreso no válido');
  if (current.status === 'paid' && next !== 'paid') throw new HttpError(409, 'El egreso ya está pagado; no se puede revertir su estado por esta operación');
  if (current.status === 'pending' && next === 'paid') throw new HttpError(409, 'Debe aprobar el egreso antes de pagarlo');
}

export const updateExpense = (id: string, input: Record<string, unknown>) => db.transaction(async client => {
  const current = requireRecord((await client.query('SELECT * FROM expenses WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [id]))[0], 'Egreso');
  const data = { ...inputData(input), ...fields(input, ['status']) };
  if (data.status !== undefined) validateState(current, data.status);
  if (data.receipt_url !== undefined && data.receipt_url !== current.receipt_url) await validateReceipt(client, data);
  if (!Object.keys(data).length) throw new HttpError(400, 'No hay campos para guardar');
  if (Object.entries(data).every(([key, value]) => current[key] === value)) return current;
  return update('expenses', 'id', id, data, client);
});

export const deleteExpense = (id: string) => db.transaction(async client => {
  const current = requireRecord((await client.query('SELECT * FROM expenses WHERE id=$1 FOR UPDATE', [id]))[0], 'Egreso');
  return current.deleted_at ? current : softDelete('expenses', 'id', id, {}, client);
});
export const approveExpense = (id: string) => updateExpense(id, { status: 'approved' });
export const payExpense = (id: string) => updateExpense(id, { status: 'paid' });
export const getExpensesByProvider = (rut: string) => db.query(`${selection} AND e.provider_rut = $1 ORDER BY e.expense_date DESC`, [rut]);
export const getExpensesByCategory = (id: string) => db.query(`${selection} AND e.category_id = $1 ORDER BY e.expense_date DESC`, [id]);
export const getPendingExpenses = () => db.query(`${selection} AND e.status IN ('pending', 'approved') ORDER BY e.expense_date, e.id`);
export const getExpensesSummary = async () => {
  const rows = await db.query('SELECT status, amount FROM expenses WHERE deleted_at IS NULL');
  const summary: Record<string, number> = { total: 0, pending: 0, approved: 0, paid: 0, count: rows.length };
  for (const row of rows) { summary.total += row.amount; summary[row.status] += row.amount; }
  return summary;
};
