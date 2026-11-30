# Verificación de la entrega para Render Free

**Instalación publicada:** [Condominio](https://condominio-06t6.onrender.com/). La comprobación del 29 de noviembre verificó HTTPS, conexión con Neon y esquema 10. La corrección del 30 de noviembre elimina avisos repetitivos y organiza el logo estático en `frontend/img/`; comprobar su SHA activo después del despliegue manual. Publicar código no certifica ingreso del operador, correo, carga o recuperación.

## Evidencia de código

- Regresión de quince archivos completos: **169/169**, sin fallos u omisiones, sobre HTTP, Chrome, PostgreSQL embebido y SMTP local aislados.
- Cierre reforzado del modo de emisión: **6/6**, solapado con el lote anterior; no son 175 escenarios distintos.
- Cuenta SQL limitada, compatibilidad y protección de configuración: **9/9**, sin fallos u omisiones.
- Corrección de avisos/logo: **32/32**, sin fallos u omisiones, en cuatro archivos completos. Incluye persistencia de pagos, egresos y liquidaciones consultados desde una aplicación y sesión nuevas, imagen pública sin SQL, empaquetado y firma del modo completo con OpenSSL.
- Compilación TypeScript y chequeo estricto aprobados; auditoría de producción previa sin vulnerabilidades informadas en 150 paquetes. No se suman lotes solapados ni se certifica toda la suite o la infraestructura con estas cifras.

## Perfil y límites

El [Blueprint](../render.yaml) define **Free**, despliegue manual y secretos privados; no declara discos, bases nuevas, migraciones o servicios de pago. `emit-only` bloquea cargas, archivo y custodia propia tanto en API como en interfaz. Los PDF generados se descargan en memoria; **los registros financieros permanecen en la base de datos**. Un pago pendiente ya está guardado, pero solo la aprobación válida reduce la deuda asignada.

El logo estático incluido se sirve desde `/img/community-logo-default.svg`, sin usar cargas. Se retiran los anuncios generales del modo, no las validaciones ni los errores reales: un guardado fallido no debe anunciarse como exitoso.

Una carpeta de proyecto no ofrece persistencia en Render Free. La emisión sin archivo evita depender de ese almacenamiento, pero no elimina cuotas, arranque en frío o suspensiones. El modo privado completo continúa disponible para instalaciones con almacenamiento durable revisado.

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
