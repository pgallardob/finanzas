import { Router } from "express";
import * as providersController from "../controllers/providersController.js";

const router = Router();

router.get("/", providersController.getProviders);
router.get("/:rut", providersController.getProvider);
router.get("/:rut/expenses", providersController.getProviderExpenses);
router.post("/", providersController.createProvider);
router.put("/:rut", providersController.updateProvider);
router.delete("/:rut", providersController.deleteProvider);

export default router;
