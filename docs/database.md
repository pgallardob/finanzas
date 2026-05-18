# database.md

Sistema Finanzas Condominio — Database Model

Motor

PostgreSQL (Supabase)

Convenciones

RUT PK personas
UUID entidades
soft delete
timestamps

---

# condominiums

id uuid PK
name text
address text
created_at timestamp

---

# profiles

id uuid PK references auth.users
condominium_id uuid FK
role text
created_at timestamp

---

# owners

rut text PK
full_name text
email text
phone text
active boolean
deleted_at timestamp
created_at timestamp

---

# properties

id uuid PK
condominium_id uuid FK
unit_number text
tower text
floor int
owner_rut text FK owners
coefficient numeric
active boolean
deleted_at timestamp
created_at timestamp

unique(condominium_id, unit_number, tower)

---

# tenants

rut text PK
full_name text
phone text
email text
active boolean
deleted_at timestamp
created_at timestamp

---

# tenant_history

id uuid PK
property_id uuid FK
tenant_rut text FK
start_date date
end_date date
active boolean
created_at timestamp

---

# charges

id uuid PK
property_id uuid FK
period date
amount numeric
interest numeric
late_fee numeric
total numeric
status text
due_date date
created_at timestamp

unique(property_id, period)

---

# payments

id uuid PK
payment_date date
amount numeric
method text
reference text
status text
created_at timestamp

---

# payment_details

id uuid PK
payment_id uuid FK cascade
charge_id uuid FK cascade
amount numeric

---

# providers

rut text PK
name text
email text
phone text

---

# expense_categories

id uuid PK
name text

---

# expenses

id uuid PK
condominium_id uuid FK
provider_rut text FK
category_id uuid FK
amount numeric
description text
status text
expense_date date
created_at timestamp

---

# employees

rut text PK
condominium_id uuid FK
name text
position text
salary numeric
active boolean

---

# payslips

id uuid PK
employee_rut text FK
period date
base_salary numeric
bonuses numeric
deductions numeric
total numeric

unique(employee_rut, period)

---

# monthly_closures

id uuid PK
condominium_id uuid FK
period date
total_income numeric
total_expenses numeric
total_debt numeric
snapshot jsonb
created_at timestamp

---

# audit_logs

id uuid PK
user_id uuid
action text
table_name text
record_id text
old_data jsonb
new_data jsonb
created_at timestamp

---

# relaciones

owners 1:N properties
properties 1:N charges
charges N:N payments
properties 1:N tenant_history
condominiums 1:N properties
condominiums 1:N expenses
employees 1:N payslips

---

# índices recomendados

charges(property_id, period)
payments(payment_date)
expenses(condominium_id)
tenant_history(property_id, active)

---

# soft delete

deleted_at timestamp

aplica

owners
properties
tenants
employees

---

# estados

charges

pending
partial
paid
overdue

payments

pending
approved
rejected

expenses

pending
approved
paid
