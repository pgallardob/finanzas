import { Router } from "express";
import { supabase } from "../config/supabase.js";

const router = Router();

// GET /api/expense-categories
router.get("/", async (req, res) => {
  console.log("📥 GET /api/expense-categories - Obteniendo categorías...");
  try {
    const { data, error } = await supabase
      .from("expense_categories")
      .select("*")
      .order("name");

    if (error) {
      console.error("❌ Error Supabase:", error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ ${data?.length || 0} categorías encontradas`);
    return res.json({ success: true, data: data || [] });
  } catch (err: any) {
    console.error("❌ Error inesperado:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
