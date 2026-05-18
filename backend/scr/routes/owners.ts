import { Router, type Express } from "express";
import * as ownersController from "../controllers/ownersController.js";

const router: ReturnType<typeof Router> = Router();

router.get("/", ownersController.getOwners);        // GET /owners
router.get("/:rut", ownersController.getOwner);      // GET /owners/:rut
router.post("/", ownersController.createOwner);     // POST /owners
router.put("/:rut", ownersController.updateOwner);   // PUT /owners/:rut
router.delete("/:rut", ownersController.deleteOwner); // DELETE /owners/:rut

export default router;