import { Request, Response } from "express";
import * as expensesService from "../services/expensesService.js";

export const getExpenses = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/expenses - Obteniendo egresos...');
    const expenses = await expensesService.getAllExpenses();
    console.log(`✅ ${expenses?.length || 0} egresos encontrados`);
    res.json({ success: true, data: expenses });
  } catch (error: any) {
    console.error('❌ Error en getExpenses:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener egresos" });
  }
};

export const getExpense = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`GET /api/expenses/${id} - Obteniendo egreso...`);
    const expense = await expensesService.getExpenseById(id);
    if (!expense) {
      return res.status(404).json({ success: false, error: "Egreso no encontrado" });
    }
    console.log('✅ Egreso encontrado:', expense);
    res.json({ success: true, data: expense });
  } catch (error: any) {
    console.error('❌ Error en getExpense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener egreso" });
  }
};

export const createExpense = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/expenses - Creando egreso:', req.body);
    const newExpense = await expensesService.createExpense(req.body);
    console.log('✅ Egreso creado:', newExpense);
    res.status(201).json({ success: true, data: newExpense });
  } catch (error: any) {
    console.error('❌ Error en createExpense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear egreso" });
  }
};

export const updateExpense = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`PUT /api/expenses/${id} - Actualizando egreso:`, req.body);
    const updatedExpense = await expensesService.updateExpense(id, req.body);
    if (!updatedExpense) {
      return res.status(404).json({ success: false, error: "Egreso no encontrado" });
    }
    console.log('✅ Egreso actualizado:', updatedExpense);
    res.json({ success: true, data: updatedExpense });
  } catch (error: any) {
    console.error('❌ Error en updateExpense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar egreso" });
  }
};

export const deleteExpense = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`DELETE /api/expenses/${id} - Eliminando egreso...`);
    const deleted = await expensesService.deleteExpense(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: "Egreso no encontrado" });
    }
    console.log('✅ Egreso eliminado');
    res.json({ success: true, message: "Egreso eliminado correctamente" });
  } catch (error: any) {
    console.error('❌ Error en deleteExpense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar egreso" });
  }
};

export const approveExpense = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`POST /api/expenses/${id}/approve - Aprobando egreso...`);
    const approved = await expensesService.approveExpense(id);
    res.json({ success: true, data: approved });
  } catch (error: any) {
    console.error('❌ Error en approveExpense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al aprobar egreso" });
  }
};

export const payExpense = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`POST /api/expenses/${id}/pay - Pagando egreso...`);
    const paid = await expensesService.payExpense(id);
    res.json({ success: true, data: paid });
  } catch (error: any) {
    console.error('❌ Error en payExpense:', error);
    res.status(500).json({ success: false, error: error.message || "Error al pagar egreso" });
  }
};

export const getExpensesByProvider = async (req: Request, res: Response) => {
  try {
    const { providerRut } = req.params;
    console.log(`GET /api/expenses/provider/${providerRut} - Egresos por proveedor...`);
    const expenses = await expensesService.getExpensesByProvider(providerRut);
    res.json({ success: true, data: expenses });
  } catch (error: any) {
    console.error('❌ Error en getExpensesByProvider:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener egresos" });
  }
};

export const getExpensesByCategory = async (req: Request, res: Response) => {
  try {
    const { categoryId } = req.params;
    console.log(`GET /api/expenses/category/${categoryId} - Egresos por categoría...`);
    const expenses = await expensesService.getExpensesByCategory(categoryId);
    res.json({ success: true, data: expenses });
  } catch (error: any) {
    console.error('❌ Error en getExpensesByCategory:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener egresos" });
  }
};

export const getExpensesSummary = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/expenses/summary - Resumen de egresos...');
    const summary = await expensesService.getExpensesSummary();
    res.json({ success: true, data: summary });
  } catch (error: any) {
    console.error('❌ Error en getExpensesSummary:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener resumen" });
  }
};

export const getPendingExpenses = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/expenses/pending - Egresos pendientes...');
    const expenses = await expensesService.getPendingExpenses();
    res.json({ success: true, data: expenses });
  } catch (error: any) {
    console.error('❌ Error en getPendingExpenses:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener egresos pendientes" });
  }
};
