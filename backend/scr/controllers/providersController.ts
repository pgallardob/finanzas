import { Request, Response } from "express";
import * as providersService from "../services/providersService.js";

export const getProviders = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/providers - Obteniendo proveedores...');
    const providers = await providersService.getAllProviders();
    console.log(`✅ ${providers?.length || 0} proveedores encontrados`);
    res.json({ success: true, data: providers });
  } catch (error: any) {
    console.error('❌ Error en getProviders:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener proveedores" });
  }
};

export const getProvider = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`GET /api/providers/${rut} - Obteniendo proveedor...`);
    const provider = await providersService.getProviderByRut(rut);
    if (!provider) {
      return res.status(404).json({ success: false, error: "Proveedor no encontrado" });
    }
    console.log('✅ Proveedor encontrado:', provider);
    res.json({ success: true, data: provider });
  } catch (error: any) {
    console.error('❌ Error en getProvider:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener proveedor" });
  }
};

export const createProvider = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/providers - Creando proveedor:', req.body);
    const newProvider = await providersService.createProvider(req.body);
    console.log('✅ Proveedor creado:', newProvider);
    res.status(201).json({ success: true, data: newProvider });
  } catch (error: any) {
    console.error('❌ Error en createProvider:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear proveedor" });
  }
};

export const updateProvider = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`PUT /api/providers/${rut} - Actualizando proveedor:`, req.body);
    const updatedProvider = await providersService.updateProvider(rut, req.body);
    if (!updatedProvider) {
      return res.status(404).json({ success: false, error: "Proveedor no encontrado" });
    }
    console.log('✅ Proveedor actualizado:', updatedProvider);
    res.json({ success: true, data: updatedProvider });
  } catch (error: any) {
    console.error('❌ Error en updateProvider:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar proveedor" });
  }
};

export const deleteProvider = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`DELETE /api/providers/${rut} - Eliminando proveedor...`);
    const deleted = await providersService.deleteProvider(rut);
    if (!deleted) {
      return res.status(404).json({ success: false, error: "Proveedor no encontrado" });
    }
    console.log('✅ Proveedor eliminado (soft delete)');
    res.json({ success: true, message: "Proveedor eliminado correctamente" });
  } catch (error: any) {
    console.error('❌ Error en deleteProvider:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar proveedor" });
  }
};

export const getProviderExpenses = async (req: Request, res: Response) => {
  try {
    const { rut } = req.params;
    console.log(`GET /api/providers/${rut}/expenses - Egresos del proveedor...`);
    const expenses = await providersService.getProviderExpenses(rut);
    res.json({ success: true, data: expenses });
  } catch (error: any) {
    console.error('❌ Error en getProviderExpenses:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener egresos" });
  }
};
