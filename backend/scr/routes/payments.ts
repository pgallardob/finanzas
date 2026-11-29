import { Router } from "express";
import * as paymentsController from "../controllers/paymentsController.js";
import { financeDocument } from '../services/financeDocumentService.js';

const router = Router();

router.get("/", paymentsController.getPayments);
router.get("/pending", paymentsController.getPendingPayments);
router.get("/summary", paymentsController.getPaymentsSummary);
router.get("/property/:propertyId", paymentsController.getPaymentsByProperty);
router.get('/:id/confirmation.pdf', async (req,res) => {
  const file=await financeDocument('payment_confirmation',String(req.params.id));res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Disposition',`inline; filename="${file.filename}"`);res.type('application/pdf').send(file.bytes);
});
router.get('/:id/receipt.pdf', async (req,res) => {
  const file = await financeDocument('payment',String(req.params.id));
  res.setHeader('Cache-Control','private, no-store'); res.setHeader('Content-Disposition',`inline; filename="${file.filename}"`);
  res.type('application/pdf').send(file.bytes);
});
router.get("/:id", paymentsController.getPayment);
router.get("/:id/details", paymentsController.getPaymentDetails);
router.post("/", paymentsController.createPayment);
router.post("/:id/approve", paymentsController.approvePayment);
router.post("/:id/reject", paymentsController.rejectPayment);
router.put("/:id", paymentsController.updatePayment);
router.delete("/:id", paymentsController.deletePayment);

export default router;
