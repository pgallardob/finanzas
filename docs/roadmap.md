# ROADMAP COMPLETO — WebApp Finanzas Condominio

## Arquitectura del Sistema

```
Frontend (Vanilla JS + Tailwind CSS + Bootstrap Icons + Chart.js)
                    ↓
         REST API (JSON)
                    ↓
Backend (Node.js + TypeScript + Express)
                    ↓
         Supabase Client
                    ↓
    PostgreSQL + Auth + Storage
```

---

## Stack Tecnológico

| Capa | Tecnología |
|------|-----------|
| Frontend | Vanilla JavaScript, Tailwind CSS, Bootstrap Icons, Chart.js |
| Backend | Node.js, TypeScript, Express |
| Base de Datos | PostgreSQL (Supabase) |
| Auth | Supabase Auth |
| Storage | Supabase Storage |
| API REST | JSON over HTTP |

---

## Estructura de Base de Datos (17 Tablas)

1. **profiles** - Usuarios del sistema (vinculado a Supabase Auth)
2. **owners** - Propietarios (RUT como PK)
3. **properties** - Propiedades/casas
4. **tenants** - Arrendatarios (RUT como PK)
5. **tenant_history** - Historial de arrendatarios por propiedad
6. **charges** - Cobros mensuales
7. **payments** - Pagos recibidos
8. **payment_details** - Detalle de pagos (relación N:N)
9. **providers** - Proveedores (RUT como PK)
10. **expense_categories** - Categorías de egresos
11. **expenses** - Egresos/gastos
12. **employees** - Empleados (RUT como PK)
13. **employee_contracts** - Contratos de empleados
14. **payslips** - Liquidaciones de sueldo
15. **audit_logs** - Auditoría de cambios
16. **monthly_closures** - Cierres mensuales
17. **files** - Archivos adjuntos (metadata)

---

## Fases de Desarrollo

### FASE 1: Base del Sistema ✅
- [x] Servidor Express configurado
- [x] Cliente Supabase conectado
- [x] Middlewares base (CORS, JSON, logging)
- [x] Estructura de carpetas backend/frontend
- [x] Ruta de health check (/api/health)

**Entregable:** Servidor corriendo en puerto 3001

---

### FASE 2: Autenticación y Usuarios
- [ ] Login con Supabase Auth
- [ ] Middleware de validación de token JWT
- [ ] Roles (admin, comite, contador)
- [ ] CRUD de usuarios (profiles)
- [ ] Página de login en frontend
- [ ] Protección de rutas

**Tablas:** profiles
**Frontend:** login.html, auth.js
**Testing:** Login exitoso, token válido

---

### FASE 3: Propietarios y Propiedades ✅
- [x] CRUD completo de propietarios (owners)
- [x] CRUD de propiedades (properties)
- [x] Relación propietario → propiedad
- [x] Campo "N° de Casa" (property_number)
- [x] Filtros por RUT, nombre, casa
- [ ] Soft delete (deleted_at)

**Tablas:** owners, properties
**Frontend:** owners.html (con tabs propietarios/arrendatarios)
**Testing:** Crear propietario, asignar propiedad, filtrar

---

### FASE 4: Arrendatarios e Historial ✅
- [x] CRUD de arrendatarios (tenants)
- [x] Tab selector propietarios/arrendatarios
- [x] Campo "N° de Casa" en arrendatarios
- [ ] Historial de arrendatarios (tenant_history)
- [ ] Cambio de arrendatario (cerrar anterior, abrir nuevo)
- [ ] Soft delete

**Tablas:** tenants, tenant_history
**Frontend:** owners.html (tab arrendatarios)
**Testing:** Cambiar arrendatario, ver historial

---

### FASE 5: Cobros Mensuales (Charges)
- [ ] Generar cobros masivos por período
- [ ] Configurar monto base por propiedad
- [ ] Cálculo automático de mora/interest
- [ ] Estados: pending, partial, paid, overdue
- [ ] Fecha de vencimiento (due_date)
- [ ] Listado de cobros pendientes por propiedad

**Tablas:** charges
**Frontend:** charges.html
**Backend:** chargesController, chargesService
**Testing:** Generar cobros mes, aplicar mora

---

### FASE 6: Pagos (Payments)
- [ ] Registrar pagos individuales
- [ ] Soportar pagos parciales
- [ ] Múltiples métodos de pago (efectivo, transferencia, etc.)
- [ ] Relación pago → cobros (payment_details)
- [ ] Estados: pending, approved, rejected
- [ ] Subir comprobante de pago (receipt_url)
- [ ] Historial de pagos por propiedad

**Tablas:** payments, payment_details
**Frontend:** payments.html
**Backend:** paymentsController, paymentsService
**Testing:** Pago parcial, pago múltiples cobros

---

### FASE 7: Egresos y Proveedores
- [ ] CRUD de proveedores (providers)
- [ ] CRUD de categorías de egresos
- [ ] CRUD de egresos (expenses)
- [ ] Estados: pending, approved, paid
- [ ] Adjuntar boleta/factura
- [ ] Filtros por fecha, categoría, proveedor

