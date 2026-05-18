import { Request, Response } from "express";
import * as dashboardService from "../services/dashboardService.js";

export const getDashboardKPIs = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/dashboard/kpis - Obteniendo KPIs...');
    const kpis = await dashboardService.getKPIs();
    res.json({ success: true, data: kpis });
  } catch (error: any) {
    console.error('❌ Error en getDashboardKPIs:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener KPIs" });
  }
};

export const getMonthlyChart = async (req: Request, res: Response) => {
  try {
    const { year } = req.query;
    console.log(`GET /api/dashboard/chart/monthly - Datos para gráfico mensual (${year})...`);
    const data = await dashboardService.getMonthlyData(year as string);
    res.json({ success: true, data });
  } catch (error: any) {
    console.error('❌ Error en getMonthlyChart:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener datos" });
  }
};

export const getChargeStatusChart = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/dashboard/chart/charges - Estado de cobros...');
    const data = await dashboardService.getChargeStatusData();
    res.json({ success: true, data });
  } catch (error: any) {
    console.error('❌ Error en getChargeStatusChart:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener datos" });
  }
};

export const getRecentActivity = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/dashboard/activity - Actividad reciente...');
    const activity = await dashboardService.getRecentActivity();
    res.json({ success: true, data: activity });
  } catch (error: any) {
    console.error('❌ Error en getRecentActivity:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener actividad" });
  }
};

export const getAlerts = async (req: Request, res: Response) => {
  try {
    console.log('GET /api/dashboard/alerts - Alertas...');
    const alerts = await dashboardService.getAlerts();
    res.json({ success: true, data: alerts });
  } catch (error: any) {
    console.error('❌ Error en getAlerts:', error);
    res.status(500).json({ success: false, error: error.message || "Error al obtener alertas" });
  }
};
