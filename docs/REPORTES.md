# Reportes: consultas verificadas y exportación consistente

Reportes ofrece un catálogo de **30 tipos**, según los módulos implementados y los permisos de la cuenta, para consultar una sola comunidad y exportar CSV o imprimir. Incluye administración, personal, documentos, catálogos, indicadores y seguridad, además de finanzas. No crea ni modifica registros. Cada resultado mantiene juntos tipo, fechas, filtros, columnas, filas, total y comunidad; una respuesta tardía no reemplaza otra consulta más reciente.

## Recorrido

1. Confirme la comunidad de trabajo. El tipo comienza con **Seleccione una opción**, en orden natural `es-CL`. El catálogo inicial solo consulta metadatos de opciones permitidas, no genera ningún reporte. Si falla, use **Reintentar catálogo**.
2. Seleccione tipo, fechas, estado o búsqueda **en cualquier orden**. Los campos se conservan cuando siguen siendo aplicables; cambiar o confirmar esos campos no consulta registros ni genera un reporte automáticamente. Pulse **Generar**, o Enter en Buscar, para consultar. Varias confirmaciones simultáneas comparten las lecturas en curso.
3. Revise título, período, filtros aplicados, nota de alcance y total. Si cambian los criterios, quedan como borrador hasta confirmar Generar. El último reporte conserva sus propios criterios y datos, pero no se puede exportar como si correspondiera a la nueva consulta. Una consulta abandonada mientras se modifican los campos no publica su respuesta tardía.
4. Use **Exportar CSV** o **Imprimir** solo cuando el reporte esté verificado. El archivo usa el resultado confirmado, no los parámetros nuevos del formulario ni una tabla parcialmente actualizada.

## Catálogo y filtros

| Área | Tipos disponibles |
| --- | --- |
| Administración | Unidades y estados; Propietarios y estados; Propietarios archivados; Arrendatarios y estados; Arrendatarios archivados; Arriendos y ocupación; Configuración de la comunidad |
| Personal | Empleados y estados; Contratos laborales registrados; Borradores de contrato; Licencias médicas registradas; Vacaciones y reemplazos; Liquidaciones registradas |
| Finanzas | Ingresos; Pagos; Pagos registrados; Egresos; Cobros; Morosidad; Balance General |
| Catálogos | Proveedores y estados; Categorías de egresos |
| Documentos | Certificados y estados; Documentos registrados |
| Seguridad | Usuarios y autorizaciones; Roles y permisos; Asignaciones de unidades; Auditoría de operaciones |
| Indicadores | Indicadores actuales; Resumen mensual |

- **Estado** depende del tipo: por ejemplo, activo/inactivo/archivado, estado laboral, aprobación de pagos, programación/cancelación de vacaciones o publicación/revocación de certificados. Sin selección incluye todas las opciones disponibles para ese tipo, no datos fuera de sus permisos.
- **Buscar** compara texto de las columnas del reporte, sin distinguir mayúsculas, acentos españoles o espacios repetidos. `%`, `_` y comillas son texto literal, no instrucciones SQL. En Balance filtra los movimientos individuales antes de resumir ingresos y egresos.
- **Unidades** permite combinar por separado estado administrativo, ocupación y situación comercial. Tener propietario no implica estar habitada; los estados desconocidos permanecen sin informar.
- **Fechas** comienzan vacías. Son obligatorias en los siete tipos financieros y Resumen mensual; en los demás registros son opcionales, admitiendo también un solo límite. La ayuda indica si se aplican al registro, inicio de período, vencimiento o período mensual. Fechas de registro se interpretan como días de Santiago. Configuración, Roles e Indicadores actuales no admiten corte histórico: deshabilitan las fechas sin borrar el borrador para otros tipos.
- **Resumen mensual** usa la serie canónica de un mismo año e incluye los meses completos tocados por el rango; no calcula fracciones de mes.
- **Totales**: los seis reportes financieros anteriores conservan su suma monetaria. Los reportes nuevos muestran **Registros**, no una suma de sueldos o un importe inventado. Cada columna distingue pesos, cantidades y fechas; cero sigue siendo un valor válido.

Arriendos reporta los períodos de ocupación conservados en `tenant_history`, su relación abierta/finalizada y el propietario legal **actual**. El sistema no tiene una entidad de contratos de arriendo ni valores de renta: no se inventan esas fuentes, una cuenta de acceso o propietarios históricos. Los estados laborales/contractuales son los registrados, no una certificación automática de vigencia legal.

## Presentación en español

| Dato | Presentación |
| --- | --- |
| Cantidades por piso | En casas: **No aplica a comunidades de casas**. En edificios: **Piso 1: 2 departamentos; Piso 2: 1 departamento**, según la distribución guardada; si no existe, se informa su ausencia. No se muestra el arreglo JSON. |
| Unidad monetaria de indicadores | **Pesos chilenos**, sin modificar importes ni cálculos. |
| Auditoría | **Alta**, **Actualización**, **Eliminación** o **Generación**, con recursos como **Egresos**, **Cobros** o **Liquidaciones**. Las referencias incluyen el nombre del recurso y una abreviatura, no el UUID completo. |
| Otros códigos del sistema | Roles, permisos, métodos conocidos de pago, tipos de contrato/certificado y áreas/formatos de documentos usan sus descripciones en español. |
| Exportaciones | El archivo tiene un nombre en español; CSV e impresión conservan las mismas etiquetas y referencias abreviadas de la consulta. |

