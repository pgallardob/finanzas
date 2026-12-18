import { db } from '../config/database.js';
import { HttpError } from '../http/errors.js';

export const getKPIs = async () => {
  const [row] = await db.query(`SELECT
    to_char(current_date, 'YYYY-MM') AS month,
    (SELECT coalesce(sum(amount), 0)::bigint FROM payments WHERE status = 'approved' AND deleted_at IS NULL
      AND payment_date BETWEEN date_trunc('month', current_date)::date AND current_date) AS "totalIncome",
    (SELECT coalesce(sum(amount), 0)::bigint FROM expenses WHERE status = 'paid' AND deleted_at IS NULL
      AND expense_date BETWEEN date_trunc('month', current_date)::date AND current_date) AS "totalExpenses",
    (SELECT coalesce(sum(balance), 0)::bigint FROM charge_balances) AS "totalDebt",
    (SELECT count(*)::integer FROM properties WHERE active AND deleted_at IS NULL) AS "totalProperties",
    (SELECT count(DISTINCT property_id)::integer FROM charge_balances WHERE balance > 0 AND due_date < current_date) AS "totalDebtors",
    (SELECT count(*)::integer FROM payments WHERE status = 'pending' AND deleted_at IS NULL) AS "pendingPayments",
    (SELECT count(*)::integer FROM charge_balances WHERE balance > 0 AND due_date < current_date) AS "overdueCharges"`);
  return { ...row, balance: row.totalIncome - row.totalExpenses };
};

export const getMonthlyData = async (year?: string) => {
  const target = year ?? String(new Date().getFullYear());
  if (!/^\d{4}$/.test(target) || Number(target) < 1900 || Number(target) > 9998) throw new HttpError(400, 'Año no válido');
  const payments = await db.query(`SELECT extract(month FROM payment_date)::integer AS month, sum(amount)::bigint AS total
    FROM payments WHERE status = 'approved' AND deleted_at IS NULL AND extract(year FROM payment_date) = $1
    GROUP BY month`, [Number(target)]);
  const expenses = await db.query(`SELECT extract(month FROM expense_date)::integer AS month, sum(amount)::bigint AS total
    FROM expenses WHERE status = 'paid' AND deleted_at IS NULL AND extract(year FROM expense_date) = $1
    GROUP BY month`, [Number(target)]);
  const income = Array<number>(12).fill(0);
  const expense = Array<number>(12).fill(0);
  for (const row of payments) income[row.month - 1] = row.total;
  for (const row of expenses) expense[row.month - 1] = row.total;
  return { months: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'], income, expense };
};
export const getChargeStatusData = async () => {
  const rows = await db.query('SELECT effective_status AS status, count(*)::integer AS count FROM charge_balances GROUP BY effective_status');
  return { labels: ['Pendiente', 'Parcial', 'Pagado', 'Vencido'], data: ['pending', 'partial', 'paid', 'overdue'].map(status => rows.find(row => row.status === status)?.count ?? 0) };
};
export const getExpenseCategoryData = () => db.query(`SELECT coalesce(c.name, 'Sin categoría') AS name, sum(e.amount)::bigint AS total
  FROM expenses e LEFT JOIN expense_categories c ON c.id = e.category_id
  WHERE e.status = 'paid' AND e.deleted_at IS NULL AND e.expense_date <= current_date
    AND e.expense_date >= date_trunc('month', current_date)::date GROUP BY c.name ORDER BY total DESC`);
export const getDebtDistribution = async () => {
  const rows = await db.query(`SELECT p.id, coalesce(max(current_date - c.due_date) FILTER (WHERE c.balance > 0 AND c.due_date < current_date), 0)::integer AS days
    FROM properties p LEFT JOIN charge_balances c ON c.property_id = p.id
    WHERE p.active AND p.deleted_at IS NULL GROUP BY p.id`);
  return { labels: ['Al día', '1-30 días', '31-60 días', '60+ días'], data: [
    rows.filter(row => row.days === 0).length, rows.filter(row => row.days > 0 && row.days <= 30).length,
    rows.filter(row => row.days > 30 && row.days <= 60).length, rows.filter(row => row.days > 60).length,
  ] };
};
export const getRecentActivity = () => db.query(`SELECT 'payment' AS type, 'Pago de $' || p.amount || ' - ' || coalesce(pr.unit_number, '-') AS description,
  p.payment_date AS date, p.status FROM payments p LEFT JOIN properties pr ON pr.id = p.property_id
  WHERE p.deleted_at IS NULL ORDER BY p.created_at DESC, p.id LIMIT 5`);
export const getAlerts = () => db.query(`SELECT 'overdue' AS type, CASE WHEN current_date - c.due_date > 30 THEN 'high' ELSE 'medium' END AS severity,
  'Cobro vencido' AS title, 'Cobro vencido hace ' || (current_date - c.due_date) || ' días - ' || p.unit_number AS message,
  c.balance AS amount, p.unit_number AS property, o.full_name AS owner
  FROM charge_balances c JOIN properties p ON p.id = c.property_id LEFT JOIN owners o ON o.rut = p.owner_rut
  WHERE c.balance > 0 AND c.due_date < current_date ORDER BY c.due_date, c.id LIMIT 5`);
