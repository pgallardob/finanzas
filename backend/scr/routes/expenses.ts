import { Router } from "express";
import * as expensesController from "../controllers/expensesController.js";

const router = Router();

router.get("/", expensesController.getExpenses);
router.get("/pending", expensesController.getPendingExpenses);
router.get("/summary", expensesController.getExpensesSummary);
router.get("/provider/:providerRut", expensesController.getExpensesByProvider);
router.get("/category/:categoryId", expensesController.getExpensesByCategory);
router.get("/:id", expensesController.getExpense);
router.post("/", expensesController.createExpense);
router.put("/:id/approve", expensesController.approveExpense);
router.put("/:id/pay", expensesController.payExpense);
router.put("/:id", expensesController.updateExpense);
router.delete("/:id", expensesController.deleteExpense);

export default router;
