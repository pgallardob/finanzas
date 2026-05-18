import { supabase } from "../config/supabase.js";

export interface Property {
  unit_number: string;
  tower?: string;
  floor?: number;
  owner_rut?: string;
  coefficient?: number;
  active?: boolean;
}

// Listar todas las propiedades activas
export const getAllProperties = async () => {
  const { data, error } = await supabase.from("properties").select("*, owners(*)").eq("active", true);
  if (error) throw error;
  return data;
};

// Obtener propiedad por ID
export const getPropertyById = async (id: string) => {
  const { data, error } = await supabase.from("properties").select("*, owners(*)").eq("id", id).single();
  if (error) throw error;
  return data;
};

// Verificar si existe propiedad con mismo unit_number
const checkPropertyExists = async (unit_number: string, excludeId?: string) => {
  const query = supabase.from("properties").select("id, unit_number").eq("unit_number", unit_number).eq("active", true);
  
  if (excludeId) {
    query.neq("id", excludeId);
  }
  
  const { data, error } = await query;
  if (error) throw error;
  return data && data.length > 0;
};

// Crear propiedad
export const createProperty = async (property: Property) => {
  // Validar que no exista otra propiedad con el mismo unit_number
  const exists = await checkPropertyExists(property.unit_number);
  if (exists) {
    throw new Error(`Ya existe una propiedad con el número de unidad "${property.unit_number}"`);
  }
  
  const { data, error } = await supabase.from("properties").insert([{ ...property, active: true }]).select();
  if (error) throw error;
  return data;
};

// Actualizar propiedad
export const updateProperty = async (id: string, property: Partial<Property>) => {
  // Si se está actualizando el unit_number, validar que no exista otra propiedad con ese número
  if (property.unit_number) {
    const exists = await checkPropertyExists(property.unit_number, id);
    if (exists) {
      throw new Error(`Ya existe otra propiedad con el número de unidad "${property.unit_number}"`);
    }
  }
  
  const { data, error } = await supabase.from("properties").update(property).eq("id", id).select();
  if (error) throw error;
  return data;
};

// Soft delete - marcar como inactiva
export const deleteProperty = async (id: string) => {
  const { data, error } = await supabase.from("properties").update({ active: false }).eq("id", id).select();
  if (error) throw error;
  return data;
};