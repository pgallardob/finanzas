import { Router } from "express";
import * as expensesController from "../controllers/expensesController.js";
import { financeDocument } from '../services/financeDocumentService.js';

const router = Router();

router.get("/", expensesController.getExpenses);
router.get("/pending", expensesController.getPendingExpenses);
router.get("/summary", expensesController.getExpensesSummary);
router.get("/provider/:providerRut", expensesController.getExpensesByProvider);
router.get("/category/:categoryId", expensesController.getExpensesByCategory);
router.get('/:id/receipt.pdf', async (req,res) => {
  const file = await financeDocument('expense',String(req.params.id));
  res.setHeader('Cache-Control','private, no-store'); res.setHeader('Content-Disposition',`inline; filename="${file.filename}"`);
  res.type('application/pdf').send(file.bytes);
});
router.get("/:id", expensesController.getExpense);
router.post("/", expensesController.createExpense);
router.post("/:id/approve", expensesController.approveExpense);
router.post("/:id/pay", expensesController.payExpense);
router.put("/:id/approve", expensesController.approveExpense);
router.put("/:id/pay", expensesController.payExpense);
router.put("/:id", expensesController.updateExpense);
router.delete("/:id", expensesController.deleteExpense);

export default router;
