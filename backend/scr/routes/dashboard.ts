import { Router } from "express";
import * as dashboardController from "../controllers/dashboardController.js";

const router = Router();

router.get("/kpis", dashboardController.getDashboardKPIs);
router.get("/chart/monthly", dashboardController.getMonthlyChart);
router.get("/chart/charges", dashboardController.getChargeStatusChart);
router.get("/activity", dashboardController.getRecentActivity);
router.get("/alerts", dashboardController.getAlerts);

export default router;
