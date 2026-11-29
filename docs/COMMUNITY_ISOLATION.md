# Independencia estricta de comunidades

El administrador de comunidad es un rol nuevo. El superadmin asigna explícitamente una o varias comunidades; una cuenta no hereda acceso por su correo, por ser propietario ni por conocer un identificador.

**Estado:** esquema 6 aplicado en Neon con autorización el 14 de noviembre de 2026. Se verificó conservación de los registros originales, credenciales y permisos anteriores. La revisión de negocio con el usuario sigue pendiente; no se crearon comunidades ni administradores de ejemplo en la base real.

## En la aplicación

1. El superadmin registra nombre, tipo y cantidades propias en **Administrar comunidades → Nueva comunidad**.
2. Al guardar se confirma el resultado y la comunidad aparece deshabilitada como **pendiente de preparar** en el selector del superadmin. **Preparar para trabajar**, o **Preparar operación independiente** en el listado, crea únicamente su catálogo físico y estructura vacía. No copia personas, archivos, saldos ni configuraciones operativas.
3. En **Usuarios**, el superadmin elige **Administrador de comunidad** y marca sus comunidades autorizadas. Puede asignar una o varias; un administrador activo requiere al menos una.
4. La cuenta selecciona su **Comunidad de trabajo**. Cada pestaña conserva una selección independiente; cambiarla recarga el módulo sin trasladar formularios o filtros anteriores.

Para quitar la última comunidad de un administrador se debe desactivar también su cuenta. Revocar una de varias no desactiva la identidad ni las otras asignaciones. Tesorería, secretaría y residentes también necesitan asignaciones; los residentes requieren además las unidades locales correspondientes.

## Contrato de aislamiento

- Cada solicitud de negocio trabaja en **una sola comunidad autorizada**, incluso si la cuenta solo tiene una asignada. `X-Community-ID` identifica ese contexto; los enlaces privados usan `community_id` en su URL. Identificadores contradictorios o una comunidad no asignada se rechazan.
- La selección pertenece a la pestaña, no a una comunidad global de todos los usuarios. Cambiarla recarga la pantalla y descarta formularios, filtros y datos anteriores; no copia valores, personas, documentos ni configuración entre comunidades.
- Las tablas de negocio, claves naturales, referencias, vistas, auditoría y almacenamiento de documentos se separan por comunidad. Puede existir el mismo RUT o número de unidad en varias sin compartir sus fichas ni movimientos.
- Solamente identidad/autenticación, definición de roles, registro de comunidades y autorizaciones de acceso son centrales. La misma cuenta puede administrar varias por autorización expresa, sin que sus registros operativos se relacionen.
- Los nombres/UUID de registros pendientes solo se entregan al superadmin como metadatos de control. No se incorporan a los contextos autorizados ni se muestran a otros cargos; preparar tampoco concede automáticamente acceso a administradores de otras comunidades.
- El administrador gestiona el negocio de sus comunidades, pero no administra las asignaciones globales ni concede privilegios a su propia cuenta. Se conserva la regla anterior de que los valores de Gastos Comunes los carga manualmente el superadmin.
- Revocar una asignación impide inmediatamente nuevas consultas, escrituras y descargas de esa comunidad; no afecta las otras asignaciones de la cuenta.
- No se ofrece transferencia, copia, importación cruzada ni reporte financiero combinado de comunidades. Un identificador ajeno no se resuelve en la comunidad seleccionada, aunque el administrador tenga acceso a ambas.

## Modelo y conservación de datos

La actualización 6 agrega el rol, `profile_communities` y metadatos de aislamiento. Conserva el conjunto original en `public`, sus UUID y sus relaciones. Las comunidades adicionales reciben 21 tablas de negocio y una vista de saldos en un espacio propio `community_<UUID sin guiones>` generado por el servidor. Sus claves foráneas de negocio apuntan al mismo espacio; solo cuentas y registro de comunidades son referencias centrales.

La estructura proviene de `schema.sql`, no de tablas operativas de otra comunidad. No se copian filas, valores predeterminados personalizados, triggers locales ni configuraciones financieras de la comunidad original. Las expresiones monetarias y redondeos anteriores se conservan. Se crean categorías básicas independientes y el catálogo derivado de las cantidades manuales, sin personas, cuentas ni cobros.

Los binarios originales permanecen en su ubicación actual. Los adicionales se almacenan bajo `UPLOAD_DIR/communities/<community_id>/`, con metadatos y autorización locales. El respaldo debe incluir ambos tipos de directorio.

El acceso de negocio fija el esquema dentro de la misma transacción de PostgreSQL y no busca tablas faltantes en otra comunidad. La conexión del pool no conserva el contexto después de terminar la transacción. La identidad y la autorización central usan un acceso separado y explícito.

El servidor comprueba la asignación en cada solicitud y vuelve a validar sesión, cuenta y asignación dentro de cada transacción de negocio. Esto es un límite de autorización de la aplicación, no entrega credenciales SQL ni convierte los roles de usuario en roles de PostgreSQL.

## Actualización controlada

`pnpm --dir backend db:migrate:isolation` consulta únicamente la versión. `--apply` ejecuta exclusivamente el bloque aditivo 5→6; **no usarlo sin autorización**, ni sustituirlo por `db:setup`, bootstrap o semillas. Preserva el acceso anterior de tesorería, secretaría y residentes con unidades únicamente a la comunidad original. No concede acceso a otras ni restaura asignaciones revocadas al repetirlo.

No se prepara automáticamente ningún registro adicional ni se crean administradores reales. El marcador histórico `is_current` identifica el conjunto original; nunca es el selector global de las pestañas.

La actualización real ya se ejecutó una vez mediante `db:migrate:isolation --apply`; **no repetirla para revisar la interfaz**. Antes se creó un respaldo PostgreSQL de formato custom, cifrado con Windows DPAPI del usuario actual y protegido por permisos locales. Se comprobó su lectura con `pg_restore` y el ciclo de cifrado/descifrado, sin restaurarlo sobre ninguna base. Es un resguardo local temporal, no un respaldo portable ni una restauración completa ensayada.

La comparación anterior/posterior coincidió para 24 tablas originales, normalizando únicamente las columnas nuevas de comunidades. También se conservaron las credenciales y los permisos de los cuatro roles anteriores. Solo se agregaron rol, metadatos y asignaciones de acceso al conjunto original; no se prepararon otros espacios de negocio ni se cambiaron cantidades o importes.

## Evidencia y límites

Las regresiones de esquema 6 cubren permisos, consultas y escrituras cruzadas, claves naturales repetidas, saldos, referencias y documentos privados, revocación, rollback, catálogos, plantillas sin valores ajenos y pestañas simultáneas con la misma identidad. Las pruebas de esquema 5 permanecen como contrato de compatibilidad separado.

Las regresiones de negocio usan PostgreSQL embebido y Chrome aislados. En Neon se verificaron migración/integridad, salud de esquema 6 y el ciclo de cinco contextos del pool en transacciones de solo lectura. La aceptación del usuario y la operación de varias comunidades reales siguen pendientes; no avanzar al siguiente módulo por una cifra de pruebas. Ver [testing-strategy.md](testing-strategy.md).
