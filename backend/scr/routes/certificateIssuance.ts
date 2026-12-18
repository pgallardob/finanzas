import { Router } from 'express';
import { handle } from '../http/handlers.js';
import { HttpError } from '../http/errors.js';
import * as service from '../services/certificateIssuanceService.js';
import multer from 'multer';
import { requireUsersManager } from '../services/usersService.js';
import * as signing from '../services/certificateSignatureService.js';
import * as documents from '../services/documentIssuanceService.js';
import { requireDocumentStorage } from '../config/documentStorage.js';

const router: ReturnType<typeof Router> = Router();
const signatureUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1, fields: 4, fieldSize: 2048, parts: 5 } });
router.get('/documents/catalog',handle(()=>documents.documentCatalog()));
router.post('/documents/resolve',handle(req=>documents.resolveDocument(req.body)));
router.post('/documents/request',async(req,res)=>{
  const result=await documents.requestDocument(req.body);res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Security-Policy',"sandbox; frame-ancestors 'none'");res.type('application/pdf').attachment(result.filename).send(result.bytes);
});
router.get('/signing', handle(() => signing.certificateSigningAdmin()));
router.put('/signing', (req, _res, next) => {
  requireUsersManager();
  requireDocumentStorage();
  if (!req.secure && !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '')) throw new HttpError(403, 'La carga de credenciales de firma requiere HTTPS o una conexión local segura');
  next();
}, signatureUpload.single('file'), handle(req => signing.saveCertificateSigning(req.body, req.file?.buffer)));
router.delete('/signing', handle(req => signing.disableCertificateSigning(req.body)));
router.get('/', handle(() => service.issuanceOptions()));
router.post('/lookup', handle(req => service.lookupCertificateRut(req.body)));
router.post('/request', async (req, res) => {
  const result = await service.requestCertificateRut(req.body);
  res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('Content-Security-Policy', "sandbox; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.type('application/pdf').attachment(result.filename).send(result.bytes);
});
router.get('/admin', handle(() => service.issuanceAdmin()));
router.put('/issuer', handle(req => service.saveCertificateIssuer(req.body)));
router.put('/people/:profileId', handle(req => service.saveCertificatePerson(req.params.profileId, req.body)));
router.get('/logo', async (_req, res) => {
  const file = await service.certificateLogo(); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.type(file.mime).send(file.bytes);
});
router.get('/download', async (req, res) => {
  if (Object.keys(req.query).some(key => !['type','property_id','community_id'].includes(key)) || typeof req.query.type !== 'string' || typeof req.query.property_id !== 'string') throw new HttpError(400, 'Solicitud de certificado no válida');
  const result = await service.certificateDownload(req.query.type, req.query.property_id);
  res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('Content-Security-Policy', "sandbox; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.type('application/pdf').attachment(result.filename).send(result.bytes);
});
export default router;
