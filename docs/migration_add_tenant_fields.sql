-- Migración: Agregar campos adicionales a tabla tenants
-- Ejecutar esto en Supabase SQL Editor

-- Agregar columna grupo familiar
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS family_group INTEGER DEFAULT 1;

-- Agregar columna estado (activo, arrendada, inactivo)
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'activo';

-- Verificar que las columnas se agregaron correctamente
SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'tenants';
