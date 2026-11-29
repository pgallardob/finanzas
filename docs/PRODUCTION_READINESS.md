# Verificación de la entrega para Render Free

Esta rama contiene código revisado para frontend y API en un único servicio HTTPS, con PostgreSQL/Neon y modo de emisión y descarga. Publicar código no certifica por sí solo el entorno de producción ni crea una instalación funcional sin sus secretos.

## Evidencia de código

- Regresión de quince archivos completos: **169/169**, sin fallos u omisiones, sobre HTTP, Chrome, PostgreSQL embebido y SMTP local aislados.
- Cierre reforzado del modo de emisión: **6/6**, solapado con el lote anterior; no son 175 escenarios distintos.
- Cuenta SQL limitada, compatibilidad y protección de configuración: **9/9**, sin fallos u omisiones.
- Compilación TypeScript y chequeo estricto aprobados; auditoría de producción sin vulnerabilidades informadas en 150 paquetes.
- La suite completa del repositorio, carga productiva, entrega externa de correo y recuperación del proveedor no se certifican con estos resultados.

## Perfil y límites

El [Blueprint](../render.yaml) define **Free**, despliegue manual y secretos privados; no declara discos, bases nuevas, migraciones o servicios de pago. `emit-only` bloquea cargas, archivo y custodia propia tanto en API como en interfaz. Los PDF generados se descargan en memoria y los datos financieros permanecen en la base.

Una carpeta de proyecto no ofrece persistencia en Render Free. La emisión sin archivo evita depender de ese almacenamiento, pero no elimina los límites de cuota, el arranque en frío o posibles suspensiones del servicio. El modo privado completo continúa disponible para instalaciones con almacenamiento durable revisado.

## Antes de habilitar usuarios

- [ ] Verificar revisión, origen HTTPS, cookies, CSRF, permisos y separación de comunidades en el destino real.
- [ ] Utilizar una conexión SQL técnica limitada de esta instalación y mantener secretos fuera de Git.
- [ ] Comprobar correo autorizado desde Render, con TLS y un puerto compatible; no confundir aceptación SMTP con llegada al buzón.
- [ ] Ensayar recuperación de datos, acordar calendario contable y vigilar cuotas, capacidad y errores.
- [ ] Validar la topología del proxy y límites por cliente real, sin confiar globalmente en encabezados reenviados.

Instrucciones: [RENDER.md](../deploy/RENDER.md). Los informes y notas operativas privadas de una instalación no forman parte de esta rama pública de entrega.
