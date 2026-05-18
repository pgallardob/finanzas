# seed-data.md

Seed Data — Sistema Finanzas Condominio

# Roles

admin
contador
comite
propietario
arrendatario

---

# Condominio Demo

id
name "Condominio Demo"

---

# Usuario Admin

email [admin@test.com](mailto:admin@test.com)
role admin

---

# Categorías Gastos

mantencion
seguridad
limpieza
electricidad
agua
otros

---

# Propiedad Demo

unit 101
tower A

---

# Owner Demo

rut 11111111-1
name Propietario Demo

---

# Tenant Demo

rut 22222222-2
name Arrendatario Demo

---

# Charges Demo

period current
amount 50000

---

# Expense Demo

category mantencion
amount 20000

---

# Employee Demo

rut 33333333-3
salary 500000

---

# Script

npm run seed

---

# Orden Seed

roles
condominio
usuarios
owners
properties
tenants
charges
expenses
employees
