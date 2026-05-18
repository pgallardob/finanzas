# Sistema de Finanzas - Condominio Manager

Sistema web para la administración de finanzas de condominios, incluyendo gestión de propietarios, propiedades, pagos, gastos comunes, empleados y reportes.

## Tecnologías Utilizadas

### Backend
- **Node.js** + **Express** - Servidor web
- **TypeScript** - Tipado estático
- **Supabase** - Base de datos PostgreSQL y autenticación
- **ES Modules** - Módulos modernos de JavaScript

### Frontend
- **HTML5** semántico
- **Tailwind CSS** - Framework CSS utilitario
- **Chart.js** - Gráficos y visualizaciones
- **Bootstrap Icons** - Iconos vectoriales
- **Vanilla JavaScript** - Sin frameworks pesados

## Estructura del Proyecto

```
condominiofrontback/
├── backend/                    # API REST
│   ├── scr/                   # Código fuente
│   │   ├── app.ts            # Punto de entrada
│   │   ├── config/           # Configuraciones
│   │   │   └── supabase.ts   # Cliente Supabase
│   │   ├── controllers/      # Controladores HTTP
│   │   │   ├── ownersController.ts
│   │   │   └── propertiesController.ts
│   │   ├── routes/           # Definición de rutas
│   │   │   ├── owners.ts
│   │   │   └── properties.ts
│   │   └── services/         # Lógica de negocio
│   │       ├── ownersService.ts
│   │       └── propertiesService.ts
│   ├── package.json
│   └── tsconfig.json
├── frontend/                  # Aplicación web
│   ├── index.html            # Página principal
│   ├── css/
│   │   └── styles.css        # Estilos personalizados
│   ├── js/
│   │   ├── api.js            # Cliente API
│   │   ├── main.js           # Funciones utilitarias
│   │   ├── dashboard.js      # Gráficos del dashboard
│   │   ├── owners.js         # Lógica de propietarios
│   │   └── properties.js     # Lógica de propiedades
│   └── pages/                # Páginas del sistema
│       ├── dashboard.html    # Dashboard con gráficos
│       ├── owners.html       # CRUD propietarios
│       └── properties.html   # CRUD propiedades
└── docs/                     # Documentación
    ├── detalles.md           # Requerimientos detallados
    ├── architecture.md       # Arquitectura del sistema
    ├── database.md           # Modelo de datos
    ├── api-spec.md           # Especificación API
    └── strategy.md           # Estrategia de desarrollo
```

## Funcionalidades Implementadas

### 1. Página Principal (index.html)
- Cards de navegación para cada módulo
- Resumen rápido de KPIs
- Diseño responsivo con Tailwind CSS

### 2. Dashboard (pages/dashboard.html)
- Gráficos de ingresos vs egresos (6 meses)
- Distribución de deuda (doughnut chart)
- Gastos por categoría (horizontal bar)
- Estado de pagos del mes (pie chart)
- Desglose detallado de gastos:
  - Gastos Comunes ($1.104.000)
  - Sueldos Personal ($539.000)
  - Jardín y Plaza ($85.000)
  - Mantención Equipamiento ($120.000)
  - Materiales ($65.000)
  - Administración ($400.000)

### 3. Módulo Propietarios (pages/owners.html)
- **CRUD Completo:**
  - Crear nuevo propietario (modal)
  - Ver listado con paginación (5 registros por página)
  - Editar propietario
  - Eliminar propietario (soft delete)
- **Filtros avanzados:**
  - Por RUT
  - Por Nombre
  - Por N° de Casa/Depto
  - Por todos los campos
- **Botones de acción:**
  - Filtrar / Limpiar
  - Exportar a Excel
  - Imprimir
- **Campos:**
  - RUT (PK)
  - Nombre Completo
  - Email
  - Teléfono
  - Dirección
  - Estado (Activo/Inactivo)

### 4. Módulo Propiedades (pages/properties.html)
- **CRUD Completo:**
  - Crear nueva propiedad (modal)
  - Ver listado con paginación
  - Editar propiedad
  - Eliminar propiedad
