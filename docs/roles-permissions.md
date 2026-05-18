# roles-permissions.md

Sistema Finanzas Condominio — Roles & Permissions

# Roles

admin
comite
contador
propietario
arrendatario

---

# admin

acceso total

permisos

condominiums CRUD
properties CRUD
owners CRUD
tenants CRUD
charges CRUD
payments CRUD
expenses CRUD
employees CRUD
closures
reports
dashboard
audit

---

# comite

permisos

properties read
owners read
tenants read
charges read
payments read
expenses CRUD
reports read
dashboard read

---

# contador

permisos

charges CRUD
payments CRUD
expenses CRUD
closures CRUD
reports CRUD
dashboard read

---

# propietario

permisos

ver propiedad
ver charges
ver payments
ver deuda
ver reportes propios

---

# arrendatario

permisos

ver charges
ver pagos
ver deuda

---

# matriz permisos

condominiums

admin CRUD
comite R
contador R

---

properties

admin CRUD
comite R
contador R

---

owners

admin CRUD
comite R

---

tenants

admin CRUD
comite R

---

charges

admin CRUD
contador CRUD
comite R
propietario R
arrendatario R

---

payments

admin CRUD
contador CRUD
propietario R
arrendatario R

---

expenses

admin CRUD
contador CRUD
comite CRUD

---

employees

admin CRUD

---

payslips

admin CRUD
contador CRUD

---

closures

admin CRUD
contador CRUD

---

reports

admin R
contador R
comite R
propietario R propio

---

dashboard

admin R
contador R
comite R

---

# reglas

propietario solo su propiedad
arrendatario solo su unidad
comite solo su condominio

---

# implementación

RolesGuard
@Roles decorator

---

# ejemplo

@Roles("admin")

---

# acceso por condominio

validar

user.condominium_id == resource.condominium_id
