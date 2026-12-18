import { handle } from '../http/handlers.js';
import * as service from '../services/tenantsService.js';
export const getTenants = handle(() => service.getAllTenants());
export const getTenant = handle(req => service.getTenantByRut(req.params.rut));
export const createTenant = handle(req => service.createTenant(req.body), 201);
export const updateTenant = handle(req => service.updateTenant(req.params.rut, req.body));
export const deleteTenant = handle(req => service.deleteTenant(req.params.rut, req.body?.reason));
