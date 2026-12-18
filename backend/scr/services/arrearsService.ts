import { db, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';

export async function getArrears(options: { minMonths?: number; status?: string; sortBy?: string } = {}) {
  const minimum = options.minMonths ?? 1;
  if (!Number.isInteger(minimum) || minimum < 1) throw new HttpError(400, 'El mínimo de meses debe ser un entero positivo');
  if (options.sortBy && !['debt', 'months', 'days'].includes(options.sortBy)) throw new HttpError(400, 'Orden no válido');
  if (options.status && !['pending', 'overdue'].includes(options.status)) throw new HttpError(400, 'Estado no válido');
  const { as_of, charges } = await db.transaction(async client => {
    // CURRENT_DATE is stable inside this transaction, including empty results.
    const [{ as_of }] = await client.query('SELECT current_date::text AS as_of');
    const charges = await client.query(`SELECT c.property_id, p.unit_number, coalesce(p.owner_rut, '') AS owner_rut,
    coalesce(o.full_name, 'Sin propietario') AS owner_name, o.phone AS owner_phone, o.email AS owner_email,
    (p.active AND p.deleted_at IS NULL) AS can_register_payment,
    c.balance, c.due_date, c.period, (current_date - c.due_date)::integer AS days_overdue
    FROM charge_balances c JOIN properties p ON p.id = c.property_id LEFT JOIN owners o ON o.rut = p.owner_rut
    WHERE c.balance > 0 AND c.due_date < current_date ORDER BY c.due_date, c.id`);
    return { as_of, charges };
  });
  const grouped = new Map<string, Row>();
  for (const charge of charges) {
    if (!grouped.has(charge.property_id)) grouped.set(charge.property_id, {
      property_id: charge.property_id, unit_number: charge.unit_number, owner_rut: charge.owner_rut,
      owner_name: charge.owner_name, owner_phone: charge.owner_phone, owner_email: charge.owner_email,
      can_register_payment: charge.can_register_payment,
      total_debt: 0, oldest_due_date: charge.due_date, last_due_date: charge.due_date,
      days_overdue: charge.days_overdue, status: 'overdue', periods: new Set<string>(),
    });
    const record = grouped.get(charge.property_id)!;
    record.total_debt += charge.balance;
    record.last_due_date = charge.due_date;
    record.periods.add(charge.period);
  }
  const arrears = [...grouped.values()].map(({ periods, ...row }) => ({ ...row, months_overdue: periods.size } as Row))
    .filter(row => row.months_overdue >= minimum && (!options.status || row.status === options.status));
  const sortKey = options.sortBy === 'debt' ? 'total_debt' : options.sortBy === 'months' ? 'months_overdue' : 'days_overdue';
  arrears.sort((a, b) => b[sortKey] - a[sortKey] || a.unit_number.localeCompare(b.unit_number));
  return {
    as_of,
    total_debtors: arrears.length, total_debt: arrears.reduce((sum, row) => sum + row.total_debt, 0),
    critical_count: arrears.filter(row => row.days_overdue > 90).length,
    warning_count: arrears.filter(row => row.days_overdue >= 30 && row.days_overdue <= 90).length,
    arrears,
  };
}
export const getArrearsByProperty = async (id: string) => (await getArrears()).arrears.find(row => row.property_id === id) ?? null;
export const getArrearsStats = async () => {
  const { arrears: _arrears, ...summary } = await getArrears();
  const rows = await db.query(`SELECT coalesce(sum(balance), 0)::bigint AS total FROM charge_balances
    WHERE balance > 0 AND due_date < current_date AND due_date >= date_trunc('month', current_date)::date`);
  return { ...summary, current_month_debt: rows[0].total };
};
