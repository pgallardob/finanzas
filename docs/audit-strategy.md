# audit-strategy.md

Audit Strategy — Sistema Finanzas Condominio

# Objetivo

registrar cambios críticos

---

# Tablas auditadas

charges
payments
expenses
properties
owners
tenants
closures

---

# audit_logs

id
user_id
action
table_name
record_id
old_data
new_data
created_at

---

# Actions

INSERT
UPDATE
DELETE
APPROVE
CLOSE

---

# Ejemplo

UPDATE charge

old

status pending

new

status paid

---

# Trigger Backend

before update
guardar old
guardar new

---

# Campos obligatorios

user_id
table
record_id

---

# Eventos críticos

registrar pago
eliminar pago
cierre mensual
editar charge
editar expense

---

# Ejemplo Registro

{
table:"charges",
action:"UPDATE",
old:{status:"pending"},
new:{status:"paid"}
}

---

# Retención

no borrar audit logs

---

# Acceso

solo admin
solo lectura

---

# Endpoint

GET /audit
