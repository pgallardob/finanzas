import { supabase } from "../config/supabase.js";

export const getAllCharges = async () => {
  const { data, error } = await supabase
    .from("charges")
    .select(`
      *,
      properties!inner(
        unit_number,
        tower,
        owners!inner(full_name, rut)
      )
    `)
    .is("deleted_at", null)
    .order("period", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const getChargeById = async (id: string) => {
  const { data, error } = await supabase
    .from("charges")
    .select(`
      *,
      properties!inner(
        unit_number,
        tower,
        owners!inner(full_name, rut)
      ),
      payment_details(
        amount,
        payments(payment_date, method, status)
      )
    `)
    .eq("id", id)
    .is("deleted_at", null)
    .single();
  
  if (error) throw new Error(error.message);
  return data;
};

export const createCharge = async (charge: any) => {
  const total = (charge.amount || 0) + (charge.interest || 0);
  
  const { data, error } = await supabase
    .from("charges")
    .insert([{
      ...charge,
      total,
      status: charge.status || 'pending',
      created_at: new Date().toISOString()
    }])
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const updateCharge = async (id: string, charge: any) => {
  const updateData: any = { ...charge };
  
  if (charge.amount !== undefined || charge.interest !== undefined) {
    const currentCharge = await getChargeById(id);
    const amount = charge.amount !== undefined ? charge.amount : currentCharge.amount;
    const interest = charge.interest !== undefined ? charge.interest : (currentCharge.interest || 0);
    updateData.total = amount + interest;
  }
  
  const { data, error } = await supabase
    .from("charges")
    .update(updateData)
    .eq("id", id)
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const deleteCharge = async (id: string) => {
  const { error } = await supabase
    .from("charges")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);
  
  if (error) throw new Error(error.message);
  return true;
};

export const generateMonthlyCharges = async (period: string, amount: number, dueDate: string) => {
  const { data: properties, error: propError } = await supabase
    .from("properties")
    .select("id")
    .eq("active", true);
  
  if (propError) throw new Error(propError.message);
  if (!properties || properties.length === 0) {
    return { count: 0, message: "No hay propiedades activas" };
  }
  
  const charges = properties.map((prop: any) => ({
    property_id: prop.id,
    period,
    concept: `Gasto común ${period}`,
    amount,
    interest: 0,
    total: amount,
    status: 'pending',
    due_date: dueDate
  }));
  
  const { data, error } = await supabase
    .from("charges")
    .insert(charges)
    .select();
  
  if (error) throw new Error(error.message);
  return { count: data ? data.length : 0, charges: data };
};

export const getChargesByProperty = async (propertyId: string) => {
  const { data, error } = await supabase
    .from("charges")
    .select(`
      *,
      payment_details(
        amount,
        payments(payment_date, method, status)
      )
    `)
    .eq("property_id", propertyId)
    .is("deleted_at", null)
    .order("period", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const applyInterest = async (chargeId: string, rate: number = 0.02) => {
  const charge = await getChargeById(chargeId);
  if (!charge || charge.status === 'paid') {
    throw new Error("Cobro no encontrado o ya está pagado");
  }
  
  const interest = Math.round(charge.amount * rate * 100) / 100;
  const total = charge.amount + interest;
  
  return await updateCharge(chargeId, { 
    interest, 
    total,
    status: charge.status === 'pending' ? 'overdue' : charge.status
  });
};

export const getPendingCharges = async () => {
  const { data, error } = await supabase
    .from("charges")
    .select(`
      *,
      properties!inner(
        unit_number,
        tower,
        owners!inner(full_name, rut)
      )
    `)
    .in("status", ['pending', 'partial', 'overdue'])
    .is("deleted_at", null)
    .order("due_date", { ascending: true });
  
  if (error) throw new Error(error.message);
  return data;
};

export const getOverdueCharges = async () => {
  const today = new Date().toISOString().split('T')[0];
  
  const { data, error } = await supabase
    .from("charges")
    .select(`
      *,
      properties!inner(
        unit_number,
        tower,
        owners!inner(full_name, rut)
      )
    `)
    .lt("due_date", today)
    .in("status", ['pending', 'partial'])
    .is("deleted_at", null)
    .order("due_date", { ascending: true });
  
  if (error) throw new Error(error.message);
  return data;
};

export const recalculateTotals = async () => {
  const { data, error } = await supabase
    .from("charges")
    .select("id, amount, interest")
    .is("deleted_at", null);
  
  if (error) throw new Error(error.message);
  if (!data) return { updated: 0 };
  
  let updated = 0;
  for (const charge of data) {
    const total = (charge.amount || 0) + (charge.interest || 0);
    await supabase
      .from("charges")
      .update({ total })
      .eq("id", charge.id);
    updated++;
  }
  
  return { updated };
};

export const getChargesSummary = async () => {
  const { data, error } = await supabase
    .from("charges")
    .select("status, total")
    .is("deleted_at", null);
  
  if (error) throw new Error(error.message);
  
  const summary = {
    total: 0,
    pending: 0,
    partial: 0,
    paid: 0,
    overdue: 0,
    count: data?.length || 0
  };
  
  data?.forEach((charge: any) => {
    summary.total += charge.total || 0;
    summary[charge.status] += charge.total || 0;
  });
  
  return summary;
};
