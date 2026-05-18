import { Request, Response } from "express";
import * as employeesService from "../services/employeesService.js";

export const getEmployees = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/employees - Obteniendo empleados...');
    const employees = await employeesService.getAllEmployees();
    console.log(`✅ ${employees?.length || 0} empleados encontrados`);
    res.json({ success: true, data: employees });
  } catch (error: any) {
    console.error('❌ Error en getEmployees:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener empleados" });
  }
};

export const getEmployee = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`GET /api/employees/${rut} - Obteniendo empleado...`);
    const employee = await employeesService.getEmployeeByRut(rut);
    if (!employee) {
      return res.status(404).json({ success: false, error: "Empleado no encontrado" });
    }
    console.log('✅ Empleado encontrado:', employee);
    res.json({ success: true, data: employee });
  } catch (error: any) {
    console.error('❌ Error en getEmployee:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener empleado" });
  }
};

export const createEmployee = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/employees - Creando empleado:', req.body);
    const newEmployee = await employeesService.createEmployee(req.body);
    console.log('✅ Empleado creado:', newEmployee);
    res.status(201).json({ success: true, data: newEmployee });
  } catch (error: any) {
    console.error('❌ Error en createEmployee:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear empleado" });
  }
};

export const updateEmployee = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`PUT /api/employees/${rut} - Actualizando empleado:`, req.body);
    const updatedEmployee = await employeesService.updateEmployee(rut, req.body);
    if (!updatedEmployee) {
      return res.status(404).json({ success: false, error: "Empleado no encontrado" });
    }
    console.log('✅ Empleado actualizado:', updatedEmployee);
    res.json({ success: true, data: updatedEmployee });
  } catch (error: any) {
    console.error('❌ Error en updateEmployee:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar empleado" });
  }
};

export const deleteEmployee = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`DELETE /api/employees/${rut} - Eliminando empleado...`);
    const deleted = await employeesService.deleteEmployee(rut);
    if (!deleted) {
      return res.status(404).json({ success: false, error: "Empleado no encontrado" });
    }
    console.log('✅ Empleado eliminado (soft delete)');
    res.json({ success: true, message: "Empleado eliminado correctamente" });
  } catch (error: any) {
    console.error('❌ Error en deleteEmployee:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar empleado" });
  }
};

export const getEmployeeContracts = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`GET /api/employees/${rut}/contracts - Contratos del empleado...`);
    const contracts = await employeesService.getEmployeeContracts(rut);
    res.json({ success: true, data: contracts });
  } catch (error: any) {
    console.error('❌ Error en getEmployeeContracts:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener contratos" });
  }
};

export const createContract = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`POST /api/employees/${rut}/contracts - Creando contrato:`, req.body);
    const newContract = await employeesService.createContract(rut, req.body);
    console.log('✅ Contrato creado:', newContract);
    res.status(201).json({ success: true, data: newContract });
  } catch (error: any) {
    console.error('❌ Error en createContract:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear contrato" });
  }
};

export const getActiveEmployees = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/employees/active - Empleados activos...');
    const employees = await employeesService.getActiveEmployees();
    res.json({ success: true, data: employees });
  } catch (error: any) {
    console.error('❌ Error en getActiveEmployees:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener empleados" });
  }
};

export const getEmployeeHistory = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`GET /api/employees/${rut}/history - Historial del empleado...`);
    const history = await employeesService.getEmployeeHistory(rut);
    res.json({ success: true, data: history });
  } catch (error: any) {
    console.error('❌ Error en getEmployeeHistory:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener historial" });
  }
};

export const getEmployeeLicenses = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`GET /api/employees/${rut}/licenses - Licencias del empleado...`);
    const licenses = await employeesService.getEmployeeLicenses(rut);
    res.json({ success: true, data: licenses });
  } catch (error: any) {
    console.error('❌ Error en getEmployeeLicenses:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener licencias" });
  }
};

