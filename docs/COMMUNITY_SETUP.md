# Configuración manual de comunidad

El superadmin ingresa estos datos en la aplicación; no se pide una cantidad por chat ni se usa el lote de prueba como capacidad.

**Estado actual:** la instalación publicada usa el esquema **10**, que incluye la independencia de comunidades incorporada en la versión 6. Están disponibles la [independencia estricta y las asignaciones por cuenta](COMMUNITY_ISOLATION.md); las nuevas configuraciones y su revisión real corresponden al usuario, sin cantidades ni ejemplos impuestos por el agente. No repetir migraciones para registrar una comunidad.

## En la aplicación

1. Ingresar con el superadmin existente y abrir **Administrar comunidades** en la portada, o `/pages/community.html`.
2. Completar el nombre, tipo y cantidades reales. Si hay unidades antiguas, elegir una posición distinta para cada una; las selecciones empiezan vacías.
3. Pulsar **Guardar configuración**. Propiedades, Propietarios y Arrendatarios usarán el catálogo resultante, sin inventar personas ni movimientos financieros.

### Edificios sin completar un campo por piso

Ingresar manualmente **Cantidad de pisos físicos** y **Departamentos por piso**. Esa cantidad se aplica a todos los pisos; no hay valores predeterminados. No se generan 150 campos para un edificio de 150 pisos.

Si algún piso tiene otra cantidad, usar **Agregar piso con cantidad distinta** y elegir únicamente ese piso y su cantidad. Los ajustes son opcionales y se pueden quitar; no se permite repetir un piso ni guardar ajustes fuera del rango. Al editar se muestra como base la cantidad guardada más frecuente y se conservan las demás como ajustes, sin cambiar ninguna capacidad ni convertir la distribución en uniforme. Así, un primer piso especial no provoca otros 149 campos al reabrir un edificio de 150 pisos.

### Botones del formulario

- **Limpiar:** vacía solo los campos y ajustes del formulario; no elimina registros ni cambia cantidades guardadas. Si se estaba editando, mantiene la identidad del registro.
- **Volver:** regresa al inicio. Si hay cambios sin guardar, permite confirmar o cancelar la salida.
- **Recargar datos guardados:** vuelve a consultar configuración, registro y selector de comunidades, sin guardar nada. Pide confirmación antes de descartar cambios pendientes y muestra un aviso con la hora de recarga. Un formulario nuevo continúa en modo nuevo y vacío; no se convierte en la configuración de otra comunidad.

Si la recarga falla, muestra el error y conserva el formulario para reintentar. Durante una consulta o guardado se bloquean los campos para evitar reemplazar ediciones hechas mientras llega la respuesta.

## Registrar otras comunidades

**Nueva comunidad** abre un formulario vacío para nombre, tipo y cantidades propias. **Crear comunidad** registra esos datos y la muestra en el listado, sin reemplazar la comunidad en uso. Los registros adicionales se pueden consultar y corregir desde **Ver / editar registro**.

