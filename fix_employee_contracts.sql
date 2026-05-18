-- Agregar columnas faltantes a employee_contracts y employee_licenses
-- Ejecutar en Supabase SQL Editor

-- ============================================
-- TABLA: employee_contracts
-- ============================================
ALTER TABLE employee_contracts 
  ADD COLUMN IF NOT EXISTS contract_type text,
  ADD COLUMN IF NOT EXISTS file_name text,
  ADD COLUMN IF NOT EXISTS file_url text,
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'active';

-- Migrar datos de contract_url a file_url si existe
UPDATE employee_contracts 
  SET file_url = contract_url 
  WHERE file_url IS NULL AND contract_url IS NOT NULL;

-- ============================================
-- TABLA: employee_licenses (AGREGAR ESTA)
-- ============================================
ALTER TABLE employee_licenses 
  ADD COLUMN IF NOT EXISTS updated_at timestamp;

-- Verificar estructuras
SELECT 'employee_contracts' as tabla, column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'employee_contracts'
UNION ALL
SELECT 'employee_licenses' as tabla, column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'employee_licenses'
ORDER BY tabla, column_name;
