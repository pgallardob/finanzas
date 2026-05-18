import { Router } from "express";
import * as employeesController from "../controllers/employeesController.js";

const router = Router();

router.get("/", employeesController.getEmployees);
router.get("/active", employeesController.getActiveEmployees);
router.get("/:rut", employeesController.getEmployee);
router.get("/:rut/contracts", employeesController.getEmployeeContracts);
router.get("/:rut/licenses", employeesController.getEmployeeLicenses);
router.get("/:rut/history", employeesController.getEmployeeHistory);
router.get("/payrolls/:id/print", employeesController.printPayroll);
router.post("/:rut/contracts", employeesController.createContract);
router.post("/:rut/licenses", employeesController.createLicense);
router.post("/", employeesController.createEmployee);
router.put("/:rut", employeesController.updateEmployee);
router.put("/licenses/:id", employeesController.updateLicense);
router.delete("/:rut", employeesController.deleteEmployee);
router.delete("/licenses/:id", employeesController.deleteLicense);

export default router;