**Configurar ficha de documentos** es un paso diferente, para la comunidad ya registrada y seleccionada. **Guardar ficha** conserva RUT, domicilio y responsable para sus documentos; no registra otra comunidad ni modifica sus cantidades. **Recargar ficha** solicita confirmación antes de descartar campos sin guardar. Ver la [ficha de documentos](CERTIFICADOS.md#ficha-única-de-comunidad--fuera-del-trámite-del-solicitante).

### Buscar entre muchas comunidades

El registro no despliega una ficha por comunidad. **Buscar comunidad** filtra por nombre sin distinguir mayúsculas, acentos o espacios repetidos; **Filtrar por estado** permite ver pendientes o preparadas. Sin estado elegido se muestran todas. **Seleccionar registro** empieza en **Seleccione una opción**, ordena naturalmente los nombres y muestra únicamente la ficha elegida con sus acciones.

Buscar, filtrar o elegir una ficha no consulta nuevamente el servidor, no cambia la comunidad de trabajo, no prepara unidades y no reemplaza el formulario que se esté editando. Para editar o preparar se debe pulsar la acción de esa ficha. **Limpiar búsqueda** reinicia solo estos filtros y la ficha; no es el botón **Limpiar** del formulario.

**Preparar comunidades pendientes** abre directamente el filtro de pendientes. Si ya está en esta pantalla, aplica ese filtro sin recargar ni perder el borrador. Una preparación confirmada retira el registro de ese filtro, sin elegir otro automáticamente. Recargar conserva filtros/selección; después de guardar se revela el registro guardado, limpiando únicamente los filtros que lo ocultaban.

Cuando el servidor confirma el guardado, aparece **Comunidad guardada correctamente** en un aviso emergente y en una tarjeta persistente junto a las acciones del formulario. La tarjeta recibe el foco y queda visible, aunque se haya guardado desde el final de una pantalla larga. Si falla una consulta posterior, distingue **guardado confirmado / vista pendiente de actualizar**; no invita a crear el mismo registro otra vez. Un error al guardar nunca muestra éxito y conserva los campos para reintentar.

En **Comunidad de trabajo**, el superadmin ve también los registros nuevos con **pendiente de preparar**, deshabilitados para operar. La tarjeta ofrece **Preparar para trabajar**, equivalente a **Preparar operación independiente** del listado. Al confirmar esa acción, el selector se actualiza y permite elegirla; **Trabajar en esta comunidad** cambia únicamente la pestaña actual. No se prepara ni se cambia de comunidad automáticamente al guardar.

El alta sigue siendo administrativa: las nuevas quedan **registradas, con operación pendiente**, sin crear unidades, personas, cuentas ni movimientos. En esquema 5 no hay activación. En esquema 6, la acción separada **Preparar operación independiente** crea su propio catálogo sin copiar datos; después el superadmin autoriza sus cuentas desde **Usuarios**.

El usuario confirmó el nuevo rol **Administrador de comunidad**. Cada cuenta puede tener una o varias comunidades por autorización exclusiva del superadmin, siempre con datos y valores separados. El contexto pertenece a cada solicitud y pestaña; no cambia una comunidad global en uso. El [contrato de aislamiento](COMMUNITY_ISOLATION.md) detalla acceso, archivos y migración.

`GET /api/communities`, `POST /api/communities` y `PUT /api/communities/:id` son exclusivos de superadmin; las escrituras exigen CSRF. No aceptan `is_current`, `data_schema`, `isolation_ready`, asignaciones ni identificadores internos. Exigen la configuración inicial. Un nombre duplicado normalizado produce `409`; tampoco se edita desde el registro una comunidad preparada, en uso o con inventario. En esquema 6, `POST /api/communities/:id/prepare` prepara el espacio propio y devuelve `{ community, operationReady: true, prepared }`; repetir no duplica unidades. No existe eliminación de comunidades.

El listado devuelve `{ schemaReady, isolationReady, communities }` dentro de `data`; en esquema 6 cada registro indica `isolation_ready` y `physical_units`, sin revelar el nombre SQL interno. Crear/editar devuelve `{ community, operationReady: false, physicalUnitsCreated: 0 }`, con `201` o `200`. La operación y su auditoría se confirman juntas o se revierten completas; preparar también es atómico.

No se modifica una cantidad real automáticamente. Las demostraciones usan una base aislada; el usuario ingresa los datos reales en Chrome. La actualización real a 6 no registró ni preparó otras comunidades.

Las 115 pruebas históricas corresponden al registro y al comportamiento de esquema 5. La independencia de esquema 6 tiene sus propias regresiones de API y Chrome; ver [evidencia y límites](testing-strategy.md).

- **Condominio de casas:** nombre y cantidad total. El catálogo usa `1, 2, 3, …, N`.
- **Edificio:** nombre, identificador, cantidad de pisos y departamentos por piso; ajustes opcionales solo para los pisos diferentes. El catálogo sigue mostrando `Edificio X · Piso Y · Departamento Z`.
- Los conteos son propios de cada registro. Solo una comunidad preparada y autorizada puede seleccionarse para trabajar. Las pendientes aparecen deshabilitadas únicamente al superadmin; no son un contexto operativo ni se muestran a cuentas sin autorización.

## Contrato

`GET /api/community` exige `properties.read` y devuelve `{ schemaReady, configured, community, legacy_units }`. `PUT /api/community` exige superadmin, sesión y CSRF; devuelve `{ schemaReady, configured, community, units }`. En esquema 6 estas operaciones corresponden a la comunidad seleccionada mediante `X-Community-ID`, salvo la primera configuración de una instalación vacía. Las escrituras son transaccionales.

| Campo | Regla |
| --- | --- |
| `name` | Nombre no vacío, máximo 120 caracteres |
| `type` | `houses` o `building` |
| `unit_count` | Entero positivo para casas |
| `building_name` | Identificador no vacío para edificio, máximo 80 caracteres |
| `floor_counts` | Arreglo de cantidades de departamentos, una por piso físico, para edificio |
| `assignments` | `[{ property_id, unit_key }]`: una vinculación distinta por unidad antigua; se omite o envía vacío si no hay pendientes |

El formulario convierte la cantidad común y los ajustes al mismo `floor_counts` de siempre. No se agregó otro campo de capacidad a la API ni se cambió el esquema de base de datos para esta mejora.

Las claves son `house:N` y `floor:P:department:D`. Los UUID son las identidades persistentes; estas claves identifican posiciones del catálogo, no personas.

No hay cantidades por defecto. El límite técnico de esta pantalla es 10.000 unidades y 200 pisos; no define la capacidad de una comunidad concreta. Los campos admiten solo enteros positivos. Los departamentos pueden variar por piso.

Al configurar por primera vez, el superadmin elige explícitamente qué posición del catálogo corresponde a cada unidad ya registrada. Se conservan sus UUID, propietarios, arrendatarios, estados, cobros y pagos; solo cambian los identificadores visibles y las referencias antiguas por texto. Si la vinculación es ambigua se rechaza la operación completa.

La configuración prepara el inventario físico completo, sin crear personas, cuentas ni cobros. Después de configurarlo no se pueden crear identificadores libres, cambiar posiciones desde el formulario ordinario ni superar la capacidad. Una unidad del catálogo se desactiva en lugar de eliminarse. Reducir la capacidad solo permite retirar posiciones sin propietario, ocupación ni referencias históricas; no borra sus filas físicamente.

Datos inválidos o vinculaciones incompletas producen `400`; un cargo distinto de superadmin recibe `403`; referencias ambiguas o una reducción que afecta historial producen `409`; falta de esquema devuelve `503`. Cualquier fallo revierte configuración, unidades, referencias y auditoría. En instalaciones sin configurar, la API heredada de unidades permanece como puente de compatibilidad; la pantalla nueva exige la configuración previa.

## Actualización aplicada

La instalación vigente usa el esquema **10**. Como antecedente histórico, la actualización de catálogo a 5 conservó los datos existentes y la de aislamiento a 6 se aplicó con `db:migrate:isolation --apply`, tras respaldo y comparación de integridad de 24 tablas. No se repitieron `db:setup`, bootstrap ni semillas, ni se eligieron capacidades, números o importes. Esos pasos ya se completaron: ninguna migración debe repetirse para revisar esta pantalla o crear una comunidad.

El propietario legal se conserva separado del ocupante actual. Las bajas con archivo separado y sus límites están en [OWNERS.md](OWNERS.md). La revisión de negocio y la concurrencia entre conexiones reales siguen pendientes; las pruebas aisladas no equivalen a su aceptación.
