# Pruebas y verificación vigente

## Límites de seguridad

Las regresiones usan PGlite/PostgreSQL aislado, servidores HTTP locales, Chrome con perfiles temporales y SMTP local cuando corresponde. No usan la base real como destino, no prueban contraseñas del operador y no envían correo a destinatarios externos. Las herramientas de migración se prueban sobre copias sintéticas, no se aplican a la instalación configurada.

`backend/tests/` y sus fixtures son código activo de seguridad. No se incluyen en el paquete de producción; eliminarlos no es una limpieza inocua. Los resultados/capturas temporales sí se retiran después de usarse.

## Ejecutar

Con Node 22 o superior desde `backend`; la suite actual usa **22.14.0** y las verificaciones históricas anteriores usaron **22.23.5**:

```powershell
pnpm typecheck
pnpm exec tsc
pnpm test
pnpm audit --prod
```

`pnpm test` descubre recursivamente todos los archivos `test`/`spec`, sin filtros de nombres, y ejecuta un archivo a la vez. El proceso hijo sustituye la conexión de instalación por un destino ficticio local sin servicio, vacía SMTP y la clave de custodia y usa carpetas temporales únicas para archivos y firmas. No modifica las variables del proceso padre. Las fixtures habilitan únicamente sus bases y servidores locales.

Compilar antes de ejecutar permite que los escenarios de clientes independientes y comandos seguros comprueben el runtime compilado de esta misma copia. Las comprobaciones enfocadas con Node siguen siendo útiles, pero no deben presentarse como una suite completa ni cuentan con el aislamiento adicional del ejecutor. La ausencia de fallos aislados tampoco certifica el entorno productivo.

## Revisión completa del 30 de noviembre

**Cierre integral aprobado: 619/619**, salida **0**, en **65 archivos completos y sin filtros**; cero fallos, cancelaciones u omisiones, `3346119.2968 ms`. Incluye intereses, compatibilidad, autenticación, permisos, interfaz, documentos, modo gratuito y completo, empaquetado y manual. Las fuentes ejecutables y el PDF revisados conservaron sus huellas durante la ejecución. Solo se cerraron notas y metadatos de distribución después; no se volvió a presentar un subconjunto como suite completa.

La primera ejecución completa terminó sobre **64 archivos, sin filtros**: **609 pruebas, 602 aprobadas y 7 fallidas**, salida **1**, cero cancelaciones/omisiones, `3692235.5056 ms`. Son casos ejecutados, no el inventario estimado de declaraciones. El resultado no se presenta como una suite aprobada.

Los fallos eran una expectativa de URL que no admitía los parámetros de comunidad/origen y seis fixtures históricas de reinicio que usaban el esquema actual en lugar del 8 autorizado por su operador. Se corrigieron solo las pruebas: el enlace conserva comunidad y origen comprobados; las fixtures usan estructura 8 real y una nueva regresión verifica que el operador histórico rechaza esquema 10 sin cambiar cuentas, registros o archivos. No se relajó esa protección ni se ejecutó un reinicio real. Los dos archivos completos corregidos aprobaron **14/14**, `115471.4951 ms`, cero fallos/omisiones.

El candidato final incorporó esas correcciones y el manual y aprobó la ejecución única de **619/619** indicada arriba. No se eliminaron pruebas para obtener un resultado verde ni se suman ejecuciones solapadas. No quedan procesos de pruebas pendientes.

Antes de esta ejecución, las seis regresiones de intereses aprobaron **6/6**, `22674.3818 ms`, después de que el primer caso reprodujera el fallo anterior. Cubren los dos órdenes de aprobación/intereses, cambios de monto/vencimiento entre lecturas, tasas y total protegido por pagos aprobados, y rollback junto con auditoría si falla el refresco.

El ejecutor aprobó **2/2**, `593.7262 ms`: descubrimiento recursivo sin incluir helpers y credenciales de instalación ausentes también en un proceso hijo de Windows. Son subconjuntos incluidos también en el cierre integral, no casos adicionales a sumar.

## Manual de uso PDF

El [manual descargable](../frontend/manual/condominio-manual-de-uso.pdf) incluye 105 páginas y 30 capítulos. El constructor compara las 25 pantallas, 329 controles estáticos y 236 campos con explicaciones escritas; las acciones dinámicas se revisan además en sus controladores. Se distinguen permisos y modalidad gratuita de archivo completo.

