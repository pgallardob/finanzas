import { handle, text } from '../http/handlers.js';
import * as service from '../services/dashboardService.js';
export const getDashboardKPIs = handle(() => service.getKPIs());
export const getMonthlyChart = handle(req => service.getMonthlyData(req.query.year === undefined ? undefined : text(req.query.year, 'Año')));
export const getChargeStatusChart = handle(() => service.getChargeStatusData());
export const getRecentActivity = handle(() => service.getRecentActivity());
export const getAlerts = handle(() => service.getAlerts());
export const getExpenseCategoryChart = handle(() => service.getExpenseCategoryData());
export const getDebtChart = handle(() => service.getDebtDistribution());
