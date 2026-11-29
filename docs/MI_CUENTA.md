# Mi cuenta — portal del residente

**Mi cuenta** muestra solo las unidades asignadas a la cuenta dentro de la comunidad seleccionada, sus cobros/saldo y los pagos que esa persona informó. No es un directorio administrativo ni concede acceso por ser propietario, contacto o superadministrador.

## Recorrido

1. Ingrese desde la aplicación y seleccione una comunidad autorizada.
2. Espere **Consulta verificada**. **Actualizar/Reintentar** consulta los datos sin cambiar registros y conserva un borrador vigente.
3. Para informar un pago ya realizado, elija **Unidad** y **Medio de pago**; ambos comienzan en **Seleccione una opción**. Complete monto, fecha, referencia y, si corresponde, cobros a abonar y comprobante.
4. Pulse **Informar pago** una vez. El sistema lo registra **pendiente de aprobación**, no realiza una transferencia ni reduce el saldo hasta que tesorería apruebe sus abonos.

Los abonos seleccionados conservan el orden anterior del más antiguo al más reciente y el mínimo entre saldo/monto disponible. Un excedente queda sin asignar, no se aplica automáticamente. No se cambiaron fórmulas, intereses o redondeos. **Pagos que informé** no revela los pagos creados por otras cuentas, aunque compartan unidad.

**Mis cobros** también es desplegable: su título, cantidad y control de apertura permanecen visibles. Comienza plegado y conserva su apertura/cierre al actualizar; el saldo general no se oculta con el listado.

En **Informar un pago**, **Limpiar** borra unidad, monto, medio, referencia, cobros marcados y archivo del borrador; la fecha vuelve al día local inicial. No envía solicitudes, elimina pagos o cierra intentos anteriores. Si hay un resultado pendiente de confirmar/revisar, conserva su protección y avisos. No puede usarse mientras se guarda o actualiza la consulta. **Limpiar** no equivale a **Dar por revisado este intento**.

## Lecturas, borradores y errores

| Estado | Comportamiento |
| --- | --- |
| Primera carga | Saldo desconocido `—`; no hay un cero supuesto ni pago habilitado sin unidades verificadas. |
| Consulta completa | Valida forma de datos, importes enteros seguros y pertenencia de filas a sus unidades. Solo un vacío confirmado permite mostrar cero/sin registros. |
| Actualización | Agrupa clics repetidos y bloquea envío hasta confirmar la consulta. Conserva unidad/medio todavía válidos, monto, fecha, referencia, cobros vigentes y el archivo elegido, incluso si se edita durante la lectura. |
| Error de actualización | La última consulta permanece identificada como no verificada; se bloquea el envío y se ofrece reintento, sin inventar un listado vacío. |
| Pérdida de autorización | Retira saldos, filas personales, selección y comprobante. La cuenta debe volver a ingresar; no se restablecen accesos desde el portal. |
| Unidad retirada | Limpia el borrador y archivo de esa unidad, sin seleccionar otra o trasladar datos/pagos. |

La fecha inicial se calcula en la fecha local del navegador, no por el día UTC, y no se sobrescribe al actualizar. La interfaz no guarda datos financieros, documentos, credenciales o contraseñas en almacenamiento del navegador.

## Confirmación y reintentos de pagos

El portal conserva una clave opaca de operación por cuenta/comunidad usando los controles existentes. La clave no se libera ante respuestas perdidas, errores de validación posteriores o una confirmación incompleta. Solo se cierra tras verificar la respuesta o mediante la revisión explícita de un resultado ya procesado.

La carga de comprobante usa una clave derivada del intento y el contenido: una respuesta de carga perdida se puede confirmar sin crear otro archivo. Reutilizar esa clave con otros bytes devuelve conflicto y conserva el documento original. Las otras carpetas mantienen sus espacios propios; los clientes sin clave siguen compatibles, sin esa garantía persistente.

Durante toda la operación —también hash/carga y actualización posterior— se bloquean el formulario y cambio de comunidad. Un pago confirmado permanece informado como exitoso aunque falle después la consulta del listado; no se debe registrarlo otra vez. Si aparece **Dar por revisado este intento**, primero revise los pagos y confirme su resultado: el botón solo cierra una clave del navegador, nunca borra o modifica pagos.

## Documentos y certificados

**Pagos que informé** y **Documentos publicados anteriormente** son desplegables. Sus títulos, cantidades, flecha de apertura y botones de emisión permanecen visibles cuando el detalle está plegado. Actualizar conserva la apertura/cierre que se haya elegido.

