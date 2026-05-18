-- ============================================
-- ESQUEMA DE BASE DE DATOS - CONDOMINIO MANAGER
-- ============================================
-- Proyecto: Condominio Manager
-- Base de datos: Supabase PostgreSQL
-- URL: https://aoeadvtpyfcqowvoygxo.supabase.co
-- ============================================
-- NOTA: Para conectar, usa las credenciales en backend/.env
-- SUPABASE_URL=
-- SUPABASE_SERVICE_ROLE_KEY=
-- ============================================

-- Extensión necesaria para UUID
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================
-- TABLAS PRINCIPALES
-- ============================================

-- 1. TABLA: profiles (vinculada a auth.users de Supabase)
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id),
  full_name text,
  role text CHECK (role IN ('admin', 'comite', 'contador')),
  created_at timestamp DEFAULT now(),
  active boolean DEFAULT true
);

-- 2. TABLA: owners (propietarios)
CREATE TABLE IF NOT EXISTS owners (
  rut text PRIMARY KEY,
  full_name text NOT NULL,
  email text,
  phone text,
  address text,
  active boolean DEFAULT true,
  deleted_at timestamp,
  created_at timestamp DEFAULT now()
);

ALTER TABLE owners ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- 3. TABLA: properties (propiedades)
CREATE TABLE IF NOT EXISTS properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_number text NOT NULL,
  tower text,
  floor int,
  owner_rut text REFERENCES owners(rut),
  coefficient numeric(10,4),
  active boolean DEFAULT true,
  deleted_at timestamp,
  created_at timestamp DEFAULT now()
);

ALTER TABLE properties ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- 4. TABLA: tenants (inquilinos)
CREATE TABLE IF NOT EXISTS tenants (
  rut text PRIMARY KEY,
  full_name text,
  phone text,
  email text,
  property_number text,
  active boolean DEFAULT true,
  deleted_at timestamp,
  created_at timestamp DEFAULT now()
);

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS property_number text;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- 5. TABLA: tenant_history (historial de inquilinos)
CREATE TABLE IF NOT EXISTS tenant_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid REFERENCES properties(id),
  tenant_rut text REFERENCES tenants(rut),
  start_date date,
  end_date date,
  active boolean DEFAULT true,
  created_at timestamp DEFAULT now()
);

-- 6. TABLA: charges (cobros mensuales)
CREATE TABLE IF NOT EXISTS charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid REFERENCES properties(id),
  period date NOT NULL,
  concept text,
  amount integer NOT NULL,
  interest integer DEFAULT 0,
  late_fee integer DEFAULT 0,
  total integer NOT NULL,
  status text DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'overdue')),
  due_date date,
  deleted_at timestamp,
  created_at timestamp DEFAULT now()
);

ALTER TABLE charges ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- Índice único para evitar duplicados (solo activos)
CREATE UNIQUE INDEX IF NOT EXISTS idx_charges_property_period 
ON charges(property_id, period) WHERE deleted_at IS NULL;

-- 7. TABLA: payments (pagos)
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid REFERENCES properties(id),
  payment_date date,
  amount integer NOT NULL,
  method text,
  reference text,
  receipt_url text,
  status text DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  deleted_at timestamp,
  created_by uuid REFERENCES profiles(id),
  created_at timestamp DEFAULT now()
);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- 8. TABLA: payment_details (relación N:N pagos-cobros)
CREATE TABLE IF NOT EXISTS payment_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid REFERENCES payments(id) ON DELETE CASCADE,
  charge_id uuid REFERENCES charges(id) ON DELETE CASCADE,
  amount integer NOT NULL
);

-- 9. TABLA: providers (proveedores)
CREATE TABLE IF NOT EXISTS providers (
  rut text PRIMARY KEY,
  name text NOT NULL,
  email text,
  phone text,
  address text,
  active boolean DEFAULT true,
  deleted_at timestamp,
  created_at timestamp DEFAULT now()
);

ALTER TABLE providers ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- 10. TABLA: expense_categories (categorías de egresos)
CREATE TABLE IF NOT EXISTS expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  created_at timestamp DEFAULT now()
);

