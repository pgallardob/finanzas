# Gestión de unidades

La pantalla Propiedades administra unidades, propietarios opcionales y estados independientes de ocupación, situación comercial y uso administrativo. No crea cuentas, cambia importes ni genera cobros automáticamente.

## Acciones y permisos

| Acción | Regla |
| --- | --- |
| Consultar, filtrar, CSV e imprimir | `properties.read`; se incluyen activas e inactivas en la pantalla de gestión |
| Preparar el catálogo físico | Solo superadmin, desde [Configurar comunidad](COMMUNITY_SETUP.md); cantidades manuales y vinculación explícita de unidades antiguas |
| Seleccionar y editar | `properties.write`; se elige una unidad del catálogo por UUID y se editan sus datos, sin crear otra posición |
| Cambiar identificador | Con catálogo configurado se rechaza desde el CRUD ordinario; la configuración mantiene las referencias por UUID y actualiza las antiguas por texto |
| Eliminar | Una unidad del catálogo devuelve `409`: se desactiva en lugar de borrar su posición. Para unidades heredadas, se conserva la protección por cobros, pagos, cuentas, certificados e historial |

Una unidad con historial se conserva y puede marcarse inactiva; no se elimina su información histórica. Cambiar el propietario no concede ni revoca automáticamente el acceso de cuentas de usuario.

## Contrato y consistencia

- `GET /api/properties` conserva el listado activo usado por otros módulos. `?include_inactive=true` habilita la consulta administrativa completa.
- `PUT /api/properties/:id` conserva los campos y estados documentados en [UNIT_STATES.md](UNIT_STATES.md). Con catálogo configurado, `POST /api/properties` y renombrar una posición desde el formulario ordinario devuelven `409`; no se puede superar la cantidad configurada, incluso saltándose la pantalla.
- Las casas usan `1..N`, sin ceros iniciales. Los departamentos muestran edificio, piso físico y departamento. La base valida la clave contra la capacidad correspondiente; los números visibles no sustituyen los UUID.
- `owners` conserva el propietario legal y `current_tenant` contiene al ocupante arrendatario vigente o `null`. El listado, CSV e impresión muestran ambos por separado. `is_test` identifica las unidades de revisión sin alterar su número canónico.
- Una ocupación vigente de arrendatario impide marcar la unidad como habitada por su dueño o desocupada desde el formulario: primero se debe finalizar ese uso. La situación comercial sigue siendo independiente.
- La configuración y los renombrados heredados mantienen cobros, pagos y documentos ligados al mismo UUID. Las referencias antiguas por texto se actualizan solo si son inequívocas; cualquier fallo revierte referencias, unidad y auditoría. El puente de renombrado anterior a configurar el catálogo requiere `tenants.write` si modifica contactos.

## Revisión en Chrome

Configurar primero la comunidad como superadmin. Probar selección limitada, cancelación, edición, desactivación/reactivación, propietario y ocupante por separado, filtros combinados por unidad/propietario/estados, cinco filas por página y contadores vacíos. Actualizar conserva los filtros; un fallo mantiene visibles los datos previos con aviso de posible desactualización.

CSV e impresión incluyen todo el conjunto filtrado, no solo la página visible. La impresión excluye botones de acción y escapa datos almacenados. Los selectores nuevos empiezan con **Seleccione una opción** y orden alfabético `es-CL`; al editar conservan el valor guardado.

En edificios, la configuración determina edificio y piso físico; no se modifican coeficientes, cálculos ni redondeos. Las bajas y traslados se describen en [OWNERS.md](OWNERS.md). El [aislamiento 6](COMMUNITY_ISOLATION.md) ya está aplicado; su operación con varias comunidades reales y una interfaz completa de ocupaciones siguen pendientes de revisión. Las pruebas aisladas no sustituyen la aceptación del usuario ni autorizan crear datos de ejemplo en Neon.
