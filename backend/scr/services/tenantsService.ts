import { supabase } from "../config/supabase.js";

export interface Tenant {
  rut: string;
  full_name: string;
  phone?: string;
  email?: string;
  family_group?: number;
  status?: 'activo' | 'arrendada' | 'inactivo';
  active?: boolean;
}

// Listar todos los arrendatarios activos
export const getAllTenants = async () => {
  const { data, error } = await supabase.from("tenants").select("*").eq("active", true);
  if (error) throw error;
  return data;
};

// Obtener arrendatario por RUT
export const getTenantByRut = async (rut: string) => {
  const { data, error } = await supabase.from("tenants").select("*").eq("rut", rut).single();
  if (error) throw error;
  return data;
};

// Crear arrendatario
export const createTenant = async (tenant: Tenant) => {
  const { data, error } = await supabase.from("tenants").insert([{ ...tenant, active: true }]).select();
  if (error) throw error;
  return data;
};

// Actualizar arrendatario
export const updateTenant = async (rut: string, tenant: Partial<Tenant>) => {
  const { data, error } = await supabase.from("tenants").update(tenant).eq("rut", rut).select();
  if (error) throw error;
  return data;
};

// Soft delete - marcar como inactivo
export const deleteTenant = async (rut: string) => {
  const { data, error } = await supabase.from("tenants").update({ active: false }).eq("rut", rut).select();
  if (error) throw error;
  return data;
};