ALTER TABLE expense_categories ADD COLUMN IF NOT EXISTS description text;

-- Crear índice único si no existe
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes WHERE indexname = 'idx_expense_categories_name_unique'
    ) THEN
        CREATE UNIQUE INDEX idx_expense_categories_name_unique ON expense_categories(name);
    END IF;
END $$;

-- Insertar categorías por defecto
INSERT INTO expense_categories (name, description) VALUES
  ('Mantenimiento', 'Gastos de mantenimiento general'),
  ('Servicios', 'Agua, luz, gas, internet'),
  ('Seguridad', 'Gastos de seguridad y vigilancia'),
  ('Limpieza', 'Productos y servicios de limpieza'),
  ('Jardinería', 'Mantenimiento de áreas verdes'),
  ('Reparaciones', 'Reparaciones urgentes y programadas'),
  ('Administración', 'Gastos administrativos'),
  ('Otros', 'Gastos misceláneos')
ON CONFLICT (name) DO NOTHING;

-- 11. TABLA: expenses (egresos)
CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_rut text REFERENCES providers(rut),
  category_id uuid REFERENCES expense_categories(id),
  amount integer NOT NULL,
  description text,
  expense_date date,
  status text DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid')),
  receipt_url text,
  deleted_at timestamp,
  created_by uuid REFERENCES profiles(id),
  created_at timestamp DEFAULT now()
);

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- 12. TABLA: employees (empleados)
CREATE TABLE IF NOT EXISTS employees (
  rut text PRIMARY KEY,
  full_name text NOT NULL,
  position text,
  salary integer,
  phone text,
  email text,
  start_date date,
  end_date date,
  status text DEFAULT 'activo' CHECK (status IN ('activo', 'inactivo', 'licencia')),
  active boolean DEFAULT true,
  deleted_at timestamp,
  created_at timestamp DEFAULT now()
);

ALTER TABLE employees ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- 13. TABLA: employee_contracts (contratos)
CREATE TABLE IF NOT EXISTS employee_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text REFERENCES employees(rut),
  start_date date,
  end_date date,
  salary integer,
  contract_url text,
  contract_type text,
  file_name text,
  file_url text,
  status text,
  active boolean DEFAULT true,
  created_at timestamp DEFAULT now()
);

-- 14. TABLA: employee_licenses (licencias)
CREATE TABLE IF NOT EXISTS employee_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text REFERENCES employees(rut),
  license_type text,
  start_date date,
  end_date date,
  days_count int,
  notes text,
  file_url text,
  created_at timestamp DEFAULT now()
);

-- 15. TABLA: payslips (liquidaciones)
CREATE TABLE IF NOT EXISTS payslips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text REFERENCES employees(rut),
  period date NOT NULL,
  base_salary integer NOT NULL,
  bonuses integer DEFAULT 0,
  deductions integer DEFAULT 0,
  total integer NOT NULL,
  notes text,
  pdf_url text,
  created_by uuid REFERENCES profiles(id),
  created_at timestamp DEFAULT now()
);

-- Índice único para evitar duplicados
CREATE UNIQUE INDEX IF NOT EXISTS idx_payslips_employee_period 
ON payslips(employee_rut, period);

-- 16. TABLA: audit_logs (auditoría)
CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES profiles(id),
  action text NOT NULL,
  table_name text,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamp DEFAULT now()
);

-- 17. TABLA: monthly_closures (cierres mensuales)
CREATE TABLE IF NOT EXISTS monthly_closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period date UNIQUE NOT NULL,
  total_income bigint DEFAULT 0,
  total_expenses bigint DEFAULT 0,
  total_debt bigint DEFAULT 0,
  snapshot jsonb,
  created_by uuid REFERENCES profiles(id),
  created_at timestamp DEFAULT now()
);

-- 18. TABLA: files (metadata de archivos)
CREATE TABLE IF NOT EXISTS files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL,
  path text NOT NULL,
  filename text,
  mime_type text,
  size_bytes int,
  entity text,
  entity_id text,
  uploaded_by uuid REFERENCES profiles(id),
  created_at timestamp DEFAULT now()
);

