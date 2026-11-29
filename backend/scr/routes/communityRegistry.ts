import { Router } from 'express';
import { handle } from '../http/handlers.js';
import { listCommunities, saveRegisteredCommunity } from '../services/communityRegistryService.js';
import { prepareCommunity } from '../services/communityProvisioningService.js';

const router = Router();
router.get('/', handle(() => listCommunities()));
router.post('/', handle(req => saveRegisteredCommunity(req.body), 201));
router.put('/:id', handle(req => saveRegisteredCommunity(req.body, req.params.id)));
router.post('/:id/prepare', handle(req => prepareCommunity(req.params.id)));
export default router;
