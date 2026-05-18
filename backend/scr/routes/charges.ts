import { Router } from "express";
import * as chargesController from "../controllers/chargesController.js";

const router = Router();

router.get("/", chargesController.getCharges);
router.get("/pending", chargesController.getPendingCharges);
router.get("/overdue", chargesController.getOverdueCharges);
router.get("/summary", chargesController.getChargesSummary);
router.post("/generate", chargesController.generateMonthlyCharges);
router.post("/recalculate", chargesController.recalculateChargeTotals);
router.get("/property/:propertyId", chargesController.getChargesByProperty);
router.get("/:id", chargesController.getCharge);
router.post("/:id/interest", chargesController.applyInterest);
router.post("/", chargesController.createCharge);
router.put("/:id", chargesController.updateCharge);
router.delete("/:id", chargesController.deleteCharge);

export default router;
