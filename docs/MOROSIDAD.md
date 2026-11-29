# Consultar morosidad, preparar pagos y avisar deudas

Morosidad muestra saldos **vencidos** de la comunidad seleccionada. Consultar, filtrar, exportar, imprimir o preparar un aviso no crea cobros, pagos, intereses ni envía correo. El envío requiere una confirmación separada; el registro de un pago se realiza en Pagos.

## Recorrido

1. Seleccione la comunidad autorizada y use **Actualizar**.
2. Seleccione un **RUT de propietario** de esa comunidad. Puede combinarlo con búsqueda por unidad/nombre, mínimo de meses y orden. **Limpiar** solo restablece esa vista.
3. Abra **Ver detalle** para consultar los datos de la última actualización confirmada. Cierre con Cerrar, Escape o el fondo del diálogo.
4. **Exportar CSV** e **Imprimir** incluyen todos los resultados filtrados, no solo las diez filas de la página actual.

Los selectores parten con **Seleccione una opción**. Sin selección, se muestran todos los períodos vencidos y se ordena por días de atraso. Actualizar conserva las elecciones y la búsqueda.

## Consulta por RUT

El listado usa los propietarios existentes de la comunidad, incluidos quienes no tengan morosidad. También conserva las referencias de RUT con deuda aunque el contacto esté archivado. No consulta cuentas de acceso, empleados o propietarios de otras comunidades ni fusiona claves de RUT por semejanza.

Al seleccionar un RUT se filtra el listado y se informa su estado sobre la última consulta confirmada. Si no tiene saldo vencido, muestra:

> El RUT seleccionado no registra morosidades a la fecha DD-MM-YYYY en esta comunidad.

La fecha procede de la base de datos, no del reloj del navegador. Si otros filtros ocultan una morosidad existente, se informa esa diferencia: cero coincidencias no equivale a estar libre de morosidad. Durante una carga, un error de consulta/directorio o sin fecha verificada no se emite el mensaje de ausencia de morosidad. **Actualizar** refresca tanto los saldos como el listado de RUT y mantiene la selección.

## Qué significan los valores

| Dato | Regla vigente |
| --- | --- |
| Unidades con deuda vencida | Cantidad de unidades, no de propietarios distintos. Un propietario puede tener varias unidades. |
| Deuda vencida total | Suma del saldo de cobros con vencimiento anterior a hoy. No incluye vencimientos futuros. |
| Meses adeudados | Cantidad de períodos distintos que conservan saldo vencido; no multiplica una tarifa por meses calendario. |
| Días de atraso | Antigüedad del vencimiento pendiente más antiguo de la unidad. |
| Clasificación de riesgo | Crítico: más de 90 días; Advertencia: de 30 a 90; Pendiente: menos de 30. No es un estado editable del cobro. |

Solo las asignaciones de pagos aprobados y no dados de baja rebajan la deuda. Informar un pago pendiente no la reduce; un anticipo sin asignación no compensa otro período automáticamente. Se conservan los cálculos de la API y la separación entre propietario legal, ocupante y cuenta de acceso.

La morosidad no se ingresa como otro movimiento por cada pago que falta: se calcula al consultar/actualizar a partir del cobro y su saldo. Un cobro que vence hoy todavía no está vencido; si conserva saldo, aparece como vencido desde el día siguiente, según la fecha de la base de datos. No se generan tarifas, intereses ni deudas nuevas al consultar un RUT.

Las tarjetas son el **resumen de toda la comunidad, sin filtros locales**. El contador, la tabla y los reportes corresponden a los filtros aplicados. Buscar otra unidad no cambia la deuda de la comunidad.

## Errores y reportes

- Primera consulta fallida: muestra **—** e información no disponible, nunca una deuda ficticia de cero.
- Actualización fallida: conserva el último resultado con su hora y un aviso persistente. Reintentar recupera la consulta; los reportes permanecen bloqueados hasta confirmarla.
- Varios clics mientras se actualiza comparten una consulta. Los datos no se intercambian entre pestañas/comunidades.
- CSV UTF-8 con marca de codificación, separador `;`, comillas escapadas y protección frente a fórmulas de planilla. El archivo conserva los importes como valores enteros.
- La impresión no incluye botones de acción y avisa si el navegador bloquea la ventana. Los datos personales se escapan como texto.