export const createLicense = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`POST /api/employees/${rut}/licenses - Creando licencia:`, req.body);
    const newLicense = await employeesService.createLicense(rut, req.body);
    console.log('✅ Licencia creada:', newLicense);
    res.status(201).json({ success: true, data: newLicense });
  } catch (error: any) {
    console.error('❌ Error en createLicense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear licencia" });
  }
};

export const updateLicense = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`PUT /api/employees/licenses/${id} - Actualizando licencia:`, req.body);
    const updatedLicense = await employeesService.updateLicense(id, req.body);
    res.json({ success: true, data: updatedLicense });
  } catch (error: any) {
    console.error('❌ Error en updateLicense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar licencia" });
  }
};

export const deleteLicense = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`DELETE /api/employees/licenses/${id} - Eliminando licencia...`);
    await employeesService.deleteLicense(id);
    res.json({ success: true, message: "Licencia eliminada correctamente" });
  } catch (error: any) {
    console.error('❌ Error en deleteLicense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar licencia" });
  }
};

export const printPayroll = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`GET /api/employees/payrolls/${id}/print - Generando liquidación...`);

    // Obtener datos de la liquidación
    const payslip = await employeesService.getPayrollById(id);
    if (!payslip) {
      return res.status(404).json({ success: false, error: "Liquidación no encontrada" });
    }

    // Generar HTML para imprimir
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Liquidación ${payslip.period}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 40px; }
    .header { text-align: center; border-bottom: 2px solid #333; padding-bottom: 20px; margin-bottom: 30px; }
    .company { font-size: 24px; font-weight: bold; }
    .title { font-size: 18px; margin-top: 10px; }
    .info { margin: 20px 0; }
    .info-row { display: flex; justify-content: space-between; margin: 8px 0; }
    .section { margin: 20px 0; }
    .section-title { font-weight: bold; border-bottom: 1px solid #ccc; padding-bottom: 5px; }
    .amount { text-align: right; }
    .total { font-weight: bold; font-size: 16px; border-top: 2px solid #333; padding-top: 10px; margin-top: 10px; }
    .footer { margin-top: 50px; text-align: center; font-size: 12px; color: #666; }
    table { width: 100%; margin: 10px 0; }
    td { padding: 5px; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="company">CONDOMINIO</div>
    <div class="title">LIQUIDACIÓN DE SUELDO</div>
    <div>Período: ${payslip.period}</div>
  </div>

  <div class="info">
    <div class="info-row">
      <span><strong>Empleado:</strong> ${payslip.employees?.full_name || 'N/A'}</span>
      <span><strong>RUT:</strong> ${payslip.employee_rut}</span>
    </div>
    <div class="info-row">
      <span><strong>Cargo:</strong> ${payslip.employees?.position || 'N/A'}</span>
      <span><strong>Fecha:</strong> ${new Date().toLocaleDateString('es-CL')}</span>
    </div>
  </div>

  <div class="section">
    <div class="section-title">HABERES</div>
    <table>
      <tr><td>Sueldo Base</td><td class="amount">$${(payslip.base_salary || 0).toLocaleString('es-CL')}</td></tr>
      <tr><td>Bonificaciones</td><td class="amount">$${(payslip.bonuses || 0).toLocaleString('es-CL')}</td></tr>
    </table>
  </div>

  <div class="section">
    <div class="section-title">DESCUENTOS</div>
    <table>
      <tr><td>AFP / Salud / Otros</td><td class="amount">$${(payslip.deductions || 0).toLocaleString('es-CL')}</td></tr>
    </table>
  </div>

  <div class="section total">
    <div class="info-row">
      <span>LIQUIDO A PAGAR</span>
      <span class="amount">$${(payslip.total || 0).toLocaleString('es-CL')}</span>
    </div>
  </div>

  <div class="footer">
    <p>Documento generado el ${new Date().toLocaleString('es-CL')}</p>
    <p class="no-print"><button onclick="window.print()">Imprimir</button></p>
  </div>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (error: any) {
    console.error('❌ Error en printPayroll:', error);
    res.status(500).json({ success: false, error: error.message || "Error al generar liquidación" });
  }
};
