import { handle, text } from '../http/handlers.js';
import * as service from '../services/chargesService.js';
import { checkCommonCharge, checkCommonChargeProperty, explicitInterestRate, selectedCommonChargeProperties } from '../services/commonChargesPolicy.js';
export const getCharges = handle(req => req.query.property_id === undefined ? service.getAllCharges()
  : service.getChargesByProperty(text(req.query.property_id, 'Propiedad')));
export const getCharge = handle(req => service.getChargeById(req.params.id));
export const createCharge = handle(async req => {
  await checkCommonChargeProperty(req.body?.property_id);
  return service.createCharge(req.body);
}, 201);
export const updateCharge = handle(async req => {
  await checkCommonCharge(req.params.id);
  return service.updateCharge(req.params.id, req.body);
});
export const deleteCharge = handle(async req => {
  await checkCommonCharge(req.params.id);
  return service.deleteCharge(req.params.id);
});
export const generateMonthlyCharges = handle(async req => service.generateMonthlyCharges(req.body?.period, req.body?.amount, req.body?.dueDate,
  await selectedCommonChargeProperties(req.body?.property_ids)));
export const getChargesByProperty = handle(req => service.getChargesByProperty(req.params.propertyId));
export const applyInterest = handle(async req => {
  const rate = explicitInterestRate(req.body?.interestRate);
  await checkCommonCharge(req.params.id);
  return service.applyInterest(req.params.id, rate);
});
export const getPendingCharges = handle(() => service.getPendingCharges());
export const getOverdueCharges = handle(() => service.getOverdueCharges());
export const recalculateChargeTotals = handle(() => service.recalculateTotals());
export const getChargesSummary = handle(() => service.getChargesSummary());
