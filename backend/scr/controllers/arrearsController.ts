import { handle, requireRecord, text } from '../http/handlers.js';
import * as service from '../services/arrearsService.js';
export const getArrears = handle(req => service.getArrears({
  minMonths: req.query.minMonths === undefined ? undefined : Number(text(req.query.minMonths, 'Meses')),
  status: req.query.status === undefined ? undefined : text(req.query.status, 'Estado'),
  sortBy: req.query.sortBy === undefined ? undefined : text(req.query.sortBy, 'Orden'),
}));
export const getArrearsByProperty = handle(async req => requireRecord(await service.getArrearsByProperty(req.params.propertyId), 'Deuda'));
export const getArrearsStats = handle(() => service.getArrearsStats());
