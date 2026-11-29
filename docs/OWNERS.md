# Gestión de propietarios y unidades

La pantalla de Propietarios administra contactos y su relación con unidades existentes. No crea cuentas de acceso, no reasigna permisos del portal y no modifica cobros ni pagos.

## Contrato local

Las rutas conservan la sesión HttpOnly, CSRF para escrituras y los permisos `owners.read` / `owners.write`. Los cambios de asignación requieren además `properties.write`.

| Operación | Resultado |
| --- | --- |
| `GET /api/owners` | Contactos activos e inactivos, excluyendo eliminados; cada uno incluye `properties: [{ id, unit_number, active, occupancy_status, commercial_status, current_tenant }]` para sus unidades no eliminadas |
| `GET /api/owners/:rut` | Un contacto con sus unidades, o `404` |
| `POST /api/owners` | Crea un contacto; requiere RUT y nombre no vacíos; devuelve un arreglo con el contacto guardado |
| `PUT /api/owners/:rut` | Actualiza los campos enviados; cambiar el RUT conserva las relaciones mediante la clave foránea existente |
| `DELETE /api/owners/:rut` | Baja lógica con archivo de persona/unidades y cierre de su uso propio; conserva la identidad de propietario legal y a sus arrendatarios |
| `GET /api/owners/archives` | Historial separado de bajas, con `owners.read` |
| `GET /api/tenants/archives` | Historial separado de bajas, con `tenants.read` |

`property_ids` es opcional en creación/edición y contiene hasta 500 UUID de unidades activas existentes:

- Omitido: conserva todas las asignaciones actuales.
- Arreglo: reemplaza la selección de unidades activas; `[]` las desasigna.
- Las relaciones con unidades inactivas se conservan y se muestran como tales; no se modifican desde esta selección.
- Una unidad de otro propietario produce `409`, sin reasignación silenciosa.
- UUID mal formado, unidad inexistente o inactiva produce `400`.
- Contacto, asignaciones y auditoría se guardan en una transacción: cualquier fallo revierte todo.

Los campos opcionales de contacto son `email`, `phone` y `address`; `active` debe ser booleano. Si se envía correo, debe tener formato válido. La unicidad del RUT sigue siendo la clave existente; no se introducen cambios de formato ni validación de dígito verificador sobre los datos actuales.

## Revisión en Chrome

Probar creación y edición, selección de varias unidades sin otro propietario, filtros combinados, contactos inactivos, paginación, exportación CSV e impresión del conjunto filtrado. La pestaña Arrendatarios debe exportar/imprimir sus propios resultados, no los de Propietarios. Cancelar o un error no deben mostrar un guardado exitoso.

Antes de seleccionar unidades, el superadmin configura el [catálogo de comunidad](COMMUNITY_SETUP.md). El modal elige una unidad existente del catálogo y prepara sus estados; no amplía la capacidad ni crea un identificador libre. Guardar el contacto confirma su asignación. Cancelar no borra la unidad física ni revierte los estados que se guardaron explícitamente con **Preparar y seleccionar unidad**. Los estados y la convención de selectores se detallan en [UNIT_STATES.md](UNIT_STATES.md).

**Identificador de unidad:** muestra las unidades activas del catálogo. Las de otro propietario se identifican como **ya asignada a otro propietario** y están deshabilitadas; al editar se mantienen seleccionables las del propio contacto. No se elige ninguna automáticamente. Si todas están asignadas, el formulario lo explica y bloquea la preparación de estados, sin liberar, transferir ni crear unidades. Se puede guardar el contacto sin unidad vinculada. Cancelar la preparación conserva el borrador del contacto; incluso un clic sintético sobre una opción ajena no envía la actualización desde este formulario.

## Ocupante y bajas con historial

- `properties.owner_rut` identifica al propietario legal; `current_tenant` identifica al arrendatario vigente. Asignar un arrendatario nunca reemplaza al propietario.
- Crear/editar un arrendatario acepta `property_id` del catálogo y `start_date` opcional (`YYYY-MM-DD`, no futura). La pantalla solicita la fecha al iniciar un uso nuevo y conserva la fecha vigente al editar solo el contacto. El cambio cierra el uso anterior, crea la relación en `tenant_history` y actualiza la ocupación, en una transacción.
- Una unidad con otro arrendatario vigente produce `409`. La edición de un contacto conserva su unidad aunque esta esté administrativamente inactiva. Las reasignaciones de un contacto con varias ocupaciones requieren tratamiento individual, no un traslado masivo implícito.
- `DELETE /api/tenants/:rut` archiva persona, unidades y relaciones, finaliza sus ocupaciones y marca desocupadas las unidades sin otro ocupante vigente. No elimina al propietario legal ni a terceros.
- La baja de propietario conserva `owner_rut` como identidad legal histórica. Cierra su uso propio si estaba habitada por él; no da de baja a sus arrendatarios ni los deja sin unidad.
- Ambas bajas aceptan un `reason` opcional de hasta 1000 caracteres y devuelven un arreglo con el contacto, `archive_id` y `access_review_required: true`. Un fallo revierte archivo, relaciones y contacto.

**Ver historial de bajas** consulta el archivo separado. No contiene movimientos financieros. Las unidades, cobros, pagos, documentos y cuentas no se eliminan por esta acción; si corresponde retirar acceso al portal, se revisa expresamente en **Usuarios**. No se infiere una cuenta por correo o nombre coincidente.

La base actual de esquema 6 conserva el archivo de personas incorporado en 5; no se ejecutaron bajas reales durante estas entregas. Las pruebas de traslado/archivo usan una base aislada. La revisión no confirma todos los procesos de negocio entre comunidades reales ni una interfaz completa para todo el historial de ocupación.
