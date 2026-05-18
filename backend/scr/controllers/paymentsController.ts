import { Request, Response } from "express";
import * as paymentsService from "../services/paymentsService.js";

export const getPayments = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/payments - Obteniendo pagos...');
    const payments = await paymentsService.getAllPayments();
    console.log(`✅ ${payments?.length || 0} pagos encontrados`);
    res.json({ success: true, data: payments });
  } catch (error: any) {
    console.error('❌ Error en getPayments:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener pagos" });
  }
};

export const getPayment = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`GET /api/payments/${id} - Obteniendo pago...`);
    const payment = await paymentsService.getPaymentById(id);
    if (!payment) {
      return res.status(404).json({ success: false, error: "Pago no encontrado" });
    }
    console.log('✅ Pago encontrado:', payment);
    res.json({ success: true, data: payment });
  } catch (error: any) {
    console.error('❌ Error en getPayment:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener pago" });
  }
};

export const createPayment = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/payments - Creando pago:', req.body);
    // Frontend envía objeto plano: { property_id, amount, method, details, ... }
    const { property_id, amount, payment_date, method, reference, details } = req.body;
    
    const payment = {
      property_id,
      amount,
      payment_date,
      method,
      reference
    };
    
    const newPayment = await paymentsService.createPayment(payment, details || []);
    console.log('✅ Pago creado:', newPayment);
    res.status(201).json({ success: true, data: newPayment });
  } catch (error: any) {
    console.error('❌ Error en createPayment:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear pago" });
  }
};

export const updatePayment = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status, details, ...paymentData } = req.body;
    
    console.log(`PUT /api/payments/${id} - Actualizando pago:`, req.body);
    
    // Obtener pago actual para verificar cambio de estado
    const currentPayment = await paymentsService.getPaymentById(id);
    if (!currentPayment) {
      return res.status(404).json({ success: false, error: "Pago no encontrado" });
    }
    
    // Si cambia el estado a 'rejected', revertir cobros
    if (status === 'rejected' && currentPayment.status !== 'rejected') {
      await paymentsService.rejectPayment(id, paymentData.rejection_reason || 'Pago rechazado por edición');
    }
    // Si cambia de 'rejected' a 'approved' o 'pending', re-procesar cobros
    else if (currentPayment.status === 'rejected' && (status === 'approved' || status === 'pending')) {
      // Restaurar los payment_details y marcar cobros como pagados
      if (details && details.length > 0) {
        for (const detail of details) {
          const chargeId = detail.charge_id || detail.charges?.id;
          if (chargeId) {
            // Crear nuevo payment_detail
            await paymentsService.addPaymentDetail(id, chargeId, detail.amount);
            // Actualizar estado del cobro
            await paymentsService.updateChargeStatus(chargeId);
          }
        }
      }
    }
    
    // Actualizar el pago
    const updatedPayment = await paymentsService.updatePayment(id, { ...paymentData, status });
    
    console.log('✅ Pago actualizado:', updatedPayment);
    res.json({ success: true, data: updatedPayment });
  } catch (error: any) {
    console.error('❌ Error en updatePayment:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar pago" });
  }
};

export const deletePayment = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`DELETE /api/payments/${id} - Eliminando pago...`);
    const deleted = await paymentsService.deletePayment(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: "Pago no encontrado" });
    }
    console.log('✅ Pago eliminado');
    res.json({ success: true, message: "Pago eliminado correctamente" });
  } catch (error: any) {
    console.error('❌ Error en deletePayment:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar pago" });
  }
};

export const getPaymentsByProperty = async (req: Request, res: Response) => {
  try {
    const { propertyId } = req.params;
    console.log(`GET /api/payments/property/${propertyId} - Pagos por propiedad...`);
    const payments = await paymentsService.getPaymentsByProperty(propertyId);
    res.json({ success: true, data: payments });
  } catch (error: any) {
    console.error('❌ Error en getPaymentsByProperty:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener pagos" });
  }
};

export const approvePayment = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`POST /api/payments/${id}/approve - Aprobando pago...`);
    const approved = await paymentsService.approvePayment(id);
    res.json({ success: true, data: approved });
  } catch (error: any) {
    console.error('❌ Error en approvePayment:', error);
    res.status(500).json({ success: false, error: error.message || "Error al aprobar pago" });
  }
};

export const rejectPayment = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    console.log(`POST /api/payments/${id}/reject - Rechazando pago...`);
    const rejected = await paymentsService.rejectPayment(id, reason);
    res.json({ success: true, data: rejected });
  } catch (error: any) {
    console.error('❌ Error en rejectPayment:', error);
    res.status(500).json({ success: false, error: error.message || "Error al rechazar pago" });
  }
};

export const getPaymentDetails = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    console.log(`GET /api/payments/${id}/details - Detalles del pago...`);
    const details = await paymentsService.getPaymentDetails(id);
    res.json({ success: true, data: details });
  } catch (error: any) {
    console.error('❌ Error en getPaymentDetails:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener detalles" });
  }
};

export const getPendingPayments = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/payments/pending - Pagos pendientes...');
    const payments = await paymentsService.getPendingPayments();
    res.json({ success: true, data: payments });
  } catch (error: any) {
    console.error('❌ Error en getPendingPayments:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener pagos pendientes" });
  }
};

export const getPaymentsSummary = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/payments/summary - Resumen de pagos...');
    const summary = await paymentsService.getPaymentsSummary();
    res.json({ success: true, data: summary });
  } catch (error: any) {
    console.error('❌ Error en getPaymentsSummary:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener resumen" });
  }
};