**Tablas:** providers, expense_categories, expenses
**Frontend:** expenses.html
**Backend:** expensesController, providersController
**Testing:** Crear egreso, cambiar estados

---

### FASE 8: Empleados y Contratos
- [ ] CRUD de empleados (employees)
- [ ] CRUD de contratos (employee_contracts)
- [ ] Estados: activo, inactivo
- [ ] Historial de contratos
- [ ] Campo: cargo/función (position)
- [ ] Campo: salario base
- [ ] Fechas de inicio/término

**Tablas:** employees, employee_contracts
**Frontend:** employees.html
**Backend:** employeesController, contractsController
**Testing:** Crear empleado, renovar contrato

---

### FASE 9: Liquidaciones (Payslips)
- [ ] Generar liquidación mensual
- [ ] Cálculo automático: base + bonificaciones - descuentos
- [ ] Campos: base_salary, bonuses, deductions, total
- [ ] Guardar liquidaciones emitidas
- [ ] Ver liquidaciones históricas
- [ ] Descargar PDF de liquidación
- [ ] Filtros: empleado, período, año

**Tablas:** payslips
**Frontend:** payslips.html
**Backend:** payslipsController, payslipsService
**Testing:** Generar liquidación, calcular totales

---

### FASE 10: Dashboard y KPIs
- [ ] KPI: Total ingresos del mes
- [ ] KPI: Total egresos del mes
- [ ] KPI: Deuda total pendiente
- [ ] KPI: Cobros vencidos
- [ ] Gráfico: Ingresos vs Egresos (Chart.js)
- [ ] Gráfico: Estado de cobros (pie chart)
- [ ] Lista de últimos movimientos
- [ ] Alertas: cobros vencidos, pagos pendientes

**Frontend:** dashboard.html, dashboard.js
**Backend:** dashboardController (aggregations)
**Testing:** Datos correctos en KPIs

---

### FASE 11: Reportes Avanzados
- [ ] Reporte de cobranza por período
- [ ] Reporte de deuda por propiedad
- [ ] Reporte de ingresos/egresos
- [ ] Reporte de liquidaciones
- [ ] Filtros: fecha, año, propietario, casa, período
- [ ] Exportar a Excel (CSV)
- [ ] Exportar a PDF
- [ ] Vista previa antes de descargar

**Frontend:** reports.html
**Backend:** reportsController
**Testing:** Exportar reportes con filtros

---

### FASE 12: Auditoría
- [ ] Log de todas las acciones (audit_logs)
- [ ] Quién hizo qué y cuándo
- [ ] Datos antes y después (old_data, new_data)
- [ ] Tabla: usuario, acción, tabla, registro, fecha
- [ ] Vista de auditoría en frontend (solo admin)

**Tablas:** audit_logs
**Frontend:** audit.html
**Backend:** auditMiddleware, auditService
**Testing:** Verificar logs de cambios

---

### FASE 13: Cierre Mensual
- [ ] Proceso de cierre de mes
- [ ] Bloquear edición de período cerrado
- [ ] Snapshot de deudas al cierre
- [ ] Totales: ingresos, egresos, deuda
- [ ] Generar reporte de cierre
- [ ] Reapertura (solo admin)

**Tablas:** monthly_closures
**Frontend:** closures.html
**Backend:** closuresController, closuresService
**Testing:** Cerrar mes, bloquear ediciones

---

## Funcionalidades Transversales

### Todas las páginas deben tener:
- [ ] Header con menú de navegación
- [ ] Sidebar con menú de módulos
- [ ] Footer con info del sistema
- [ ] Tablas con paginación (5, 10, 25, 50 items)
- [ ] Filtros dinámicos (por tipo de dato)
- [ ] Ordenamiento por columnas
- [ ] Botón exportar Excel
- [ ] Botón imprimir
- [ ] Modales para crear/editar
- [ ] Validaciones de formularios
- [ ] Mensajes de confirmación
- [ ] Toasts de notificación

### UI/UX:
- [ ] Diseño moderno con Tailwind CSS
- [ ] Iconos con Bootstrap Icons
- [ ] Responsive (mobile, tablet, desktop)
- [ ] Tema consistente (colores, espaciado)
- [ ] Loading spinners
- [ ] Empty states
- [ ] Error boundaries

---

## Módulos del Sistema

| Módulo | Descripción | Prioridad |
|--------|-------------|-----------|
| Propietarios | Gestión de propietarios y propiedades | Alta ✅ |
| Arrendatarios | Gestión de arrendatarios e historial | Alta ✅ |
| Cobros | Generación y seguimiento de cobros | Alta |
| Pagos | Registro de pagos y comprobantes | Alta |
| Egresos | Gastos, proveedores y categorías | Media |
| Empleados | Personal del condominio | Media |
| Liquidaciones | Sueldos y generación de PDF | Media |
| Reportes | Exportación de datos | Media |
| Dashboard | KPIs y gráficos | Baja |
| Auditoría | Logs de cambios | Baja |
| Cierres | Cierre mensual | Baja |

