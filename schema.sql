-- Administrador Condominio: fresh PostgreSQL 16+ / Neon database.
-- This is the authoritative schema, not a dump of the previous data.
-- Run in the Neon SQL Editor or with `pnpm --dir backend db:setup`.
-- Version 6 adds explicit account-community grants and isolated data namespaces.
-- Re-running is safe. No account, password or demo financial data is seeded.
BEGIN;
SET LOCAL search_path TO public;

DO $$
BEGIN
  IF to_regclass('public.owners') IS NOT NULL
     AND to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'Use a new empty database. Existing legacy tables require a reviewed data migration.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version integer PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

-- These are application roles, NOT PostgreSQL roles or Neon superusers.
CREATE TABLE IF NOT EXISTS roles (
  code text PRIMARY KEY CHECK (code IN ('super_admin', 'treasurer', 'secretary', 'user')),
  name text NOT NULL,
  description text NOT NULL
);
CREATE TABLE IF NOT EXISTS permissions (
  code text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO permissions(code, description) VALUES
  ('users.manage', 'Administrar cuentas, roles y asignaciones'),
  ('owners.read', 'Consultar propietarios'), ('owners.write', 'Gestionar propietarios'),
  ('properties.read', 'Consultar propiedades'), ('properties.write', 'Gestionar propiedades'),
  ('tenants.read', 'Consultar contactos de arrendatarios'), ('tenants.write', 'Gestionar arrendatarios'),
  ('finance.read', 'Consultar información financiera'), ('finance.write', 'Gestionar cobros, pagos y egresos'),
  ('staff.read', 'Consultar personal y remuneraciones'), ('staff.write', 'Gestionar personal y remuneraciones'),
  ('certificates.read', 'Consultar certificados'),
  ('certificates.manage', 'Publicar y revocar certificados administrativos'),
  ('certificates.financial', 'Publicar y revocar certificados de situación de deuda'),
  ('portal.read', 'Consultar información de sus unidades asignadas'),
  ('portal.payments', 'Informar pagos propios pendientes de aprobación'),
  ('portal.certificates', 'Descargar certificados de sus unidades'),
  ('files.upload', 'Adjuntar documentos según propósito y alcance'),
  ('audit.read', 'Consultar auditoría')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_code text NOT NULL REFERENCES roles(code),
  permission_code text NOT NULL REFERENCES permissions(code),
  PRIMARY KEY(role_code, permission_code)
);
-- Defaults initialize newly created roles only. Re-running this file must never
-- re-grant a privilege deliberately removed by the superadministrator.
WITH inserted_roles AS (
  INSERT INTO roles(code,name,description) VALUES
    ('super_admin','Super admin','Todos los privilegios de la aplicación'),
    ('treasurer','Tesorero','Gestión financiera, remuneraciones y certificados de deuda'),
    ('secretary','Secretario','Gestión administrativa y certificados de residencia'),
    ('user','Usuario','Consulta, pagos y certificados de sus unidades asignadas')
  ON CONFLICT DO NOTHING RETURNING code
), initial_permissions(role_code,permission_code) AS (VALUES
  ('treasurer', 'owners.read'), ('treasurer', 'properties.read'), ('treasurer', 'tenants.read'),
  ('treasurer', 'finance.read'), ('treasurer', 'finance.write'),
  ('treasurer', 'staff.read'), ('treasurer', 'staff.write'),
  ('treasurer', 'certificates.read'), ('treasurer', 'certificates.financial'),
  ('treasurer', 'files.upload'), ('treasurer', 'audit.read'),
  ('secretary', 'owners.read'), ('secretary', 'owners.write'),
  ('secretary', 'properties.read'), ('secretary', 'properties.write'),
  ('secretary', 'tenants.read'), ('secretary', 'tenants.write'),
  ('secretary', 'certificates.read'), ('secretary', 'certificates.manage'), ('secretary', 'files.upload'),
  ('user', 'portal.read'), ('user', 'portal.payments'), ('user', 'portal.certificates'), ('user', 'files.upload')
)
INSERT INTO role_permissions(role_code,permission_code)
SELECT r.code,p.code FROM inserted_roles r JOIN permissions p
  ON r.code='super_admin' OR EXISTS(SELECT 1 FROM initial_permissions i WHERE i.role_code=r.code AND i.permission_code=p.code)
ON CONFLICT DO NOTHING;

