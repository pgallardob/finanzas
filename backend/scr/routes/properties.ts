import { Router } from "express";
import * as propertiesController from "../controllers/propertiesController.js";

const router: ReturnType<typeof Router> = Router();

router.get("/", propertiesController.getProperties);         // GET /properties
router.get("/:id", propertiesController.getProperty);       // GET /properties/:id
router.post("/", propertiesController.createProperty);      // POST /properties
router.put("/:id", propertiesController.updateProperty);    // PUT /properties/:id
router.delete("/:id", propertiesController.deleteProperty); // DELETE /properties/:id

export default router;