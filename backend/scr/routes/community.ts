import { Router } from 'express';
import { handle } from '../http/handlers.js';
import { getCommunity, saveCommunity } from '../services/communityService.js';
const router = Router();
router.get('/', handle(() => getCommunity()));
router.put('/', handle(req => saveCommunity(req.body)));
export default router;
