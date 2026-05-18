import { Request, Response } from \
express\;
import * as ownersService from \../services/ownersService.js\;

export const getOwners = async (req: Request, res: Response) => {
  try {
    const owners = await ownersService.getAllOwners();
    res.json({ success: true, data: owners });
  } catch (error) {
    res.status(500).json({ success: false, error: \Error
al
obtener
propietarios\ });
  }
};

export const getOwner = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    const owner = await ownersService.getOwnerByRut(rut);
    res.json({ success: true, data: owner });
  } catch (error) {
    res.status(500).json({ success: false, error: \Error
al
obtener
propietario\ });
  }
};

export const createOwner = async (req: Request, res: Response) => {
  try {
    const newOwner = await ownersService.createOwner(req.body);
    res.status(201).json({ success: true, data: newOwner });
  } catch (error) {
    res.status(500).json({ success: false, error: \Error
al
crear
propietario\ });
  }
};

export const updateOwner = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    const updatedOwner = await ownersService.updateOwner(rut, req.body);
    res.json({ success: true, data: updatedOwner });
  } catch (error) {
    res.status(500).json({ success: false, error: \Error
al
actualizar
propietario\ });
  }
};

export const deleteOwner = async (req: Request, res: Response) => {
  try {
    const rut = req.params.rut as string;
    const deletedOwner = await ownersService.deleteOwner(rut);
    res.json({ success: true, data: deletedOwner });
  } catch (error) {
    res.status(500).json({ success: false, error: \Error
al
eliminar
propietario\ });
  }
};
