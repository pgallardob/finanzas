# Liquidaciones: registros privados y reintentos

El módulo registra remuneraciones informadas en la comunidad seleccionada, sin ejecutar transferencias ni inventar cotizaciones. Sus formularios, reintentos, documentos, bajas y reportes tienen **23 regresiones específicas aprobadas**, incluidas en la suite completa **231/231**. La revisión técnica terminó sin fallos conocidos y el usuario autorizó continuar a Historial; esto no certifica cumplimiento jurídico ni operaciones reales de negocio.

## Recorrido

1. Confirme su comunidad de trabajo y use **Actualizar**. Una lectura fallida muestra información no disponible, no un total inventado de cero. Los filtros se conservan.
2. En **Nueva Liquidación**, elija personal activo o con licencia de esa comunidad y el período. Los selectores parten con **Seleccione una opción** y orden natural `es-CL`. Un sueldo guardado en cero se conserva como cero.
3. Ingrese base, bonos y descuentos enteros. La vista anticipa `base + bonos − descuentos`; el total definitivo sigue calculándose en la base de datos. No se agregan cotizaciones, retenciones ni reglas legales nuevas.
4. Guarde una vez y espere. Los campos, cierre y otras escrituras permanecen bloqueados hasta terminar el guardado y la actualización del listado.
5. Si el registro se confirmó pero falla la actualización posterior, se informa **guardada**. Use **Actualizar**, sin registrarla otra vez.

## Edición e historial

- Editar restaura el sueldo de esa liquidación, no el sueldo actual de la ficha. Conserva UUID, empleado y período.
- Solo se envían los importes modificados. Cambiar bonos no reenvía una base antigua que pueda reemplazar una actualización más reciente de otro usuario.
- El filtro incluye las referencias históricas presentes en las liquidaciones, aunque el empleado ya no esté activo. Esas referencias no se ofrecen para crear una liquidación nueva.
- El período visible se aplica desde la primera carga. El resumen **Total registrado de la comunidad (sin filtros)** mantiene la suma global anterior; no representa una transferencia realizada.
- **Ver** abre un diálogo de consulta con datos escapados y PDF privado cuando existe. Escape cierra y devuelve el foco; una respuesta tardía no sustituye otro registro ni reabre un detalle cerrado.
- La baja es lógica: conserva fila y auditoría. Repetir una baja o un PUT idéntico no genera otra actualización. La API tampoco permite trasladar una liquidación a otro empleado o período.

## Respuestas perdidas y recarga

Si falla el guardado, el formulario conserva los datos y muestra un error persistente. Creación y generación retienen una clave opaca por cuenta/comunidad/intento incluso tras recargar. **Reintente el mismo intento**: el servidor confirma su registro original sin otra liquidación. No cambie empleado, importes o período para resolver una respuesta incierta.

Un conflicto o baja previa permite **Dar por revisado este intento**, después de confirmar la revisión del listado. Esta acción solo cierra la clave del navegador; nunca cambia ni elimina datos. Si el navegador no conserva la clave, la creación se detiene antes de enviar. El almacenamiento no contiene RUT, salarios, documentos ni credenciales.

## Generación mensual

La operación sigue usando el sueldo guardado del personal activo o con licencia de la comunidad y omite las liquidaciones vigentes del mismo empleado/período. No crea PDF, cotizaciones ni pagos bancarios automáticamente.

La generación y su traza `GENERATE` se confirman en una transacción. La auditoría conserva período y UUID del conjunto, incluso si estaba vacío. Repetir el mismo intento tras recargar no incorpora empleados registrados después. Una nueva clave corresponde a una generación deliberada, no a la reparación automática de una baja. No se reescriben auditorías previamente confirmadas ni se crean tablas nuevas; estas trazas forman parte de la integridad operativa y no deben purgarse automáticamente.

## PDF privado

- **Subir PDF** acepta un archivo preparado de hasta 10 MB. No genera ni firma una liquidación legal automáticamente.
- Carga y vinculación son pasos separados. Si se pierde su respuesta, vuelva a seleccionar el mismo archivo para el mismo registro: su huella reutiliza los bytes/metadatos anteriores, también tras recargar.
- La vinculación informa la referencia observada antes de la carga; si otro usuario vinculó un documento diferente, se rechaza el reemplazo concurrente. No se reenvían salarios al adjuntar un PDF.
- Ver, descargar e imprimir utilizan una URL privada de la comunidad. Una ventana bloqueada produce un aviso, no un error de JavaScript. Referencias antiguas no verificables permanecen registradas y se señalan; no se convierten en enlaces externos ni se borran automáticamente.

## Reportes

CSV e impresión incluyen todos los resultados filtrados, con RUT para distinguir identidades. Escapan texto, protegen fórmulas CSV y excluyen controles interactivos. Una lectura fallida bloquea ambos reportes; el último listado visible no se presenta como una consulta actualizada. El reporte no acredita una transferencia ni reemplaza el documento preparado.

## Alcance de esta entrega

- **23/23** pruebas específicas en Chrome/PGlite aislados: respuestas perdidas/recarga, conjunto mensual vacío, fallo tardío con rollback, reinicio de aplicación, documentos privados y concurrencia de vínculo, bajas, ceros, edición conservadora, selección, detalle y CSV auténtico.
- Veintiocho vistas con estilos reales comprobaron controles accesibles y footer conservado entre 320 y 1280 px, sin escrituras del navegador ni cambios a sus fixtures.
- El contrato HTTP incorpora claves de intento y validación de documentos. Esquema 7, fórmulas, redondeos y datos reales permanecen intactos; las pruebas no escriben en Neon.
- La contención HTTP sobre PGlite no certifica una prueba de carga o contención multiproceso real de Neon. Tampoco se certifica una liquidación laboral legalmente completa ni se amplían las reglas de remuneración.

Ver [contrato HTTP](api-spec.md), [evidencia de pruebas](testing-strategy.md) y [guía de despliegue](../deploy/RENDER.md).
