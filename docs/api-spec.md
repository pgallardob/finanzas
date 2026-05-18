# api-spec.md

API Specification — Sistema Finanzas Condominio

Base URL

/api

---

# AUTH

GET /auth/me
POST /auth/login
POST /auth/logout

---

# CONDOMINIUMS

GET /condominiums
POST /condominiums
GET /condominiums/:id
PATCH /condominiums/:id
DELETE /condominiums/:id

---

# PROPERTIES

GET /properties
POST /properties
GET /properties/:id
PATCH /properties/:id
DELETE /properties/:id

Filters

condominiumId
tower
ownerRut

---

# OWNERS

GET /owners
POST /owners
GET /owners/:rut
PATCH /owners/:rut
DELETE /owners/:rut

---

# TENANTS

GET /tenants
POST /tenants
GET /tenants/:rut
PATCH /tenants/:rut
DELETE /tenants/:rut

---

# TENANT HISTORY

GET /tenant-history
POST /tenant-history
PATCH /tenant-history/:id

---

# CHARGES

GET /charges
POST /charges
GET /charges/:id
PATCH /charges/:id

Filters

propertyId
period
status

---

# GENERATE CHARGES

POST /charges/generate

body

period

---

# APPLY INTEREST

POST /charges/apply-interest

---

# PAYMENTS

GET /payments
POST /payments
GET /payments/:id

---

# REGISTER PAYMENT

POST /payments/register

body

amount
method
charges[]

---

# PAYMENT DETAILS

GET /payment-details

---

# EXPENSES

GET /expenses
POST /expenses
GET /expenses/:id
PATCH /expenses/:id
DELETE /expenses/:id

---

# PROVIDERS

GET /providers
POST /providers
GET /providers/:rut
PATCH /providers/:rut

---

# EMPLOYEES

GET /employees
POST /employees
GET /employees/:rut
PATCH /employees/:rut
DELETE /employees/:rut

---

# PAYSLIPS

GET /payslips
POST /payslips
GET /payslips/:id

---

# DASHBOARD

GET /dashboard/summary
GET /dashboard/debt
GET /dashboard/income

---

# REPORTS

GET /reports/income
GET /reports/expenses
GET /reports/debt

---

# CLOSURES

GET /closures
POST /closures
GET /closures/:id

---

# CLOSE MONTH

POST /closures/close

body

period

---

# AUDIT

GET /audit

---

# PAGINATION

?page=1&limit=10

---

# RESPONSE SUCCESS

{
success: true,
data: {}
}

---

# RESPONSE ERROR

{
success: false,
error: "message"
}
