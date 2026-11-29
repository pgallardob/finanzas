# Historial: consulta e impresión sin modificar registros

Por decisión del usuario, Historial es una vista **solo de consulta, filtros e impresión**. Se retiraron sus formularios y llamadas de edición/baja para evitar una segunda vía de gestión. Los datos, permisos y módulos de origen se conservan.

## Recorrido

1. Confirme su comunidad de trabajo y use **Actualizar**. La consulta carga pagos, egresos, propietarios, unidades, empleados, liquidaciones y cobros de esa comunidad.
2. Combine pestaña, fechas, tipo y texto, y seleccione **Filtrar** o pulse Enter en Buscar. El tipo parte con **Seleccione una opción** y orden natural `es-CL`. Sin fechas se consultan todos los registros disponibles, no un mes elegido automáticamente. El aviso junto al formulario confirma cuántos resultados se aplicaron y en qué pestaña.
3. Use **Ver** para consultar el registro. Sus textos se muestran escapados; Escape cierra y devuelve el foco. Un sueldo guardado en cero sigue siendo cero.
4. Use **Abrir módulo** para gestionar datos en su pantalla correspondiente. El enlace abre otra pestaña con la misma comunidad, sin activar una edición o baja automáticamente.
5. **Imprimir resultados** incluye todos los registros filtrados, no solo las cinco filas visibles. **Imprimir consulta** usa únicamente el registro elegido. Si se bloquea la ventana, se informa sin ejecutar otra operación.

## Fechas, filtros y actualización

- Pagos y egresos usan sus fechas informadas. Los demás tipos usan su fecha de registro. Las fechas de calendario no retroceden un día por interpretarse como UTC; las marcas de tiempo se muestran según `America/Santiago`.
- Un rango Desde posterior a Hasta conserva la última consulta válida y bloquea la impresión hasta corregirlo. No convierte datos conocidos en una ausencia de movimientos.
- Actualizar conserva filtros, pestaña y página cuando sigue siendo válida. Varios clics durante la misma carga comparten las consultas.
- Si se pulsa **Filtrar** antes de terminar la carga, espera esa misma consulta. Si la carga anterior falló, reintenta las lecturas antes de filtrar. El botón muestra **Filtrando...** mientras espera; un fallo persistente informa que los criterios no se aplicaron, sin mostrar un resultado inventado.
- Si falla una fuente en la primera carga, se muestra **información no disponible / —**, nunca un cero inventado. Un fallo posterior conserva la última consulta con aviso y sin impresión.
- Si se pierde el acceso o cambia la comunidad, la vista no reutiliza datos de otro contexto. El cierre de detalle limpia su contenido y enlace de gestión. No se guardan búsquedas ni datos personales en almacenamiento de sesión o logs de depuración.

## Importes y relaciones

Las fórmulas existentes se mantienen: ingresos de pagos aprobados, egresos pagados y su diferencia dentro de los resultados filtrados; los cobros usan el total informado por la API. Los contadores incluyen todos los estados consultados. La diferencia no es un saldo bancario y la remuneración de una ficha no se considera un ingreso o egreso realizado.

Los registros conservan UUID y RUT originales. Los propietarios legales se consultan desde sus relaciones explícitas; no se vinculan por etiquetas de unidad, nombres parecidos o cuentas de acceso. Una unidad «1» de dos comunidades sigue siendo dos unidades independientes.

Los documentos se enlazan únicamente mediante referencias privadas locales con contexto propio. Las referencias externas, ajenas o ambiguas permanecen registradas, pero no se convierten en enlaces activos. El servidor vuelve a comprobar sesión, permisos y comunidad al descargarlos. Consultar o imprimir no adjunta archivos, acredita pagos ni genera documentos firmados.

## Alcance y verificación

Esta vista presenta los registros que devuelven los listados existentes. **No es un registro inmutable de cada modificación ni un listado de todas las bajas históricas**. Las auditorías y archivos conservados no se borran por este cambio.

La matriz específica tiene catorce casos aislados: los nueve originales de consulta y cinco de interacción real con Filtrar/Enter, recuperación, espera y mensajes. La corrección del botón aprobó **19/19** comprobaciones enfocadas, incluidas sintaxis, recursos, footer, las 23 páginas y texto malicioso.

La suite completa anterior a la corrección de Filtrar aprobó **240/240**. El conjunto ahora contiene 245 casos, sin una nueva ejecución completa de 245; el resultado actual de la corrección es el **19/19 enfocado** indicado arriba. Los cambios están limitados al cliente, sus pruebas y documentación: backend, API, esquema 7, fórmulas, redondeos, roles, datos reales y archivos privados no se modificaron. La evidencia se registra en la [guía de pruebas](testing-strategy.md) y la [guía de despliegue](../deploy/RENDER.md). No avanzar automáticamente a Reportes.
