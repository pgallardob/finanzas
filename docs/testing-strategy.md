# Pruebas y verificación vigente

## Límites de seguridad

Las regresiones usan PGlite/PostgreSQL aislado, servidores HTTP locales, Chrome con perfiles temporales y SMTP local cuando corresponde. No usan la base real como destino, no prueban contraseñas del operador y no envían correo a destinatarios externos. Las herramientas de migración se prueban sobre copias sintéticas, no se aplican a la instalación configurada.

`backend/tests/` y sus fixtures son código activo de seguridad. No se incluyen en el paquete de producción; eliminarlos no es una limpieza inocua. Los resultados/capturas temporales sí se retiran después de usarse.

## Ejecutar

Con Node **22.23.5** desde `backend`:

```powershell
pnpm typecheck
pnpm exec tsc
node --import tsx --test --test-concurrency=1 tests/*.test.ts
pnpm audit --prod
```

La suite completa puede tardar; no equivale a ejecutar solo los escenarios seleccionados. La ausencia de fallos en un subconjunto no certifica toda la aplicación ni el entorno productivo.

## E2E de preparación de entrega

Después de compilar, `CLIENT_PACKAGE_TEST_ROOT` puede señalar la raíz de esta copia actual. La prueba de procesos independientes carga `backend/dist` y las pruebas de comandos inspeccionan el runtime compilado, sin construir otro archivo de distribución:

```powershell
$env:CLIENT_PACKAGE_TEST_ROOT = (Resolve-Path '..').Path
node --import tsx --test --test-concurrency=1 tests/frontend.test.ts tests/users-filter-identity.test.ts tests/unit-state-global.test.ts tests/unit-state-refresh.test.ts tests/community-isolation-ui.test.ts tests/client-package.test.ts tests/client-preflight.test.ts tests/client-proxy.test.ts tests/independent-clients.test.ts
```

Comprueba ingreso/salida, confirmación/recuperación local, aprobaciones, cuentas/asignaciones, roles, comunidades, montos/formularios, documentos privados, estados/colores, casos concurrentes, empaquetado sin secretos, configuración y comandos inseguros rechazados. Dos procesos de cliente usan bases, sesiones y archivos separados incluso con usuarios y rutas idénticos.

Los fixtures de empaquetado son directorios sintéticos y se eliminan al cerrar. No instalan ni certifican el proxy HTTPS real, el servicio del sistema, el proveedor SQL o la recuperación del cliente.

## Evidencia de referencia y resultado actual

La revisión anterior verificó **129/129** casos de API/autenticación/finanzas/aislamiento y **43/43** de interfaz/estados/higiene en dos ejecuciones, no toda la suite. Se retiraron sus informes detallados y capturas históricas para evitar estados contradictorios.

La ejecución actual terminó **59/60**, `427647.6314 ms`, con una expectativa de selector antigua. El cierre completo de comunidad/cliente/entrega aprobó **12/12**, `69016.9768 ms`, verificando la casilla de asignación correcta, bloqueo de accesos y capacidad de estados Root por separado. Los 60 escenarios se verificaron en etapas; no es una ejecución única 60/60 ni toda la suite. No se suman los doce solapados. Detalle y límites en [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md). Todas las verificaciones actuales finalizaron.

Comprobación adicional `tests/repository-hygiene.test.ts`: **1/1**; configuración privada ignorada y plantillas distribuibles conservadas. Auditoría de producción: cero vulnerabilidades informadas en 150 paquetes. Las huellas inicial y final de registros de las 61 tablas reales fueron idénticas mediante consultas READ ONLY, sin migraciones o escrituras de la aplicación real.

## Producción

Los P0, P1 y P2 están clasificados en [preparación para producción](PRODUCTION_READINESS.md). Todo recorrido real debe utilizar el destino, dominio, usuario SQL, almacenamiento y buzón autorizados del cliente. Solo una configuración inspeccionada y pruebas del entorno permiten levantar esos bloqueos; no cambiar variables a ejemplos para hacer pasar una comprobación.

## Preparación posterior de Render y escritorio

Los cinco archivos completos de [preparación Render](../deploy/RENDER.md#verificación-local-de-esta-preparación) aprobaron **14/14**, sin omisiones. Se mantienen los controles privados de loopback; el HTTP aislado verifica frontend y API en un origen, denegaciones de acceso y cero SQL. No es una publicación ni una certificación del proveedor.

El [lanzador Windows](../desktop/README.md) aprobó **15/15** comprobaciones de URL/icono y su ventana real abrió y cerró con tres controles visibles. El test usa eventos UI Automation para esperar la ventana, no asume que `WaitForInputIdle` implique un handle listo. No abre un navegador, inicia un backend o escribe ajustes del usuario. Estas verificaciones son independientes de los recorridos E2E anteriores; los casos de cliente/proxy/higiene se solapan y no se suman como escenarios nuevos.

## Modo gratuito: cierre de compatibilidad

Quince archivos completos aprobaron **169/169**, `1313368.0496 ms`, sin omisiones ni fallos. Incluyen la modalidad privada completa y el modo gratuito, autenticación/roles, pagos/egresos/liquidaciones, personal, archivos privados, firma real con OpenSSL, portal, documentos, 25 páginas y preparación de entrega. No equivale a toda la suite.

Se reforzó después la prueba del modo gratuito con controles de archivo y enlaces históricos agregados dinámicamente: ninguno puede provocar cargas o descargas archivadas; los PDF generados siguen descargándose. El archivo completo cerró **6/6**, `62075.4341 ms`. Es un subconjunto solapado, no seis escenarios nuevos. Los temporales y datos de las pruebas son aislados; no se usaron credenciales del operador ni la base real como destino de escritura. No quedan procesos de prueba pendientes.
