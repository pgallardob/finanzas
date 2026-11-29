# Roles y alcance de acceso

Los roles pertenecen a la aplicación, no son usuarios SQL ni conceden acceso a Neon Console. Las reglas se aplican en la API en cada solicitud; ocultar un botón no concede ni revoca permisos.

**Cuentas:** cada instalaci?n conserva sus propias identidades y concesiones. No reconstruir cuentas, contrase?as o permisos a partir de ejemplos o recuentos hist?ricos.

**Usuarios y permisos → Privilegios por rol** permite al superadministrador editar una única configuración global por cargo. Las comunidades no tienen variantes de roles; cada cuenta sigue limitada a sus comunidades y unidades autorizadas. Los nombres/códigos de los cinco cargos no se crean ni se cambian desde ese panel. Vea la [guía del editor global](ROLE_PRIVILEGES.md).

La tabla siguiente describe la **configuración inicial de referencia**. Los privilegios vigentes se consultan en el panel y pueden variar tras una confirmación expresa del superadministrador, salvo límites protegidos: acceso total del superadministrador, administración de cuentas/concesiones exclusiva de ese cargo, valores de Gastos Comunes y alcance del residente en sus propias unidades.

El rol nuevo `community_admin` y las asignaciones están habilitados con esquema 6 en Neon. Cada operación de negocio, incluso del superadmin, selecciona una sola comunidad; no hay operaciones financieras combinadas. La migración no creó administradores reales ni convirtió las cuentas existentes a este cargo.

| Capacidad | Super admin | Administrador de comunidad | Tesorero | Secretario | Usuario |
| --- | --- | --- | --- | --- | --- |
| Crear cuentas, asignar cargos, comunidades y unidades | Sí | No | No | No | No |
| Registrar, preparar y configurar comunidades | Sí | No | No | No | No |
| Leer propietarios, unidades y contactos | Sí | Sí | Sí | Sí | Solo sus unidades mediante portal |
| Gestionar propietarios, unidades y arrendatarios | Sí | Sí | No | Sí | No |
| Consultar Gastos Comunes | Sí | Sí | Sí | No | Solo sus cobros |
| Cargar valores de Gastos Comunes e interés manual | Sí | No | No | No | No |
| Gestionar pagos, egresos, proveedores, reportes y morosidad | Sí | Sí | Sí | No | No |
| Preparar avisos de deuda / enviarlos con confirmación | Sí | Sí | Sí | No | No |
| Empleados, contratos, licencias y liquidaciones | Sí | Sí | Sí | No | No |
| Leer certificados administrativos | Sí | Sí | Sí | Sí | Solo los publicados de sus unidades |
| Publicar/revocar certificados administrativos | Sí | Sí | No | Sí | No |
| Publicar/revocar certificados de deuda | Sí | Sí | Sí | No | No |
| Informar pagos propios y adjuntar comprobante | Sí | Gestión administrativa | Gestión administrativa | No | Sí, siempre pendiente |
| Cambiar su contraseña y cerrar sesión | Sí | Sí | Sí | Sí | Sí |

El catálogo ampliado de [Reportes](REPORTES.md) mantiene `finance.read` para entrar al módulo y exige además el permiso de lectura de cada recurso. No concede al secretario o residente acceso nuevo a finanzas o personal. Los reportes de Usuarios, Roles, Asignaciones y Documentos registrados son exclusivos de superadmin; las relaciones de cuentas/unidades se limitan a la comunidad seleccionada. Consultar o exportar un reporte no modifica autorizaciones ni descarga el contenido privado de los documentos.

### Dónde se registran y reciben pagos

Tesorería y administración usan **Pagos**, también accesible desde **Morosidad → Ver detalle → Registrar pago recibido**. Guardar crea un registro pendiente; aprobar/rechazar es una decisión financiera posterior. El residente usa **Mi cuenta → Informar un pago**, limitado a sus unidades concedidas y sin capacidad de aprobación. **Recibir** significa registrar dinero recibido por los canales de la comunidad: el sistema no mueve dinero ni ofrece una pasarela bancaria. Recorrido: [Pagos](PAGOS.md).

Los avisos requieren `finance.read` para vista previa/PDF y `finance.write` para enviar. Solo usan el contacto registrado de la unidad y el SMTP existente, con confirmación expresa; no conceden permisos nuevos. Los comprobantes financieros profesionales requieren `finance.read`; los documentos del portal conservan su restricción a cuenta/unidades propias.

El [catálogo de documentos](CERTIFICADOS.md) muestra tipos antes de verificar el RUT, no archivos publicados. Los dos certificados legales mantienen sus reglas; comprobantes de pago/egreso y constancia aprobada son independientes de esa ficha de emisor. El secretario no obtiene tipos financieros por conocer un RUT. El residente no descarga pagos informados por otra cuenta, aunque compartan unidad; la constancia solo corresponde a un movimiento aprobado. Egresos por RUT utiliza el proveedor del registro, no el propietario de una vivienda.

