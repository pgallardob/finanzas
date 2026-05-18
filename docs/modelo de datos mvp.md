# MODELO DE DATOS MVP — WebApp Finanzas Condominio

## Módulos que cubre la DB

- Usuarios + Roles (profiles)
- Propiedades + Propietarios (properties + owners)
- Arrendatarios + Historial (tenants + tenant_history)
- Cobros mensuales (charges)
- Pagos (payments + payment_details)
- Egresos + Proveedores (expenses + providers + expense_categories)
- Empleados + Contratos (employees + employee_contracts)
- Liquidaciones (payslips)
- Auditoría (audit_logs)
- Cierre mensual (monthly_closures)
- Archivos (files - metadata de storage)

## Relaciones Principales

```
owners (rut PK) ── properties (uuid) ── charges (uuid) ── payments (uuid)
                         │                                  └── payment_details
                         └── tenant_history (uuid) ── tenants (rut PK)

expenses (uuid) ── providers (rut PK)
expenses (uuid) ── expense_categories (uuid)

employees (rut PK) ── employee_contracts (uuid)
employees (rut PK) ── payslips (uuid)
```

---

________________________________

ORDEN PARA CREAR EN SUPABASE

Ejecuta en este orden:

profiles
owners
properties
tenants
tenant_history
charges
payments
payment_details
providers
expense_categories
expenses
employees
employee_contracts
payslips
audit_logs
monthly_closures
files


## Criterios de Diseño

### PK por tipo de entidad:

| Entidad | PK | Formato | Ejemplo |
|---------|-----|---------|---------|
| Personas (owners, tenants, employees, providers) | text (RUT) | 12345678-9 | PK legible |
| Transacciones | uuid | gen_random_uuid() | charges, payments |
| Categorías/Listas | uuid | gen_random_uuid() | expense_categories |
| Auth | uuid | references auth.users | profiles |

### Campos obligatorios en todas las tablas:
- `created_at timestamp default now()`
- `updated_at timestamp default now()` (opcional)
- `active boolean default true` (para soft delete lógico)
- `deleted_at timestamp` (para soft delete físico en base de datos)

### Tipos de datos:
- **RUT**: `text` con formato validado 12345678-9
- **Montos**: `integer` para valores enteros (pesos chilenos sin centavos)
- **Estados**: `text` con CHECK constraint
- **Metadata flexible**: `jsonb` para snapshots o datos variables
- **Fechas**: `date` para fechas sin hora, `timestamp` para eventos

---


1. USUARIOS (SUPABASE AUTH)
create table profiles (
  id uuid primary key references auth.users(id),
  full_name text,
  role text check (role in ('admin','comite','contador')),
  created_at timestamp default now(),
  active boolean default true
);


2. PROPIETARIOS (RUT PK)
create table owners (
  rut text primary key,
  full_name text not null,
  email text,
  phone text,
  address text,
  active boolean default true,
  created_at timestamp default now()
);


3. PROPIEDADES
create table properties (
  id uuid primary key default gen_random_uuid(),
  unit_number text not null,
  tower text,
  floor int,
  owner_rut text references owners(rut),
  coefficient numeric(10,4),
  active boolean default true,
  created_at timestamp default now()
);


4. ARRENDATARIOS (RUT PK)
create table tenants (
  rut text primary key,
  full_name text not null,
  phone text,
  email text,
  family_group int default 1,  -- número de personas en grupo familiar
  status text default 'activo' check (status in ('activo', 'arrendada', 'inactivo')),
  property_number text,  -- N° de casa/depto asignado
  active boolean default true,
  deleted_at timestamp,
  created_at timestamp default now()
);


5. HISTORIAL ARRENDATARIOS
create table tenant_history (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references properties(id),
  tenant_rut text references tenants(rut),
  start_date date,
  end_date date,
  active boolean default true,
  created_at timestamp default now()
);


6. COBROS MENSUALES
create table charges (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references properties(id),
  period date,
  concept text,
  amount integer,
  interest integer default 0,
  total integer,
  status text check (status in ('pending','partial','paid')),
  due_date date,
  created_at timestamp default now()
);


7. PAGOS
create table payments (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references properties(id),
  payment_date date,
  amount numeric(12,2),
  method text,
  reference text,
  receipt_url text,
  created_by uuid references profiles(id),
  created_at timestamp default now()
);


8. DETALLE PAGOS
create table payment_details (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid references payments(id),
  charge_id uuid references charges(id),
  amount numeric(12,2)
);


9. PROVEEDORES (RUT PK)
create table providers (
  rut text primary key,
  name text,
  email text,
  phone text,
  active boolean default true,
  created_at timestamp default now()
);


10. CATEGORÍAS EGRESOS
create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text
);


11. EGRESOS
create table expenses (
  id uuid primary key default gen_random_uuid(),
  provider_rut text references providers(rut),
  category_id uuid references expense_categories(id),
  amount numeric(12,2),
  description text,
  expense_date date,
  status text check (status in ('pending','approved','paid')),
  receipt_url text,
  created_by uuid references profiles(id),
  created_at timestamp default now()
);


