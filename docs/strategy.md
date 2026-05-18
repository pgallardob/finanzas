# strategy.md

Backend Development Strategy — Sistema Finanzas Condominio

# Arquitectura

Clean Architecture + DDD Lite

Capas

Controller
Use Case
Domain
Repository
Database

---

# Flujo Backend

Request
↓
Controller
↓
UseCase
↓
Domain Service
↓
Entity
↓
Repository
↓
Supabase

---

# Principios

Controllers sin lógica
Domain puro
UseCases orquestan
Repositories solo DB

---

# Estructura Backend

```txt id="str1"
src
 ├── modules
 ├── domain
 ├── application
 ├── infrastructure
 ├── common
 └── config
```

---

# Controllers

Responsabilidad

recibir request
validar dto
llamar usecase
responder

---

# Use Cases

Responsabilidad

orquestar dominio
manejar transacciones
coordinar repositorios

---

# Domain

Contiene

entities
value objects
services
enums

---

# Repositories

Responsabilidad

queries
persistencia
supabase

---

# Transacciones

Usar en

register payment
close month
generate charges

---

# Validación

DTOs

class-validator

---

# Autenticación

Supabase JWT

Auth Guard

---

# Autorización

Roles

admin
comite
contador

RolesGuard

---

# Logging

request logging
error logging

---

# Auditoría

audit_logs table

guardar

user
action
old
new

---

# Cron Jobs

generate charges mensual
apply interest diario

---

# Testing

Unit

entities
services

Integration

repositories

E2E

endpoints

---

# Estados

Charge

pending
partial
paid
overdue

Payment

pending
approved
rejected

Expense

pending
approved
paid

---

# Reglas Negocio

Pago parcial permitido
Mora automática
Tenant único activo
Cierre bloquea periodo

---

# Performance

usar índices
queries paginadas
filtros por condominio

---

# Seguridad

JWT validation
RLS supabase
roles guard

---

# Response Format

success

{
success:true,
data:{}
}

error

{
success:false,
error:"message"
}

---

# Orden Desarrollo

1 entities
2 value objects
3 enums
4 repositories
5 domain services
6 use cases
7 controllers
8 guards
9 tests

---

# Módulos

properties
owners
tenants
charges
payments
expenses
employees
dashboard
reports
closures
