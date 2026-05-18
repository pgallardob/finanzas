import { Request, Response } from "express";
import * as propertiesService from "../services/propertiesService.js";

export const getProperties = async (req: Request, res: Response) => {
  try {
    const properties = await propertiesService.getAllProperties();
    res.json({ success: true, data: properties });
  } catch (error) {
    res.status(500).json({ success: false, error: "Error al obtener propiedades" });
  }
};

export const getProperty = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const property = await propertiesService.getPropertyById(id);
    res.json({ success: true, data: property });
  } catch (error) {
    res.status(500).json({ success: false, error: "Error al obtener propiedad" });
  }
};

export const createProperty = async (req: Request, res: Response) => {
  try {
    const newProperty = await propertiesService.createProperty(req.body);
    res.status(201).json({ success: true, data: newProperty });
  } catch (error: any) {
    // Si es error de validación de duplicado, retornar 409 Conflict
    if (error.message?.includes('Ya existe')) {
      res.status(409).json({ success: false, error: error.message });
      return;
    }
    console.error('Error al crear propiedad:', error);
    res.status(500).json({ success: false, error: "Error al crear propiedad" });
  }
};

export const updateProperty = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const updatedProperty = await propertiesService.updateProperty(id, req.body);
    res.json({ success: true, data: updatedProperty });
  } catch (error: any) {
    // Si es error de validación de duplicado, retornar 409 Conflict
    if (error.message?.includes('Ya existe')) {
      res.status(409).json({ success: false, error: error.message });
      return;
    }
    console.error('Error al actualizar propiedad:', error);
    res.status(500).json({ success: false, error: "Error al actualizar propiedad" });
  }
};

export const deleteProperty = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const deletedProperty = await propertiesService.deleteProperty(id);
    res.json({ success: true, data: deletedProperty });
  } catch (error) {
    res.status(500).json({ success: false, error: "Error al eliminar propiedad" });
  }
};