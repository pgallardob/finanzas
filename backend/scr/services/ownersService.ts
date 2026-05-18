import { supabase } from "../config/supabase.js";

export interface Owner {
  rut: string;
  full_name: string;
  email?: string;
  phone?: string;
  address?: string;
  active?: boolean;
}

export const getAllOwners = async () => {
  const { data, error } = await supabase.from("owners").select("*").eq("active", true);
  if (error) throw error;
  return data;
};

export const getOwnerByRut = async (rut: string) => {
  const { data, error } = await supabase.from("owners").select("*").eq("rut", rut).single();
  if (error) throw error;
  return data;
};

export const createOwner = async (owner: Owner) => {
  const { data, error } = await supabase.from("owners").insert([{ ...owner, active: true }]).select();
  if (error) throw error;
  return data;
};

export const updateOwner = async (rut: string, owner: Partial<Owner>) => {
  const { data, error } = await supabase.from("owners").update(owner).eq("rut", rut).select();
  if (error) throw error;
  return data;
};

export const deleteOwner = async (rut: string) => {
  // Soft delete - marcar como inactivo
  const { data, error } = await supabase.from("owners").update({ active: false }).eq("rut", rut).select();
  if (error) throw error;
  return data;
};