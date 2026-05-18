import { Request, Response } from "express";
import * as payslipsService from "../services/payslipsService.js";

export const getPayslips = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/payslips - Obteniendo liquidaciones...');
    const payslips = await payslipsService.getAllPayslips();
    console.log(`✅ ${payslips?.length || 0} liquidaciones encontradas`);
    res.json({ success: true, data: payslips });
  } catch (error: any) {
    console.error('❌ Error en getPayslips:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener liquidaciones" });
  }
};

export const getPayslip = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`GET /api/payslips/${id} - Obteniendo liquidación...`);
    const payslip = await payslipsService.getPayslipById(id);
    if (!payslip) {
      return res.status(404).json({ success: false, error: "Liquidación no encontrada" });
    }
    console.log('✅ Liquidación encontrada:', payslip);
    res.json({ success: true, data: payslip });
  } catch (error: any) {
    console.error('❌ Error en getPayslip:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener liquidación" });
  }
};

export const createPayslip = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/payslips - Creando liquidación:', req.body);
    const newPayslip = await payslipsService.createPayslip(req.body);
    console.log('✅ Liquidación creada:', newPayslip);
    res.status(201).json({ success: true, data: newPayslip });
  } catch (error: any) {
    console.error('❌ Error en createPayslip:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear liquidación" });
  }
};

export const updatePayslip = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`PUT /api/payslips/${id} - Actualizando liquidación:`, req.body);
    const updatedPayslip = await payslipsService.updatePayslip(id, req.body);
    if (!updatedPayslip) {
      return res.status(404).json({ success: false, error: "Liquidación no encontrada" });
    }
    console.log('✅ Liquidación actualizada:', updatedPayslip);
    res.json({ success: true, data: updatedPayslip });
  } catch (error: any) {
    console.error('❌ Error en updatePayslip:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar liquidación" });
  }
};

export const deletePayslip = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`DELETE /api/payslips/${id} - Eliminando liquidación...`);
    const deleted = await payslipsService.deletePayslip(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: "Liquidación no encontrada" });
    }
    console.log('✅ Liquidación eliminada');
    res.json({ success: true, message: "Liquidación eliminada correctamente" });
  } catch (error: any) {
    console.error('❌ Error en deletePayslip:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar liquidación" });
  }
};

export const getPayslipsByEmployee = async (req: Request, res: Response) => {
  try {
    const { employeeRut } = req.params;
    console.log(`GET /api/payslips/employee/${employeeRut} - Liquidaciones por empleado...`);
    const payslips = await payslipsService.getPayslipsByEmployee(employeeRut);
    res.json({ success: true, data: payslips });
  } catch (error: any) {
    console.error('❌ Error en getPayslipsByEmployee:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener liquidaciones" });
  }
};

export const generateMonthlyPayslips = async (req: Request, res: Response) => {
  try {
    const { period } = req.body;
    console.log(`POST /api/payslips/generate - Generando liquidaciones para ${period}...`);
    const result = await payslipsService.generateMonthlyPayslips(period);
    console.log(`✅ ${result.count} liquidaciones generadas`);
    res.json({ success: true, data: result });
  } catch (error: any) {
    console.error('❌ Error en generateMonthlyPayslips:', error);
    res.status(500).json({ success: false, error: error.message || "Error al generar liquidaciones" });
  }
};

export const getPayslipPdf = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`GET /api/payslips/${id}/pdf - Descargando PDF...`);
    const pdf = await payslipsService.getPayslipPdf(id);
    if (!pdf) {
      return res.status(404).json({ success: false, error: "PDF no encontrado" });
    }
    res.json({ success: true, data: pdf });
  } catch (error: any) {
    console.error('❌ Error en getPayslipPdf:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener PDF" });
  }
};

export const getPayslipsSummary = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/payslips/summary - Resumen de liquidaciones...');
    const summary = await payslipsService.getPayslipsSummary();
    res.json({ success: true, data: summary });
  } catch (error: any) {
    console.error('❌ Error en getPayslipsSummary:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener resumen" });
  }
};
