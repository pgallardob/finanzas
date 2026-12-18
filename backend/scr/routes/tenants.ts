import { Router } from "express";
import * as tenantsController from "../controllers/tenantsController.js";
import { handle } from '../http/handlers.js';
import { getPersonArchives } from '../services/personArchivesService.js';

const router: ReturnType<typeof Router> = Router();

router.get("/", tenantsController.getTenants);
router.get('/archives', handle(() => getPersonArchives('tenant')));
router.get("/:rut", tenantsController.getTenant);
router.post("/", tenantsController.createTenant);
router.put("/:rut", tenantsController.updateTenant);
router.delete("/:rut", tenantsController.deleteTenant);

export default router;
