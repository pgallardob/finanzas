-- Fix para tabla payments - Agregar columna details (JSON para detalles del pago)
-- Ejecutar en Supabase SQL Editor

-- ============================================
-- TABLA: payments
-- ============================================
ALTER TABLE payments 
  ADD COLUMN IF NOT EXISTS details jsonb DEFAULT '[]'::jsonb;

-- Verificar estructura
SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'payments'
ORDER BY ordinal_position;
