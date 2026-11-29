# Modelo PostgreSQL vigente

[`schema.sql`](../schema.sql) define la versión **9**: usuario de acceso sobre certificados 8, labor 7 y aislamiento 6. **La instalación real ya utiliza 9**, aplicado con autorización el 26 de noviembre, un único respaldo cifrado actual y restauración/migración ensayadas en aislamiento. Se conservaron las 61 tablas y 1.010 filas anteriores, vistas, funciones, dos cuentas, credenciales, privilegios, sesiones y concesiones; no se crearon personas o movimientos. Los 120 archivos privados y configuración permanecieron idénticos. [Alcance del respaldo y activación](CLIENT_INSTALLATION.md#actualización-de-la-copia-actual).

La actualización 9 agrega `profiles.username` normalizado y un índice único del nombre efectivo (`username`, o acceso estable derivado de UUID para cuentas anteriores). No reescribe perfiles ni hashes; elimina la unicidad de correo solo durante la actualización controlada y conserva un índice de consulta no único. UUID, roles, sesiones, tokens y concesiones siguen vinculados a la misma cuenta. Correo ambiguo nunca selecciona la primera coincidencia. [Contrato y actualización](CLIENT_INSTALLATION.md).

| Grupo | Tablas |
| --- | --- |
| Personas y unidades | `owners`, `properties`, `tenants`, `tenant_history` |
| Configuración y revisión | `communities`, `review_fixture_units` |
| Archivo de personas | `person_archives` |
| Cobros y pagos | `charges`, `payments`, `payment_details` |
| Egresos | `providers`, `expense_categories`, `expenses` |
| Personal | `employees`, `employee_contracts`, `employee_licenses`, `payslips` |
| Ampliación laboral 7 | `employee_contract_drafts`, `employee_vacations` |
| Soporte | `profiles`, `audit_logs`, `monthly_closures`, `files` |
| Autenticación y acceso | `roles`, `permissions`, `role_permissions`, `auth_sessions`, `auth_tokens`, `profile_properties`, `profile_communities` (v6) |
| Certificados privados | `certificates` |
| Emisión y verificación 8 | `certificate_issuers`, `certificate_people`, `certificate_residences` |

## Invariantes

- RUT como clave natural local de personas/proveedores; UUID para otras entidades. Los cambios de RUT se propagan solo dentro de la comunidad. Un mismo RUT en otra comunidad corresponde a otra ficha independiente.
- `deleted_at` mantiene las eliminaciones lógicas fuera de consultas operativas, sin borrar sus registros financieros.
- Una posición del catálogo es única por `(community_id, unit_key)`, incluso si está inactiva o archivada. El trigger valida su capacidad y genera la etiqueta canónica. Las unidades heredadas sin comunidad conservan la unicidad activa normalizada del número.
- El propietario legal permanece en `properties.owner_rut`; el ocupante arrendatario se relaciona por UUID en `tenant_history`. No se transforma un contacto en cuenta ni se concede acceso por coincidencia de correo.
- Un cobro activo por propiedad/período y una liquidación activa por empleado/período. El período representa el primer día del mes.
- Montos `bigint` en pesos enteros, dentro del rango exacto de JavaScript. No se usa aritmética decimal para dinero.
- `charges.total = amount + interest + late_fee`; `payslips.total = base_salary + bonuses - deductions`; `employee_licenses.days_count = end_date - start_date + 1`. Son columnas generadas, no editables.
- Las fechas finales no pueden preceder a las iniciales. Solo hay un contrato activo por empleado.

## Saldos y transacciones

La vista `charge_balances` entrega `paid_amount`, `balance` y `effective_status`. Únicamente participan asignaciones de pagos aprobados y no eliminados. La API expone el estado efectivo como `status`.

Las escrituras de pagos y cobros toman un bloqueo de la propiedad y realizan sus validaciones/escrituras con el mismo cliente de la transacción. La aprobación vuelve a comprobar el saldo disponible; un error revierte la operación completa. Rechazar o eliminar conserva detalles para auditoría, pero restaura la deuda correspondiente.

Los anticipos sin asignaciones se conservan como pagos de la propiedad; no liquidan automáticamente cobros futuros. La asignación automática de esos anticipos es trabajo pendiente, no una capacidad implícita.

## Auditoría y archivos

Los triggers registran operación, tabla, clave natural/UUID y valores anteriores/nuevos. Las operaciones autenticadas propagan `app.user_id` con `SET LOCAL` dentro de la misma transacción, sin filtrar identidades a otras conexiones del pool. Los hashes de contraseñas se excluyen y los tokens de sesión no se auditan. El bootstrap local sin sesión conserva actor nulo como operación de sistema.

`files` contiene metadatos locales, no binarios. Los documentos originales permanecen en `UPLOAD_DIR`; las comunidades adicionales usan `UPLOAD_DIR/communities/<UUID>/`. El respaldo de PostgreSQL no respalda esos directorios.

`profiles` y `auth_sessions` son centrales. `profile_communities` delimita comunidades autorizadas; `profile_properties` es local y agrega el límite por unidad del residente. Los roles y permisos se verifican en la API; no se entregan credenciales SQL a los usuarios ni se simula seguridad mediante un RLS que la conexión propietaria podría omitir.

`certificate_issuers` es un singleton por espacio comunitario con RUT/domicilio/ciudad/responsable y logo opcional local. `certificate_people` vincula explícitamente una identidad legal verificada al perfil central sin reescribirlo; `certificate_residences` la vincula a una unidad local con vínculo, estado, fecha y superadministrador verificador. No se deducen por coincidencia de nombre/correo ni de una propiedad o concesión. Referencias a unidades/archivos son locales y solo `profiles` es central.

Residencia exige concesión actual y prueba vigente; una concesión retirada/recreada no reutiliza una prueba anterior. Propietario residente/arrendatario se contrastan con ocupación y contactos actuales, otros residentes requieren verificación expresa. Deuda requiere identidad y unidad autorizadas, no residencia, respetando el permiso del tipo. Se obtiene con una sola consulta coherente del corte/saldos canónicos; el PDF se genera en memoria, no en `files`/`certificates` ni una tabla de emisiones. Las actualizaciones de los tres registros nuevos se auditan, con versión opaca y diferencias sin efectos duplicados.

Las cuentas de autorregistro comienzan inactivas con rol `user`; `requested_role` y `role_request_status` no son autorizaciones. Las restricciones impiden una cuenta propia activa sin correo confirmado y privilegios de cargo sin aprobación. `auth_tokens` conserva únicamente hashes, propósito, correo vinculado, caducidad y consumo; nunca guarda los enlaces en claro. Los cambios de correo/contraseña, suspensión o aprobación invalidan los enlaces y sesiones correspondientes.

## Comunidad y archivo

`communities` guarda configuración manual y, desde v6, `data_schema` e `isolation_ready`. El conjunto original queda en `public`; preparar otra crea 21 tablas de negocio propias en 6, 23 en 7 o 26 en 8, y una vista de saldos sin copiar registros, importes o personalizaciones de otra comunidad. Las referencias de negocio son locales; solo identidad y registro son centrales. `is_current` conserva la identificación histórica, no controla una comunidad global de trabajo. Los formatos de certificados son código compartido, no tablas editables por comunidad.

`db` fija `search_path` dentro de cada transacción sin fallback a `public` para comunidades adicionales. `controlDb` resuelve explícitamente identidad/registro/asignaciones centrales. No hay uniones financieras de comunidades; una tabla local faltante falla en lugar de consultar otra. Ver [COMMUNITY_ISOLATION.md](COMMUNITY_ISOLATION.md).

La configuración vincula explícitamente unidades antiguas al catálogo sin reemplazar sus UUID. `review_fixture_units` conserva la procedencia del lote de prueba aparte de su número visible. Una reducción no retira unidades con propietario, ocupación o referencias; las posiciones vacías se archivan, no se borran físicamente.

`tenant_history` ya se mantiene al asignar, mover, desactivar o dar de baja un arrendatario. `person_archives` guarda una instantánea separada de persona, unidades y relaciones al darla de baja; no copia registros financieros. Se conservan las claves legales, unidades, cuentas y movimientos. No existe todavía una interfaz completa para editar todos los períodos históricos.

`monthly_closures` sigue sin endpoints ni proceso de cierre implementado. Su presencia no implica cierre contable ni bloqueo de períodos.
