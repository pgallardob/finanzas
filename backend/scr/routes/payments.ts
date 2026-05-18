import { Router } from "express";
import * as paymentsController from "../controllers/paymentsController.js";

const router = Router();

router.get("/", paymentsController.getPayments);
router.get("/pending", paymentsController.getPendingPayments);
router.get("/summary", paymentsController.getPaymentsSummary);
router.get("/property/:propertyId", paymentsController.getPaymentsByProperty);
router.get("/:id", paymentsController.getPayment);
router.get("/:id/details", paymentsController.getPaymentDetails);
router.post("/", paymentsController.createPayment);
router.post("/:id/approve", paymentsController.approvePayment);
router.post("/:id/reject", paymentsController.rejectPayment);
router.put("/:id", paymentsController.updatePayment);
router.delete("/:id", paymentsController.deletePayment);

export default router;
