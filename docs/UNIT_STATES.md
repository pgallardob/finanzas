# Estados independientes de las unidades

Una unidad puede estar **Arrendada** y **En venta** al mismo tiempo. La ocupación y la situación comercial son independientes del estado administrativo Activa/Inactiva y de tener un propietario asignado.

| Campo | Valores de API y etiquetas |
| --- | --- |
| `occupancy_status` | `rented`: Arrendada; `vacant`: Desocupada; `owner_occupied`: Habitada por su dueño |
| `commercial_status` | `available`: Disponible; `for_rent`: En arriendo; `for_rent_and_sale`: En arriendo y en venta; `for_sale`: En venta; `not_listed`: Sin publicación; `sold`: Vendida |

## Paleta compartida

| Estado | Color |
| --- | --- |
| En venta | Rojo |
| En arriendo, como oferta | Ámbar |
| Arrendada, como ocupación | Azul |
| Habitada por su dueño | Verde |
| Desocupada | Café |
| Disponible | Morado |
| Vendida | Turquesa |
| Inhabilitada | Gris |

El color siempre acompaña una etiqueta de texto. **En venta no significa Vendida** y **Disponible no se deduce de la falta de propietario**. Para encontrar unidades pendientes de su primera vinculación existe el filtro **Sin propietario registrado**, separado del estado comercial guardado.

El componente compartido se utiliza en las consultas de unidades, propietarios/arrendatarios, cuentas, cobros, pagos, morosidad, historial, reportes y documentos. Los lectores solo ven las unidades de su alcance; los residentes únicamente las asignadas. Los permisos de escritura existentes se conservan. Los documentos originales, archivos firmados e instantáneas históricas no se repintan ni reemplazan.

En **Usuarios**, el superadministrador puede filtrar por estado y pulsar **Cambiar estado** sin asignar una cuenta para habilitar esa gestión. Guardar compara una versión fresca y rechaza cambios concurrentes con `409 UNIT_STATE_CHANGED`; no cambia propietario, arrendatario, autorizaciones o movimientos.

El refresco de etiquetas es acotado, conserva solicitudes pendientes y revalida al recuperar foco, abrir una consulta desplegable y periódicamente en la vista activa. Una respuesta inválida o ajena a la comunidad se muestra como **Estado no disponible**, no como disponibilidad confirmada. No sustituye formularios sin guardar.

Se guardan en `PUT /api/properties/:id` y se devuelven al consultar unidades y relaciones de propietarios. Omitir un campo conserva su valor; `null` significa sin especificar. Valores desconocidos se rechazan con `400`. El formulario pide elegir ambos estados, sin deducirlos de una simple relación de propietario o coincidencia de contacto. Asignar o finalizar un arrendamiento desde Arrendatarios sí mantiene la ocupación y su historial; no modifica la situación comercial, cuentas ni importes.

`GET /api/properties` conserva su listado de unidades activas. La pantalla de gestión usa `?include_inactive=true` para permitir consultar y reactivar unidades inactivas sin cambiar los selectores financieros. El [catálogo manual](COMMUNITY_SETUP.md) puede contener unidades sin propietario; una asignación nueva debe corresponder a un contacto no eliminado. Una baja no borra la identidad legal ya vinculada.

## Selectores

Los selectores nuevos o modificados usan **Seleccione una opción** como primera opción vacía. Las alternativas restantes se ordenan con la configuración regional `es-CL` y orden numérico natural. Al editar se conserva la selección guardada. En filtros, dejar la opción inicial significa no filtrar; en campos obligatorios impide guardar hasta elegir una alternativa.

## Registro desde Propietarios

El modal distingue catálogo sin configurar, unidades inactivas y unidades vinculadas a otros propietarios. **Preparar y seleccionar unidad** elige una posición existente del catálogo y guarda sus estados sin perder el formulario de contacto; no crea posiciones adicionales. Después hay que pulsar **Guardar** para vincular al propietario. Cancelar el contacto no elimina la unidad física ni revierte los estados guardados explícitamente.

Las casillas solo restringen la asignación por propietario, no por ocupación: una unidad arrendada puede vincularse igual que una habitada por su dueño. No se transfieren unidades de otro propietario silenciosamente.

## Actualización de datos aplicada

El esquema 4 añadió las columnas y restricciones; el 5 incorporó catálogo y bajas, y el [aislamiento 6](COMMUNITY_ISOLATION.md) separó las comunidades. El **28 de noviembre** se habilitó el esquema **10**, que amplía únicamente el catálogo comercial con Disponible y Vendida. La operación conservó los registros protegidos de 61 tablas y no asignó estados a unidades por cuenta del operador automático. La auditoría del 29 confirmó el esquema vigente y registros protegidos sin cambios durante su revisión.

Las ampliaciones ya están aplicadas: no repetir migraciones, `db:setup` ni bootstrap en esta instalación. Otro entorno necesita revisión de su versión y autorización propia; una consulta de diagnóstico no autoriza aplicar una migración. Ver [preparación para producción](PRODUCTION_READINESS.md).
