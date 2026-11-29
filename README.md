# Administrador Condominio

Administración de comunidades, unidades, propietarios, arrendatarios, cobros, pagos, egresos, personal y documentos. Backend Express/TypeScript, frontend JavaScript y PostgreSQL compatible con Neon.

**Esquema vigente: 10. Estado de publicación: bloqueado hasta validar el entorno de producción.** Las prioridades, evidencia E2E y límites están en [Preparación para producción](docs/PRODUCTION_READINESS.md).

## Iniciar una instalación ya configurada

Desde la raíz:

```powershell
pnpm --dir backend dev
```

Abrir **http://127.0.0.1:3001/** en Chrome. Mantener abierta la consola; el modo desarrollo no instala un servicio. Si el puerto ya está ocupado, comprobar la instancia existente antes de iniciar otra. `/ping` verifica el servidor; `/api/health`, la conexión y capacidades.

**No ejecutar `db:setup`, bootstrap, semillas ni migraciones para arrancar esta instalación con datos.** Si falla una consulta, comprobar el servidor y actualizar sin borrar cuentas, permisos, movimientos o almacenamiento del navegador.

## Producción e instalaciones nuevas

Cada cliente utiliza su propia base, almacenamiento, secretos y superadministrador; no existe una cuenta universal del desarrollador. Seguir [INSTALL.md](deploy/INSTALL.md) y resolver los [bloqueos P0](docs/PRODUCTION_READINESS.md#p0--bloquean-la-puesta-en-producción).

El usuario autorizó [Render gratuito con frontend y API juntos](deploy/RENDER.md), manteniendo Neon, en modo de emisión y descarga sin archivo de adjuntos. El [Blueprint](render.yaml) no incluye discos o servicios de pago. La cuenta SQL técnica limitada ya fue creada y validada; falta publicar el código revisado y configurar el servicio. El [ejecutable de escritorio](desktop/README.md) abrirá su URL HTTPS real; no sustituye el backend ni instala un servidor en el PC.

La entrega incluye solo runtime compilado, frontend, activos/licencias y configuración de ejemplo. No incluye pruebas, datos, `.env`, `conecnueva.txt`, documentos ni claves. No usar candidatos antiguos eliminados como si fueran una entrega vigente.

## Pruebas

Se requiere Node 22 o superior; la evidencia reciente usa **22.23.5**. Las pruebas ejecutan HTTP/Chrome sobre bases y almacenamiento aislados, no sobre la base configurada.

```powershell
pnpm --dir backend typecheck
pnpm --dir backend test
pnpm --dir backend audit --prod
```

Para compilar sin retirar archivos generados existentes: desde `backend`, `pnpm exec tsc`. Las pruebas activas son una protección del proyecto, no versiones antiguas. Ver [estrategia y comandos E2E](docs/testing-strategy.md).

## Reglas que se conservan

- Usuario de acceso, correo, cargo, comunidades y unidades son datos distintos. Usar el usuario exacto al ingresar, especialmente con correo compartido.
- Solo pagos aprobados y no eliminados descuentan deuda; estados de pago y morosidad son conceptos independientes. El sistema registra movimientos, no ejecuta transferencias bancarias.
- Los montos se expresan en pesos chilenos enteros; no se cambian fórmulas o redondeos por limpieza.
- Una pestaña opera en una comunidad autorizada. No se transfieren registros, valores o documentos entre comunidades.
- Estado de unidad, propiedad legal, ocupación y acceso de cuentas son independientes. Los colores no conceden permisos ni prueban una venta.
- Documentos y firmas originales se conservan. Confirmación/reenvío/recuperación mantienen respuestas públicas genéricas, sin garantizar llegada a un buzón.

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

Los créditos personalizados de **P.Gallardo** permanecen en la interfaz. Cambios locales, sin publicación automática. Continuación: [gu?a de despliegue](deploy/RENDER.md).
