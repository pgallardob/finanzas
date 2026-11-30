import { db, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { date, money, period, text } from '../http/handlers.js';
import { fields, insert, softDelete, update } from './repository.js';
import { chargeById, chargeSelection, lockProperty, refreshCharges } from './finance.js';

const columns = ['property_id', 'period', 'concept', 'amount', 'interest', 'late_fee', 'due_date'];
function inputData(input: Row): Row {
  const data = fields(input, columns);
  if (data.period !== undefined) data.period = period(data.period);
  if (data.due_date !== undefined) data.due_date = date(data.due_date, 'Vencimiento');
  for (const name of ['amount', 'interest', 'late_fee']) {
    if (data[name] !== undefined) money(data[name], name, name !== 'amount');
  }
  return data;
}

export const getAllCharges = () => db.query(`${chargeSelection} ORDER BY c.period DESC, c.id`);
export const getChargeById = async (id: string) => {
  const charge = await chargeById(id);
  const payment_details = await db.query(`SELECT d.*, to_jsonb(p) AS payments FROM payment_details d
    JOIN payments p ON p.id = d.payment_id WHERE d.charge_id = $1 AND p.deleted_at IS NULL ORDER BY p.payment_date`, [id]);
  return { ...charge, payment_details };
};

export const createCharge = (input: Row) => db.transaction(async client => {
  const data = inputData(input);
  data.property_id = text(data.property_id, 'Propiedad');
  data.period = period(data.period);
  money(data.amount, 'Monto');
  date(data.due_date, 'Vencimiento');
  await lockProperty(client, data.property_id, true);
  const row = await insert('charges', data, client);
  await refreshCharges(client, data.property_id);
  return chargeById(row.id, client);
});

// The caller holds the property's lock and supplies a freshly read charge.
async function updateLockedCharge(client: Queryable, current: Row, data: Row) {
  const total = (data.amount ?? current.amount) + (data.interest ?? current.interest) + (data.late_fee ?? current.late_fee);
  if (!Number.isSafeInteger(total)) throw new HttpError(400, 'El total supera el rango permitido');
  if (total < current.paid_amount) throw new HttpError(409, 'El total no puede ser inferior a los pagos aprobados');
  // A charge's payment status is derived from allocations, never from a form.
  await update('charges', 'id', current.id, data, client);
  await refreshCharges(client, current.property_id);
  return chargeById(current.id, client);
}

export const updateCharge = (id: string, input: Row) => db.transaction(async client => {
  const current = await chargeById(id, client);
  await lockProperty(client, current.property_id);
  const data = inputData(input);
  if (data.property_id && data.property_id !== current.property_id) throw new HttpError(409, 'No se puede trasladar un cobro a otra propiedad');
  return updateLockedCharge(client, await chargeById(id, client), data);
});

export const deleteCharge = (id: string) => db.transaction(async client => {
  const charge = await chargeById(id, client);
  await lockProperty(client, charge.property_id);
  const allocations = await client.query(`SELECT d.id FROM payment_details d JOIN payments p ON p.id = d.payment_id
    WHERE d.charge_id = $1 AND p.deleted_at IS NULL LIMIT 1`, [id]);
  if (allocations.length) throw new HttpError(409, 'El cobro tiene pagos asociados; elimine o reasigne los pagos primero');
  await softDelete('charges', 'id', id, {}, client);
  return true;
});

export const generateMonthlyCharges = (inputPeriod: string, amount: number, dueDate: string, propertyIds?: string[]) => db.transaction(async client => {
  const target = period(inputPeriod);
  money(amount, 'Monto');
  date(dueDate, 'Vencimiento');
  const selected = await client.query(`SELECT id FROM properties WHERE active AND deleted_at IS NULL
    AND ($1::uuid[] IS NULL OR id=ANY($1::uuid[])) ORDER BY id FOR UPDATE`, [propertyIds ?? null]);
  if (propertyIds && selected.length !== propertyIds.length) throw new HttpError(409, 'Una o más unidades están inactivas o ya no están disponibles');
  const charges = await client.query(`INSERT INTO charges(property_id, period, concept, amount, due_date)
    SELECT id, $1::date, $2, $3, $4::date FROM properties WHERE active AND deleted_at IS NULL
    AND ($5::uuid[] IS NULL OR id=ANY($5::uuid[]))
    ON CONFLICT (property_id, period) WHERE deleted_at IS NULL DO NOTHING RETURNING *`,
  [target, `Gasto común ${target.slice(0, 7)}`, amount, dueDate, propertyIds ?? null]);
  for (const charge of charges) await refreshCharges(client, charge.property_id);
  return { count: charges.length, charges };
});

export const getChargesByProperty = (id: string) => db.query(`${chargeSelection} WHERE c.property_id = $1 ORDER BY c.period DESC`, [id]);
export const getPendingCharges = () => db.query(`${chargeSelection} WHERE c.balance > 0 ORDER BY c.due_date, c.id`);
export const getOverdueCharges = () => db.query(`${chargeSelection} WHERE c.balance > 0 AND c.due_date < current_date ORDER BY c.due_date, c.id`);

export const applyInterest = async (id: string, rate = 0.02) => {
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 1) throw new HttpError(400, 'Tasa de interés no válida');
  const lookup = await chargeById(id);
  return db.transaction(async client => {
    await lockProperty(client, lookup.property_id);
    const charge = await chargeById(id, client);
    if (!charge.balance || charge.due_date >= new Date().toISOString().slice(0, 10)) throw new HttpError(409, 'El cobro no está vencido o ya fue pagado');
    // Preserve the existing explicit flat-rate action; do not invent daily policy.
    return updateLockedCharge(client, charge, inputData({ interest: Math.round(charge.amount * rate) }));
  });
};

export const recalculateTotals = () => db.transaction(async client => {
  const properties = await client.query('SELECT id FROM properties ORDER BY id FOR UPDATE');
  for (const property of properties) await refreshCharges(client, property.id);
  const rows = await client.query('SELECT count(*)::integer AS count FROM charge_balances');
  return { updated: rows[0].count };
});

export const getChargesSummary = async () => {
  const rows = await db.query('SELECT total, paid_amount, balance, effective_status FROM charge_balances');
  const summary: Record<string, number> = { total: 0, pending: 0, partial: 0, paid: 0, overdue: 0, count: rows.length };
  for (const row of rows) {
    summary.total += row.total;
    summary.paid += row.paid_amount;
    if (row.balance > 0) summary[row.effective_status] += row.balance;
  }
  return summary;
};
