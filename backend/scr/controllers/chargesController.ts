import { Request, Response } from "express";
import * as chargesService from "../services/chargesService.js";

export const getCharges = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/charges - Obteniendo cobros...');
    const charges = await chargesService.getAllCharges();
    console.log(`✅ ${charges?.length || 0} cobros encontrados`);
    res.json({ success: true, data: charges });
  } catch (error: any) {
    console.error('❌ Error en getCharges:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener cobros" });
  }
};

export const getCharge = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`GET /api/charges/${id} - Obteniendo cobro...`);
    const charge = await chargesService.getChargeById(id);
    if (!charge) {
      return res.status(404).json({ success: false, error: "Cobro no encontrado" });
    }
    console.log('✅ Cobro encontrado:', charge);
    res.json({ success: true, data: charge });
  } catch (error: any) {
    console.error('❌ Error en getCharge:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener cobro" });
  }
};

export const createCharge = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/charges - Creando cobro:', req.body);
    const newCharge = await chargesService.createCharge(req.body);
    console.log('✅ Cobro creado:', newCharge);
    res.status(201).json({ success: true, data: newCharge });
  } catch (error: any) {
    console.error('❌ Error en createCharge:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear cobro" });
  }
};

export const updateCharge = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`PUT /api/charges/${id} - Actualizando cobro:`, req.body);
    const updatedCharge = await chargesService.updateCharge(id, req.body);
    if (!updatedCharge) {
      return res.status(404).json({ success: false, error: "Cobro no encontrado" });
    }
    console.log('✅ Cobro actualizado:', updatedCharge);
    res.json({ success: true, data: updatedCharge });
  } catch (error: any) {
    console.error('❌ Error en updateCharge:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar cobro" });
  }
};

export const deleteCharge = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`DELETE /api/charges/${id} - Eliminando cobro...`);
    const deleted = await chargesService.deleteCharge(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: "Cobro no encontrado" });
    }
    console.log('✅ Cobro eliminado (soft delete)');
    res.json({ success: true, message: "Cobro eliminado correctamente" });
  } catch (error: any) {
    console.error('❌ Error en deleteCharge:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar cobro" });
  }
};

export const generateMonthlyCharges = async (req: Request, res: Response) => {
  try {
    const { period, amount, dueDate } = req.body;
    console.log(`POST /api/charges/generate - Generando cobros para ${period}...`);
    const result = await chargesService.generateMonthlyCharges(period, amount, dueDate);
    console.log(`✅ ${result.count} cobros generados`);
    res.json({ success: true, data: result });
  } catch (error: any) {
    console.error('❌ Error en generateMonthlyCharges:', error);
    res.status(500).json({ success: false, error: error.message || "Error al generar cobros" });
  }
};

export const getChargesByProperty = async (req: Request, res: Response) => {
  try {
    const { propertyId } = req.params;
    console.log(`GET /api/charges/property/${propertyId} - Cobros por propiedad...`);
    const charges = await chargesService.getChargesByProperty(propertyId);
    res.json({ success: true, data: charges });
  } catch (error: any) {
    console.error('❌ Error en getChargesByProperty:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener cobros" });
  }
};

export const applyInterest = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { interestRate } = req.body;
    console.log(`POST /api/charges/${id}/interest - Aplicando interés...`);
    const updated = await chargesService.applyInterest(id, interestRate);
    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('❌ Error en applyInterest:', error);
    res.status(500).json({ success: false, error: error.message || "Error al aplicar interés" });
  }
};

export const getPendingCharges = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/charges/pending - Cobros pendientes...');
    const charges = await chargesService.getPendingCharges();
    res.json({ success: true, data: charges });
  } catch (error: any) {
    console.error('❌ Error en getPendingCharges:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener cobros pendientes" });
  }
};

export const getOverdueCharges = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/charges/overdue - Cobros vencidos...');
    const charges = await chargesService.getOverdueCharges();
    res.json({ success: true, data: charges });
  } catch (error: any) {
    console.error('❌ Error en getOverdueCharges:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener cobros vencidos" });
  }
};

export const recalculateChargeTotals = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/charges/recalculate - Recalculando totales...');
    const result = await chargesService.recalculateTotals();
    res.json({ success: true, data: result });
  } catch (error: any) {
    console.error('❌ Error en recalculateChargeTotals:', error);
    res.status(500).json({ success: false, error: error.message || "Error al recalcular totales" });
  }
};

export const getChargesSummary = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/charges/summary - Resumen de cobros...');
    const summary = await chargesService.getChargesSummary();
    res.json({ success: true, data: summary });
  } catch (error: any) {
    console.error('❌ Error en getChargesSummary:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener resumen" });
  }
};
