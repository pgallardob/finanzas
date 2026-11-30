# Activar la estructura laboral sin modificar los datos existentes

La ampliación 7 agrega **dos tablas vacías por comunidad preparada**: `employee_contract_drafts` y `employee_vacations`. Conserva los empleados, contratos/documentos anteriores, sueldos, UUID, cuentas, asignaciones, unidades y movimientos financieros. **Esta instalación ya usa 7**, aplicado una vez con autorización el 16 de noviembre de 2026 después de aprobar 208/208 pruebas. No repetir la aplicación ni restaurar una copia anterior sobre los datos actuales.

## Resultado de esta instalación

- Dos espacios preparados, cuatro tablas nuevas inicialmente vacías y 50 tablas anteriores con todas sus filas idénticas antes/después de la actualización. Se compararon también las vistas originales, credenciales y concesiones incluidas en los agregados privados.
- Actualización y marcador 7 en una transacción; no se crearon empleados, documentos, períodos, salarios, liquidaciones, cuentas o movimientos reales.
- Salud HTTP 7 y capacidades laborales disponibles en ambos contextos autorizados. Se abrió una pestaña actualizada sin cerrar borradores anteriores.
- Respaldo privado de los espacios autorizados: carpeta `condominio-before-labor-7-20261116-QgmQYX`, archivo `database-schema6.dump.dpapi`, manifiesto y comprobaciones de integridad en el mismo directorio, fuera del repositorio y conservados en su ubicación original. ACL de usuario/SYSTEM y cifrado Windows DPAPI CurrentUser; credenciales solo en entorno del proceso, nunca argumentos.
- Se verificaron TOC y extracción completa de SQL a `NUL` con PostgreSQL 18.7, y ciclo de cifrado/descifrado con hashes coincidentes. **No se ensayó una restauración completa.** El respaldo requiere el perfil Windows original y no sustituye una estrategia portable de respaldo de producción. No había archivos locales referenciados/directorio de cargas que archivar.

## Comprobación de solo lectura

Desde la raíz:

```powershell
pnpm --dir backend db:migrate:labor
```

Sin `--apply` el comando solo consulta versión, espacios preparados y presencia de las tablas previstas. No ejecuta DDL, crea personas ni cambia datos. La comprobación posterior informó versión 7, dos espacios preparados, `alreadyApplied: true` y `changesApplied: false`: fue una lectura, no una repetición de la actualización.

## Aplicación: requiere autorización específica

1. Obtener autorización del responsable de esta instalación, respaldar los datos actuales y los archivos privados, y comprobar el procedimiento de recuperación. Un respaldo antiguo no sustituye al actual.
2. Confirmar que las pruebas de la versión candidata finalizaron y revisar que no haya guardados del usuario pendientes en las pestañas que se actualizarán.
3. Solo con esa autorización ejecutar:

```powershell
pnpm --dir backend db:migrate:labor -- --apply
```

4. Verificar salud y capacidades: esquema 7, `employeeLaborReady: true` y `GET /api/employees/labor-capabilities` con `ready: true` en cada contexto autorizado. Abrir el cliente actualizado sin descartar borradores anteriores.

No ejecutar `db:setup`, repetir la migración de aislamiento 6, restaurar el respaldo antiguo sobre datos actuales ni cargar semillas para activar esta función.

## Garantías de la actualización

- La transacción bloquea el registro de comunidades mientras obtiene los espacios preparados. Usa exclusivamente DDL de `schema.sql`, con referencias a empleados de cada espacio y perfiles centrales.
- El marcador 7 se registra al final. Un fallo revierte todas las tablas/índices/triggers nuevos de esa operación, no deja una comunidad parcialmente activada.
- Si en versión 6 ya hay tablas laborales inesperadas, se detiene para revisión: no las sobrescribe ni elimina. Si versión 7 tiene una tabla faltante, tampoco crea una vacía para ocultar esa inconsistencia.
- Una instalación 7 completa se reconoce como aplicada sin volver a escribir DDL. Preparar una comunidad nueva con versión 7 crea sus dos tablas desde la fuente canónica, sin copiar datos o personalizaciones de otra comunidad.
- Las licencias, vacaciones y borradores conservan claves/auditoría locales; no se comparte disponibilidad ni documentación entre comunidades. Las cuentas y concesiones no se alteran.

Sin activación, las fichas e historial anterior siguen consultables. El cliente informa la estructura pendiente y bloquea borradores/vacaciones; no simula un guardado correcto ni usa otra comunidad como respaldo.

## Verificación aislada

`backend/tests/employee-labor.test.ts` comprueba actualización desde 6 en dos espacios, reversión completa ante un fallo tardío, repetición, datos originales intactos, documentos protegidos, claves de operación y reemplazos entre cargos distintos. PGlite serializa transacciones: esta evidencia no certifica contención multiproceso en Neon ni una revisión jurídica de cada documento.

Uso: [Empleados](EMPLEADOS.md). Contrato: [API](api-spec.md). Resultados: [pruebas](testing-strategy.md).
