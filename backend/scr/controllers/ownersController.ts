import { handle } from '../http/handlers.js';
import * as service from '../services/ownersService.js';
export const getOwners = handle(() => service.getAllOwners());
export const getOwner = handle(req => service.getOwnerByRut(req.params.rut));
export const createOwner = handle(req => service.createOwner(req.body), 201);
export const updateOwner = handle(req => service.updateOwner(req.params.rut, req.body));
export const deleteOwner = handle(req => service.deleteOwner(req.params.rut, req.body?.reason));
