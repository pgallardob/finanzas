import { Router } from "express";
import * as chargesController from "../controllers/chargesController.js";
import { currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';

const router = Router();
router.use((req, _res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && currentUser().role !== 'super_admin') {
    throw new HttpError(403, 'Solo el superadmin puede cargar o modificar los valores de Gastos Comunes');
  }
  next();
});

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
