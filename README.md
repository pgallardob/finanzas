# Administrador Condominio

Administración de comunidades, unidades, propietarios, arrendatarios, cobros, pagos, egresos, personal y documentos. Backend Express/TypeScript, frontend JavaScript y PostgreSQL compatible con Neon.

**Esquema vigente: 10. Instalación publicada en Render Free:** [abrir Condominio](https://condominio-06t6.onrender.com/). Disponibilidad HTTPS, conexión con Neon y acceso anónimo restringido verificados el 29 de noviembre de 2026; ingreso del operador y entrega de correo todavía pendientes. Las prioridades y límites están en [Preparación para producción](docs/PRODUCTION_READINESS.md).

## Manual de uso

[Descargar el manual PDF](frontend/manual/condominio-manual-de-uso.pdf): 105 páginas, índice navegable y 30 capítulos con módulos, campos, botones, acciones condicionales y casos de uso con diagramas. Distingue permisos y funciones del modo gratuito, sin contener datos reales. Los accesos **Manual de uso (PDF)** están en ingreso, panel principal y Mi cuenta. [Mantenimiento del manual](docs/manual/README.md).

## Acceso web y de escritorio

Usar **https://condominio-06t6.onrender.com/** o abrir **Condominio.exe** en el escritorio. Si el lanzador solicita una URL, ingresar esa dirección principal y pulsar **Guardar y abrir**; no ingresar una conexión de Neon. Ver [guía del escritorio](desktop/README.md).

El equipo del operador no necesita permanecer encendido para alojar la web. Render Free puede suspenderse por inactividad o cuota y tardar en despertar; no se garantiza disponibilidad continua.

## Desarrollo local de una instalación ya configurada

Desde la raíz:

```powershell
pnpm --dir backend dev
```

Abrir **http://127.0.0.1:3001/** en Chrome. Mantener abierta la consola; el modo desarrollo no instala un servicio. Si el puerto ya está ocupado, comprobar la instancia existente antes de iniciar otra. `/ping` verifica el servidor; `/api/health`, la conexión y capacidades.

**No ejecutar `db:setup`, bootstrap, semillas ni migraciones para arrancar esta instalación con datos.** Si falla una consulta, comprobar el servidor y actualizar sin borrar cuentas, permisos, movimientos o almacenamiento del navegador.

## Producción e instalaciones nuevas

Cada cliente utiliza su propia base, almacenamiento, secretos y superadministrador; no existe una cuenta universal del desarrollador. Seguir [INSTALL.md](deploy/INSTALL.md) y resolver los [bloqueos P0](docs/PRODUCTION_READINESS.md#p0--bloquean-la-puesta-en-producción).

La [instalación gratuita con frontend y API juntos](deploy/RENDER.md) mantiene Neon y opera en modo de emisión/descarga sin archivo de adjuntos. La publicación inicial del 29 de noviembre usó `f6aebe1516bd2933ea4821c6f7d1478776b02d6f`; esta rama `deploy/render-free` incorpora la corrección de avisos y logo del 30 de noviembre. Comprobar la revisión activa en los eventos de Render después de cada despliegue manual. El [Blueprint](render.yaml) no incluye discos o servicios de pago; la cuenta SQL técnica limitada está configurada. Los despliegues automáticos y la sincronización automática del Blueprint están desactivados.

El modo `emit-only` **no vuelve temporales los pagos ni desactiva la base de datos**: limita archivos adjuntos y custodia de firma propia. Los pagos, egresos y liquidaciones siguen guardándose en Neon; un pago pendiente se conserva, aunque solo descuenta deuda al aprobarse. El logo estático de la interfaz se incluye en `frontend/img/`. Ver [persistencia de pagos](docs/PAGOS.md#persistencia-y-archivos) y [corrección de avisos e imágenes](deploy/RENDER.md#corrección-del-30-de-noviembre-avisos-y-carpeta-de-imágenes).

La entrega incluye solo runtime compilado, frontend, activos/licencias y configuración de ejemplo. No incluye pruebas, datos, `.env`, `conecnueva.txt`, documentos ni claves. No usar candidatos antiguos eliminados como si fueran una entrega vigente.

## Pruebas

**Verificación completa del candidato: 619/619 pruebas en 65 archivos**, sin filtros, fallos, cancelaciones u omisiones. Es evidencia aislada de código, no certificación de correo, recuperación o carga del proveedor. Detalle en [estrategia de pruebas](docs/testing-strategy.md).

Se requiere Node 22 o superior. La suite completa actual usa **22.14.0**; los resultados históricos con **22.23.5** se identifican por separado. Las pruebas ejecutan HTTP/Chrome sobre bases y almacenamiento aislados, no sobre la base configurada.

```powershell
pnpm --dir backend typecheck
pnpm --dir backend exec tsc
pnpm --dir backend test
pnpm --dir backend audit --prod
```

El ejecutor completo descubre las pruebas recursivamente sin filtros, bloquea conexiones y credenciales de instalación y crea almacenamiento temporal propio. La compilación anterior conserva los archivos generados existentes. Las pruebas activas son una protección del proyecto, no versiones antiguas. Ver [estrategia y comandos E2E](docs/testing-strategy.md).

## Reglas que se conservan

- Usuario de acceso, correo, cargo, comunidades y unidades son datos distintos. Usar el usuario exacto al ingresar, especialmente con correo compartido.
- Solo pagos aprobados y no eliminados descuentan deuda; estados de pago y morosidad son conceptos independientes. El sistema registra movimientos, no ejecuta transferencias bancarias.
- Los montos se expresan en pesos chilenos enteros; no se cambian fórmulas o redondeos por limpieza.
- Una pestaña opera en una comunidad autorizada. No se transfieren registros, valores o documentos entre comunidades.
- Estado de unidad, propiedad legal, ocupación y acceso de cuentas son independientes. Los colores no conceden permisos ni prueban una venta.
- Los registros y referencias históricas se conservan; en `emit-only` no hay archivo de adjuntos y no se restituyen los 120 PDF eliminados por autorización. Confirmación/reenvío/recuperación mantienen respuestas públicas genéricas, sin garantizar llegada a un buzón.

## Guías operativas

| Área | Guías |
| --- | --- |
| Configuración y datos | [Comunidades](docs/COMMUNITY_SETUP.md), [aislamiento](docs/COMMUNITY_ISOLATION.md), [modelo](docs/database.md) |
| Seguridad | [Usuarios](docs/USUARIOS.md), [ingreso](docs/LOGIN_RBAC.md), [registro/recuperación](docs/REGISTRATION_RECOVERY.md), [privilegios](docs/ROLE_PRIVILEGES.md), [matriz](docs/roles-permissions.md) |
| Unidades y personas | [Unidades](docs/PROPERTIES.md), [estados/colores](docs/UNIT_STATES.md), [propietarios y arrendatarios](docs/OWNERS.md) |
| Finanzas | [Gastos comunes](docs/COMMON_CHARGES.md), [pagos](docs/PAGOS.md), [morosidad](docs/MOROSIDAD.md), [egresos](docs/EGRESOS.md) |
| Personal | [Empleados](docs/EMPLEADOS.md), [ampliación laboral](docs/EMPLOYEE_LABOR_SETUP.md), [liquidaciones](docs/LIQUIDACIONES.md) |
| Consultas y documentos | [Historial](docs/HISTORIAL.md), [reportes](docs/REPORTES.md), [Mi cuenta](docs/MI_CUENTA.md), [certificados](docs/CERTIFICADOS.md), [firmas](docs/FIRMAS_ELECTRONICAS.md), [formatos](docs/CERTIFICATE_TEMPLATES.md) |
| Interfaz | [Navegación](docs/NAVIGATION.md), [footer](docs/FOOTER.md) |
| Instalación y desarrollo | [Instalaciones independientes](docs/CLIENT_INSTALLATION.md), [arquitectura](docs/architecture.md), [API](docs/api-spec.md), [variables](docs/env-spec.md), [Neon](docs/NEON_SETUP.md) |

## Archivos privados

`conecnueva.txt` se conserva y no se incluye en Git ni paquetes. La configuración real, documentos y firmas deben permanecer privados; las dependencias, activos/licencias y pruebas necesarias no se eliminan por no ejecutarse en producción.

Los informes, roadmaps y capturas históricos retirados fueron sustituidos por el estado actual y las guías anteriores. No restaurar cargas antiguas ni recuentos de ejemplo sobre movimientos posteriores.

Los créditos personalizados de **P.Gallardo** permanecen en la interfaz. Guardar archivos, publicar código y desplegar son operaciones distintas; no hay publicación automática. Continuación operativa: [guía de Render](deploy/RENDER.md). Las notas privadas de una instalación no forman parte de esta rama pública.