-- The first real super admin is created with `pnpm --dir backend auth:bootstrap`.
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (btrim(full_name) <> ''),
  email text NOT NULL CHECK (btrim(email) <> ''),
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user',
  active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_role_fk FOREIGN KEY(role) REFERENCES roles(code)
);

-- Non-destructive upgrade if the previous Neon v1 schema was already loaded.
-- Unprovisioned legacy identities stay inactive; no credentials are invented.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT true;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS password_changed_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE profiles ALTER COLUMN role SET DEFAULT 'user';
UPDATE profiles SET role = 'user', active = false WHERE role NOT IN ('super_admin', 'community_admin', 'treasurer', 'secretary', 'user');
UPDATE profiles SET active = false WHERE email IS NULL OR password_hash IS NULL OR full_name IS NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'profiles'::regclass AND conname = 'profiles_role_fk') THEN
    ALTER TABLE profiles ADD CONSTRAINT profiles_role_fk FOREIGN KEY(role) REFERENCES roles(code);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'profiles'::regclass AND conname = 'profiles_active_credentials_check') THEN
    ALTER TABLE profiles ADD CONSTRAINT profiles_active_credentials_check
      CHECK (NOT active OR (email IS NOT NULL AND password_hash IS NOT NULL AND full_name IS NOT NULL));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='username' AND NOT attisdropped) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_unique ON profiles(lower(email));
  END IF;
END $$;

-- Existing administrator-provisioned accounts keep their current access.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS registration_source text NOT NULL DEFAULT 'admin';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS requested_role text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS role_request_status text NOT NULL DEFAULT 'none';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS disabled_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'profiles'::regclass AND conname = 'profiles_registration_source_check') THEN
    ALTER TABLE profiles ADD CONSTRAINT profiles_registration_source_check CHECK (registration_source IN ('admin', 'self'));
    ALTER TABLE profiles ADD CONSTRAINT profiles_requested_role_check CHECK (requested_role IN ('treasurer', 'secretary', 'user'));
    ALTER TABLE profiles ADD CONSTRAINT profiles_role_request_status_check CHECK (role_request_status IN ('none', 'pending', 'approved', 'rejected'));
    ALTER TABLE profiles ADD CONSTRAINT profiles_self_verification_check CHECK (registration_source <> 'self' OR NOT active OR email_verified_at IS NOT NULL);
    ALTER TABLE profiles ADD CONSTRAINT profiles_self_privileges_check CHECK (registration_source <> 'self' OR role = 'user'
      OR (email_verified_at IS NOT NULL AND role_request_status = 'approved'));
  END IF;
END $$;

-- Raw verification/recovery tokens exist only in short-lived process memory
-- and the recipient's email, never in API responses, audit rows or this table.
CREATE TABLE IF NOT EXISTS auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES profiles(id),
  purpose text NOT NULL CHECK (purpose IN ('verify_email', 'password_reset')),
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS auth_tokens_profile_idx ON auth_tokens(profile_id, purpose, created_at);
CREATE INDEX IF NOT EXISTS auth_tokens_expiry_idx ON auth_tokens(expires_at);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES profiles(id),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  csrf_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS auth_sessions_profile_idx ON auth_sessions(profile_id);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS owners (
  rut text PRIMARY KEY CHECK (btrim(rut) <> ''),
  full_name text NOT NULL CHECK (btrim(full_name) <> ''),
  email text,
  phone text,
  address text,
  active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_number text NOT NULL CHECK (btrim(unit_number) <> ''),
  tower text,
  floor integer,
  owner_rut text REFERENCES owners(rut) ON UPDATE CASCADE,
  coefficient numeric(10,4) CHECK (coefficient >= 0),
  active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version >= 5) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS properties_active_unit_unique
      ON properties (lower(btrim(unit_number))) WHERE active AND deleted_at IS NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS properties_owner_idx ON properties(owner_rut);