- **Filtros avanzados:**
  - Por N° Unidad
  - Por Torre
  - Por Propietario
- **Campos:**
  - N° Unidad
  - Torre
  - Piso
  - Propietario (relación)
  - Coeficiente
  - Estado

## API Endpoints

### Propietarios
```
GET    /api/owners          # Listar todos
GET    /api/owners/:rut     # Obtener uno
POST   /api/owners          # Crear
PUT    /api/owners/:rut     # Actualizar
DELETE /api/owners/:rut     # Eliminar (soft delete)
```

### Propiedades
```
GET    /api/properties      # Listar todas
GET    /api/properties/:id  # Obtener una
POST   /api/properties      # Crear
PUT    /api/properties/:id  # Actualizar
DELETE /api/properties/:id  # Eliminar
```

### Arrendatarios (Tenants)
```
GET    /api/tenants         # Listar todos
GET    /api/tenants/:rut    # Obtener uno
POST   /api/tenants         # Crear
PUT    /api/tenants/:rut    # Actualizar
DELETE /api/tenants/:rut    # Eliminar (soft delete)
```

## Modelo de Datos (Supabase)

### Tablas Principales
- `owners` - Propietarios (RUT como PK)
- `properties` - Propiedades (UUID como PK)
- `tenants` - Arrendatarios (RUT como PK, incluye family_group y status)
- `charges` - Gastos comunes/cobros
- `payments` - Pagos registrados
- `expenses` - Egresos/gastos
- `employees` - Empleados
- `payslips` - Liquidaciones
- `providers` - Proveedores
- `audit_logs` - Logs de auditoría

## Cómo ejecutar el proyecto

### 1. Configurar Base de Datos (Supabase)

#### Paso 1: Crear proyecto en Supabase
1. Ir a https://supabase.com
2. Crear nuevo proyecto
3. Guardar las credenciales (URL y Service Key)

#### Paso 2: Crear tablas
Ejecutar el script SQL ubicado en `CREAR BASE DE DATOS.txt` en el SQL Editor de Supabase.

#### Paso 3: Ejecutar migraciones adicionales
Para agregar campos adicionales a arrendatarios, ejecutar:
```sql
-- docs/migration_add_tenant_fields.sql
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS family_group INTEGER DEFAULT 1;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'activo';
```

### 2. Configurar Variables de Entorno

Crear archivo `backend/.env`:
```
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_KEY=your-service-role-key
```

### 3. Levantar Backend
```bash
cd backend
pnpm install
pnpm dev
```
Servidor correrá en http://localhost:3000

### 4. Levantar Frontend
```bash
cd frontend
npx serve .
```
O usar Live Server en VS Code.

## Características del Sistema

### Diseño UI/UX
- **Moderno y elegante** con Tailwind CSS
- **Totalmente responsivo** (mobile-first)
- **Iconos Bootstrap** para mejor UX
- **Animaciones suaves** en cards y modales
- **Color coding** por módulo (cada sección tiene su color distintivo)

### Funcionalidades
- **Soft Delete** - Los registros se marcan como inactivos, no se eliminan físicamente
- **Paginación** - 5 registros por página con navegación
- **Filtros combinados** - Múltiples criterios de búsqueda
- **Exportación** - A formato CSV/Excel
- **Impresión** - Optimizada para tablas
- **Validación de formularios** - Campos obligatorios marcados

### Seguridad
- **ES Modules** - Código modular y mantenible
- **Soft Delete** - Prevención de pérdida de datos
- **Validación de tipos** - TypeScript en backend

## Próximos Pasos Sugeridos

1. **Autenticación** - Implementar login con Supabase Auth
2. **Módulo de Pagos** - Registrar pagos de propietarios
3. **Módulo de Gastos** - Control de egresos del condominio
4. **Módulo de Empleados** - Gestión de personal
5. **Reportes** - Generación de informes PDF
6. **Notificaciones** - Alertas de morosidad
7. **Backup automático** - Respaldos de la base de datos

## Desarrollado por
Sistema desarrollado siguiendo las especificaciones del proyecto Condominio Manager.
