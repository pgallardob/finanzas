import { Router } from "express";
import * as payslipsController from "../controllers/payslipsController.js";

const router = Router();

router.get("/", payslipsController.getPayslips);
router.get("/summary", payslipsController.getPayslipsSummary);
router.get("/employee/:employeeRut", payslipsController.getPayslipsByEmployee);
router.get("/:id", payslipsController.getPayslip);
router.get("/:id/pdf", payslipsController.getPayslipPdf);
router.post("/generate", payslipsController.generateMonthlyPayslips);
router.post("/", payslipsController.createPayslip);
router.put("/:id", payslipsController.updatePayslip);
router.delete("/:id", payslipsController.deletePayslip);

export default router;