| Acción | Resultado |
| --- | --- |
| Emitir listado de pagos | Vista previa PDF de todos los pagos propios autorizados, con totales separados por estado, aunque el listado esté plegado. |
| Ver comprobante | Comprobante profesional del registro del pago: unidad, fecha, medio, referencia, estado, abonos indicados y monto sin asignar. No ejecuta transferencias, aprueba el pago o reemplaza el comprobante bancario. |
| Constancia de pago aprobado | Vista previa, impresión y descarga del respaldo administrativo de un pago propio actualmente aprobado. No se ofrece para pendientes/rechazados; el servidor revalida aprobación, cuenta y unidad al emitir. |
| Descargar comprobante | Descarga directa de ese comprobante de registro. |
| Adjunto original | Vista previa del PDF/PNG/JPEG que se cargó, sin modificarlo. Se ofrece cuando la cuenta conserva permiso de lectura del adjunto. |
| Emitir listado de documentos | Relación PDF de los documentos publicados para sus unidades, sin reemitir o sustituir cada certificado. |
| Vista previa / Descargar PDF | Abre o descarga el documento publicado original, conservando sus bytes y firmas. |

El visor permite **Imprimir**, **Descargar** y **Cerrar** —también con Escape— sin reemplazar la página o borrar el formulario. La descarga reutiliza el mismo PDF; no pide otra emisión ni vuelve a firmarlo. **Imprimir** abre una pestaña con el mismo PDF y los controles de impresión del navegador; desde su visor puede imprimirse o guardarse como PDF. La impresión se mantiene independiente de la página de Mi cuenta, en vez de forzar el complemento incrustado. Las imágenes usan una ventana de impresión independiente. El resultado en una impresora física depende de la configuración del usuario.

La obtención vuelve a comprobar sesión, comunidad, cuenta y unidades. Un fallo no se convierte en un reporte vacío o un saldo cero; el error se presenta en el visor. Una denegación limpia la vista previa y los datos personales. Cerrar durante la carga aborta la petición y evita mostrar una respuesta tardía. Una imagen que no puede decodificarse mantiene la descarga del original, pero no aparenta una vista previa correcta ni habilita su impresión. Las URLs del visor se retiran al cerrar; la copia temporal abierta expresamente para imprimir se libera al cerrar su pestaña. Mientras el visor interno está abierto se protege el contexto de comunidad.

**Emitir certificados y comprobantes** lleva al [catálogo de documentos](CERTIFICADOS.md): un selector de tipos visible desde el inicio y RUT, con verificación de referencias del tipo elegido antes de emitir. Los certificados legales conservan requisitos, sello y QR; los comprobantes/constancias financieros no dependen de esa ficha legal ni prometen una firma inexistente. Los adjuntos externos o firmados **no se rediseñan**: modificarlos podría invalidar una firma existente.

Los documentos hist?ricos conservan sus datos de origen. Su presentaci?n no verifica por s? sola identidad, residencia o dominio; no se reescriben originales bancarios o firmados. En modo de emisi?n y descarga, los adjuntos archivados no est?n disponibles.

La página usa CSS/JS propios y una política de scripts locales; no necesita ejecutar un CDN para mostrar formularios o comprobantes. Se mantienen el footer fijo **P.Gallardo** y controles de servidor de comunidad/unidad/tipo. La ausencia de privilegios de pagos o certificados oculta esas funciones sin impedir la consulta autorizada.

## Revisión y límites

El portal utiliza las asignaciones vigentes guardadas para la cuenta y comunidad; no hay un recuento fijo que se deba reconstruir. Elegir comunidad y **Actualizar** no concede unidades. No volver a sembrar para resolver una conexión ni trasladar permisos desde otra cuenta. Ver [datos y documentos](PRODUCTION_READINESS.md#datos-y-documentos).

Las pruebas automáticas usan cuentas, cobros y archivos **aislados** y no autorizan modificaciones de datos reales. Abrir Chrome o arrancar el servidor no implica que el agente haya iniciado sesión en la ventana del usuario; no se extraen contraseñas o cookies de otra ventana.

Contrato: [API del portal](api-spec.md#mi-cuenta--consulta-verificada-y-pagos-del-residente). Resultados actuales y alcance exacto: [guía de pruebas](testing-strategy.md). No se declara cerrada la aceptación del módulo hasta la revisión del usuario.