-- BEGIN UNIT STATE UPGRADE
-- Existing records remain unspecified; no occupancy is inferred from ownership.
SET LOCAL lock_timeout = '5s';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS occupancy_status text;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS commercial_status text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'properties'::regclass AND conname = 'properties_occupancy_status_check') THEN
    ALTER TABLE properties ADD CONSTRAINT properties_occupancy_status_check
      CHECK (occupancy_status IN ('owner_occupied', 'rented', 'vacant'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'properties'::regclass AND conname = 'properties_commercial_status_check') THEN
    ALTER TABLE properties ADD CONSTRAINT properties_commercial_status_check
      CHECK (commercial_status IN ('for_rent', 'for_rent_and_sale', 'for_sale', 'not_listed'));
  END IF;
END $$;
INSERT INTO schema_migrations(version) VALUES (4) ON CONFLICT DO NOTHING;
-- END UNIT STATE UPGRADE

CREATE TABLE IF NOT EXISTS profile_properties (
  profile_id uuid NOT NULL REFERENCES profiles(id),
  property_id uuid NOT NULL REFERENCES properties(id),
  assigned_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(profile_id, property_id)
);
CREATE INDEX IF NOT EXISTS profile_properties_property_idx ON profile_properties(property_id);

CREATE TABLE IF NOT EXISTS tenants (
  rut text PRIMARY KEY CHECK (btrim(rut) <> ''),
  full_name text NOT NULL CHECK (btrim(full_name) <> ''),
  phone text,
  email text,
  property_number text,
  family_group integer NOT NULL DEFAULT 1 CHECK (family_group > 0),
  status text NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'arrendada', 'inactivo')),
  active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenant_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id),
  tenant_rut text NOT NULL REFERENCES tenants(rut) ON UPDATE CASCADE,
  start_date date NOT NULL,
  end_date date,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS tenant_history_active_property_unique
  ON tenant_history(property_id) WHERE active AND end_date IS NULL;
CREATE INDEX IF NOT EXISTS tenant_history_tenant_idx ON tenant_history(tenant_rut);

-- BEGIN COMMUNITY CATALOG UPGRADE
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS communities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  type text NOT NULL CHECK (type IN ('houses', 'building')),
  building_name text,
  unit_count integer NOT NULL CHECK (unit_count BETWEEN 1 AND 10000),
  floor_counts jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(floor_counts) = 'array'),
  is_current boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (type <> 'building' OR (building_name IS NOT NULL AND btrim(building_name) <> ''))
);
CREATE UNIQUE INDEX IF NOT EXISTS communities_current_unique ON communities(is_current) WHERE is_current;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS community_id uuid REFERENCES communities(id);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS unit_key text;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS catalog_order integer;
DROP INDEX IF EXISTS properties_active_unit_unique;
CREATE UNIQUE INDEX IF NOT EXISTS properties_legacy_unit_unique ON properties(lower(btrim(unit_number)))
  WHERE community_id IS NULL AND active AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS properties_catalog_key_unique ON properties(community_id,unit_key);