El enmascarado de UUID conserva solo cuatro caracteres iniciales y cuatro finales, separados por puntos suspensivos. Se aplica al texto de los reportes y sus filtros confirmados, también cuando la referencia aparece dentro de otro texto. La búsqueda acepta esa presentación abreviada. No se cambian UUID originales, RUT, nombres guardados, permisos, cuentas, valores financieros ni filas de auditoría. Los textos libres no se traducen automáticamente. Una abreviatura no es un folio nuevo, no garantiza unicidad ni anonimización y nunca sustituye la autorización.

## Reglas financieras conservadas

| Tipo | Fechas usadas | Importes incluidos |
| --- | --- | --- |
| Ingresos y Pagos | Fecha informada del pago | Solo pagos aprobados; pendientes y rechazados no se suman |
| Egresos | Fecha informada del egreso | Todos los estados registrados, identificados en una columna de estado; el filtro permite acotarlos |
| Balance General | Fechas informadas de pagos y egresos | Pagos aprobados menos egresos pagados; no es un saldo bancario ni un balance contable certificado |
| Cobros | Período del cobro | Total calculado e informado por la API, sin recalcular intereses o recargos |
| Morosidad | Vencimiento dentro del rango | Saldo positivo con vencimiento anterior a la fecha verificada de la base de datos |
| Pagos registrados (nuevo) | Fecha informada del pago | Consulta de aprobados, pendientes, rechazados o archivados; muestra montos individuales y cantidad de registros, sin llamarlos recaudación aprobada |

Morosidad utiliza `as_of` del servicio canónico de Morosidad junto con los saldos existentes de Cobros. No toma el reloj del navegador para decidir si una deuda venció, no incluye saldos futuros y no inventa una fecha si la consulta no la devuelve. Un vencimiento de hoy no se considera anterior al corte de hoy.

Un reporte vacío se limita a su tipo, rango y corte: no constituye un certificado de ausencia global de deuda ni acredita que se ejecutó un pago.

## Errores, privacidad y archivos

- El primer fallo muestra información no disponible y **—**, nunca un cero supuesto. Si existe un resultado anterior verificado, se conserva sin cambiarle el título o período y con exportación/impresión bloqueadas.
- Cambiar fechas, tipo, estado, búsqueda, ocupación, situación comercial o comunidad impide exportar el resultado anterior con criterios distintos. Una denegación de acceso al consultar limpia el resultado sensible de la vista.
- El CSV usa UTF-8 con BOM, separador punto y coma y protección frente a fórmulas de hoja de cálculo. Incluye datos, filtros, rango, comunidad y corte de morosidad cuando corresponde; no se sube al servidor. Conserva números y fechas de la consulta, con las etiquetas en español y referencias enmascaradas; pantalla e impresión aplican además el formato de cada columna.
- Impresión usa texto escapado y el mismo resultado verificado. Una ventana bloqueada produce un aviso; los clics repetidos en curso no generan varias exportaciones o ventanas.
- Los datos permanecen en memoria de la pestaña, no en almacenamiento de sesión. No se copian importes o relaciones entre comunidades con unidades o RUT iguales.
- Se conserva el acceso al módulo mediante `finance.read` y se vuelve a exigir el permiso del recurso en el servidor. Secretario y residente no reciben acceso nuevo a Reportes. Usuarios, Roles, Asignaciones y Documentos registrados son exclusivos de superadmin. Cuentas/asignaciones se limitan a su relación con la comunidad seleccionada; no se listan cuentas asignadas solo a otras comunidades.
- Documentos/contratos/licencias muestran únicamente metadatos permitidos; no exportan binarios, rutas privadas, condiciones completas, notas clínicas, contraseñas, hashes, sesiones, tokens ni JSON anterior/nuevo de auditoría. Certificados respeta los permisos de tipo financiero. Los archivos originales conservan su acceso privado desde el módulo correspondiente.
- Las consultas nuevas de registros tienen un máximo de **10.000 filas filtradas**. Superarlo devuelve un error explícito que pide acotar filtros: no publica ni exporta un conjunto parcial. No hay paginación silenciosa ni generación en segundo plano.

## Evidencia y límites

La ampliación tiene pruebas de API sobre PGlite y de interacción real con Chrome, sin usar Neon como destino. Los resultados actuales y el último completo histórico se distinguen en la [guía de pruebas](testing-strategy.md).

La corrección de presentación aprobó **38/38** (15 API y 23 interfaz), conservando los 32 casos anteriores y sumando seis. Además, aprobaron cinco comprobaciones compartidas y veinte vistas con estilos reales, sin escrituras del navegador ni cambios en los registros aislados comparados. Los cuatro requisitos iniciales de API se reprodujeron antes de corregir (**0/4**) y luego aprobaron **4/4**. La [guía de pruebas](testing-strategy.md) distingue estos resultados de la regresión anterior **49/49** y las 48 vistas de aquella entrega. No se ejecutó una nueva suite completa de los 283 casos definidos.

Se agregan dos endpoints **GET de solo lectura**, sin tablas ni migraciones, conservando esquema 7, redondeos, UUID, datos reales y concesiones. La aceptación de uso con la sesión del usuario sigue separada de las pruebas aisladas. No avanzar automáticamente a Usuarios antes de la revisión de este módulo.
