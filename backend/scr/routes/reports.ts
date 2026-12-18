import { Router } from 'express';
import { handle } from '../http/handlers.js';
import { HttpError } from '../http/errors.js';
import { getReportCatalog, getRecordReport } from '../services/reportRecordsService.js';

const router = Router();
router.use((req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD, OPTIONS');
    throw new HttpError(405, 'Los reportes son solo de consulta');
  }
  next();
});
router.get('/catalog', handle(() => getReportCatalog()));
router.get('/records/:type', handle(req => getRecordReport(req.params.type, req.query)));
export default router;