CREATE TABLE IF NOT EXISTS review_fixture_units (
  property_id uuid PRIMARY KEY REFERENCES properties(id),
  fixture_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS person_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_type text NOT NULL CHECK (person_type IN ('owner','tenant')),
  person_key text NOT NULL,
  snapshot jsonb NOT NULL,
  reason text,
  archived_by uuid REFERENCES profiles(id),
  archived_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS person_archives_person_idx ON person_archives(person_type,person_key,archived_at);
INSERT INTO review_fixture_units(property_id,fixture_key)
SELECT p.id, CASE p.unit_number WHEN 'PRUEBA-U01' THEN 'review-unit-1' WHEN 'PRUEBA-U02' THEN 'review-unit-2' ELSE 'review-unit-3' END
FROM properties p JOIN owners o ON o.rut = p.owner_rut
WHERE p.unit_number IN ('PRUEBA-U01','PRUEBA-U02','PRUEBA-U03')
  AND o.rut IN ('PRUEBA-PROP-001','PRUEBA-PROP-002')
  AND o.address LIKE '[DATOS DE PRUEBA - REVISION]%'
  AND o.email IN ('prueba1@example.invalid','prueba2@example.invalid')
ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION guard_community_unit() RETURNS trigger AS $$
DECLARE c communities; parts text[]; n integer; f integer; previous integer;
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.community_id IS NULL THEN
    IF EXISTS(SELECT 1 FROM communities WHERE is_current) THEN
      RAISE EXCEPTION 'Unit must belong to configured catalog' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO STRICT c FROM communities WHERE id = NEW.community_id;
  parts = string_to_array(NEW.unit_key, ':');
  IF c.type = 'houses' THEN
    IF NEW.unit_key IS NULL OR NEW.unit_key !~ '^house:[1-9][0-9]*$' THEN
      RAISE EXCEPTION 'Invalid house catalog key' USING ERRCODE = '23514';
    END IF;
    n = parts[2]::integer;
    IF n > c.unit_count THEN RAISE EXCEPTION 'Unit exceeds community capacity' USING ERRCODE = '23514'; END IF;
    NEW.unit_number = n::text; NEW.catalog_order = n;
  ELSE
    IF NEW.unit_key IS NULL OR NEW.unit_key !~ '^floor:[1-9][0-9]*:department:[1-9][0-9]*$' THEN
      RAISE EXCEPTION 'Invalid department catalog key' USING ERRCODE = '23514';
    END IF;
    f = parts[2]::integer; n = parts[4]::integer;
    IF f > jsonb_array_length(c.floor_counts) OR n > (c.floor_counts->>(f-1))::integer THEN
      RAISE EXCEPTION 'Department exceeds floor capacity' USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(sum(value::integer),0)::integer INTO previous
      FROM jsonb_array_elements_text(c.floor_counts) WITH ORDINALITY AS counts(value,position) WHERE position < f;
    NEW.unit_number = 'Edificio ' || c.building_name || ' · Piso ' || f || ' · Departamento ' || n;
    NEW.floor = f; NEW.tower = c.building_name; NEW.catalog_order = previous + n;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE OR REPLACE TRIGGER guard_community_unit BEFORE INSERT OR UPDATE ON properties
  FOR EACH ROW EXECUTE FUNCTION guard_community_unit();
INSERT INTO schema_migrations(version) VALUES (5) ON CONFLICT DO NOTHING;
-- END COMMUNITY CATALOG UPGRADE

-- CLP amounts use whole pesos, bounded by JavaScript's exact integer range.
CREATE TABLE IF NOT EXISTS charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id),
  period date NOT NULL CHECK (extract(day FROM period) = 1),
  concept text,
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  interest bigint NOT NULL DEFAULT 0 CHECK (interest >= 0),
  late_fee bigint NOT NULL DEFAULT 0 CHECK (late_fee >= 0),
  total bigint GENERATED ALWAYS AS (amount + interest + late_fee) STORED,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'overdue')),
  due_date date NOT NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (amount + interest + late_fee <= 9007199254740991)
);
CREATE UNIQUE INDEX IF NOT EXISTS charges_property_period_unique
  ON charges(property_id, period) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS charges_due_idx ON charges(due_date) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id),
  payment_date date NOT NULL DEFAULT current_date,
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  method text,
  reference text,
  receipt_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  deleted_at timestamptz,
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_property_idx ON payments(property_id);
CREATE INDEX IF NOT EXISTS payments_date_idx ON payments(payment_date) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS payment_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payments(id),
  charge_id uuid NOT NULL REFERENCES charges(id),
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  UNIQUE(payment_id, charge_id)
);
CREATE INDEX IF NOT EXISTS payment_details_charge_idx ON payment_details(charge_id);

CREATE TABLE IF NOT EXISTS providers (
  rut text PRIMARY KEY CHECK (btrim(rut) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  email text,
  phone text,
  address text,
  active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO expense_categories(name, description) VALUES
  ('Mantenimiento', 'Gastos de mantenimiento general'),
  ('Servicios', 'Agua, luz, gas, internet'),
  ('Seguridad', 'Seguridad y vigilancia'),
  ('Limpieza', 'Productos y servicios de limpieza'),
  ('Jardinería', 'Mantenimiento de áreas verdes'),
  ('Reparaciones', 'Reparaciones urgentes y programadas'),
  ('Administración', 'Gastos administrativos'),
  ('Otros', 'Otros gastos')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_rut text REFERENCES providers(rut) ON UPDATE CASCADE,
  category_id uuid REFERENCES expense_categories(id),
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  description text,
  expense_date date NOT NULL DEFAULT current_date,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid')),
  receipt_url text,
  deleted_at timestamptz,
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expenses_date_idx ON expenses(expense_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS expenses_provider_idx ON expenses(provider_rut);
CREATE INDEX IF NOT EXISTS expenses_category_idx ON expenses(category_id);

CREATE TABLE IF NOT EXISTS employees (
  rut text PRIMARY KEY CHECK (btrim(rut) <> ''),
  full_name text NOT NULL CHECK (btrim(full_name) <> ''),
  position text,
  salary bigint NOT NULL DEFAULT 0 CHECK (salary >= 0 AND salary <= 9007199254740991),
  phone text,
  email text,
  start_date date,
  end_date date,
  termination_date date,
  status text NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'inactivo', 'licencia', 'desvinculado')),
  active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  CHECK (termination_date IS NULL OR start_date IS NULL OR termination_date >= start_date)
);

CREATE TABLE IF NOT EXISTS employee_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text NOT NULL REFERENCES employees(rut) ON UPDATE CASCADE,
  contract_type text NOT NULL DEFAULT 'indefinido',
  start_date date NOT NULL,
  end_date date,
  salary bigint CHECK (salary >= 0 AND salary <= 9007199254740991),
  contract_url text,
  file_name text,
  file_url text,
  file_type text DEFAULT 'pdf',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'terminated', 'expired')),
  active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS employee_contracts_active_unique
  ON employee_contracts(employee_rut) WHERE active AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS employee_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text NOT NULL REFERENCES employees(rut) ON UPDATE CASCADE,
  license_type text NOT NULL CHECK (btrim(license_type) <> ''),
  start_date date NOT NULL,
  end_date date NOT NULL,
  days_count integer GENERATED ALWAYS AS (end_date - start_date + 1) STORED,
  notes text,
  file_url text,
  file_name text,
  file_type text DEFAULT 'pdf',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'expired')),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS employee_licenses_employee_idx ON employee_licenses(employee_rut);