12. EMPLEADOS (RUT PK)
create table employees (
  rut text primary key,
  full_name text not null,
  position text,  -- cargo/función (ej: conserje, administrador)
  salary integer,  -- salario base mensual
  phone text,
  email text,
  start_date date,  -- fecha de inicio en el condominio
  end_date date,    -- fecha de término (null si está activo)
  status text default 'activo' check (status in ('activo', 'inactivo', 'licencia')),
  active boolean default true,
  deleted_at timestamp,
  created_at timestamp default now()
);


13. CONTRATOS EMPLEADOS
create table employee_contracts (
  id uuid primary key default gen_random_uuid(),
  employee_rut text references employees(rut),
  start_date date,
  end_date date,
  salary integer,
  contract_url text,
  active boolean default true,
  created_at timestamp default now()
);


14. LIQUIDACIONES
create table payslips (
  id uuid primary key default gen_random_uuid(),
  employee_rut text references employees(rut),
  period date not null,  -- mes/año de la liquidación
  base_salary integer not null,
  bonuses integer default 0,
  deductions integer default 0,
  total integer not null,
  notes text,  -- notas adicionales
  pdf_url text,  -- URL al archivo PDF generado en Storage
  created_by uuid references profiles(id),
  created_at timestamp default now()
);

-- Índice único para evitar duplicados
-- unique(employee_rut, period)


15. AUDITORÍA
create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id),
  action text,
  table_name text,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamp default now()
);


16. CIERRE MENSUAL
create table monthly_closures (
  id uuid primary key default gen_random_uuid(),
  period date,
  total_income bigint,
  total_expenses bigint,
  total_debt bigint,
  snapshot jsonb,
  created_at timestamp default now()
);


17. ARCHIVOS (Metadata de Storage)
create table files (
  id uuid primary key default gen_random_uuid(),
  bucket text not null,  -- nombre del bucket (receipts, contracts, payslips, reports)
  path text not null,    -- ruta completa en el bucket
  filename text,         -- nombre original del archivo
  mime_type text,        -- tipo de archivo (application/pdf, image/jpeg, etc.)
  size_bytes int,        -- tamaño en bytes
  entity text,           -- entidad relacionada (payments, expenses, payslips, etc.)
  entity_id text,        -- ID del registro relacionado
  uploaded_by uuid references profiles(id),
  created_at timestamp default now()
);

---

## Relaciones Clave

```
owners.rut (PK) ───────► properties.owner_rut (FK)
tenants.rut (PK) ───────► tenant_history.tenant_rut (FK)
providers.rut (PK) ─────► expenses.provider_rut (FK)
employees.rut (PK) ─────► employee_contracts.employee_rut (FK)
employees.rut (PK) ─────► payslips.employee_rut (FK)
charges.id (PK) ─────────► payment_details.charge_id (FK)
payments.id (PK) ───────► payment_details.payment_id (FK)
profiles.id (PK) ──────► audit_logs.user_id (FK)
```

---

## Índices Recomendados

```sql
-- Búsquedas frecuentes
create index idx_properties_owner on properties(owner_rut);
create index idx_properties_unit on properties(unit_number, tower);
create index idx_charges_property on charges(property_id, period);
create index idx_charges_status on charges(status);
create index idx_payments_date on payments(payment_date);
create index idx_payments_property on payments(property_id);
create index idx_expenses_date on expenses(expense_date);
create index idx_expenses_provider on expenses(provider_rut);
create index idx_tenant_history_property on tenant_history(property_id, active);
create index idx_tenant_history_dates on tenant_history(start_date, end_date);
create index idx_payslips_employee on payslips(employee_rut, period);
create index idx_audit_logs_user on audit_logs(user_id, created_at);
create index idx_audit_logs_table on audit_logs(table_name, record_id);
```

---

## Estados del Sistema

### Charges (Cobros)
- `pending` - Pendiente de pago
- `partial` - Pago parcial recibido
- `paid` - Pagado completamente
- `overdue` - Vencido (mora aplicada)

### Payments (Pagos)
- `pending` - Pendiente de verificación
- `approved` - Aprobado y aplicado
- `rejected` - Rechazado

### Expenses (Egresos)
- `pending` - Pendiente de aprobación
- `approved` - Aprobado, pendiente de pago
- `paid` - Pagado

### Employees (Empleados)
- `activo` - Trabajando actualmente
- `inactivo` - Ya no trabaja
- `licencia` - En licencia temporal

### Tenants (Arrendatarios)
- `activo` - Vive actualmente
- `arrendada` - Propiedad arrendada (estado especial)
- `inactivo` - Ya no es arrendatario

---

## Soft Delete

Tablas con `deleted_at` (borrado lógico):
- `owners`
- `properties`
- `tenants`
- `employees`
- `providers`

Consultas deben filtrar: `WHERE deleted_at IS NULL`

---

## RLS (Row Level Security)

Todas las tablas deben tener:
```sql
alter table <tabla> enable row level security;
```

Políticas básicas:
- Admin: acceso total
- Comité: lectura + escritura (solo sus datos)
- Contador: lectura de todo, escritura en pagos/egresos

---
