# Verificación de la entrega para Render Free

**Instalación publicada:** [Condominio](https://condominio-06t6.onrender.com/). La comprobación del 29 de noviembre verificó HTTPS, conexión con Neon y esquema 10. La corrección del 30 de noviembre elimina avisos repetitivos y organiza el logo estático en `frontend/img/`; comprobar su SHA activo después del despliegue manual. Publicar código no certifica ingreso del operador, correo, carga o recuperación.

## Evidencia de código

- **Cierre integral actual: 619/619 en 65 archivos completos**, sin filtros, fallos, cancelaciones u omisiones; salida 0, `3346119.2968 ms`. Incluye la corrección financiera y el manual. No certifica por sí solo la operación autenticada, correo o recuperación del proveedor.
- Regresión de quince archivos completos: **169/169**, sin fallos u omisiones, sobre HTTP, Chrome, PostgreSQL embebido y SMTP local aislados.
- Cierre reforzado del modo de emisión: **6/6**, solapado con el lote anterior; no son 175 escenarios distintos.
- Cuenta SQL limitada, compatibilidad y protección de configuración: **9/9**, sin fallos u omisiones.
- Corrección de avisos/logo: **32/32**, sin fallos u omisiones, en cuatro archivos completos. Incluye persistencia de pagos, egresos y liquidaciones consultados desde una aplicación y sesión nuevas, imagen pública sin SQL, empaquetado y firma del modo completo con OpenSSL.
- Compilación TypeScript y chequeo estricto aprobados; auditoría de producción previa sin vulnerabilidades informadas en 150 paquetes. No se suman lotes solapados ni se certifica toda la suite o la infraestructura con estas cifras.
- Primera suite completa de esta revisión: **602/609**, siete fallos de expectativas/fixtures históricas, cero omisiones. Las correcciones conservaron y reforzaron las protecciones; sus dos archivos completos aprobaron **14/14**, antes del cierre integral **619/619**. Son ejecuciones solapadas, no cifras para sumar; detalle en [pruebas](testing-strategy.md).

## Perfil y límites

El [Blueprint](../render.yaml) define **Free**, despliegue manual y secretos privados; no declara discos, bases nuevas, migraciones o servicios de pago. `emit-only` bloquea cargas, archivo y custodia propia tanto en API como en interfaz. Los PDF generados se descargan en memoria; **los registros financieros permanecen en la base de datos**. Un pago pendiente ya está guardado, pero solo la aprobación válida reduce la deuda asignada.

El logo estático incluido se sirve desde `/img/community-logo-default.svg`, sin usar cargas. Se retiran los anuncios generales del modo, no las validaciones ni los errores reales: un guardado fallido no debe anunciarse como exitoso.

Una carpeta de proyecto no ofrece persistencia en Render Free. La emisión sin archivo evita depender de ese almacenamiento, pero no elimina cuotas, arranque en frío o suspensiones. El modo privado completo continúa disponible para instalaciones con almacenamiento durable revisado.

## Intereses: comprobación y escritura atómicas

La revisión reprodujo una carrera con servicios reales y PostgreSQL embebido: un cobro sintético vencido de $10.000 observó saldo $0 tras aprobar el pago completo; una escritura tardía de intereses lo reabrió con $200/parcial. La validación previa no estaba protegida por la transacción de escritura. No se afirmó un incidente ni se probaron movimientos reales.

La corrección toma el bloqueo de la unidad, consulta de nuevo el cobro y valida, calcula, guarda y refresca con el mismo cliente y una sola transacción. Comparte las comprobaciones de importes/asignaciones sin abrir una transacción anidada. Conserva tasa explícita, redondeo, total no inferior a pagos aprobados y calendario anterior. Las seis regresiones aprobaron **6/6** después de demostrar el fallo anterior y también están incluidas en el cierre completo **619/619**.

## Mejoras operativas pendientes

| Área | Evidencia y siguiente control |
| --- | --- |
| Errores SQL | `http/errors.ts` sugiere cargar `schema.sql` ante varios errores de conexión o SQL. Separar indisponibilidad de falta comprobada de esquema/capacidad. Una desconexión no autoriza instalar, migrar o ejecutar bootstrap sobre datos existentes. |
| Calendario | Morosidad usa `current_date` de SQL e intereses la fecha UTC del proceso. Acordar una fuente y zona contable antes de cambiar reglas; no se demostró un desfase en producción. |
| Cola de correo | `auth/mailQueue.ts` guarda trabajos en memoria; un cierre forzado puede perder pendientes pese al drenaje de apagado. Diseñar persistencia, reintentos y resultados observables sin registrar secretos y validar recepción autorizada. |
| IP y límites | `auth/middleware.ts` limita por `req.ip` en memoria; la aplicación confía solo en proxy loopback. Verificar IP efectiva del proveedor, evitando bloqueos compartidos o encabezados falsificados. No se probó abuso real. |
| Validación automática | No se encontró CI en la inspección. Añadir tipos, pruebas y auditoría por cambio sin activar despliegues automáticos. |
| Recuperación y disponibilidad | Los respaldos históricos no certifican recuperación portable actual. Acordar RPO/RTO y ensayar restauración aislada sin sobrescribir la base activa; vigilar límites y reinicios de Free sin contratar recursos. |

Referencias: [aislamiento de transacciones](https://www.postgresql.org/docs/current/transaction-iso.html), [apagado y despliegues](https://render.com/docs/deploys#graceful-shutdown) y [límites gratuitos](https://render.com/docs/free).

## Manual de uso incluido

El [PDF distribuible](../frontend/manual/condominio-manual-de-uso.pdf) reúne 105 páginas y 30 capítulos con índice, campos/botones, acciones condicionales y casos con diagramas. Explica permisos y modalidad gratuita sin datos reales. La ruta pública es fija y no consulta SQL ni habilita un directorio de archivos. Se ofrece desde ingreso, inicio y Mi cuenta. Su cierre con empaquetado aprobó **13/13**; no reemplaza la verificación integral o el control del commit servido después del despliegue.

## Higiene del proyecto

Las fixtures usan un temporal propio compartido y carpetas únicas; el constructor del lanzador usa su espacio propio. Se normalizaron referencias de herramientas en material mantenido por el proyecto, no firmas electrónicas de negocio, créditos humanos, licencias o integridades de dependencias. No se reescribe el historial ni se mueven respaldos privados.

La revisión se consolida en esta guía y en pruebas para evitar informes de estado redundantes. Se conservan todas las pruebas activas, incluidos contratos heredados, migraciones y modo completo: que no se ejecuten en Render no las vuelve obsoletas. No se modificaron datos, cuentas, permisos, credenciales o esquema para esta revisión.

## Datos y documentos

Conservar los registros, UUID, movimientos y referencias históricas existentes. Un PDF generado no sustituye un original bancario ni acredita una transferencia ejecutada por el sistema. Una referencia de archivo no garantiza que sus bytes estén disponibles; no reconstruir datos con semillas o cargas históricas. Propiedad, ocupación y autorización de una cuenta siguen siendo relaciones independientes.

## P0 — bloquean la puesta en producción

La publicación gratuita existe, pero la habilitación operativa completa todavía requiere los controles siguientes. No ejecutar bootstrap, semillas o migraciones para iniciar una instalación con esquema 10 y datos existentes.

## Antes de habilitar usuarios

- [x] Verificar origen HTTPS, conexión con Neon, esquema y denegación anónima en la publicación inicial: **7/7 casos, 40/40 comprobaciones**. Repetir lo pertinente tras cada despliegue.
- [x] Usar una conexión SQL técnica limitada y mantener secretos fuera de Git. Mantener Auto-Deploy del servicio en Off y Auto Sync del Blueprint en No.
- [ ] Confirmar el commit desplegado y sus recursos; comprobar ingreso/salida, cookies, CSRF, permisos y separación de comunidades con cuentas autorizadas.
- [ ] Comprobar correo autorizado desde Render, con TLS y un puerto compatible; no confundir configuración o aceptación SMTP con llegada al buzón.
- [ ] Ensayar recuperación actual de datos, acordar calendario contable y vigilar cuotas, capacidad y errores.
- [ ] Validar la topología del proxy y límites por cliente real, sin confiar globalmente en encabezados reenviados.

Instrucciones: [RENDER.md](../deploy/RENDER.md). Evidencia: [estrategia de pruebas](testing-strategy.md). Los informes, huellas de datos y notas operativas privadas de una instalación no forman parte de esta rama pública de entrega.
