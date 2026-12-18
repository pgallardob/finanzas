import { handle } from '../http/handlers.js';
import * as service from '../services/providersService.js';
export const getProviders = handle(() => service.getAllProviders());
export const getProvider = handle(req => service.getProviderByRut(req.params.rut));
export const createProvider = handle(req => service.createProvider(req.body), 201);
export const updateProvider = handle(req => service.updateProvider(req.params.rut, req.body));
export const deleteProvider = handle(req => service.deleteProvider(req.params.rut));
export const getProviderExpenses = handle(req => service.getProviderExpenses(req.params.rut));
