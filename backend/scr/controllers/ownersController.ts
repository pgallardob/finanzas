import { Request, Response } from "express";
import * as ownersService from "../services/ownersService.js";

export const getOwners = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/owners - Obteniendo propietarios...');
    const owners = await ownersService.getAllOwners();
    console.log(`✅ ${owners?.length || 0} propietarios encontrados`);
    res.json({ success: true, data: owners });
  } catch (error: any) {
    console.error('❌ Error en getOwners:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener propietarios" });
  }
};

export const getOwner = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    console.log(`GET /api/owners/${rut} - Buscando propietario...`);
    const owner = await ownersService.getOwnerByRut(rut);
    console.log('✅ Propietario encontrado:', owner);
    res.json({ success: true, data: owner });
  } catch (error: any) {
    console.error('❌ Error en getOwner:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener propietario" });
  }
};

export const createOwner = async (req: Request, res: Response) => {
  try {
    console.log('POST /api/owners - Creando propietario:', req.body);
    const newOwner = await ownersService.createOwner(req.body);
    console.log('✅ Propietario creado:', newOwner);
    res.status(201).json({ success: true, data: newOwner });
  } catch (error: any) {
    console.error('❌ Error en createOwner:', error);
    res.status(500).json({ success: false, error: error.message || "Error al crear propietario" });
  }
};

export const updateOwner = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    console.log(`PUT /api/owners/${rut} - Actualizando:`, req.body);
    const updatedOwner = await ownersService.updateOwner(rut, req.body);
    console.log('✅ Propietario actualizado:', updatedOwner);
    res.json({ success: true, data: updatedOwner });
  } catch (error: any) {
    console.error('❌ Error en updateOwner:', error);
    res.status(500).json({ success: false, error: error.message || "Error al actualizar propietario" });
  }
};

export const deleteOwner = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    console.log(`DELETE /api/owners/${rut} - Eliminando...`);
    const deletedOwner = await ownersService.deleteOwner(rut);
    console.log('✅ Propietario eliminado:', deletedOwner);
    res.json({ success: true, data: deletedOwner });
  } catch (error: any) {
    console.error('❌ Error en deleteOwner:', error);
    res.status(500).json({ success: false, error: error.message || "Error al eliminar propietario" });
  }
};