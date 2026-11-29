import { Router } from 'express';
import * as ownersController from '../controllers/ownersController.js';
import { handle } from '../http/handlers.js';
import { getPersonArchives } from '../services/personArchivesService.js';

const router = Router();
router.get('/', ownersController.getOwners);
router.get('/archives', handle(() => getPersonArchives('owner')));
router.get('/:rut', ownersController.getOwner);
router.post('/', ownersController.createOwner);
router.put('/:rut', ownersController.updateOwner);
router.delete('/:rut', ownersController.deleteOwner);
export default router;
