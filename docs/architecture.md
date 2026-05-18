# architecture.md

Sistema Finanzas Condominio — Arquitectura

# Arquitectura General

Frontend (SPA)
Vanilla JS + Tailwind

↓

Backend API
NestJS + TypeScript

↓

Supabase
PostgreSQL
Auth
Storage

---

# Capas

Presentation Layer
Controllers
Guards
Filters

Application Layer
Use Cases
DTOs

Domain Layer
Entities
Domain Services
Value Objects

Infrastructure Layer
Repositories
Supabase Client
Database

---

# Flujo Request

Client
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

# Componentes

Frontend
Backend
Database
Auth
Storage
Cron Jobs

---

# Backend

NestJS Modular

Modules
Controllers
Services
Providers

---

# Domain

Entities
Value Objects
Enums
Domain Services

---

# Application

Use Cases
DTOs

---

# Infrastructure

Repositories
Supabase
Persistence

---

# Database

PostgreSQL Supabase

Multi Condominio
RUT PK
Soft Delete
Audit Logs

---

# Seguridad

JWT Supabase
Guards NestJS
Roles

---

# Cron Jobs

Generar cobros mensual
Calcular mora diaria

---

# Testing

Unit
Integration
E2E

---

# Storage

receipts
contracts
reports
payslips

---

# Modules

Properties
Owners
Tenants
Charges
Payments
Expenses
Employees
Reports
Dashboard
Audit
Closure

---

# Dependency Flow

modules → application → domain → infrastructure

Nunca al revés
