import { Router } from "express";
import * as service from "../services/employeeDocumentsService.js";
import { supabase } from "../config/supabase.js";

const router = Router();

// LIQUIDACIONES
router.get("/:rut/payrolls", async (req, res) => {
  try {
    const data = await service.getEmployeePayrolls(req.params.rut);
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post("/:rut/payrolls", async (req, res) => {
  try {
    const payroll = { ...req.body, employee_rut: req.params.rut };
    const data = await service.createPayroll(payroll);
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete("/payrolls/:id", async (req, res) => {
  try {
    await service.deletePayroll(req.params.id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put("/payrolls/:id", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("employee_payrolls")
      .update(req.body)
      .eq("id", req.params.id)
      .select();
    if (error) throw error;
    res.json({ success: true, data: data?.[0] });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// CONTRATOS
router.get("/:rut/contracts", async (req, res) => {
  try {
    const data = await service.getEmployeeContracts(req.params.rut);
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post("/:rut/contracts", async (req, res) => {
  try {
    const contract = { ...req.body, employee_rut: req.params.rut };
    const data = await service.createContract(contract);
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// LICENCIAS
router.get("/:rut/licenses", async (req, res) => {
  try {
    const data = await service.getEmployeeLicenses(req.params.rut);
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post("/:rut/licenses", async (req, res) => {
  try {
    const license = { ...req.body, employee_rut: req.params.rut };
    const data = await service.createLicense(license);
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put("/contracts/:id", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("employee_contracts")
      .update(req.body)
      .eq("id", req.params.id)
      .select();
    if (error) throw error;
    res.json({ success: true, data: data?.[0] });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put("/licenses/:id", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("employee_licenses")
      .update(req.body)
      .eq("id", req.params.id)
      .select();
    if (error) throw error;
    res.json({ success: true, data: data?.[0] });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