-- ============================================
-- ÍNDICES RECOMENDADOS
-- ============================================

-- Charges
CREATE INDEX IF NOT EXISTS idx_charges_property ON charges(property_id);
CREATE INDEX IF NOT EXISTS idx_charges_status ON charges(status);
CREATE INDEX IF NOT EXISTS idx_charges_period ON charges(period);
CREATE INDEX IF NOT EXISTS idx_charges_due_date ON charges(due_date);

-- Payments
CREATE INDEX IF NOT EXISTS idx_payments_property ON payments(property_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);

-- Payment Details
CREATE INDEX IF NOT EXISTS idx_payment_details_payment ON payment_details(payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_details_charge ON payment_details(charge_id);

-- Expenses
CREATE INDEX IF NOT EXISTS idx_expenses_provider ON expenses(provider_rut);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_status ON expenses(status);

-- Tenant History
CREATE INDEX IF NOT EXISTS idx_tenant_history_property ON tenant_history(property_id);
CREATE INDEX IF NOT EXISTS idx_tenant_history_tenant ON tenant_history(tenant_rut);
CREATE INDEX IF NOT EXISTS idx_tenant_history_active ON tenant_history(active);

-- Employee Contracts
CREATE INDEX IF NOT EXISTS idx_contracts_employee ON employee_contracts(employee_rut);
CREATE INDEX IF NOT EXISTS idx_contracts_active ON employee_contracts(active);

-- Employee Licenses
CREATE INDEX IF NOT EXISTS idx_licenses_employee ON employee_licenses(employee_rut);

-- Payslips
CREATE INDEX IF NOT EXISTS idx_payslips_employee ON payslips(employee_rut);
CREATE INDEX IF NOT EXISTS idx_payslips_period ON payslips(period);

-- Audit Logs
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_table ON audit_logs(table_name);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

-- Files
CREATE INDEX IF NOT EXISTS idx_files_entity ON files(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_files_bucket ON files(bucket);

-- ============================================
-- RLS (Row Level Security)
-- ============================================

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE monthly_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE files ENABLE ROW LEVEL SECURITY;

-- ============================================
-- TRIGGERS PARA AUDITORÍA
-- ============================================

-- Función para registrar cambios en audit_logs
CREATE OR REPLACE FUNCTION audit_trigger()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO audit_logs (user_id, action, table_name, record_id, old_data, new_data)
  VALUES (
    auth.uid(),
    TG_OP,
    TG_TABLE_NAME,
    COALESCE(NEW.id::text, OLD.id::text),
    CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
  );
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- COMENTARIOS DE TABLAS
-- ============================================

COMMENT ON TABLE profiles IS 'Perfiles de usuarios del sistema';
COMMENT ON TABLE owners IS 'Propietarios de las propiedades';
COMMENT ON TABLE properties IS 'Propiedades/unidades del condominio';
COMMENT ON TABLE tenants IS 'Inquilinos de las propiedades';
COMMENT ON TABLE tenant_history IS 'Historial de inquilinos por propiedad';
COMMENT ON TABLE charges IS 'Cobros mensuales a propiedades';
COMMENT ON TABLE payments IS 'Pagos recibidos de propiedades';
COMMENT ON TABLE payment_details IS 'Detalle de pagos aplicados a cobros';
COMMENT ON TABLE providers IS 'Proveedores de servicios del condominio';
COMMENT ON TABLE expense_categories IS 'Categorías de egresos/gastos';
COMMENT ON TABLE expenses IS 'Egresos/gastos del condominio';
COMMENT ON TABLE employees IS 'Empleados del condominio';
COMMENT ON TABLE employee_contracts IS 'Contratos de empleados';
COMMENT ON TABLE employee_licenses IS 'Licencias de empleados';
COMMENT ON TABLE payslips IS 'Liquidaciones de sueldo de empleados';
COMMENT ON TABLE audit_logs IS 'Registro de auditoría de cambios';
COMMENT ON TABLE monthly_closures IS 'Cierres contables mensuales';
COMMENT ON TABLE files IS 'Metadata de archivos almacenados';
