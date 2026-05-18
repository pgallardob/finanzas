import { Router } from "express";
import multer from "multer";
import * as uploadService from "../services/uploadService.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage() });

router.post("/", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: "No file uploaded" });
    }
    
    const folder = req.body.folder || "general";
    const result = await uploadService.uploadFile(req.file, folder);
    
    res.json({ success: true, fileUrl: result.fileUrl, fileName: result.fileName });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
