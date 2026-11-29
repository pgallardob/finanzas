import { handle } from '../http/handlers.js';
import { HttpError } from '../http/errors.js';
import * as service from '../services/propertiesService.js';
export const getProperties = handle(req => {
  if (req.query.include_inactive !== undefined && !['true', 'false'].includes(String(req.query.include_inactive))) throw new HttpError(400, 'Filtro de unidades no válido');
  return service.getAllProperties(req.query.include_inactive === 'true');
});
export const getProperty = handle(req => service.getPropertyById(req.params.id));
export const createProperty = handle(req => service.createProperty(req.body), 201);
export const updateProperty = handle(req => service.updateProperty(req.params.id, req.body));
export const deleteProperty = handle(req => service.deleteProperty(req.params.id));
