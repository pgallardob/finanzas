import type { Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import * as payslips from './payslipsService.js';

// Keep both legacy payroll field names and canonical payslip fields readable.
const legacyShape = (row: Row) => ({ ...row, gross_amount: row.base_salary + row.bonuses,
  net_amount: row.total, file_url: row.pdf_url });
const canonicalFields = (input: Row) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Se requiere un objeto JSON');
  return { ...input,
    ...(input.base_salary === undefined && input.gross_amount !== undefined ? { base_salary: input.gross_amount } : {}),
    ...(input.pdf_url === undefined && input.file_url !== undefined ? { pdf_url: input.file_url } : {}),
  };
};
export const getEmployeePayrolls = async (rut: string) => (await payslips.getPayslipsByEmployee(rut)).map(legacyShape);
export const createPayroll = async (input: Row) => legacyShape(await payslips.createPayslip(canonicalFields(input)));
export const updatePayroll = async (id: string, input: Row) => legacyShape(await payslips.updatePayslip(id, canonicalFields(input)));
export const deletePayroll = payslips.deletePayslip;
export { getEmployeeContracts, createContract, updateContract, getEmployeeLicenses,
  createLicense, updateLicense } from './employeesService.js';
