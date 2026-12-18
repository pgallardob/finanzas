import { Router } from 'express';
import multer from 'multer';
import { HttpError } from '../http/errors.js';
import { uploadFile } from '../services/uploadService.js';
import { requestOperation } from '../http/operation.js';
import { requireDocumentStorage } from '../config/documentStorage.js';

const router: ReturnType<typeof Router> = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2, fieldSize: 100 } });
router.post('/', (_req, _res, next) => { requireDocumentStorage(); next(); }, upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'No se recibió un archivo');
  const result = await uploadFile(req.file, req.body.folder ?? 'general');
  const replayed = requestOperation()?.replayed === true;
  if (replayed) res.setHeader('Idempotency-Replayed', 'true');
  res.status(201).json({ success: true, ...result, ...(replayed ? { idempotencyReplayed: true } : {}) });
});
export default router;
