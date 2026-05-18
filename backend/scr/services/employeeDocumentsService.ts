import { supabase } from "../config/supabase.js";

// LIQUIDACIONES
export const getEmployeePayrolls = async (employeeRut: string) => {
  const { data, error } = await supabase
    .from("employee_payrolls")
    .select("*")
    .eq("employee_rut", employeeRut)
    .order("period", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
};

export const createPayroll = async (payroll: any) => {
  const { data, error } = await supabase
    .from("employee_payrolls")
    .insert([payroll])
    .select();
  if (error) throw new Error(error.message);
  return data?.[0];
};

export const deletePayroll = async (id: string) => {
  const { error } = await supabase.from("employee_payrolls").delete().eq("id", id);
  if (error) throw new Error(error.message);
};

// CONTRATOS
export const getEmployeeContracts = async (employeeRut: string) => {
  const { data, error } = await supabase
    .from("employee_contracts")
    .select("*")
    .eq("employee_rut", employeeRut)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
};

export const createContract = async (contract: any) => {
  const { data, error } = await supabase
    .from("employee_contracts")
    .insert([contract])
    .select();
  if (error) throw new Error(error.message);
  return data?.[0];
};

// LICENCIAS
export const getEmployeeLicenses = async (employeeRut: string) => {
  const { data, error } = await supabase
    .from("employee_licenses")
    .select("*")
    .eq("employee_rut", employeeRut)
    .order("start_date", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
};

export const createLicense = async (license: any) => {
  const { data, error } = await supabase
    .from("employee_licenses")
    .insert([license])
    .select();
  if (error) throw new Error(error.message);
  return data?.[0];
};

// SUBIR ARCHIVO A STORAGE
export const uploadFile = async (file: any, folder: string) => {
  const fileName = `${folder}/${Date.now()}_${file.name}`;
  const { error } = await supabase.storage
    .from("employee-documents")
    .upload(fileName, file);
  if (error) throw new Error(error.message);
  
  const { data } = supabase.storage
    .from("employee-documents")
    .getPublicUrl(fileName);
  return data.publicUrl;
};
