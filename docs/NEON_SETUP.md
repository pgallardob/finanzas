# Cargar una base nueva en Neon

Usar el archivo `schema.sql` de la raíz. Es una estructura nueva, no una recuperación de datos históricos.

## Camino directo

1. En Neon Console, crear un proyecto o seleccionar una rama destinada a esta aplicación y crear una **base vacía**. No reutilizar una base con información sin realizar primero un respaldo y revisar una migración de datos.
2. Abrir **SQL Editor**, seleccionar esa rama/base y ejecutar el contenido completo de `schema.sql`.
3. Abrir **Connect** y copiar su conexión PostgreSQL al archivo local `backend/.env`:

```dotenv
DATABASE_URL=postgresql://USUARIO:CONTRASENA@HOST-pooler.neon.tech/BASE?sslmode=verify-full
PORT=3001
HOST=127.0.0.1
```

El ejemplo contiene marcadores: no copiarlo como credencial real. Conservar los valores proporcionados por Neon y cambiar únicamente `sslmode` a `verify-full` si es necesario. La aplicación verifica TLS para hosts Neon; no desactivar la validación de certificados.

Si `.env` ya existe, agregar o actualizar `DATABASE_URL` sin sobrescribir las otras credenciales vigentes. Mantener únicamente la configuración utilizada por la aplicación. No pegar conexiones reales en conversaciones ni incluirlas en commits.

4. Crear el primer super admin desde una terminal interactiva. La contraseña se solicita oculta; nunca se incluye en SQL, en argumentos de comandos o en esta guía:

```powershell
pnpm --dir backend install
pnpm --dir backend auth:bootstrap
```

El comando solo funciona si aún no existe un super admin activo. Para las demás cuentas se usa **Usuarios** después de ingresar. Si ya existen cuentas antiguas sin credenciales, permanecen inactivas; no se convierten automáticamente en administradores.

5. Reiniciar el servidor para que lea el archivo:

```powershell
Set-Location backend
pnpm install
pnpm dev
```

6. Abrir `http://127.0.0.1:3001/api/health`. Resultado esperado:

```json
{"success":true,"data":{"database":"connected","schemaVersion":8,"unitStatesReady":true,"communitySchemaReady":true,"communityIsolationReady":true,"employeeLaborReady":true,"certificateIssuanceReady":true}}
```

Luego abrir `http://127.0.0.1:3001/login.html` e ingresar con la cuenta elegida. Una base nueva muestra listas vacías; no contiene datos reales anteriores. El superadmin configura el primer catálogo, registra y prepara las comunidades adicionales y asigna cargos/comunidades en **Usuarios**. Los residentes necesitan además unidades locales. Ver [independencia y asignaciones](COMMUNITY_ISOLATION.md). Las contraseñas iniciales/restablecidas deben cambiarse.

## Carga alternativa desde la terminal

Guardar además la conexión **directa**, sin `-pooler`, como `DIRECT_DATABASE_URL` en `backend/.env` y ejecutar:

```powershell
pnpm --dir backend db:setup
```

Si no se configura `DIRECT_DATABASE_URL`, el comando usa `DATABASE_URL`. La conexión directa es preferible para cambios de estructura. La carga es explícita; el inicio normal de la aplicación nunca ejecuta migraciones ni inserta datos de prueba.

## Qué crea el archivo

- La estructura inicial anterior de dominio/identidad/asignaciones se amplía en `7` con dos tablas laborales. Preparar una comunidad adicional crea 23 tablas de negocio separadas, no otro conjunto de cuentas.
- Claves foráneas, índices, controles de montos/fechas y unicidad de unidades/períodos activos.
- Totales de cobros y liquidaciones calculados por PostgreSQL.
- Vista `charge_balances`: capital, intereses, recargos, pagos aprobados y saldo real.
- Auditoría con claves UUID o RUT y actor de sesión autenticada; no copia hashes de contraseñas ni tokens.
- Cinco roles de aplicación y diecinueve permisos según [la matriz de acceso](roles-permissions.md). No se crean roles SQL con privilegios de Neon.
- Ocho categorías operativas. No se crean cuentas, contraseñas ni registros financieros de ejemplo.

El archivo puede repetirse sin borrar información. Admite el esquema Neon versión 1 entregado en la fase anterior: agrega la autenticación y conserva los identificadores, pero deja inactivas las identidades antiguas que no tienen credenciales. No es un importador genérico: rechaza tablas heredadas sin marcador de migración. Las futuras versiones requieren migraciones revisadas.

Si ya se cargó la versión 2, volver a ejecutar el archivo vigente agrega las solicitudes de cargo y los tokens de verificación/recuperación, sin borrar cuentas ni movimientos. El registro público se habilita solo después de crear el primer super admin y configurar SMTP; ver [REGISTRATION_RECOVERY.md](REGISTRATION_RECOVERY.md).

La instalación local actual ya usa versión **8**: **no repetir la carga, las migraciones, el bootstrap ni las semillas**. Aislamiento 6, [labor 7](EMPLOYEE_LABOR_SETUP.md) y [emisión de certificados 8](CERTIFICADOS.md) se aplicaron con autorizaciones, respaldos cifrados nuevos y comparación anterior/posterior. La ampliación 8 conservó las filas de 54 tablas y vistas existentes y creó solo seis tablas vacías de configuración/verificación, sin cuentas, accesos o movimientos. El inicio normal nunca migra, verifica residencias ni configura una comunidad. Los datos reales de emisión deben completarse desde la administración de Certificados.

## Límites y recuperación

Recuperar datos históricos requiere acceso al origen o un respaldo auténtico. Un error de DNS no permite confirmar por sí solo si un proyecto fue eliminado, pausado o reconfigurado. Los scripts con datos de ejemplo no son respaldos de datos reales.

Neon conserva datos relacionales, no los documentos. Para esos archivos se necesita un respaldo independiente. La implementación actual usa disco local con descargas autenticadas; la persistencia, los respaldos y la infraestructura de publicación se revisarán al final.

La validación local cubre SQL y comportamiento de la aplicación; la conexión TLS, las credenciales, los permisos y la concurrencia entre conexiones reales de Neon deben comprobarse después de configurar la base.