Manual y empaquetado aprobaron **13/13**, salida **0**, cero fallos/omisiones, `21757.773 ms`: nueve casos del manual y cuatro de paquete. Comprueban todo el texto seleccionable, títulos, 30 marcadores/diagramas, límites de las 105 páginas, etiquetas condicionales y reconstrucción binaria idéntica. GET/HEAD público funciona sin SQL en ambos modos; rutas ajenas quedan rechazadas. Chrome descarga desde ingreso/inicio/portal conservando el footer. El paquete admite solo el PDF de guía previsto, no PDFs arbitrarios o privados.

Once páginas representativas se rasterizaron y revisaron visualmente. Los esquemas son vectoriales; la fuente se verifica para no omitir caracteres. No se capturaron sesiones o datos reales ni se añadieron dependencias o almacenamiento pagado. La repetición enfocada en el candidato exacto aprobó **13/13**, `18389.4817 ms`; sus casos también forman parte de los **619/619** y no se suman de nuevo. Fuente: [mantenimiento](manual/README.md).

## E2E de preparación de entrega

Después de compilar, `CLIENT_PACKAGE_TEST_ROOT` puede señalar la raíz de esta copia actual. La prueba de procesos independientes carga `backend/dist` y las pruebas de comandos inspeccionan el runtime compilado, sin construir otro archivo de distribución:

```powershell
$env:CLIENT_PACKAGE_TEST_ROOT = (Resolve-Path '..').Path
node --import tsx --test --test-concurrency=1 tests/frontend.test.ts tests/users-filter-identity.test.ts tests/unit-state-global.test.ts tests/unit-state-refresh.test.ts tests/community-isolation-ui.test.ts tests/client-package.test.ts tests/client-preflight.test.ts tests/client-proxy.test.ts tests/independent-clients.test.ts
```

Comprueba ingreso/salida, confirmación/recuperación local, aprobaciones, cuentas/asignaciones, roles, comunidades, montos/formularios, documentos privados, estados/colores, casos concurrentes, empaquetado sin secretos, configuración y comandos inseguros rechazados. Dos procesos de cliente usan bases, sesiones y archivos separados incluso con usuarios y rutas idénticos.

Los fixtures de empaquetado son directorios sintéticos y se eliminan al cerrar. No instalan ni certifican el proxy HTTPS real, el servicio del sistema, el proveedor SQL o la recuperación del cliente.

## Evidencia histórica de referencia

La revisión anterior verificó **129/129** casos de API/autenticación/finanzas/aislamiento y **43/43** de interfaz/estados/higiene en dos ejecuciones, no toda la suite. Se retiraron sus informes detallados y capturas históricas para evitar estados contradictorios.

Una revisión anterior terminó **59/60**, `427647.6314 ms`, con una expectativa de selector antigua. El cierre completo de comunidad/cliente/entrega aprobó **12/12**, `69016.9768 ms`, verificando la casilla de asignación correcta, bloqueo de accesos y capacidad de estados Root por separado. Los 60 escenarios se verificaron en etapas; no es una ejecución única 60/60 ni toda la suite. No se suman los doce solapados. Detalle y límites en [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md). Aquellas ejecuciones finalizaron.

Comprobación adicional `tests/repository-hygiene.test.ts`: **1/1**; configuración privada ignorada y plantillas distribuibles conservadas. Auditoría de producción: cero vulnerabilidades informadas en 150 paquetes. Las huellas inicial y final de registros de las 61 tablas reales fueron idénticas mediante consultas READ ONLY, sin migraciones o escrituras de la aplicación real.

## Producción

Los P0, P1 y P2 están clasificados en [preparación para producción](PRODUCTION_READINESS.md). Todo recorrido real debe utilizar el destino, dominio, usuario SQL, almacenamiento y buzón autorizados del cliente. Solo una configuración inspeccionada y pruebas del entorno permiten levantar esos bloqueos; no cambiar variables a ejemplos para hacer pasar una comprobación.

## Preparación posterior de Render y escritorio

