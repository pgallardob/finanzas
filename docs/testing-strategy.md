# testing-strategy.md

Testing Strategy — Sistema Finanzas Condominio

# Tipos Testing

Unit
Integration
E2E

---

# Herramientas

Unit

Vitest

Integration

Supertest

E2E

Playwright

---

# Estructura

```txt id="t1"
test
 ├── unit
 ├── integration
 └── e2e
```

---

# Unit Tests

Probar

entities
domain services
value objects

---

# Unit Charge

Casos

pago total
pago parcial
mora
estado overdue

---

# Unit Payment

Casos

distribución pagos
múltiples charges

---

# Unit Tenant

Casos

cambio tenant
solo uno activo

---

# Integration Tests

Probar

repositories
database
supabase

---

# Integration Charges

crear charge
buscar charge
filtrar period

---

# Integration Payments

crear payment
crear payment_details
actualizar charges

---

# E2E Tests

Probar

flows completos

---

# E2E Register Payment

crear property
crear charge
registrar pago
verificar estado

---

# E2E Generate Charges

crear propiedades
generar cobros
verificar registros

---

# E2E Close Month

crear payments
crear expenses
cerrar periodo

---

# Coverage Objetivo

entities 100%
services 90%
usecases 85%
controllers 70%

---

# Naming

```txt id="t2"
charge.entity.spec.ts
payment.service.spec.ts
register-payment.e2e.ts
```

---

# Test Data

usar fixtures

properties.fixture.ts
charges.fixture.ts

---

# Setup DB Testing

database test
seed data
rollback

---

# Mocking

mock repositories
mock supabase

---

# Pipeline

test unit
test integration
test e2e

---

# Comandos

npm run test
npm run test:unit
npm run test:integration
npm run test:e2e

---

# Validaciones críticas

pago parcial
mora automática
tenant único
cierre mensual
multi condominio

---

# Orden Testing

entities
services
usecases
repositories
controllers
e2e

---

# Reglas

no test controllers simples
test lógica dominio
test cálculos financieros
test transacciones
