import { Router } from 'express';
import { db } from '../config/database.js';
import { handle } from '../http/handlers.js';
const router: ReturnType<typeof Router> = Router();
router.get('/', handle(() => db.query('SELECT * FROM expense_categories ORDER BY name')));
export default router;