CREATE TABLE IF NOT EXISTS payslips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text NOT NULL REFERENCES employees(rut) ON UPDATE CASCADE,
  period date NOT NULL CHECK (extract(day FROM period) = 1),
  base_salary bigint NOT NULL CHECK (base_salary >= 0),
  bonuses bigint NOT NULL DEFAULT 0 CHECK (bonuses >= 0),
  deductions bigint NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  total bigint GENERATED ALWAYS AS (base_salary + bonuses - deductions) STORED,
  notes text,
  pdf_url text,
  created_by uuid REFERENCES profiles(id),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (base_salary + bonuses <= 9007199254740991),
  CHECK (deductions <= base_salary + bonuses)
);
CREATE UNIQUE INDEX IF NOT EXISTS payslips_employee_period_unique
  ON payslips(employee_rut, period) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES profiles(id),
  action text NOT NULL,
  table_name text NOT NULL,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_record_idx ON audit_logs(table_name, record_id, created_at);

CREATE TABLE IF NOT EXISTS monthly_closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period date UNIQUE NOT NULL CHECK (extract(day FROM period) = 1),
  total_income bigint NOT NULL DEFAULT 0,
  total_expenses bigint NOT NULL DEFAULT 0,
  total_debt bigint NOT NULL DEFAULT 0,
  snapshot jsonb,
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL DEFAULT 'local',
  path text NOT NULL UNIQUE,
  filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes >= 0),
  entity text,
  entity_id text,
  uploaded_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id),
  file_id uuid NOT NULL UNIQUE REFERENCES files(id),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  certificate_type text NOT NULL CHECK (certificate_type IN ('residency', 'debt_status', 'other')),
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'revoked')),
  created_by uuid NOT NULL REFERENCES profiles(id),
  revoked_by uuid REFERENCES profiles(id),
  revoked_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS certificates_property_idx ON certificates(property_id) WHERE deleted_at IS NULL;

-- Only approved, non-deleted payments reduce debt. Partial payments never
-- subtract the full charge, and rejecting/deleting a payment restores debt.
CREATE OR REPLACE VIEW charge_balances AS
SELECT c.*, coalesce(p.paid_amount, 0)::bigint AS paid_amount,
  greatest(c.total - coalesce(p.paid_amount, 0), 0)::bigint AS balance,
  CASE
    WHEN coalesce(p.paid_amount, 0) >= c.total THEN 'paid'
    WHEN coalesce(p.paid_amount, 0) > 0 THEN 'partial'
    WHEN c.due_date < current_date THEN 'overdue'
    ELSE 'pending'
  END AS effective_status
FROM charges c
LEFT JOIN (
  SELECT d.charge_id, sum(d.amount) AS paid_amount
  FROM payment_details d JOIN payments p ON p.id = d.payment_id
  WHERE p.status = 'approved' AND p.deleted_at IS NULL
  GROUP BY d.charge_id
) p ON p.charge_id = c.id
WHERE c.deleted_at IS NULL;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION record_audit_change() RETURNS trigger AS $$
DECLARE
  old_row jsonb;
  new_row jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_row = to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_row = to_jsonb(NEW); END IF;
  IF TG_TABLE_NAME = 'profiles' THEN
    old_row = old_row - 'password_hash';
    new_row = new_row - 'password_hash';
  END IF;
  INSERT INTO public.audit_logs(user_id, action, table_name, record_id, old_data, new_data)
  VALUES (nullif(current_setting('app.user_id', true), '')::uuid, TG_OP, TG_TABLE_NAME,
    coalesce(new_row->>'id', old_row->>'id', new_row->>'rut', old_row->>'rut', new_row->>'profile_id', old_row->>'profile_id'),
    old_row, new_row);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'profiles', 'owners', 'properties', 'tenants', 'tenant_history', 'charges',
    'payments', 'providers', 'expense_categories', 'expenses', 'employees',
    'employee_contracts', 'employee_licenses', 'payslips', 'monthly_closures', 'certificates'
  ] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER update_timestamp BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', table_name);
    EXECUTE format('CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION record_audit_change()', table_name);
  END LOOP;
