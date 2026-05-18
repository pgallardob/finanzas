-- Agregar columna termination_date a la tabla employees
ALTER TABLE employees ADD COLUMN IF NOT EXISTS termination_date date;