## Registrar un pago recibido

**Ver detalle → Registrar pago recibido** está disponible para cuentas con `finance.write` y unidades disponibles para nuevos pagos. Abre Pagos en la misma comunidad, prepara esa unidad y su saldo vencido recién consultado y permite un abono parcial. Navegar no registra ni aprueba nada; el pago guardado queda pendiente y solo su aprobación descuenta deuda. **Volver** conserva el origen sin guardar el formulario. Vea [el recorrido de Pagos y sus permisos](PAGOS.md).

## Notificar al propietario

1. Abra **Ver detalle → Preparar notificación**. La vista previa vuelve a consultar propietario/contacto, cobros y fecha de corte de esa unidad.
2. Revise comunidad, unidad, nombre/RUT, correo registrado y desglose de cada período: concepto, base, interés, recargo, total, abonos aprobados, saldo, vencimiento y días de atraso. También informa pagos pendientes y anticipos sin asignar, sin descontarlos automáticamente.
3. **Ver PDF del aviso** permite consultar, imprimir y descargar el formato profesional sin enviar correo ni guardar otro archivo en el servidor.
4. Con permiso `finance.write`, contacto real y SMTP configurado, marque la confirmación y pulse **Enviar notificación por correo**. Se envían texto, HTML y PDF al **correo ya registrado del propietario**; no hay destinatario alternativo libre en este formulario.

Un correo ficticio de revisión (`.invalid`), contacto ausente, deuda ya pagada o SMTP sin configurar mantiene disponibles la consulta/PDF, pero explica por qué no permite enviar. Corregir un contacto es una operación administrativa separada y deliberada; no se inventan datos bancarios, direcciones o correos para habilitar el botón.

### Confirmación y recuperación de envíos

- Se comprueba la versión del saldo/contacto al confirmar y después de verificar SMTP; un cambio detectado antes del despacho cancela ese aviso para preparar otro actualizado. El correo describe una instantánea, no congela futuros movimientos.
- **Aceptado por el servicio de correo** no prueba entrega o lectura en el buzón. No se afirma notificación legal certificada.
- Si se pierde la respuesta, **Revisar estado del intento** consulta la misma clave; repetirla no envía un segundo correo. Un resultado incierto puede haber sido enviado: no descarte la clave ni inicie otro aviso sin verificarlo por un canal autorizado. Una vista previa nueva no es el contenido de un envío anterior.
- Un fallo anterior al envío se indica como tal. **Dar por revisado el intento** solo descarta la clave del navegador tras confirmación, no cancela correos ni modifica pagos. Existe un bloqueo de envíos recientes de un minuto por unidad; no es una campaña automática ni una garantía global de entrega única para claves nuevas.
- Se registra una traza técnica de estado en la auditoría de esa comunidad; no se guarda allí el correo, HTML o PDF. El navegador conserva solo claves opacas, nunca la deuda o el documento. El envío no cambia cobros, pagos o permisos.

Las pruebas de envío y fallo utilizan exclusivamente SMTP local y datos aislados, no destinatarios reales. La entrega del proveedor configurado en una instalación sigue siendo una validación operativa distinta.

## Demostración con datos ficticios

La ventana **DEMO AISLADA** usa el mismo código de la aplicación, una base de datos temporal en memoria y otro perfil de Chrome. No importa registros a la comunidad real ni comparte su sesión. Sus conexiones de aplicación quedan limitadas al servidor de demostración.

| RUT ficticio | Caso demostrativo |
| --- | --- |
| `11.111.111-1` | Dos unidades con saldo vencido; un abono aprobado parcial y otro pago pendiente que no reduce la mora. |
| `22.222.222-2` | Tiene un cobro futuro, pero no registra morosidad a la fecha consultada. |
| `33.333.333-3` | Su cobro anterior está pagado y otro vence hoy: no registra saldo vencido. |

La aplicación real muestra sus propios RUT y movimientos; los registros de esta demostración no se copian. No ingrese datos reales en la ventana de demostración.

Contrato y permisos: [API vigente](api-spec.md). Pruebas y límites de evidencia: [estrategia de pruebas](testing-strategy.md).
