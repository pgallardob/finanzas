import { Router } from 'express';
import { handle } from '../http/handlers.js';
import * as service from '../services/employeeDocumentsService.js';

const router: ReturnType<typeof Router> = Router();
// Legacy payroll URLs intentionally use the same payslips table as the UI.
router.get('/:rut/payrolls', handle(req => service.getEmployeePayrolls(req.params.rut)));
router.post('/:rut/payrolls', handle(req => service.createPayroll({ ...req.body, employee_rut: req.params.rut }), 201));
router.put('/payrolls/:id', handle(req => service.updatePayroll(req.params.id, req.body)));
router.delete('/payrolls/:id', handle(req => service.deletePayroll(req.params.id)));
// Contract and license GET/POST routes already belong to employees.ts.
router.put('/contracts/:id', handle(req => service.updateContract(req.params.id, req.body)));
export default router;
