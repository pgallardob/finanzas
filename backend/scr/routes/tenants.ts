import { Router } from "express";
import * as tenantsController from "../controllers/tenantsController.js";

const router: ReturnType<typeof Router> = Router();

router.get("/", tenantsController.getTenants);
router.get("/:rut", tenantsController.getTenant);
router.post("/", tenantsController.createTenant);
router.put("/:rut", tenantsController.updateTenant);
router.delete("/:rut", tenantsController.deleteTenant);

export default router;
