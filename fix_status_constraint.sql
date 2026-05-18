-- Arreglar la restricción de status en charges para incluir 'overdue'
-- Ejecutar esto PRIMERO en Supabase SQL Editor

-- 1. Eliminar la restricción actual
ALTER TABLE charges DROP CONSTRAINT IF EXISTS charges_status_check;

-- 2. Crear nueva restricción con 'overdue' incluido
ALTER TABLE charges ADD CONSTRAINT charges_status_check 
CHECK (status IN ('pending', 'partial', 'paid', 'overdue'));

-- 3. Verificar que funcione
SELECT constraint_name, pg_get_constraintdef(oid) 
FROM pg_constraint 
WHERE conname = 'charges_status_check';
