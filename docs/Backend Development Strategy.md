# BACKEND DEVELOPMENT STRATEGY

Sistema Finanzas Condominio — Supabase + Node + TypeScript

Este documento define **cómo construir el backend completo** usando
Clean Architecture + DDD Lite.

---

# 1. STACK BACKEND

Runtime
Node.js + TypeScript

Framework
Express

DB
Supabase PostgreSQL

Auth
Supabase Auth JWT

Testing
Vitest
Supertest
Playwright (E2E)

Arquitectura
Clean Architecture + DDD Lite

---

# 2. ARQUITECTURA BACKEND

```id="ark1"
Controller
   ↓
Use Case
   ↓
Domain Service
   ↓
Entity
   ↓
Repository
   ↓
Supabase
```

---

# 3. CAPAS BACKEND

### Controllers

Responsabilidad

* recibir request
* validar input
* llamar use case
* devolver response

NO lógica negocio

---

### Use Cases

Responsabilidad

* orquestar dominio
* manejar transacciones
* coordinar repositorios

---

### Domain

Contiene

entities
value objects
domain services
enums

---

### Repositories

Responsabilidad

* acceso DB
* queries
* persistencia

---

### Middleware

auth
roles
error handler
audit

---

# 4. ESTRUCTURA BACKEND

```id="ark2"
src
 ├── domain
 │   ├── entities
 │   ├── services
 │   ├── value-objects
 │   └── enums
 │
 ├── use-cases
 │
 ├── repositories
 │
 ├── controllers
 │
 ├── routes
 │
 ├── middleware
 │
 ├── config
 │
 ├── utils
 │
 └── app.ts
```

---

# 5. ESTRUCTURA POR MODULO

Ejemplo payments

```id="ark3"
payments
 ├── PaymentController.ts
 ├── RegisterPaymentUseCase.ts
 ├── PaymentRepository.ts
 └── routes.ts
```

---

# 6. FLUJO REQUEST

Ejemplo registrar pago

```id="ark4"
POST /payments
   ↓
PaymentController
   ↓
RegisterPaymentUseCase
   ↓
PaymentDomainService
   ↓
Charge.applyPayment()
   ↓
PaymentRepository.save()
```

---

# 7. DOMAIN RULES

Charge

* pagos parciales
* mora automática
* estados

Payment

* puede pagar múltiples charges

Tenant

* solo uno activo

Closure

* bloquea periodo

---

# 8. TRANSACCIONES

Necesarias en:

register payment
close month
generate charges

Ejemplo

```ts id="ark5"
begin

insert payment
update charge
insert detail

commit
```

---

# 9. MANEJO ERRORES

Tipos

ValidationError
DomainError
AuthError
NotFoundError

Ejemplo

```ts id="ark6"
throw new DomainError("payment exceeds debt")
```

Middleware

error.middleware.ts

---

# 10. VALIDACIÓN

Usar

Zod

Validar

body
params
query

---

# 11. AUTENTICACIÓN

Flow

frontend login supabase
token jwt
backend middleware valida

middleware

auth.middleware.ts

---

# 12. AUTORIZACIÓN

roles

admin
comite
contador

middleware

role.middleware.ts

---

# 13. REPOSITORIES

Ejemplo

ChargeRepository

findById()
findPending()
save()
update()

---

# 14. USE CASES

GenerateMonthlyCharges
RegisterPayment
ApplyInterest
ChangeTenant
CloseMonth
CreateExpense
CreateProperty

---

# 15. DOMAIN SERVICES

ChargeDomainService
PaymentDomainService
ClosureDomainService
TenantDomainService

---

# 16. CRON JOBS

daily

apply interest

monthly

generate charges

---

# 17. LOGGING

log request
log errors
log domain

---

# 18. AUDITORÍA

guardar

user
action
table
old
new

---

# 19. TESTING

Unit

entities
services

Integration

repositories

E2E

endpoints

---

# 20. ORDEN DESARROLLO

1 domain entities
2 value objects
3 enums
4 repositories
5 domain services
6 use cases
7 controllers
8 routes
9 middleware
10 tests

---

# 21. ENDPOINTS

/auth/login
/properties
/owners
/tenants
/charges
/payments
/expenses
/employees
/dashboard
/reports

---

# 22. RESPONSE FORMAT

success

```json id="ark7"
{
 "success": true,
 "data": {}
}
```

error

```json id="ark8"
{
 "success": false,
 "error": "message"
}
```

---

# 23. PAGINACIÓN

query

?page=1&limit=10

---

# 24. FILTROS

period
property
status

---

# 25. SEGURIDAD

RLS supabase
JWT validation
role middleware

---

# 26. BUENAS PRACTICAS

no lógica controllers
no lógica repositorios
dominio puro
transacciones pagos
soft delete


