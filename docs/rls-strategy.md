# rls-strategy.md

Supabase RLS Strategy — Sistema Finanzas Condominio

# Objetivo

aislar datos por condominio
controlar acceso por rol
proteger tablas

---

# JWT Claims

user_id
role
condominium_id

---

# perfiles

profiles table

id
role
condominium_id

---

# regla base

usuario solo accede a su condominio

```sql
condominium_id = auth.jwt()->>'condominium_id'
```

---

# properties

SELECT

usuario solo su condominio

```sql
condominium_id = auth.jwt()->>'condominium_id'
```

---

# charges

SELECT

join property

```sql
exists (
select 1
from properties p
where p.id = charges.property_id
and p.condominium_id = auth.jwt()->>'condominium_id'
)
```

---

# payments

solo pagos del condominio

```sql
exists (
select 1
from payment_details pd
join charges c on c.id = pd.charge_id
join properties p on p.id = c.property_id
where pd.payment_id = payments.id
and p.condominium_id =
auth.jwt()->>'condominium_id'
)
```

---

# expenses

```sql
condominium_id = auth.jwt()->>'condominium_id'
```

---

# employees

```sql
condominium_id = auth.jwt()->>'condominium_id'
```

---

# owners

join properties

---

# tenants

join tenant_history

---

# admin bypass

role = admin

```sql
auth.jwt()->>'role' = 'admin'
```

---

# propietario policy

solo su propiedad

```sql
owner_rut = auth.jwt()->>'rut'
```

---

# arrendatario policy

solo tenant activo

---

# INSERT policy

solo admin contador

```sql
auth.jwt()->>'role' in ('admin','contador')
```

---

# UPDATE policy

admin contador

---

# DELETE policy

solo admin

---

# activar rls

```sql
alter table properties enable row level security;
```

---

# tablas con RLS

properties
charges
payments
expenses
employees
tenant_history
owners

---

# seguridad adicional

no usar service role frontend
validar backend

---

# flujo

login
jwt
policy
query filtrada

---

# reglas finales

aislamiento por condominio
roles
propietario limitado
arrendatario limitado
admin total
