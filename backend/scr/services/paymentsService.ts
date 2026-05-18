import { supabase } from "../config/supabase.js";

export const getAllPayments = async () => {
  const { data, error } = await supabase
    .from("payments")
    .select(`
      *,
      properties!inner(
        unit_number,
        tower,
        owner_rut,
        owners(full_name, rut)
      )
    `)
    .order("payment_date", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const getPaymentById = async (id: string) => {
  const { data, error } = await supabase
    .from("payments")
    .select(`
      *,
      properties!inner(
        unit_number,
        tower,
        owner_rut,
        owners(full_name, rut)
      ),
      payment_details(
        amount,
        charges(id, period, concept, status)
      )
    `)
    .eq("id", id)
    .single();
  
  if (error) throw new Error(error.message);
  return data;
};

export const createPayment = async (payment: any, details: any[]) => {
  const { data: newPayment, error: payError } = await supabase
    .from("payments")
    .insert([{
      ...payment,
      status: 'pending',
      created_at: new Date().toISOString()
    }])
    .select()
    .single();
  
  if (payError) throw new Error(payError.message);
  if (!newPayment) throw new Error("Error al crear pago");
  
  if (details && details.length > 0) {
    const paymentDetails = details.map((d: any) => ({
      payment_id: newPayment.id,
      charge_id: d.charge_id || d.chargeId, // Soportar ambos formatos
      amount: d.amount
    }));
    
    const { error: detailsError } = await supabase
      .from("payment_details")
      .insert(paymentDetails);
    
    if (detailsError) throw new Error(detailsError.message);
    
    for (const detail of details) {
      await updateChargeStatus(detail.charge_id || detail.chargeId);
    }
  }
  
  return newPayment;
};

export const updateChargeStatus = async (chargeId: string) => {
  const { data: charge } = await supabase
    .from("charges")
    .select("amount, payment_details(amount)")
    .eq("id", chargeId)
    .single();
  
  if (!charge) return;
  
  const totalPaid = charge.payment_details?.reduce((sum: number, d: any) => sum + (d.amount || 0), 0) || 0;
  const amount = charge.amount || 0;
  
  let status = 'pending';
  if (totalPaid >= amount) {
    status = 'paid';
  } else if (totalPaid > 0) {
    status = 'partial';
  }
  
  await supabase
    .from("charges")
    .update({ status })
    .eq("id", chargeId);
};

export const addPaymentDetail = async (paymentId: string, chargeId: string, amount: number) => {
  const { error } = await supabase
    .from("payment_details")
    .insert([{
      payment_id: paymentId,
      charge_id: chargeId,
      amount: amount
    }]);
  
  if (error) throw new Error(error.message);
};

export const updatePayment = async (id: string, payment: any) => {
  // Separar details del resto de datos (details no es columna de payments)
  const { details, ...paymentData } = payment;
  const updateData = { ...paymentData, updated_at: new Date().toISOString() };
  
  const { data, error } = await supabase
    .from("payments")
    .update(updateData)
    .eq("id", id)
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const deletePayment = async (id: string) => {
  const { error: detailsError } = await supabase
    .from("payment_details")
    .delete()
    .eq("payment_id", id);
  
  if (detailsError) throw new Error(detailsError.message);
  
  const { error } = await supabase
    .from("payments")
    .delete()
    .eq("id", id);
  
  if (error) throw new Error(error.message);
  return true;
};

export const getPaymentsByProperty = async (propertyId: string) => {
  const { data, error } = await supabase
    .from("payments")
    .select(`
      *,
      payment_details(
        amount,
        charges(id, period, concept)
      )
    `)
    .eq("property_id", propertyId)
    .order("payment_date", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const approvePayment = async (id: string) => {
  const { data, error } = await supabase
    .from("payments")
    .update({ status: 'approved', updated_at: new Date().toISOString() })
    .eq("id", id)
    .select();
  
  if (error) throw new Error(error.message);
  
  const payment = await getPaymentById(id);
  if (payment?.payment_details) {
    for (const detail of payment.payment_details) {
      if (detail.charges?.id) {
        await updateChargeStatus(detail.charges.id);
      }
    }
  }
  
  return data ? data[0] : null;
};

export const rejectPayment = async (id: string, reason?: string) => {
  // Primero obtener los detalles del pago para revertir los cobros
  const payment = await getPaymentById(id);
  
  const { data, error } = await supabase
    .from("payments")
    .update({ 
      status: 'rejected', 
      rejection_reason: reason,
      updated_at: new Date().toISOString() 
    })
    .eq("id", id)
    .select();
  
  if (error) throw new Error(error.message);
  
  // Revertir los cobros a estado 'pending'
  if (payment?.payment_details) {
    for (const detail of payment.payment_details) {
      if (detail.charges?.id) {
        // Eliminar el payment_detail
        await supabase
          .from("payment_details")
          .delete()
          .eq("id", detail.id);
        
        // Revertir el cobro a pending
        await supabase
          .from("charges")
          .update({ status: 'pending', updated_at: new Date().toISOString() })
          .eq("id", detail.charges.id);
      }
    }
  }
  
  return data ? data[0] : null;
};

export const getPaymentDetails = async (paymentId: string) => {
  const { data, error } = await supabase
    .from("payment_details")
    .select(`
      *,
      charges(id, period, concept, amount, status)
    `)
    .eq("payment_id", paymentId);
  
  if (error) throw new Error(error.message);
  return data;
};

export const getPendingPayments = async () => {
  const { data, error } = await supabase
    .from("payments")
    .select(`
      *,
      properties!inner(
        unit_number,
        tower,
        owners!inner(full_name, rut)
      )
    `)
    .eq("status", 'pending')
    .order("payment_date", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const getPaymentsSummary = async () => {
  const { data, error } = await supabase
    .from("payments")
    .select("status, amount");
  
  if (error) throw new Error(error.message);
  
  const summary = {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    count: data?.length || 0
  };
  
  data?.forEach((payment: any) => {
    summary.total += payment.amount || 0;
    summary[payment.status] += payment.amount || 0;
  });
  
  return summary;
};