END $$;
CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON payment_details
  FOR EACH ROW EXECUTE FUNCTION record_audit_change();
CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON profile_properties
  FOR EACH ROW EXECUTE FUNCTION record_audit_change();

INSERT INTO schema_migrations(version) VALUES (1), (2), (3) ON CONFLICT DO NOTHING;

-- BEGIN COMMUNITY ISOLATION UPGRADE
SET LOCAL lock_timeout = '5s';
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_code_check;
ALTER TABLE roles ADD CONSTRAINT roles_code_check CHECK (code IN ('super_admin','community_admin','treasurer','secretary','user'));
WITH inserted_role AS (
  INSERT INTO roles(code,name,description) VALUES ('community_admin','Administrador de comunidad','Administración de las comunidades asignadas, sin acceso ni transferencias a otras')
  ON CONFLICT DO NOTHING RETURNING code
)
INSERT INTO role_permissions(role_code,permission_code)
SELECT r.code,p.code FROM inserted_role r JOIN permissions p ON p.code NOT IN ('users.manage','portal.read','portal.payments','portal.certificates') ON CONFLICT DO NOTHING;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS data_schema text;
ALTER TABLE communities ADD COLUMN IF NOT EXISTS isolation_ready boolean NOT NULL DEFAULT false;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM properties p JOIN communities c ON c.id=p.community_id WHERE NOT c.is_current) THEN
    RAISE EXCEPTION 'Other physical community data requires an explicit reviewed migration';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='communities'::regclass AND conname='communities_data_schema_check') THEN
    ALTER TABLE communities ADD CONSTRAINT communities_data_schema_check CHECK (
      ((data_schema IS NULL AND NOT isolation_ready) OR (data_schema='public' AND is_current)
      OR data_schema ~ '^community_[a-f0-9]{32}$') AND (NOT isolation_ready OR data_schema IS NOT NULL));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS communities_data_schema_unique ON communities(data_schema) WHERE data_schema IS NOT NULL;
UPDATE communities SET data_schema='public',isolation_ready=true WHERE is_current AND data_schema IS NULL;
CREATE TABLE IF NOT EXISTS profile_communities (
  profile_id uuid NOT NULL REFERENCES public.profiles(id),
  community_id uuid NOT NULL REFERENCES public.communities(id),
  active boolean NOT NULL DEFAULT true,
  assigned_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(profile_id,community_id)
);
-- Preserve only access to the original dataset, never grant another community.
INSERT INTO profile_communities(profile_id,community_id)
SELECT p.id,c.id FROM profiles p CROSS JOIN communities c WHERE c.is_current AND p.active AND p.disabled_at IS NULL
  AND (p.role IN ('treasurer','secretary') OR (p.role='user' AND EXISTS(SELECT 1 FROM profile_properties pp WHERE pp.profile_id=p.id)))
  AND NOT EXISTS(SELECT 1 FROM schema_migrations WHERE version=6)
ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS profile_communities_community_idx ON profile_communities(community_id) WHERE active;
ALTER FUNCTION public.guard_community_unit() SET search_path = pg_catalog,public,pg_temp;
CREATE OR REPLACE FUNCTION public.set_community_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at=now(); RETURN NEW; END;
$$ LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp;
CREATE OR REPLACE FUNCTION public.guard_isolated_community_unit() RETURNS trigger AS $$
DECLARE c public.communities; parts text[]; n integer; f integer; previous integer;
BEGIN
  SELECT * INTO c FROM public.communities WHERE id=NEW.community_id AND data_schema=TG_TABLE_SCHEMA;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unit belongs to another data namespace' USING ERRCODE='23514'; END IF;
  IF NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  parts=string_to_array(NEW.unit_key,':');
  IF c.type='houses' THEN
    IF NEW.unit_key IS NULL OR NEW.unit_key !~ '^house:[1-9][0-9]*$' THEN RAISE EXCEPTION 'Invalid house key' USING ERRCODE='23514'; END IF;
    n=parts[2]::integer;
    IF n>c.unit_count THEN RAISE EXCEPTION 'Unit exceeds capacity' USING ERRCODE='23514'; END IF;
    NEW.unit_number=n::text; NEW.catalog_order=n;
  ELSE
    IF NEW.unit_key IS NULL OR NEW.unit_key !~ '^floor:[1-9][0-9]*:department:[1-9][0-9]*$' THEN RAISE EXCEPTION 'Invalid department key' USING ERRCODE='23514'; END IF;
    f=parts[2]::integer; n=parts[4]::integer;
    IF f>jsonb_array_length(c.floor_counts) OR n>(c.floor_counts->>(f-1))::integer THEN RAISE EXCEPTION 'Department exceeds capacity' USING ERRCODE='23514'; END IF;
    SELECT coalesce(sum(value::integer),0)::integer INTO previous FROM jsonb_array_elements_text(c.floor_counts) WITH ORDINALITY AS counts(value,position) WHERE position<f;
    NEW.unit_number='Edificio '||c.building_name||' · Piso '||f||' · Departamento '||n;
    NEW.floor=f; NEW.tower=c.building_name; NEW.catalog_order=previous+n;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp;
