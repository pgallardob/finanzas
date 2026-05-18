import { Request, Response } from "express";
import * as tenantsService from "../services/tenantsService.js";

export const getTenants = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/tenants - Obteniendo arrendatarios...');
    const tenants = await tenantsService.getAllTenants();
    console.log(`✅ ${tenants?.length || 0} arrendatarios encontrados`);
    res.json({ success: true, data: tenants });
  } catch (error: any) {
    console.error('❌ Error en getTenants:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener arrendatarios" });
  }
};

export const getTenant = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    console.log(`GET /api/tenants/${rut} - Buscando arrendatario...`);
    const tenant = await tenantsService.getTenantByRut(rut);
    console.log('✅ Arrendatario encontrado:', tenant);
    res.json({ success: true, data: tenant });
  } catch (error: any) {
    console.error('❌ Error en getTenant:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener arrendatario" });
  }
};

export const createTenant = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/tenants - Creando arrendatario:', req.body);
    const newTenant = await tenantsService.createTenant(req.body);
    console.log('✅ Arrendatario creado:', newTenant);
    res.status(201).json({ success: true, data: newTenant });
  } catch (error: any) {
    console.error('❌ Error en createTenant:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear arrendatario" });
  }
};

export const updateTenant = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    console.log(`PUT /api/tenants/${rut} - Actualizando:`, req.body);
    const updatedTenant = await tenantsService.updateTenant(rut, req.body);
    console.log('✅ Arrendatario actualizado:', updatedTenant);
    res.json({ success: true, data: updatedTenant });
  } catch (error: any) {
    console.error('❌ Error en updateTenant:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar arrendatario" });
  }
};

export const deleteTenant = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    console.log(`DELETE /api/tenants/${rut} - Eliminando...`);
    const deletedTenant = await tenantsService.deleteTenant(rut);
    console.log('✅ Arrendatario eliminado:', deletedTenant);
    res.json({ success: true, data: deletedTenant });
  } catch (error: any) {
    console.error('❌ Error en deleteTenant:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar arrendatario" });
  }
};
