import { db, type Queryable, type Row } from '../config/database.js';
import { money, period, requireRecord, text } from '../http/handlers.js';
import { HttpError } from '../http/errors.js';
import { getIdentity } from '../auth/context.js';
import { dataAccess } from '../config/communityScope.js';
import { creationOperationId, requestOperation } from '../http/operation.js';
import { fields, insert, softDelete, update } from './repository.js';
import { requireDocumentStorage } from '../config/documentStorage.js';

const columns = ['employee_rut', 'period', 'base_salary', 'bonuses', 'deductions', 'notes', 'pdf_url'];
const selection = `SELECT p.*, to_jsonb(e) AS employees FROM payslips p
  LEFT JOIN employees e ON e.rut = p.employee_rut WHERE p.deleted_at IS NULL`;
function inputData(input: Row) {
  const data = fields(input, columns);
  if (data.period !== undefined) data.period = period(data.period);
  for (const name of ['base_salary', 'bonuses', 'deductions']) if (data[name] !== undefined) money(data[name], name, true);
  return data;
}
export const getAllPayslips = () => db.query(`${selection} ORDER BY p.period DESC, p.id`);
export const getPayslipById = async (id: string) => requireRecord((await db.query(`${selection} AND p.id = $1`, [id]))[0], 'Liquidación');
function operationId(resource: 'payslips' | 'payslip-generations') {
  const id = creationOperationId(resource);
  if (dataAccess()?.mode === 'isolated' && !id) throw new HttpError(400, 'Falta la clave de operación. Recargue la página antes de continuar.', 'IDEMPOTENCY_KEY_REQUIRED');
  return id;
}
function replayed() { const operation = requestOperation(); if (operation) operation.replayed = true; }
async function validatePdf(client: Queryable, value: unknown) {
  if (value == null) return;
  requireDocumentStorage();
  if (typeof value !== 'string' || !/^\/uploads\/(payslips|payrolls)\/[a-f0-9-]{36}\.pdf$/.test(value)
      || !(await client.query("SELECT id FROM files WHERE bucket='local' AND path=$1 AND mime_type='application/pdf'", [value.slice('/uploads/'.length)])).length) {
    throw new HttpError(400, 'Use un PDF de liquidación cargado en esta comunidad');
  }
}
function replayPayslip(existing: Row | undefined, data: Row) {
  if (!existing || existing.created_by !== getIdentity()?.user.id) throw new HttpError(409, 'Este intento corresponde a otro registro', 'IDEMPOTENCY_CONFLICT');
  if (existing.deleted_at) throw new HttpError(409, 'La liquidación de este intento fue dada de baja. No se creó otra.', 'IDEMPOTENCY_ARCHIVED');
  if (['employee_rut', 'period', 'base_salary'].some(key => existing[key] !== data[key])
      || ['bonuses', 'deductions'].some(key => existing[key] !== (data[key] ?? 0))
      || ['notes', 'pdf_url'].some(key => (existing[key] ?? null) !== (data[key] ?? null))) {
    throw new HttpError(409, 'Este intento ya corresponde a una liquidación con otros datos. Revise el historial.', 'IDEMPOTENCY_CONFLICT');
  }
  replayed(); return existing;
}
export const createPayslip = (input: Row) => db.transaction(async client => {
  const data = inputData(input);
  data.employee_rut = text(data.employee_rut, 'Empleado');
  data.period = period(data.period);
  money(data.base_salary, 'Sueldo base', true);
  const id = operationId('payslips');
  if (id) {
    const [existing] = await client.query('SELECT * FROM payslips WHERE id=$1 FOR UPDATE', [id]);
    if (existing) return replayPayslip(existing, data);
  }
  await validatePdf(client, data.pdf_url);
  const actor = getIdentity()?.user;
  if (!id) return insert('payslips', { ...data, ...(actor ? { created_by: actor.id } : {}) }, client);
  const [created] = await client.query(`INSERT INTO payslips(id,employee_rut,period,base_salary,bonuses,deductions,notes,pdf_url,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO NOTHING RETURNING *`,
  [id, data.employee_rut, data.period, data.base_salary, data.bonuses ?? 0, data.deductions ?? 0, data.notes ?? null, data.pdf_url ?? null, actor!.id]);
  return created || replayPayslip((await client.query('SELECT * FROM payslips WHERE id=$1 FOR UPDATE', [id]))[0], data);
});
export const updatePayslip = (id: string, input: Row) => db.transaction(async client => {
  const current = requireRecord((await client.query('SELECT * FROM payslips WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [id]))[0], 'Liquidación');
  const data = inputData(input);
  if (!Object.keys(data).length) throw new HttpError(400, 'No hay campos para guardar');
  if ((data.employee_rut !== undefined && data.employee_rut !== current.employee_rut) || (data.period !== undefined && data.period !== current.period)) {
    throw new HttpError(409, 'No se puede cambiar el empleado o período de una liquidación registrada');
  }
  if (data.pdf_url !== undefined && data.pdf_url !== current.pdf_url && input.expected_pdf_url !== undefined
      && input.expected_pdf_url !== (current.pdf_url ?? null)) throw new HttpError(409, 'El documento cambió mientras se cargaba el archivo. Revise el PDF vigente; no se reemplazó.', 'PAYSLIP_DOCUMENT_CHANGED');
  if (data.pdf_url !== undefined && data.pdf_url !== current.pdf_url) await validatePdf(client, data.pdf_url);
  if (Object.entries(data).every(([key, value]) => current[key] === value)) return current;
  return update('payslips', 'id', id, data, client);
});
export const deletePayslip = (id: string) => db.transaction(async client => {
  const current = requireRecord((await client.query('SELECT * FROM payslips WHERE id=$1 FOR UPDATE', [id]))[0], 'Liquidación');
  if (!current.deleted_at) await softDelete('payslips', 'id', id, {}, client);
  return true;
});
export const getPayslipsByEmployee = (rut: string) => db.query(`${selection} AND p.employee_rut = $1 ORDER BY p.period DESC, p.id`, [rut]);
export const generateMonthlyPayslips = (inputPeriod: string) => db.transaction(async client => {
  const target = period(inputPeriod);
  const id = operationId('payslip-generations'); const actor = getIdentity()?.user;
  if (id) {
    // Reserve a genuine generation audit event. Its final manifest and every row
    // commit together; no previously committed audit event is ever rewritten.
    const [reserved] = await client.query(`INSERT INTO audit_logs(id,user_id,action,table_name,record_id,new_data)
      VALUES($1,$2,'GENERATE','payslips',$4,$3::jsonb) ON CONFLICT(id) DO NOTHING RETURNING id`, [id, actor!.id, JSON.stringify({ period: target }), id]);
    if (!reserved) {
      const [event] = await client.query('SELECT * FROM audit_logs WHERE id=$1', [id]);
      if (!event || event.user_id !== actor!.id || event.action !== 'GENERATE' || event.table_name !== 'payslips' || event.new_data?.period !== target) {
        throw new HttpError(409, 'Este intento corresponde a otra generación. Revise el período original.', 'IDEMPOTENCY_CONFLICT');
      }
      const ids = event.new_data.payslip_ids;
      if (!Array.isArray(ids)) throw new HttpError(503, 'No se pudo verificar la generación original. No se creó otra.');
      const rows = await client.query('SELECT * FROM payslips WHERE id=ANY($1::uuid[])', [ids]);
      if (rows.length !== ids.length) throw new HttpError(503, 'Faltan referencias de la generación original. Revise el historial.');
      if (rows.some(row => row.deleted_at)) throw new HttpError(409, 'Una liquidación de este intento fue dada de baja. No se restauró.', 'IDEMPOTENCY_ARCHIVED');
      const byId = new Map(rows.map(row => [row.id, row])); replayed();
      return { count: rows.length, payslips: ids.map(id => byId.get(id)) };
    }
  }
  const payslips = await client.query(`INSERT INTO payslips(employee_rut, period, base_salary)
    SELECT rut, $1::date, salary FROM employees
    WHERE active AND deleted_at IS NULL AND status IN ('activo', 'licencia')
    ON CONFLICT (employee_rut, period) WHERE deleted_at IS NULL DO NOTHING RETURNING *`, [target]);
  if (id) await client.query('UPDATE audit_logs SET new_data=$2::jsonb WHERE id=$1', [id, JSON.stringify({ period: target, payslip_ids: payslips.map(row => row.id) })]);
  return { count: payslips.length, payslips };
});
export const getPayslipPdf = async (id: string) => (await getPayslipById(id)).pdf_url;
export const getPayslipsSummary = async () => {
  const rows = await db.query('SELECT total, base_salary, bonuses, deductions FROM payslips WHERE deleted_at IS NULL');
  return rows.reduce((summary, row) => ({
    total_payslips: summary.total_payslips + 1, total_amount: summary.total_amount + row.total,
    total_base: summary.total_base + row.base_salary, total_bonuses: summary.total_bonuses + row.bonuses,
    total_deductions: summary.total_deductions + row.deductions,
  }), { total_payslips: 0, total_amount: 0, total_base: 0, total_bonuses: 0, total_deductions: 0 });
};