CREATE OR REPLACE FUNCTION public.record_community_audit_change() RETURNS trigger AS $$
DECLARE old_row jsonb; new_row jsonb;
BEGIN
  IF TG_OP<>'INSERT' THEN old_row=to_jsonb(OLD); END IF;
  IF TG_OP<>'DELETE' THEN new_row=to_jsonb(NEW); END IF;
  EXECUTE format('INSERT INTO %I.audit_logs(user_id,action,table_name,record_id,old_data,new_data) VALUES ($1,$2,$3,$4,$5,$6)',TG_TABLE_SCHEMA)
    USING nullif(current_setting('app.user_id',true),'')::uuid,TG_OP,TG_TABLE_NAME,
      coalesce(new_row->>'id',old_row->>'id',new_row->>'rut',old_row->>'rut',new_row->>'profile_id',old_row->>'profile_id'),old_row,new_row;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp;
CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON profile_communities FOR EACH ROW EXECUTE FUNCTION public.record_audit_change();
INSERT INTO schema_migrations(version) VALUES (6) ON CONFLICT DO NOTHING;
-- END COMMUNITY ISOLATION UPGRADE

-- BEGIN EMPLOYEE LABOR UPGRADE
CREATE TABLE IF NOT EXISTS employee_contract_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text NOT NULL REFERENCES employees(rut) ON UPDATE CASCADE,
  contract_type text NOT NULL CHECK (contract_type IN ('indefinido', 'plazo_fijo', 'honorarios')),
  terms jsonb NOT NULL CHECK (jsonb_typeof(terms) = 'object'),
  template_version text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status = 'draft'),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_contract_drafts_employee_idx ON employee_contract_drafts(employee_rut);
