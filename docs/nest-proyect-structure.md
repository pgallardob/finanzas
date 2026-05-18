# nest-project-structure.md

NestJS Project Structure — Sistema Finanzas Condominio

# Estructura Principal

```txt
src
 ├── modules
 ├── domain
 ├── application
 ├── infrastructure
 ├── common
 ├── config
 └── main.ts
```

---

# modules

Contiene módulos funcionales

```txt
modules
 ├── properties
 ├── owners
 ├── tenants
 ├── charges
 ├── payments
 ├── expenses
 ├── providers
 ├── employees
 ├── dashboard
 ├── reports
 └── closures
```

---

# estructura módulo

```txt
charges
 ├── charges.module.ts
 ├── charges.controller.ts
 ├── charges.service.ts
 ├── dto
 └── use-cases
```

---

# domain

```txt
domain
 ├── entities
 ├── services
 ├── value-objects
 └── enums
```

---

# entities

```txt
entities
 ├── Property.ts
 ├── Owner.ts
 ├── Tenant.ts
 ├── Charge.ts
 ├── Payment.ts
 ├── Expense.ts
 ├── Employee.ts
 ├── Payslip.ts
 └── MonthlyClosure.ts
```

---

# domain services

```txt
services
 ├── ChargeDomainService.ts
 ├── PaymentDomainService.ts
 ├── ClosureDomainService.ts
 └── TenantDomainService.ts
```

---

# value objects

```txt
value-objects
 ├── Money.ts
 ├── Period.ts
 └── Rut.ts
```

---

# application

```txt
application
 ├── use-cases
 └── dto
```

---

# use cases

```txt
use-cases
 ├── GenerateCharges.usecase.ts
 ├── RegisterPayment.usecase.ts
 ├── ApplyInterest.usecase.ts
 ├── ChangeTenant.usecase.ts
 ├── CloseMonth.usecase.ts
 └── CreateExpense.usecase.ts
```

---

# infrastructure

```txt
infrastructure
 ├── repositories
 ├── database
 └── supabase
```

---

# repositories

```txt
repositories
 ├── ChargeRepository.ts
 ├── PaymentRepository.ts
 ├── PropertyRepository.ts
 ├── ExpenseRepository.ts
 └── EmployeeRepository.ts
```

---

# supabase

```txt
supabase
 ├── supabase.client.ts
 └── supabase.module.ts
```

---

# common

```txt
common
 ├── guards
 ├── filters
 ├── interceptors
 └── decorators
```

---

# guards

auth.guard.ts
roles.guard.ts

---

# filters

http-exception.filter.ts

---

# interceptors

logging.interceptor.ts

---

# decorators

roles.decorator.ts

---

# config

```txt
config
 ├── app.config.ts
 ├── supabase.config.ts
 └── env.config.ts
```

---

# flujo request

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

# main.ts

bootstrap NestJS
global pipes
global filters
cors

---

# AppModule

importa módulos

PropertiesModule
ChargesModule
PaymentsModule
ExpensesModule
EmployeesModule

---

# naming conventions

entity

Charge.ts

use case

RegisterPayment.usecase.ts

dto

CreatePayment.dto.ts

repository

ChargeRepository.ts

---

# reglas

domain sin nestjs
usecase orquesta
repository acceso datos
controller solo http

---

# orden implementación

entities
value objects
repositories
domain services
use cases
modules
controllers
guards
tests
