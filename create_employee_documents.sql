-- Tabla de Liquidaciones de Sueldo
CREATE TABLE IF NOT EXISTS employee_payrolls (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_rut text NOT NULL REFERENCES employees(rut),
    period text NOT NULL, -- Formato: 2024-01
    gross_amount integer NOT NULL,
    deductions integer DEFAULT 0,
    net_amount integer NOT NULL,
    file_url text,
    file_name text,
    file_type text DEFAULT 'pdf',
    created_at timestamp DEFAULT now(),
    created_by uuid REFERENCES profiles(id)
);

-- Tabla de Contratos
CREATE TABLE IF NOT EXISTS employee_contracts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_rut text NOT NULL REFERENCES employees(rut),
    contract_type text NOT NULL, -- indefinido, plazo_fijo, honorarios
    start_date date NOT NULL,
    end_date date,
    file_url text,
    file_name text,
    file_type text DEFAULT 'pdf',
    status text DEFAULT 'active', -- active, terminated, expired
    created_at timestamp DEFAULT now()
);

-- Tabla de Licencias Médicas
CREATE TABLE IF NOT EXISTS employee_licenses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_rut text NOT NULL REFERENCES employees(rut),
    license_type text NOT NULL, -- enfermedad, accidente, maternal, etc
    start_date date NOT NULL,
    end_date date NOT NULL,
    days_count integer,
    file_url text,
    file_name text,
    file_type text DEFAULT 'pdf',
    status text DEFAULT 'active',
    created_at timestamp DEFAULT now()
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_payrolls_employee ON employee_payrolls(employee_rut);
CREATE INDEX IF NOT EXISTS idx_contracts_employee ON employee_contracts(employee_rut);
CREATE INDEX IF NOT EXISTS idx_licenses_employee ON employee_licenses(employee_rut);