CREATE TABLE IF NOT EXISTS employee_vacations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_rut text NOT NULL REFERENCES employees(rut) ON UPDATE CASCADE,
  replacement_rut text NOT NULL REFERENCES employees(rut) ON UPDATE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (employee_rut <> replacement_rut)
);
CREATE INDEX IF NOT EXISTS employee_vacations_employee_idx ON employee_vacations(employee_rut, start_date, end_date);
CREATE INDEX IF NOT EXISTS employee_vacations_replacement_idx ON employee_vacations(replacement_rut, start_date, end_date);
CREATE OR REPLACE TRIGGER update_timestamp BEFORE UPDATE ON employee_contract_drafts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON employee_contract_drafts FOR EACH ROW EXECUTE FUNCTION public.record_audit_change();
CREATE OR REPLACE TRIGGER update_timestamp BEFORE UPDATE ON employee_vacations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON employee_vacations FOR EACH ROW EXECUTE FUNCTION public.record_audit_change();
INSERT INTO public.schema_migrations(version) VALUES (7) ON CONFLICT DO NOTHING;
-- END EMPLOYEE LABOR UPGRADE
-- BEGIN CERTIFICATE ISSUANCE UPGRADE
CREATE TABLE IF NOT EXISTS certificate_issuers (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  rut text NOT NULL CHECK (btrim(rut) <> ''),
  address text NOT NULL CHECK (btrim(address) <> ''),
  city text NOT NULL CHECK (btrim(city) <> ''),
  responsible_name text NOT NULL CHECK (btrim(responsible_name) <> ''),
  responsible_rut text NOT NULL CHECK (btrim(responsible_rut) <> ''),
  responsible_title text NOT NULL CHECK (btrim(responsible_title) <> ''),
  logo_file_id uuid REFERENCES files(id),
  updated_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS certificate_people (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  full_name text NOT NULL CHECK (btrim(full_name) <> ''),
  rut text NOT NULL CHECK (btrim(rut) <> ''),
  active boolean NOT NULL DEFAULT true,
  verified_by uuid NOT NULL REFERENCES public.profiles(id),
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS certificate_residences (
  profile_id uuid NOT NULL REFERENCES certificate_people(profile_id),
  property_id uuid NOT NULL REFERENCES properties(id),
  relationship text NOT NULL CHECK (relationship IN ('owner','tenant','resident')),
  active boolean NOT NULL DEFAULT true,
  verified_by uuid NOT NULL REFERENCES public.profiles(id),
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(profile_id,property_id)
);
CREATE INDEX IF NOT EXISTS certificate_residences_property_idx ON certificate_residences(property_id);
CREATE OR REPLACE TRIGGER update_timestamp BEFORE UPDATE ON certificate_issuers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON certificate_issuers FOR EACH ROW EXECUTE FUNCTION public.record_audit_change();
CREATE OR REPLACE TRIGGER update_timestamp BEFORE UPDATE ON certificate_people FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON certificate_people FOR EACH ROW EXECUTE FUNCTION public.record_audit_change();
CREATE OR REPLACE TRIGGER update_timestamp BEFORE UPDATE ON certificate_residences FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON certificate_residences FOR EACH ROW EXECUTE FUNCTION public.record_audit_change();
INSERT INTO public.schema_migrations(version) VALUES (8) ON CONFLICT DO NOTHING;
-- END CERTIFICATE ISSUANCE UPGRADE

-- BEGIN USERNAME ACCESS UPGRADE
-- USERNAME STATEMENT
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username text;
-- USERNAME STATEMENT
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.profiles'::regclass AND conname='profiles_username_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_check CHECK
      (username IS NULL OR (username=lower(btrim(username)) AND username ~ '^[a-z0-9][a-z0-9._-]{2,47}$'));
  END IF;
END $$;
-- USERNAME STATEMENT
CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_unique ON public.profiles
  (lower(coalesce(username, 'u_' || replace(id::text, '-', ''))));
-- USERNAME STATEMENT
DROP INDEX IF EXISTS public.profiles_email_unique;
-- USERNAME STATEMENT
CREATE INDEX IF NOT EXISTS profiles_email_lookup ON public.profiles(lower(email));
-- USERNAME STATEMENT
INSERT INTO public.schema_migrations(version) VALUES (9) ON CONFLICT DO NOTHING;
-- END USERNAME ACCESS UPGRADE

-- BEGIN EXTENDED UNIT STATES UPGRADE
DO $extended_unit_states$
DECLARE target record; current_version integer;
BEGIN
  SELECT max(version) INTO current_version FROM public.schema_migrations;
  IF current_version < 9 THEN RETURN; END IF;
  IF current_version > 10 THEN RAISE EXCEPTION 'Unsupported unit-state schema version'; END IF;
  FOR target IN SELECT n.nspname AS schema_name FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE t.relname='properties' AND t.relkind='r' AND (n.nspname='public' OR EXISTS(
      SELECT 1 FROM public.communities c WHERE c.isolation_ready AND c.data_schema=n.nspname
        AND n.nspname='community_'||replace(c.id::text,'-',''))) ORDER BY n.nspname
  LOOP
    EXECUTE format('ALTER TABLE %I.properties DROP CONSTRAINT IF EXISTS properties_commercial_status_check',target.schema_name);
    EXECUTE format('ALTER TABLE %I.properties ADD CONSTRAINT properties_commercial_status_check CHECK (commercial_status IN (''for_rent'',''for_rent_and_sale'',''for_sale'',''not_listed'',''available'',''sold''))',target.schema_name);
  END LOOP;
  INSERT INTO public.schema_migrations(version) VALUES(10) ON CONFLICT DO NOTHING;
END $extended_unit_states$;
-- END EXTENDED UNIT STATES UPGRADE
COMMIT;
