# env-spec.md

Environment Variables — Sistema Finanzas Condominio

# Node

NODE_ENV=development
PORT=3000

---

# Supabase

SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

---

# Auth

JWT_SECRET=
JWT_EXPIRES_IN=1d

---

# Database

DB_SCHEMA=public

---

# App

APP_NAME=finanzas-condominio
APP_TIMEZONE=America/Santiago

---

# Cron

CRON_GENERATE_CHARGES=0 0 1 * *
CRON_APPLY_INTEREST=0 2 * * *

---

# Storage Buckets

SUPABASE_BUCKET_RECEIPTS=receipts
SUPABASE_BUCKET_CONTRACTS=contracts
SUPABASE_BUCKET_REPORTS=reports
SUPABASE_BUCKET_PAYSLIPS=payslips

---

# Logging

LOG_LEVEL=debug

---

# Testing

TEST_DB_SCHEMA=test
