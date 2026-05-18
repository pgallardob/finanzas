import { supabase } from "../config/supabase.js";

export const getAllProviders = async () => {
  const { data, error } = await supabase
    .from("providers")
    .select("*")
    .is("deleted_at", null)
    .order("name");
  
  if (error) throw new Error(error.message);
  return data;
};

export const getProviderByRut = async (rut: string) => {
  const { data, error } = await supabase
    .from("providers")
    .select(`
      *,
      expenses(id, amount, description, expense_date, status)
    `)
    .eq("rut", rut)
    .is("deleted_at", null)
    .single();
  
  if (error) throw new Error(error.message);
  return data;
};

export const createProvider = async (provider: any) => {
  const { data, error } = await supabase
    .from("providers")
    .insert([{
      ...provider,
      active: true,
      created_at: new Date().toISOString()
    }])
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const updateProvider = async (rut: string, provider: any) => {
  const { data, error } = await supabase
    .from("providers")
    .update(provider)
    .eq("rut", rut)
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const deleteProvider = async (rut: string) => {
  const { error } = await supabase
    .from("providers")
    .update({ deleted_at: new Date().toISOString(), active: false })
    .eq("rut", rut);
  
  if (error) throw new Error(error.message);
  return true;
};

export const getProviderExpenses = async (rut: string) => {
  const { data, error } = await supabase
    .from("expenses")
    .select(`
      *,
      expense_categories(id, name)
    `)
    .eq("provider_rut", rut)
    .order("expense_date", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};
