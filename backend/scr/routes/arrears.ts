import { Router } from 'express';
import * as arrearsController from '../controllers/arrearsController.js';

const router = Router();

// GET /api/arrears - Obtener lista de morosos
router.get('/', arrearsController.getArrears);

// GET /api/arrears/stats - Obtener estadísticas
router.get('/stats', arrearsController.getArrearsStats);

// GET /api/arrears/property/:propertyId - Obtener moroso específico
router.get('/property/:propertyId', arrearsController.getArrearsByProperty);

export default router;
