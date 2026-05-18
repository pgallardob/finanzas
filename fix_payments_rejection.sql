-- Fix para tabla payments - Agregar columna rejection_reason
-- Ejecutar en Supabase SQL Editor

-- ============================================
-- TABLA: payments
-- ============================================
ALTER TABLE payments 
  ADD COLUMN IF NOT EXISTS rejection_reason text;

-- Verificar estructura
SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'payments'
ORDER BY ordinal_position;
