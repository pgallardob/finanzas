import { Router } from 'express';
import { handle } from '../http/handlers.js';
import { requirePermission } from '../auth/middleware.js';
import * as service from '../services/portalService.js';
import { certificateFile } from '../services/certificatesService.js';
import { sendPrivateFile } from '../services/filesService.js';
import { portalDocument } from '../services/portalDocumentService.js';
const router: ReturnType<typeof Router> = Router();
const document = (kind: 'payments'|'certificates'|'receipt'|'confirmation') => async (req: import('express').Request,res: import('express').Response) => {
  const file=await portalDocument(kind,kind==='receipt'||kind==='confirmation'?String(req.params.id):undefined);
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Disposition',`inline; filename="${file.filename}"`);
  res.type('application/pdf').send(file.bytes);
};
router.get('/payments/report.pdf',requirePermission('portal.read'),document('payments'));
router.get('/payments/:id/receipt.pdf',requirePermission('portal.read'),document('receipt'));
router.get('/payments/:id/confirmation.pdf',requirePermission('portal.read'),document('confirmation'));
router.get('/certificates/report.pdf',requirePermission('portal.certificates'),document('certificates'));
router.get('/properties', requirePermission('portal.read'), handle(() => service.getMyProperties()));
router.get('/charges', requirePermission('portal.read'), handle(() => service.getMyCharges()));
router.get('/payments', requirePermission('portal.read'), handle(() => service.getMyPayments()));
router.post('/payments', requirePermission('portal.payments'), handle(req => service.submitMyPayment(req.body), 201));
router.get('/certificates', requirePermission('portal.certificates'), handle(() => service.getMyCertificates()));
router.get('/certificates/:id/download', requirePermission('portal.certificates'), async (req, res) => {
  await sendPrivateFile(res, await certificateFile(String(req.params.id), true), true);
});
export default router;
