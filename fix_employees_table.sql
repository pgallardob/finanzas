-- Agregar columnas faltantes a la tabla employees
ALTER TABLE employees 
ADD COLUMN IF NOT EXISTS email text,
ADD COLUMN IF NOT EXISTS phone text,
ADD COLUMN IF NOT EXISTS start_date date,
ADD COLUMN IF NOT EXISTS status text DEFAULT 'activo';

-- Renombrar 'active' a 'status' si existe
-- (opcional, dependiendo de si quieres mantener compatibilidad)
UPDATE employees SET status = CASE WHEN active = true THEN 'activo' ELSE 'inactivo' END
WHERE status IS NULL;
