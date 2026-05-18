-- Crear tabla de licencias médicas y permisos para empleados
-- Ejecutar en Supabase SQL Editor

-- Tabla de licencias
CREATE TABLE IF NOT EXISTS employee_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text REFERENCES employees(rut) ON DELETE CASCADE,
  license_type text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  days_count integer,
  notes text,
  file_url text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp
);

-- Comentario explicativo de tipos de licencia
COMMENT ON TABLE employee_licenses IS 'Licencias médicas, permisos y ausencias de empleados';
COMMENT ON COLUMN employee_licenses.license_type IS 'Tipo: enfermedad, maternity, paternity, familiar, administrativa, etc.';

-- Índices para búsquedas frecuentes
CREATE INDEX IF NOT EXISTS idx_employee_licenses_rut ON employee_licenses(employee_rut);
CREATE INDEX IF NOT EXISTS idx_employee_licenses_dates ON employee_licenses(start_date, end_date);

-- RLS (Row Level Security)
ALTER TABLE employee_licenses ENABLE ROW LEVEL SECURITY;

-- Política básica: permitir todo (ajustar según necesidades)
CREATE POLICY "Allow all" ON employee_licenses
  FOR ALL
  TO public
  USING (true)
  WITH CHECK (true);

-- Verificar creación
SELECT 'Tabla employee_licenses creada correctamente' as status;