## Aislamiento y sesiones

- El primer super admin se crea mediante un comando local con contraseña elegida, no con una cuenta o clave incorporada en SQL. Solo después se permite el registro público con verificación de correo.
- Al registrarse se solicita `user`, `treasurer` o `secretary`; el rol efectivo comienza como usuario mínimo. Los cargos solicitados requieren aprobación; ni superadmin ni administrador de comunidad aparecen en el registro público.
- En esquema 6, `profile_communities` otorga explícitamente una o varias comunidades. Solo superadmin modifica esas asignaciones; un administrador no puede autorizarse ni acceder a comunidades nuevas automáticamente. Revocar una de varias no revoca las otras.
- Los residentes requieren además unidades locales mediante `profile_properties`. Conocer un UUID, un nombre de archivo o un RUT no concede acceso. Contactos y cuentas siguen separados.
- Al cambiar un propietario u ocupante, el super admin debe revisar y revocar las asignaciones anteriores. La cuenta no hereda acceso automáticamente por coincidir un RUT.
- Un residente no aprueba pagos, no cambia estados contables ni consulta fichas, documentos laborales o datos de otras unidades. Informar un pago no ejecuta una transferencia bancaria.
- Los documentos se entregan por rutas autenticadas. Los certificados revocados y los comprobantes ajenos no están disponibles para residentes, aunque conozcan su URL.
- Con la configuración inicial, el secretario no consulta certificados de deuda ni sus archivos aunque conozca el identificador o la URL. El acceso administrativo requiere el privilegio financiero de certificados vigente; el residente siempre utiliza sus unidades asignadas.
- Las sesiones opacas expiran a las ocho horas y se guardan como hashes. Cookies `HttpOnly`, `SameSite=Lax`, `Secure` en producción y token CSRF en escrituras autenticadas.
- Un cambio de contraseña, restablecimiento, desactivación o cambio de rol invalida sesiones anteriores. Los permisos se consultan desde la base, no desde datos enviados por el navegador.
- Las contraseñas temporales asignadas/restablecidas por el administrador requieren cambio antes de acceder a los módulos; las elegidas por el titular en registro o recuperación por correo no son temporales. No se puede desactivar o degradar al último super admin activo.
- Las contraseñas se derivan con scrypt y sal aleatoria; las auditorías no incluyen hashes de contraseñas ni tokens de sesión.

Los permisos del tesorero y secretario son una configuración inicial conservadora por responsabilidades. No se incluyen aún actas, mensajería o pasarela bancaria. La [emisión de certificados](CERTIFICADOS.md) genera formatos de residencia/deuda con datos verificados y firma pendiente, sin una firma digital ficticia ni privilegios nuevos.

Para una solicitud propia se exige además identidad y acceso vigentes a la unidad. Residencia usa `portal.certificates` o `certificates.read` y requiere prueba actual de dónde vive; deuda usa `portal.certificates` o `certificates.financial`, sin exigir residencia. Un secretario con solo acceso administrativo no obtiene deuda por esta nueva ruta: el catálogo y el servidor respetan sus capacidades vigentes. El superadministrador verifica identidad/residencia y datos de emisión; no se convierte una concesión de acceso en una prueba de propiedad o residencia.

Guardar una política global revoca las sesiones del rol afectado, sin cambiar cuentas, contraseñas o comunidades. No se actualizan privilegios automáticamente al seleccionar un rol, marcar casillas, cargar el panel o iniciar el servidor. La inicialización futura conserva políticas de roles existentes en lugar de restaurar sus valores de referencia.

## Antecedente histórico — cuentas de revisión del 13 de noviembre

El 13 de noviembre de 2026 se verificaron los privilegios existentes en API y Chrome y se crearon **Tesorero de prueba** (`tesorero.prueba@example.invalid`) y **Secretario de prueba** (`secretario.prueba@example.invalid`). Ambas están activas, sin unidades de residente asignadas y con contraseña temporal aleatoria que debe cambiarse al ingresar. No se enviaron correos ni se crearon contactos o movimientos financieros.

Aquellas cuentas se retiraron en el reinicio posterior del 25 de noviembre; no son accesos vigentes ni se deben recrear. Las contraseñas históricas nunca se copian a esta guía o memoria persistente. El superadmin gestiona únicamente las cuentas que actualmente aparezcan en Usuarios.

La restricción de importes de [Gastos Comunes](COMMON_CHARGES.md) se aplica en la ruta del servidor, además de ocultar acciones en la pantalla. Tener `finance.write` para pagos/egresos no permite saltarse esta regla específica.
