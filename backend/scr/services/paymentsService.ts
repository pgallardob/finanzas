import { db, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { date, money, requireRecord, text } from '../http/handlers.js';
import { fields, insert, softDelete, update } from './repository.js';
import { lockProperty, propertyJson, refreshCharges } from './finance.js';
import { getIdentity } from '../auth/context.js';
import { requireAssignedProperty } from '../auth/access.js';
import { dataAccess } from '../config/communityScope.js';
import { paymentOperationId, requestOperation } from '../http/operation.js';
import { requireDocumentReference } from '../config/documentStorage.js';

const columns = ['property_id', 'amount', 'payment_date', 'method', 'reference', 'receipt_url'];
const selection = (extra = '') => `SELECT pay.*, current_date::text AS as_of,
  coalesce(debt.balance,0)::bigint AS overdue_balance,(coalesce(debt.balance,0)>0) AS has_overdue_debt,
  (SELECT full_name FROM public.profiles actor WHERE actor.id=pay.created_by) AS recorded_by,
  ${propertyJson} AS properties ${extra} FROM payments pay
  LEFT JOIN properties p ON p.id = pay.property_id LEFT JOIN owners o ON o.rut = p.owner_rut
  LEFT JOIN LATERAL (SELECT sum(c.balance) AS balance FROM charge_balances c
    WHERE c.property_id=pay.property_id AND c.balance>0 AND c.due_date<current_date) debt ON true
  WHERE pay.deleted_at IS NULL`;

export const getAllPayments = () => db.query(`${selection()} ORDER BY pay.payment_date DESC, pay.id`);
export const getPaymentDetails = (id: string, client: Queryable = db) => client.query(`SELECT d.*, to_jsonb(c) AS charges
  FROM payment_details d JOIN charges c ON c.id = d.charge_id WHERE d.payment_id = $1 ORDER BY c.period, d.id`, [id]);

export const paymentSnapshotDetails = `,(SELECT coalesce(jsonb_agg(to_jsonb(d)||jsonb_build_object('charges',to_jsonb(c)) ORDER BY c.period,d.id),'[]'::jsonb)
    FROM payment_details d JOIN charges c ON c.id=d.charge_id WHERE d.payment_id=pay.id) AS payment_details,
    (SELECT coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('as_of',current_date::text) ORDER BY c.due_date,c.period,c.id),'[]'::jsonb)
    FROM charge_balances c WHERE c.property_id=pay.property_id AND (c.balance>0 OR EXISTS(
      SELECT 1 FROM payment_details d WHERE d.payment_id=pay.id AND d.charge_id=c.id))) AS available_charges`;
export { selection as paymentSelection };
export const getPaymentById = async (id: string) => {
  return requireRecord((await db.query(`${selection(paymentSnapshotDetails)} AND pay.id=$1`, [id]))[0], 'Pago');
};

function inputData(input: Row): Row {
  const data = fields(input, columns);
  if (data.amount !== undefined) money(data.amount, 'Monto');
  if (data.payment_date !== undefined) data.payment_date = date(data.payment_date, 'Fecha de pago');
  return data;
}

type Allocation = { charge_id: string; amount: number };
function parseDetails(input: unknown): Allocation[] {
  if (!Array.isArray(input)) throw new HttpError(400, 'Los detalles deben ser una lista');
  const seen = new Set<string>();
  return input.map(detail => {
    if (!detail || typeof detail !== 'object') throw new HttpError(400, 'Detalle no válido');
    const id = text(detail.charge_id ?? detail.chargeId ?? detail.charges?.id, 'Cobro').toLowerCase();
    if (seen.has(id)) throw new HttpError(400, 'Un cobro no puede repetirse dentro del pago');
    seen.add(id);
    return { charge_id: id, amount: money(detail.amount, 'Monto del detalle') };
  });
}

async function validateAllocations(client: Queryable, payment: Row, details: Allocation[], excludePayment?: string) {
  const allocated = details.reduce((sum, detail) => sum + detail.amount, 0);
  if (!Number.isSafeInteger(allocated) || allocated > payment.amount) throw new HttpError(400, 'Los detalles superan el monto del pago');
  for (const detail of details) {
    const charge = requireRecord((await client.query(`SELECT c.*, coalesce((
      SELECT sum(d.amount) FROM payment_details d JOIN payments p ON p.id = d.payment_id
      WHERE d.charge_id = c.id AND p.status = 'approved' AND p.deleted_at IS NULL
      AND ($2::uuid IS NULL OR p.id <> $2::uuid)
    ), 0)::bigint AS paid_amount FROM charges c WHERE c.id = $1 AND c.deleted_at IS NULL`,
    [detail.charge_id, excludePayment ?? null]))[0], 'Cobro');
    if (charge.property_id !== payment.property_id) throw new HttpError(400, 'El cobro pertenece a otra propiedad');
    if (payment.status !== 'rejected' && detail.amount > charge.total - charge.paid_amount) {
      throw new HttpError(409, 'El detalle supera el saldo pendiente del cobro');
    }
  }
}

async function insertDetails(client: Queryable, id: string, details: Allocation[]) {
  for (const detail of details) await insert('payment_details', { ...detail, payment_id: id }, client);
}

async function replayPayment(client: Queryable, existing: Row, data: Row, details: Allocation[], actorId?: string) {
  const conflict = () => new HttpError(409, 'Esta clave ya corresponde a un pago con otros datos. Revise el listado antes de registrar otro.', 'IDEMPOTENCY_CONFLICT');
  if (!existing) throw conflict();
  if (existing.created_by !== actorId || existing.property_id !== data.property_id.toLowerCase()) throw conflict();
  if (existing.deleted_at) throw new HttpError(409, 'Este intento ya fue procesado y el pago fue dado de baja. No se creó otro pago.', 'IDEMPOTENCY_ARCHIVED');
  const optional = (value: unknown) => value == null || value === '' ? null : value;
  if (existing.amount !== data.amount || (data.payment_date !== undefined && existing.payment_date !== data.payment_date)
      || ['method', 'reference', 'receipt_url'].some(key => optional(existing[key]) !== optional(data[key]))) throw conflict();
  const canonical = (rows: Row[]) => JSON.stringify(rows.map(row => ({ charge_id: row.charge_id.toLowerCase(), amount: row.amount })).sort((a, b) => a.charge_id.localeCompare(b.charge_id)));
  if (canonical(await getPaymentDetails(existing.id, client)) !== canonical(details)) throw conflict();
  const operation = requestOperation(); if (operation) operation.replayed = true;
  return existing;
}

async function validateReceipt(client: Queryable, value: unknown, ownerId?: string) {
  if (typeof value !== 'string' || !value.startsWith('/uploads/receipts/')) throw new HttpError(400, 'Use un comprobante cargado en la aplicación');
  const [file] = await client.query('SELECT uploaded_by FROM files WHERE path = $1', [value.slice('/uploads/'.length)]);
  if (!file || (ownerId !== undefined && file.uploaded_by !== ownerId)) throw new HttpError(400, 'Comprobante no válido para su cuenta');
}

export const createPayment = (input: Row, detailInput: unknown = input?.details ?? [], assignedProfile?: string) => db.transaction(async client => {
  const data = inputData(input);
  data.property_id = text(data.property_id, 'Propiedad').toLowerCase();
  money(data.amount, 'Monto');
  const actor = getIdentity()?.user;
  const operationId = paymentOperationId();
  if (dataAccess()?.mode === 'isolated' && !operationId) throw new HttpError(400, 'Falta la clave de operación. Recargue esta página antes de registrar el pago.', 'IDEMPOTENCY_KEY_REQUIRED');
  const details = parseDetails(detailInput);
  const profileId = assignedProfile ?? (actor?.role === 'user' ? actor.id : undefined);
  // Hide even existence/activity of foreign units, then recheck under the
  // normal property-first lock order to prevent stale assignment writes.
  if (profileId) await requireAssignedProperty(client, profileId, data.property_id, false);
  await lockProperty(client, data.property_id, true);
  if (profileId) await requireAssignedProperty(client, profileId, data.property_id);
  if (operationId) {
    const [existing] = await client.query('SELECT * FROM payments WHERE id=$1 FOR UPDATE', [operationId]);
    if (existing) return replayPayment(client, existing, data, details, actor?.id);
  }
  requireDocumentReference(data.receipt_url);
  if (actor) {
    data.created_by = actor.id;
    if (data.receipt_url) await validateReceipt(client, data.receipt_url, actor.role === 'user' ? actor.id : undefined);
  }
  await validateAllocations(client, { ...data, status: 'pending' }, details);
  let payment: Row;
  if (operationId) {
    const [created] = await client.query(`INSERT INTO payments(id,property_id,amount,payment_date,method,reference,receipt_url,status,created_by)
      VALUES ($1,$2,$3,coalesce($4::date,current_date),$5,$6,$7,'pending',$8) ON CONFLICT(id) DO NOTHING RETURNING *`,
    [operationId, data.property_id, data.amount, data.payment_date ?? null, data.method ?? null, data.reference ?? null, data.receipt_url ?? null, actor!.id]);
    if (!created) {
      const [existing] = await client.query('SELECT * FROM payments WHERE id=$1 FOR UPDATE', [operationId]);
      return replayPayment(client, existing, data, details, actor!.id);
    }
    payment = created;
  } else payment = await insert('payments', { ...data, status: 'pending' }, client);
  await insertDetails(client, payment.id, details);
  // Pending payments do not change a charge's balance or status.
  return payment;
});

async function lockedPayment(client: Queryable, id: string) {
  const initial = requireRecord((await client.query('SELECT * FROM payments WHERE id = $1 AND deleted_at IS NULL', [id]))[0], 'Pago');
  await lockProperty(client, initial.property_id);
  return requireRecord((await client.query('SELECT * FROM payments WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]))[0], 'Pago');
}

export const updatePayment = (id: string, input: Row) => db.transaction(async client => {
  const current = await lockedPayment(client, id);
  const data: Row = { ...inputData(input), ...fields(input, ['status', 'rejection_reason']) };
  const receipt = data.receipt_url;
  requireDocumentReference(receipt, current.receipt_url);
  if (receipt != null && receipt !== '' && receipt !== current.receipt_url) await validateReceipt(client, receipt);
  if (data.property_id && data.property_id !== current.property_id) throw new HttpError(409, 'No se puede trasladar un pago a otra propiedad');
  const payment = { ...current, ...data };
  if (!['pending', 'approved', 'rejected'].includes(payment.status)) throw new HttpError(400, 'Estado de pago no válido');
  if (payment.status === 'rejected') data.rejection_reason = text(payment.rejection_reason, 'Motivo de rechazo');
  else data.rejection_reason = null;
  const details = input.details === undefined
    ? (await getPaymentDetails(id, client)).map(row => ({ charge_id: row.charge_id, amount: row.amount }))
    : parseDetails(input.details);
  await validateAllocations(client, payment, details, id);
  if (input.details !== undefined) {
    await client.query('DELETE FROM payment_details WHERE payment_id = $1', [id]);
    await insertDetails(client, id, details);
  }
  const saved = await update('payments', 'id', id, data, client);
  await refreshCharges(client, current.property_id);
  return saved;
});

export const approvePayment = (id: string) => updatePayment(id, { status: 'approved' });
export const rejectPayment = (id: string, reason?: string) => updatePayment(id, { status: 'rejected', rejection_reason: reason });
export const deletePayment = (id: string) => db.transaction(async client => {
  const payment = await lockedPayment(client, id);
  await softDelete('payments', 'id', id, {}, client);
  await refreshCharges(client, payment.property_id);
  // Keep allocations for audit; the balance view excludes deleted payments.
  return true;
});
export const getPaymentsByProperty = (id: string) => db.query(`${selection()} AND pay.property_id = $1 ORDER BY pay.payment_date DESC`, [id]);
export const getPendingPayments = () => db.query(`${selection()} AND pay.status = 'pending' ORDER BY pay.payment_date DESC`);
export const getPaymentsSummary = async () => {
  const rows = await db.query('SELECT status, amount FROM payments WHERE deleted_at IS NULL');
  const summary: Record<string, number> = { total: 0, pending: 0, approved: 0, rejected: 0, count: rows.length };
  for (const row of rows) { summary.total += row.amount; summary[row.status] += row.amount; }
  return summary;
};
