import { db, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { date, money, requireRecord, text } from '../http/handlers.js';
import { fields, insert, softDelete, update } from './repository.js';
import { getPayslipById, getPayslipsByEmployee } from './payslipsService.js';
import { createPreparedLicense, validateLicenseFile } from './employeeLaborService.js';
import { requestOperation } from '../http/operation.js';
import { requireDocumentReference } from '../config/documentStorage.js';

const employeeColumns = ['rut', 'full_name', 'position', 'salary', 'phone', 'email', 'start_date', 'end_date', 'termination_date', 'status'];
const contractColumns = ['contract_type', 'start_date', 'end_date', 'salary', 'contract_url', 'file_name', 'file_url', 'file_type'];
const licenseColumns = ['license_type', 'start_date', 'end_date', 'notes', 'file_url', 'file_name', 'file_type', 'status'];

function validateDates(data: Row) {
  for (const name of ['start_date', 'end_date', 'termination_date']) if (data[name] != null) date(data[name], name);
  if (data.start_date && data.end_date && data.end_date < data.start_date) throw new HttpError(400, 'La fecha de término no puede ser anterior al inicio');
  return data;
}
function employeeData(input: Row) {
  const data = validateDates(fields(input, employeeColumns));
  if (data.salary !== undefined) money(data.salary, 'Sueldo', true);
  if (data.status !== undefined) {
    if (!['activo', 'inactivo', 'licencia', 'desvinculado'].includes(data.status)) throw new HttpError(400, 'Estado de empleado no válido');
    data.active = ['activo', 'licencia'].includes(data.status);
    if (data.status === 'desvinculado') date(data.termination_date, 'Fecha de desvinculación');
  }
  return data;
}
async function lockEmployee(client: Queryable, rut: string) {
  return requireRecord((await client.query('SELECT * FROM employees WHERE rut = $1 AND deleted_at IS NULL FOR UPDATE', [rut]))[0], 'Empleado');
}
export const getAllEmployees = () => db.query(`SELECT e.*, coalesce((SELECT jsonb_agg(c ORDER BY c.start_date DESC)
  FROM employee_contracts c WHERE c.employee_rut = e.rut AND c.active AND c.deleted_at IS NULL), '[]'::jsonb) AS employee_contracts
  FROM employees e WHERE e.deleted_at IS NULL ORDER BY e.full_name, e.rut`);
export const getEmployeeContracts = (rut: string) => db.query('SELECT * FROM employee_contracts WHERE employee_rut = $1 AND deleted_at IS NULL ORDER BY start_date DESC, id', [rut]);
export const getEmployeeByRut = async (rut: string) => {
  const employee = requireRecord((await db.query('SELECT * FROM employees WHERE rut = $1 AND deleted_at IS NULL', [rut]))[0], 'Empleado');
  return { ...employee, employee_contracts: await getEmployeeContracts(rut), payslips: await getPayslipsByEmployee(rut) };
};
export const createEmployee = (input: Row) => {
  const data = employeeData(input);
  data.rut = text(data.rut, 'RUT');
  data.full_name = text(data.full_name, 'Nombre');
  return insert('employees', data);
};
export const updateEmployee = (rut: string, input: Row) => update('employees', 'rut', rut, employeeData(input));
export const deleteEmployee = async (rut: string) => { await softDelete('employees', 'rut', rut, { active: false, status: 'inactivo' }); return true; };
export const getActiveEmployees = () => db.query(`SELECT * FROM employees WHERE active AND deleted_at IS NULL
  AND status IN ('activo', 'licencia') ORDER BY full_name, rut`);
export const getEmployeeHistory = async (rut: string) => ({ contracts: await getEmployeeContracts(rut), payslips: await getPayslipsByEmployee(rut) });

export const createContract = (rut: string, input: Row) => db.transaction(async client => {
  await lockEmployee(client, rut);
  const data = validateDates(fields(input, contractColumns));
  requireDocumentReference(data.file_url); requireDocumentReference(data.contract_url);
  data.contract_type = text(data.contract_type, 'Tipo de contrato');
  date(data.start_date, 'Fecha de inicio');
  if (data.salary != null) money(data.salary, 'Sueldo', true);
  await client.query(`UPDATE employee_contracts SET active = false, status = 'terminated'
    WHERE employee_rut = $1 AND active AND deleted_at IS NULL`, [rut]);
  const saved = await insert('employee_contracts', { ...data, employee_rut: rut, active: true, status: 'active' }, client);
  if (data.salary != null) await update('employees', 'rut', rut, { salary: data.salary }, client);
  return saved;
});
export const updateContract = (id: string, input: Row) => db.transaction(async client => {
  const current = requireRecord((await client.query('SELECT * FROM employee_contracts WHERE id = $1 AND deleted_at IS NULL', [id]))[0], 'Contrato');
  await lockEmployee(client, current.employee_rut);
  const data = validateDates(fields(input, [...contractColumns, 'status']));
  requireDocumentReference(data.file_url, current.file_url); requireDocumentReference(data.contract_url, current.contract_url);
  if (data.salary != null) money(data.salary, 'Sueldo', true);
  if (data.status !== undefined) data.active = data.status === 'active';
  const saved = await update('employee_contracts', 'id', id, data, client);
  if (saved.active && data.salary != null) await update('employees', 'rut', current.employee_rut, { salary: data.salary }, client);
  return saved;
});

export const getEmployeeLicenses = (rut: string) => db.query('SELECT * FROM employee_licenses WHERE employee_rut = $1 AND deleted_at IS NULL ORDER BY start_date DESC, id', [rut]);
async function refreshEmployeeStatus(client: Queryable, rut: string) {
  const rows = await client.query(`UPDATE employees e SET status = CASE WHEN EXISTS (
      SELECT 1 FROM employee_licenses l WHERE l.employee_rut = e.rut AND l.deleted_at IS NULL
      AND l.status = 'active' AND l.start_date <= current_date AND l.end_date >= current_date
    ) THEN 'licencia' ELSE 'activo' END
    WHERE e.rut = $1 AND e.active AND e.deleted_at IS NULL AND e.status IN ('activo', 'licencia') RETURNING status`, [rut]);
  return rows[0]?.status;
}
export const createLicense = (rut: string, input: Row) => db.transaction(async client => {
  await lockEmployee(client, rut);
  const data = validateDates(fields(input, licenseColumns));
  data.license_type = text(data.license_type, 'Tipo de licencia');
  date(data.start_date, 'Inicio'); date(data.end_date, 'Término');
  const license = await createPreparedLicense(client, rut, data);
  if (requestOperation()?.replayed) return license;
  await refreshEmployeeStatus(client, rut);
  return license;
});
export const updateLicense = (id: string, input: Row) => db.transaction(async client => {
  const reference = requireRecord((await client.query('SELECT employee_rut FROM employee_licenses WHERE id = $1 AND deleted_at IS NULL', [id]))[0], 'Licencia');
  await lockEmployee(client, reference.employee_rut);
  const license = requireRecord((await client.query('SELECT * FROM employee_licenses WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]))[0], 'Licencia');
  const data = validateDates(fields(input, licenseColumns));
  if (data.file_url !== undefined && data.file_url !== license.file_url) { await validateLicenseFile(client, data.file_url); data.file_type = String(data.file_url).split('.').at(-1); }
  if (Object.keys(data).length && Object.entries(data).every(([key, value]) => license[key] === value)) return license;
  const saved = await update('employee_licenses', 'id', id, data, client);
  await refreshEmployeeStatus(client, license.employee_rut);
  return saved;
});
export const deleteLicense = (id: string) => db.transaction(async client => {
  const license = requireRecord((await client.query('SELECT * FROM employee_licenses WHERE id = $1 AND deleted_at IS NULL', [id]))[0], 'Licencia');
  await lockEmployee(client, license.employee_rut);
  await softDelete('employee_licenses', 'id', id, { status: 'cancelled' }, client);
  await refreshEmployeeStatus(client, license.employee_rut);
  return true;
});
export const checkAndUpdateEmployeeStatus = (rut: string) => db.transaction(client => refreshEmployeeStatus(client, rut));
export const getPayrollById = getPayslipById;
