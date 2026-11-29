import type { RequestHandler } from 'express';
import { handle } from '../http/handlers.js';
import * as service from '../services/employeesService.js';

export const getEmployees = handle(() => service.getAllEmployees());
export const getEmployee = handle(req => service.getEmployeeByRut(req.params.rut));
export const createEmployee = handle(req => service.createEmployee(req.body), 201);
export const updateEmployee = handle(req => service.updateEmployee(req.params.rut, req.body));
export const deleteEmployee = handle(req => service.deleteEmployee(req.params.rut));
export const getEmployeeContracts = handle(req => service.getEmployeeContracts(req.params.rut));
export const createContract = handle(req => service.createContract(req.params.rut, req.body), 201);
export const getActiveEmployees = handle(() => service.getActiveEmployees());
export const getEmployeeHistory = handle(req => service.getEmployeeHistory(req.params.rut));
export const getEmployeeLicenses = handle(req => service.getEmployeeLicenses(req.params.rut));
export const createLicense = handle(req => service.createLicense(req.params.rut, req.body), 201);
export const updateLicense = handle(req => service.updateLicense(req.params.id, req.body));
export const deleteLicense = handle(req => service.deleteLicense(req.params.id));

const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export const printPayroll: RequestHandler<Record<string, string>> = async (req, res) => {
  const payslip = await service.getPayrollById(req.params.id);
  const amount = (value: number) => '$' + value.toLocaleString('es-CL');
  res.type('html').send(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
    <title>Liquidación ${escapeHtml(payslip.period)}</title>
    <style>body{font-family:Arial,sans-serif;margin:40px}header{text-align:center;border-bottom:2px solid #333}table{width:100%;margin:24px 0}td{padding:8px}.amount{text-align:right}.total{font-weight:bold;border-top:2px solid #333}@media print{button{display:none}}</style>
    </head><body><header><h1>CONDOMINIO</h1><h2>LIQUIDACIÓN DE SUELDO</h2><p>Período: ${escapeHtml(payslip.period)}</p></header>
    <p><strong>Empleado:</strong> ${escapeHtml(payslip.employees?.full_name ?? 'N/A')}</p>
    <p><strong>RUT:</strong> ${escapeHtml(payslip.employee_rut)}</p><p><strong>Cargo:</strong> ${escapeHtml(payslip.employees?.position ?? 'N/A')}</p>
    <table><tr><td>Sueldo base</td><td class="amount">${amount(payslip.base_salary)}</td></tr>
    <tr><td>Bonificaciones</td><td class="amount">${amount(payslip.bonuses)}</td></tr>
    <tr><td>Descuentos</td><td class="amount">${amount(payslip.deductions)}</td></tr>
    <tr class="total"><td>LÍQUIDO A PAGAR</td><td class="amount">${amount(payslip.total)}</td></tr></table>
    <button onclick="window.print()">Imprimir</button></body></html>`);
};
