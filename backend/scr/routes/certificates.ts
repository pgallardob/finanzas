import { Router } from 'express';
import { handle } from '../http/handlers.js';
import { requireAnyPermission, requirePermission } from '../auth/middleware.js';
import * as service from '../services/certificatesService.js';
import { sendPrivateFile } from '../services/filesService.js';
const router: ReturnType<typeof Router> = Router();
router.get('/', requirePermission('certificates.read'), handle(() => service.getCertificates()));
router.post('/', requireAnyPermission('certificates.manage', 'certificates.financial'), handle(req => service.createCertificate(req.body), 201));
router.post('/:id/revoke', requireAnyPermission('certificates.manage', 'certificates.financial'), handle(req => service.revokeCertificate(req.params.id)));
router.get('/:id/download', requirePermission('certificates.read'), async (req, res) => {
  await sendPrivateFile(res, await service.certificateFile(String(req.params.id)), true);
});
export default router;