Los cinco archivos completos de [preparación Render](../deploy/RENDER.md#verificación-local-de-esta-preparación) aprobaron **14/14**, sin omisiones. Se mantienen los controles privados de loopback; el HTTP aislado verifica frontend y API en un origen, denegaciones de acceso y cero SQL. No es una publicación ni una certificación del proveedor.

El [lanzador Windows](../desktop/README.md) aprobó **15/15** comprobaciones de URL/icono y su ventana real abrió y cerró con tres controles visibles. El test usa eventos UI Automation para esperar la ventana, no asume que `WaitForInputIdle` implique un handle listo. No abre un navegador, inicia un backend o escribe ajustes del usuario. Estas verificaciones son independientes de los recorridos E2E anteriores; los casos de cliente/proxy/higiene se solapan y no se suman como escenarios nuevos.

## Modo gratuito: cierre de compatibilidad

Quince archivos completos aprobaron **169/169**, `1313368.0496 ms`, sin omisiones ni fallos. Incluyen la modalidad privada completa y el modo gratuito, autenticación/roles, pagos/egresos/liquidaciones, personal, archivos privados, firma real con OpenSSL, portal, documentos, 25 páginas y preparación de entrega. No equivale a toda la suite.

Se reforzó después la prueba del modo gratuito con controles de archivo y enlaces históricos agregados dinámicamente: ninguno puede provocar cargas o descargas archivadas; los PDF generados siguen descargándose. El archivo completo cerró **6/6**, `62075.4341 ms`. Es un subconjunto solapado, no seis escenarios nuevos. Los temporales y datos de las pruebas son aislados; no se usaron credenciales del operador ni la base real como destino de escritura. No quedan procesos de prueba pendientes.

## Comprobación puntual del servicio publicado

El 29 de noviembre se comprobó el destino real **`https://condominio-06t6.onrender.com/`**, revisión `f6aebe1516bd2933ea4821c6f7d1478776b02d6f`: **7/7 casos, 40/40 verificaciones**. Fueron solicitudes GET sin credenciales o escrituras de aplicación; no forman parte de la suite aislada anterior ni se suman a sus 169 casos.

Se verificaron `/ping`, conexión Neon/esquema 10 en `/api/health`, capacidades `emit-only` y usuario de acceso listo en `/api/auth/status`, respuestas 401 sin datos en `/api/auth/me` y `/api/users`, rechazo 403 de origen extranjero y aceptación 200 del origen correcto. También HTTPS, encabezados de seguridad y `no-store` en respuestas sensibles. La navegación real llegó a `/login.html` sin errores de recursos.

Una expectativa inicial aplicaba `no-store` también al error público de origen extranjero, que se rechaza antes de ese middleware. El cierre comprueba por separado 403/sin datos y la no persistencia de respuestas sensibles; no se cambió código para aprobar la expectativa. El self-test del lanzador terminó con salida **0**, 15 comprobaciones y URL guardada coincidente, sin reconstruir el ejecutable.

**Sin verificar todavía en Render:** ingreso/salida del operador, cookies de sesión, permisos/comunidad después de ingresar, autenticación/entrega SMTP, límites por cliente detrás del proxy, carga y restauración. `emailConfigured: true` no es una prueba de entrega. No repetir suites o flujos de escritura sobre la base real para cerrar esos puntos sin autoridad y alcance concretos. Operación: [RENDER.md](../deploy/RENDER.md).

## Avisos y logo estático — 30 de noviembre

La regresión de navegador se reforzó para exigir ausencia del aviso general después de cargar y recargar, ausencia del anuncio equivalente de firma, conservación de errores reales y carga de la imagen desde `/img/`. La primera ejecución reprodujo correctamente el fallo antes del cambio: encontró un aviso cuando debía haber cero. Compilación TypeScript y sintaxis de los cuatro scripts modificados aprobadas después de la corrección.

Se añadió un caso que guarda pago, egreso y liquidación sin adjuntos y los consulta con una aplicación y sesión nuevas sobre la misma base aislada. Comprueba que pendiente ya está registrado y que solo la aprobación reduce el saldo. Se amplió la comprobación HTTP sin SQL para la ruta `/img/community-logo-default.svg`, su alias anterior y el rechazo de `/img/.env`, en ambos modos; el empaquetado verifica que el SVG se incluye en `frontend/img/`.

Ejecución completa aprobada: **32/32**, salida **0**, cero fallos/omisiones, `181132.2405 ms`: `emit-only.test.ts` 7, `render-hosting.test.ts` 6, `client-package.test.ts` 4 y `certificate-signing.test.ts` 15. Incluye Chrome real y compatibilidad de firma del modo completo validada con OpenSSL. Es un lote específico, no toda la suite ni 32 escenarios nuevos adicionales a las verificaciones históricas.

Repetir desde `backend`, después de `pnpm exec tsc`:

```powershell
$env:CLIENT_PACKAGE_TEST_ROOT = (Resolve-Path '..').Path
node --import tsx --test --test-concurrency=1 tests/emit-only.test.ts tests/render-hosting.test.ts tests/client-package.test.ts tests/certificate-signing.test.ts
```

La ejecución de estas pruebas no modifica la base real ni desencadena publicaciones. Actualizar la web requiere publicar la revisión aprobada y desplegar manualmente el mismo servicio gratuito; verificar después el SHA activo y los recursos servidos, sin confundir las pruebas aisladas con una certificación completa del proveedor.

## Ficha de documentos: recarga, validación y acciones compactas

Esta revisión diferencia el alta de comunidades de la ficha para sus documentos, utiliza **Guardar ficha / Recargar ficha** y elimina las advertencias hipotéticas de borrador. La recarga pide confirmación antes de descartar campos editados; solo los reemplaza después de una respuesta válida. Cancelar no consulta ni escribe; una consulta fallida conserva los campos y muestra el error. El control de versiones sigue rechazando una sobrescritura antigua.

Regresión de tres archivos completos: **49/49**, sin fallos u omisiones, `297699.1071 ms`: `certificate-issuance.test.ts` 27, `certificate-signing.test.ts` 15 y `emit-only.test.ts` 7. Los seis casos enfocados anteriores se solapan y no se suman como 55 casos distintos. Compilación y sintaxis aprobadas; se utilizan datos sintéticos, bases aisladas y archivos temporales, no formularios o identificadores personales del operador.

Se comprueban formatos sintéticos con dígito verificador numérico, cero y K, conservación de campos tras validación fallida, guardado válido, conflictos reales, lectura sin escrituras, bloqueo durante consultas y cancelación/confirmación de recarga. Las acciones se miden a 806, 1280 y 390 px: 38 px de alto en escritorio, 44 px táctiles y fuente de 14 px; no hay distintivos adicionales que agranden los botones bloqueados de esta ficha. Se mantienen restricciones del modo gratuito y compatibilidad de firma del modo completo con OpenSSL.

Desde `backend`:

```powershell
node --check ../frontend/js/certificate-issuance.js
pnpm exec tsc
node --import tsx --test --test-concurrency=1 tests/certificate-issuance.test.ts tests/certificate-signing.test.ts tests/emit-only.test.ts
```

## Temporales y depuración conservadora

Las fixtures con archivos comparten `testTemporaryRoot`, definido en `backend/tests/temporaryDirectory.ts`. Crea primero el padre `condominio-tests` dentro del temporal del sistema; cada fixture crea y retira únicamente su propia carpeta única. No depende de una carpeta preexistente de otra herramienta ni mueve respaldos reales.

La regresión seleccionada anterior aprobó **105/105**, sin fallos u omisiones, `346661.1082 ms`; no se presenta como toda la suite. El análisis de 62 módulos encontró cero errores sintácticos, no 599 casos funcionales aprobados. Un intento de cargar todos los archivos filtrando sus casos se canceló por recursos de fixtures y no se contó como ejecución funcional; no se reutiliza ese método.

El constructor del lanzador y `desktop/Test-Launcher.ps1` aprobaron 15 comprobaciones internas y la apertura/cierre de su ventana con tres controles visibles, sin abrir navegador, iniciar servidor, reemplazar el ejecutable existente o escribir ajustes del usuario. No forman parte de los casos Node.

Las pruebas activas y de compatibilidad se conservan. Los hallazgos y pendientes se concentran en [preparación para producción](PRODUCTION_READINESS.md), sin añadir otro informe de estado ni borrar pruebas por fallar.