---

## Convenciones

### Backend:
- Controllers: manejan HTTP request/response
- Services: lógica de negocio
- Routes: definición de endpoints
- RUT como PK para personas
- UUID para entidades transaccionales
- Soft delete con `deleted_at`
- Timestamps automáticos

### Frontend:
- Vanilla JS (no frameworks)
- Un archivo HTML por módulo
- Un archivo JS por módulo (ej: charges.js)
- api.js: cliente HTTP reutilizable
- main.js: inicialización global
- utils.js: funciones utilitarias

### Base de Datos:
- snake_case para nombres de tablas y columnas
- Texto para RUTs (formato: 12345678-9)
- Numeric(12,2) para montos
- JSONB para datos flexibles (snapshot)
- RLS activado en todas las tablas

---

## Estado Actual

✅ Completado:
- FASE 1: Base del sistema
- FASE 3: Propietarios y propiedades
- FASE 4: Arrendatarios
- FASE 5: Cobros mensuales (charges)
- FASE 6: Pagos (payments)
- FASE 7-8: Egresos y Proveedores (expenses, providers)
- FASE 9: Empleados (employees, contracts)
- FASE 10: Liquidaciones (payslips)
- FASE 11: Dashboard con gráficos
- FASE 12: Reportes

🔄 En progreso:
- FASE 2: Autenticación y roles
- FASE 4: Historial de arrendatarios (tenant_history tabla creada)
- FASE 13: Cierres mensuales

⏳ Pendiente:
- Storage para archivos (receipts, contracts, payslips PDF)
- Auditoría completa (audit_logs tabla creada)
- Notificaciones email

---

## Estructura de Carpetas

```
condominiofrontback/
├── backend/
│   ├── scr/
│   │   ├── app.ts                    # Entry point Express
│   │   ├── config/
│   │   │   └── supabase.ts           # Cliente Supabase
│   │   ├── controllers/
│   │   │   ├── ownersController.ts
│   │   │   ├── tenantsController.ts
│   │   │   ├── propertiesController.ts
│   │   │   ├── chargesController.ts  # ✅ Cobros
│   │   │   ├── paymentsController.ts # ✅ Pagos
│   │   │   ├── expensesController.ts # ✅ Egresos
│   │   │   ├── providersController.ts # ✅ Proveedores
│   │   │   ├── employeesController.ts # ✅ Empleados
│   │   │   ├── payslipsController.ts  # ✅ Liquidaciones
│   │   │   └── dashboardController.ts # ✅ Dashboard
│   │   ├── services/
│   │   │   ├── ownersService.ts
│   │   │   ├── tenantsService.ts
│   │   │   ├── propertiesService.ts
│   │   │   ├── chargesService.ts
│   │   │   ├── paymentsService.ts
│   │   │   ├── expensesService.ts
│   │   │   ├── providersService.ts
│   │   │   ├── employeesService.ts
│   │   │   ├── payslipsService.ts
│   │   │   └── dashboardService.ts
│   │   └── routes/
│   │       ├── owners.ts
│   │       ├── tenants.ts
│   │       ├── properties.ts
│   │       ├── charges.ts
│   │       ├── payments.ts
│   │       ├── expenses.ts
│   │       ├── providers.ts
│   │       ├── employees.ts
│   │       ├── payslips.ts
│   │       └── dashboard.ts
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── index.html                    # Dashboard principal
│   ├── css/
│   │   └── styles.css
│   ├── js/
│   │   ├── api.js                    # Cliente HTTP
│   │   ├── utils.js                  # Utilidades
│   │   ├── main.js                   # Inicialización
│   │   ├── owners.js                 # Propietarios
│   │   ├── charges.js                # ✅ Cobros
│   │   ├── payments.js               # ✅ Pagos
│   │   ├── expenses.js               # ✅ Egresos
│   │   ├── employees.js              # ✅ Empleados
│   │   ├── payslips.js               # ✅ Liquidaciones
│   │   ├── dashboard.js              # ✅ Dashboard
│   │   └── reports.js                # ✅ Reportes
│   └── pages/
│       ├── owners.html
│       ├── charges.html              # ✅ Cobros
│       ├── payments.html             # ✅ Pagos
│       ├── expenses.html             # ✅ Egresos
│       ├── employees.html            # ✅ Empleados
│       ├── payslips.html             # ✅ Liquidaciones
│       └── reports.html              # ✅ Reportes
└── docs/
    ├── roadmap.md
    ├── modelo de datos mvp.md
    └── create_tables.sql             # ✅ SQL completo
```

---

## Notas de Implementación

1. **Todos los datos** se guardan en Supabase
2. **Toda la lógica** está en el backend
3. **Frontend** solo renderiza y captura datos
4. **Soft delete** en lugar de eliminar físicamente
5. **Auditoría** en todas las tablas críticas
6. **RLS** para seguridad a nivel de fila
7. **Storage** para archivos (receipts, contracts, payslips)

---
