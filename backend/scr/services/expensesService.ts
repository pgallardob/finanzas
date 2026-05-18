import { supabase } from "../config/supabase.js";

export const getAllExpenses = async () => {
  const { data, error } = await supabase
    .from("expenses")
    .select(`
      *,
      providers(rut, name),
      expense_categories(id, name)
    `)
    .order("expense_date", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const getExpenseById = async (id: string) => {
  const { data, error } = await supabase
    .from("expenses")
    .select(`
      *,
      providers(rut, name, email, phone),
      expense_categories(id, name)
    `)
    .eq("id", id)
    .single();
  
  if (error) throw new Error(error.message);
  return data;
};

export const createExpense = async (expense: any) => {
  const { data, error } = await supabase
    .from("expenses")
    .insert([{
      ...expense,
      status: 'pending',
      created_at: new Date().toISOString()
    }])
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const updateExpense = async (id: string, expense: any) => {
  const updateData = { ...expense, updated_at: new Date().toISOString() };
  
  const { data, error } = await supabase
    .from("expenses")
    .update(updateData)
    .eq("id", id)
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const deleteExpense = async (id: string) => {
  const { error } = await supabase
    .from("expenses")
    .delete()
    .eq("id", id);
  
  if (error) throw new Error(error.message);
  return true;
};

export const approveExpense = async (id: string) => {
  const { data, error } = await supabase
    .from("expenses")
    .update({ status: 'approved', updated_at: new Date().toISOString() })
    .eq("id", id)
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const payExpense = async (id: string) => {
  const { data, error } = await supabase
    .from("expenses")
    .update({ status: 'paid', updated_at: new Date().toISOString() })
    .eq("id", id)
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const getExpensesByProvider = async (providerRut: string) => {
  const { data, error } = await supabase
    .from("expenses")
    .select(`
      *,
      expense_categories(id, name)
    `)
    .eq("provider_rut", providerRut)
    .order("expense_date", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const getExpensesByCategory = async (categoryId: string) => {
  const { data, error } = await supabase
    .from("expenses")
    .select(`
      *,
      providers(rut, name)
    `)
    .eq("category_id", categoryId)
    .order("expense_date", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const getExpensesSummary = async () => {
  const { data, error } = await supabase
    .from("expenses")
    .select("status, amount");
  
  if (error) throw new Error(error.message);
  
  const summary = {
    total: 0,
    pending: 0,
    approved: 0,
    paid: 0,
    count: data?.length || 0
  };
  
  data?.forEach((expense: any) => {
    summary.total += expense.amount || 0;
    summary[expense.status] += expense.amount || 0;
  });
  
  return summary;
};

export const getPendingExpenses = async () => {
  const { data, error } = await supabase
    .from("expenses")
    .select(`
      *,
      providers(rut, name),
      expense_categories(id, name)
    `)
    .in("status", ['pending', 'approved'])
    .order("expense_date", { ascending: true });
  
  if (error) throw new Error(error.message);
  return data;
};
