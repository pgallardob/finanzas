import { Router } from "express";
import * as employeesController from "../controllers/employeesController.js";
import { handle } from '../http/handlers.js';
import * as labor from '../services/employeeLaborService.js';
import { renderContractDraft } from '../services/employeeContractTemplates.js';

const router = Router();
router.get('/labor-capabilities', handle(() => labor.getLaborCapabilities()));
router.get('/contract-drafts/:id/document', async (req, res) => {
  const document = await labor.getContractDraft(req.params.id);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox allow-modals");
  res.type('html').send(renderContractDraft(document));
});
router.delete('/vacations/:id', handle(req => labor.cancelVacation(req.params.id)));
router.get('/:rut/contract-drafts', handle(req => labor.getContractDrafts(req.params.rut)));
router.post('/:rut/contract-drafts', handle(req => labor.createContractDraft(req.params.rut, req.body), 201));
router.get('/:rut/replacements', handle(req => labor.getReplacements(req.params.rut, req.query)));
router.get('/:rut/vacations', handle(req => labor.getVacations(req.params.rut)));
router.post('/:rut/vacations', handle(req => labor.createVacation(req.params.rut, req.body), 201));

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
