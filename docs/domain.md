# domain.md

Sistema Finanzas Condominio — Domain Model

# Entidades

Condominium
Property
Owner
Tenant
TenantHistory
Charge
Payment
PaymentDetail
Expense
Provider
Employee
Payslip
MonthlyClosure
AuditLog

---

# Condominium

Campos

id
name
address
active

Relaciones

Condominium 1:N Properties
Condominium 1:N Expenses
Condominium 1:N Employees

---

# Property

Campos

id
condominiumId
unitNumber
tower
floor
ownerRut
coefficient
active

Relaciones

Property N:1 Owner
Property 1:N Charges
Property 1:N TenantHistory

---

# Owner

Campos

rut
fullName
email
phone
active

Relaciones

Owner 1:N Properties

---

# Tenant

Campos

rut
fullName
phone
email
active

---

# TenantHistory

Campos

id
propertyId
tenantRut
startDate
endDate
active

Reglas

solo uno activo por propiedad

---

# Charge

Campos

id
propertyId
period
amount
interest
lateFee
total
status
dueDate

Estados

pending
partial
paid
overdue

Reglas

acepta pagos parciales
calcula mora
cambia estado

---

# Payment

Campos

id
paymentDate
amount
method
reference
status

Estados

pending
approved
rejected

---

# PaymentDetail

Campos

id
paymentId
chargeId
amount

Relación

Payment N:N Charges

---

# Expense

Campos

id
condominiumId
providerRut
categoryId
amount
description
status
expenseDate

Estados

pending
approved
paid

---

# Provider

Campos

rut
name
email
phone

---

# Employee

Campos

rut
condominiumId
name
position
salary
active

---

# Payslip

Campos

id
employeeRut
period
baseSalary
bonuses
deductions
total

---

# MonthlyClosure

Campos

id
condominiumId
period
totalIncome
totalExpenses
totalDebt
snapshot

---

# AuditLog

Campos

id
userId
action
tableName
recordId
oldData
newData
createdAt

---

# Value Objects

Money
Period
Rut

---

# Enums

ChargeStatus
PaymentStatus
ExpenseStatus
Role

---

# Domain Services

ChargeDomainService
PaymentDomainService
ClosureDomainService
TenantDomainService

---

# Use Cases

GenerateMonthlyCharges
RegisterPayment
ApplyInterest
ChangeTenant
CloseMonth
CreateExpense
CreateProperty

---

# Reglas Dominio

Propiedad solo un tenant activo
Charge acepta pagos parciales
Payment puede pagar múltiples charges
Cierre mensual bloquea periodo

---

# Relaciones

Condominium
└── Properties
├── Owner
├── TenantHistory
└── Charges
└── Payments

Condominium
├── Expenses
└── Employees
└── Payslips
