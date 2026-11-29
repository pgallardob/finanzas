import { Router } from 'express';
import * as arrearsController from '../controllers/arrearsController.js';
import type { AuthMailer } from '../auth/mailer.js';
import { handle } from '../http/handlers.js';
import { getArrearsNotice, arrearsNoticePdf, sendArrearsNotice, arrearsNotificationStatus } from '../services/arrearsNoticeService.js';

export default function arrearsRoutes(mailer: AuthMailer) {
const router = Router();

// GET /api/arrears - Obtener lista de morosos
router.get('/', arrearsController.getArrears);

// GET /api/arrears/stats - Obtener estadísticas
router.get('/stats', arrearsController.getArrearsStats);

// GET /api/arrears/property/:propertyId - Obtener moroso específico
router.get('/property/:propertyId', arrearsController.getArrearsByProperty);
router.get('/property/:propertyId/notice',handle(req=>getArrearsNotice(String(req.params.propertyId),mailer)));
router.get('/property/:propertyId/notice.pdf',async(req,res)=>{
  const file=await arrearsNoticePdf(String(req.params.propertyId),typeof req.query.version==='string'?req.query.version:undefined);res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Disposition',`inline; filename="${file.filename}"`);res.type('application/pdf').send(file.bytes);
});
router.get('/property/:propertyId/notification-status',handle(req=>arrearsNotificationStatus(String(req.params.propertyId))));
router.post('/property/:propertyId/notifications',handle(req=>sendArrearsNotice(String(req.params.propertyId),req.body,mailer)));

return router;
}
