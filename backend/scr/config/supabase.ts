import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ ERROR: Variables de entorno faltantes:');
  if (!supabaseUrl) console.error('   - SUPABASE_URL no está definida');
  if (!supabaseKey) console.error('   - SUPABASE_SERVICE_ROLE_KEY no está definida');
  console.error('   Crea un archivo .env en la carpeta backend con estas variables.');
  process.exit(1);
}

export const supabase = createClient(supabaseUrl, supabaseKey);