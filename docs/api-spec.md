# Contrato HTTP vigente

Base: `/api`, mismo origen que el frontend. Se requiere sesión autenticada salvo las rutas públicas de estado e ingreso. La instalación gratuita ya está publicada; su URL, verificación pública y controles pendientes están en [Render](../deploy/RENDER.md). Se mantienen las formas de las respuestas; esta revisión documenta la atomicidad de intereses y la descarga pública del manual fuera de `/api`.

**Versiones:** la instalación revisada utiliza esquema **10**; usuario de acceso 9 se aplicó el 26 de noviembre y el catálogo de estados 10, el 28. No hay migración automática. El aislamiento se exige desde 6 y los certificados desde 8. La compatibilidad histórica con 5 conserva el ingreso anterior, no habilita aislamiento ni usuarios nuevos sin actualizar. Ver [instalaciones por cliente](CLIENT_INSTALLATION.md) e [independencia estricta](COMMUNITY_ISOLATION.md).

```json
{"success":true,"data":{}}
```

Los listados usan `data: []`. Por compatibilidad, las escrituras de propietarios, propiedades y arrendatarios devuelven un arreglo de un registro; las otras creaciones devuelven un objeto. Las eliminaciones financieras devuelven `data: true`.

Los errores devuelven `{"success":false,"error":"mensaje"}`: `400` para datos inválidos, `404` para registros/rutas inexistentes, `405` para escrituras en Reportes, `409` para duplicados o conflictos financieros, `413` para límites de carga o reportes demasiado amplios y `503` para falta de conexión/esquema. Un fallo inesperado devuelve `500` sin detalles SQL, contraseñas o datos internos.

## Manual de uso público

`GET /manual/condominio-manual-de-uso.pdf` descarga el manual genérico de uso con `Content-Type: application/pdf` y `Content-Disposition: attachment`. `HEAD` consulta sus metadatos sin cuerpo. No necesita sesión, no consulta la base ni contiene datos de cuentas o comunidades. La ruta admite únicamente ese archivo distribuible: no expone un directorio ni habilita adjuntos archivados en `emit-only`. Sus enlaces están en ingreso, panel principal y Mi cuenta.

## Autenticación y permisos

- `GET /auth/registration-options`: los tres roles solicitables y sus permisos predefinidos; nunca ofrece super admin.
- `POST /auth/register`: en 9, `{username,full_name,email,password,requested_role}`. `username` se normaliza a minúsculas, tiene 3–48 caracteres ASCII (`a-z`, números, punto, guion o guion bajo; comienza por letra o número) y es único dentro de la instalación. Puede compartir `email` con otra cuenta si el usuario nuevo es explícito. Crea solo una cuenta mínima inactiva, sin permisos ni comunidades elegidos por el visitante. Respuesta pública genérica `202`, también para usuario duplicado: nunca reemplaza contraseña/cargo de otra cuenta ni revela si existe. Las solicitudes anteriores sin `username` mantienen la semántica de correo único y no crean duplicados accidentales.
- `POST /auth/resend-verification`: `{username}` identifica la cuenta exacta; `{email}` anterior solo se acepta si corresponde a una única cuenta. Respuesta genérica y límite por IP/cuenta. Un correo ambiguo o un usuario/correo contradictorios no generan mensajes para varias cuentas.
- `POST /auth/verify-email`: `{token}`, enlace de un uso y 24 horas. Activa solo cuentas no suspendidas, con rol mínimo. Tesorero/secretario quedan como solicitud pendiente de super admin.
- `POST /auth/forgot-password`: `{username}` o correo anterior inequívoco; respuesta genérica sin revelar cuentas o tokens. Nunca elige la primera coincidencia de un correo compartido. El enlace SMTP es exclusivo de ese UUID de cuenta y caduca en 30 minutos.
- `POST /auth/reset-password`: `{token,newPassword}`; consume el enlace una sola vez, revoca sesiones y enlaces pendientes y exige ingresar normalmente; nunca inicia sesión automáticamente.
- `/users/:id/approve-role` y `/users/:id/reject-role` (POST) requieren super admin, sesión y CSRF. Aprobar usa el rol solicitado de la base y sus permisos existentes; no permite roles arbitrarios enviados por el navegador.
- `POST /users/:id/allow-verification` permite a super admin levantar la suspensión de un autorregistro no confirmado, sin activar la cuenta ni revivir sus enlaces anteriores. El usuario debe pedir y confirmar un enlace nuevo.
- Sin SMTP configurado, registro/recuperación responden `503` explícito, no simulan el envío. El procesamiento de correo está desacoplado de la respuesta pública para evitar enumeración por tiempo; el estado HTTP no es confirmación de entrega a la casilla.

- `POST /auth/login`: `{username,password}`; crea cookie y devuelve `{user,csrfToken,capabilities}`. Se conserva `{email,password}` y un correo ingresado en `username` solo si identifica una cuenta única, incluso contando cuentas inactivas. Correo ambiguo, usuario desconocido o credenciales incorrectas: `401` genérico; intentos excesivos: `429`. El cargo enviado por el cliente no autoriza ni selecciona una cuenta.
- `GET /auth/me`: identidad, `username`, rol, permisos, token CSRF y `capabilities` del despliegue; no devuelve contraseña, hash ni token de sesión. En instalaciones anteriores `username` es `null`. En 9, las cuentas anteriores usan un identificador estable derivado del UUID hasta que su dueño lo cambie. Sin sesión: `401`.
- `POST /auth/logout`: invalida la sesión y elimina la cookie.
- `POST /auth/change-password`: `{currentPassword,newPassword}`; requiere sesión y token CSRF, cambia la contraseña y rota la sesión.
- `GET /auth/status`: `{initialized,emailConfigured,usernameLoginReady,capabilities}`; no lista cuentas. Una actualización parcial de usuario/índice/versión se rechaza con `503 USERNAME_UPGRADE_INCOMPLETE` en lugar de habilitar escrituras inseguras.
- Las escrituras autenticadas requieren `X-CSRF-Token`. Un permiso insuficiente devuelve `403`; si debe cambiar la contraseña, devuelve además `code: PASSWORD_CHANGE_REQUIRED`.
- `/users` (GET/POST), `/users/:id` (PUT), `/users/:id/reset-password` (POST) y `/users/roles` (GET) son exclusivos de super admin. Listado/creación/edición admiten `username` en 9. Si se omite al crear se genera un acceso estable, pero compartir correo exige indicar explícitamente un usuario distinto. Cambiar el usuario revoca solo las sesiones/tokens de esa cuenta; no cambia contraseña/cargo/asignaciones. El reintento de una creación conserva el usuario original o rechaza datos distintos. En una instalación anterior, escribir usuario explícito devuelve `503 USERNAME_UPGRADE_REQUIRED`. Las unidades siguen en `property_ids`.
- `/portal/properties`, `/portal/charges`, `/portal/payments` y `/portal/certificates` (GET) contienen únicamente datos autorizados del residente. `POST /portal/payments` informa un pago pendiente; ignora cualquier identidad o aprobación enviada por el cliente.
- `/certificates` (GET/POST), `/certificates/:id/revoke` (POST) y `/certificates/:id/download` (GET) administran PDFs por unidad, con permisos diferenciados de secretario/tesorero. Los residentes descargan mediante `/portal/certificates/:id/download`.
- `/uploads/...` deja de ser un directorio público: la sesión, el propósito del documento y su alcance se verifican antes de entregarlo.

Ver la [matriz de roles](roles-permissions.md). Ningún endpoint acepta el rol, el identificador del actor ni permisos declarados por el navegador como autorización.

### Modo gratuito de emisión y descarga

`DOCUMENT_STORAGE_MODE=emit-only` publica estas capacidades, sin cambiar roles o permisos de cuentas:

```json
{"documentStorageMode":"emit-only","fileUploads":false,"fileArchive":false,"customSigning":false,"systemSigning":true}
```

- Los PDF financieros y certificados generados se entregan en memoria. No se archivan en el servidor. Se conservan las verificaciones de identidad, residencia, saldos y autorización; la firma del sistema es autofirmada, no una acreditación legal externa.
- Las altas y modificaciones de pagos, egresos y liquidaciones siguen guardándose mediante transacciones de base de datos, sin depender de que permanezca abierta la pantalla. Un pago pendiente persiste, pero solo una aprobación válida afecta los saldos asociados. El modo no es una simulación ni cambia esas reglas.
- Subir archivos, publicar PDFs archivados, descargar adjuntos guardados, cargar logos y guardar/desactivar certificados de firma propios no están disponibles: `503 DOCUMENT_STORAGE_DISABLED`, después de los controles comunes de sesión, permiso, CSRF y alcance. Un cuerpo con referencias inválidas o de otra comunidad puede rechazarse antes con `400/404`; el modo no omite esos controles.
- No se aceptan nuevas asociaciones de adjuntos en pagos, egresos, liquidaciones, contratos, licencias o logos del emisor. Se preservan referencias históricas sin modificarlas y la confirmación idempotente de operaciones ya registradas. No se elimina información financiera para ocultar un archivo ausente. Las licencias nuevas que exigen un documento original quedan bloqueadas, no se inventa un archivo médico.
- `GET /certificate-issuance/signing` añade `custom_signing_available`; en este modo vale `false`, con `encryption_ready:false` y `system_available:true`. No se leen credenciales propias. La interfaz bloquea los controles de archivo, incluso si un formulario intenta reactivarlos, sin insertar avisos generales de modo en cada pantalla. Los errores reales siguen visibles.
- Los logos cargados no se consultan durante la generación; se usa la presentación sin logo personalizado, sin borrar la referencia de la ficha. `logo_url` es `null` en las consultas de emisión y la ruta de archivo responde con la indisponibilidad indicada.
- El logo estático de la interfaz está incluido en `frontend/img/community-logo-default.svg` y se sirve públicamente en `/img/community-logo-default.svg`, también en `emit-only`. La ruta anterior `/assets/community-logo-default.svg` sigue como alias compatible del mismo archivo; no habilita cargas o un archivo privado.
- El modo predeterminado `full` conserva el comportamiento privado anterior. Un valor desconocido se rechaza con `503 DOCUMENT_STORAGE_MODE_INVALID`.

El 29 de noviembre el usuario autorizó eliminar los 120 PDF locales existentes. Se eliminaron solo esos archivos físicos, no filas de documentos, pagos, cuentas o permisos. Un registro histórico no garantiza que sus bytes sigan disponibles y no autoriza reconstruirlos mediante semillas.

### Emisión automática de certificados — esquema 8

**Recorrido vigente:** el solicitante ingresa RUT y elige un tipo en un selector visible desde el inicio; **Continuar** resuelve referencias autorizadas de ese tipo. No se buscan PDFs archivados ni se emiten documentos al elegir. Si hay varias unidades/movimientos se requiere elegir una referencia, sin seleccionar la primera al azar. Solo **Emitir y descargar PDF** o **Vista previa** generan el documento elegido. Las tareas administrativas y los archivos publicados anteriores siguen separados.

#### Catálogo de certificados y documentos financieros

Estas tres rutas nuevas reutilizan sesión/contraseña vigente, comunidad autorizada y acceso a Certificados (`certificates.read` o `portal.certificates`). Los POST son consultas protegidas por CSRF, no registros de emisión ni movimientos financieros.

| Ruta | Entrada / respuesta |
| --- | --- |
| `GET /certificate-issuance/documents/catalog` | `{types:[{code,label,signed}]}`. Catálogo de tipos permitidos, sin personas, movimientos, saldos o consulta a la ficha de emisor. |
| `POST /certificate-issuance/documents/resolve` | Cuerpo exacto `{rut,type}`. Devuelve `{status,type,label,signed,person,targets:[{id,label}],community_name?}`. `ready` verifica las referencias; `unavailable` bloquea solo el certificado elegido y distingue ficha de emisor/capacidad; `not_found` no revela datos ajenos y `review_required` requiere revisión del registro. No genera PDFs. |
| `POST /certificate-issuance/documents/request` | Cuerpo exacto `{rut,type,target_id}`. Revalida contexto, RUT, referencia y estado; devuelve PDF privado con disposición `attachment` y `Cache-Control: private, no-store`. |

| `type` | `target_id` | Autorización adicional y límites |
| --- | --- | --- |
| `residency` | UUID de unidad | Conserva las reglas existentes de emisor/identidad/residencia y firma. |
| `debt_status` | UUID de unidad | `portal.certificates` o `certificates.financial`, emisor registrado y saldos canónicos coherentes; no exige residencia. |
| `payment_receipt` | UUID de pago | Staff con `finance.read` y lectura del contacto correspondiente; solicitante normal con `portal.read`, su RUT verificado y unidades concedidas, solo pagos con su `created_by`. No requiere ficha de emisor. |
| `payment_confirmation` | UUID de pago | Igual alcance que el comprobante y pago actualmente **approved**, vigente/no eliminado; no convierte un pago pendiente en confirmado. |
| `expense_receipt` | UUID de egreso | `finance.read` y RUT coincidente con el proveedor del movimiento de esa comunidad. No es una búsqueda de facturas por RUT del propietario ni requiere ficha fiscal de certificados. |

El catálogo puede tener menos tipos por permisos; los códigos anteriores no conceden acceso por estar en un formulario. El RUT está en el cuerpo, nunca en URL o almacenamiento. Se normalizan únicamente puntos/guion/espacios y se valida el dígito verificador; se mantienen los límites/procedencia de identificadores reservados anteriores. La referencia debe seguir perteneciendo a la persona, cuenta y comunidad según las reglas del tipo. No se vinculan personas por correo/nombre ni se emite residencia por mera propiedad.

El cliente vuelve a una consulta inicial después de preparar el PDF elegido: limpia RUT/tipo/persona/referencias y conserva catálogo, sesión, comunidad y aviso. En vista previa conserva únicamente el blob recibido para imprimir/descargar y enfoca el RUT al cerrar, sin regenerar. Error/archivo inválido no consume la entrada ni anuncia éxito. Esto no convierte `/documents/request` en una ruta de un solo uso: la API sigue siendo una consulta repetible que revalida cada petición, y ninguna emisión registra un segundo pago. El inicio de una descarga no confirma el guardado físico del navegador. Los borradores operativos de Pagos/Portal permanecen fuera de este reinicio.

Para pagos, RUT/identidad, derechos actuales, movimiento, asignaciones, saldo y corte se obtienen en una sentencia MVCC al emitir. Para egresos se consultan proveedor, movimiento y comunidad en una sentencia. Constancia significa aprobación **registrada**; no prueba el ordenante bancario, una transferencia ejecutada por el sistema o ausencia de otras deudas. Un cambio de estado entre selección y emisión impide obtener una constancia obsoleta. Los comprobantes financieros utilizan la plantilla administrativa profesional, sin atribuirles automáticamente la firma/QR de los certificados legales.

Tipo/cuerpo/RUT/referencia mal formado: **400**; tipo no permitido o CSRF: **403**; movimiento ajeno/eliminado/no autorizado: **404**; constancia de pendiente/rechazado: **409 PAYMENT_NOT_APPROVED**; identidad o importes incoherentes: **409**; consultas de pagos/egresos con más de 1.000 referencias: **413**, sin recorte silencioso. Errores de origen no se convierten en datos cero o certificados inventados. No hay DDL, cuentas, archivos persistentes, nuevas auditorías o cambios de pago por estas rutas. La vista previa imprime/descarga el mismo blob; no vuelve a emitir ni firmar. Los GET/POST anteriores se conservan como compatibilidad y se describen debajo.

**Firma electrónica por comunidad:** los dos formatos y las dos rutas generadas utilizan un sello criptográfico CMS/PKCS#7 del sistema con certificado autofirmado, o el PKCS#12 autorizado/vigente que configure esa comunidad. No se atribuye identidad acreditada o FEA al sello del sistema. Los identificadores reservados nunca utilizan credenciales personales contratadas. La integridad se comprueba en el PDF original con un lector de firmas.

**Revisión de presentación:** para la etapa local, se retiran de la interfaz y de los PDFs los avisos de prueba/demostración, marcas de agua, prefijos de archivo y la frase «hora del servidor». Sin certificado propio activo se utiliza un **certificado autofirmado del sistema**, identificado técnicamente como tal; no se presenta como firma contratada/acreditada. Los identificadores y nombres existentes no se reescriben, ni se convierten códigos sintéticos en cédulas legales. Una configuración propia activa pero inválida continúa bloqueando la emisión.

El QR ahora contiene una **ficha vCard 3.0 de la comunidad emisora**: nombre, tipo/cantidad de unidades y, solo si existe la ficha de emisión registrada, RUT/domicilio/ciudad de la comunidad, más la referencia del documento. Los datos proceden de la misma instantánea SQL; no incluye personas residentes, responsables particulares, saldos o secretos. Se puede leer sin conexión y no requiere publicar una página ni un enlace local inaccesible desde otro dispositivo. El indicador interno de procedencia de los registros reservados conserva sus controles de acceso, no produce avisos visuales ni habilita firmas personales sobre esos registros.

- `GET /certificate-issuance/signing`: solo superadministrador, devuelve `system_available`, disponibilidad de almacenamiento cifrado, estado/versionado de la configuración propia de esta comunidad, titular/huella/vigencia públicos y estado del emisor. Nunca devuelve PKCS#12, contraseña, ruta privada o clave de cifrado. Consultar no crea archivos ni credenciales contratadas.
- `PUT /certificate-issuance/signing`: solo superadministrador y CSRF, multipart `file` (PKCS#12 hasta 1 MB), `passphrase`, `expected_version` (vacío si no existe), `issuer_version` y `confirmed=true`. Requiere ficha real de emisor; confirmación de autoridad para firmar automáticamente. Comprueba clave/certificado RSA, vigencia y uso de firma; vincula la autorización a la versión consultada del responsable vigente, sin inferir identidad por nombre/correo. Guarda credenciales cifradas por comunidad fuera de las cargas públicas, con clave maestra de despliegue, escritura atómica y conflicto de versión **409**. Una respuesta incierta se confirma por consulta/repetición idéntica, sin almacenar secretos en el navegador.
- `DELETE /certificate-issuance/signing`: solo superadministrador y CSRF, `{expected_version}`. Desactiva el certificado propio para emisiones futuras y vuelve al sello del sistema; no elimina documentos anteriores ni revoca sus certificados externos. Repetir una desactivación ya aplicada no cambia fechas. Credenciales corruptas, clave de cifrado ausente para una configuración activa existente, responsable cambiado o certificado vencido bloquean la emisión; nunca se sustituye silenciosamente por el sello del sistema tras ese fallo.

La preparación no ejecuta DDL ni cambia fichas personales, accesos o saldos. Las claves del sistema viven en memoria y su certificado se identifica como autofirmado, no como credencial de un responsable externo. Los certificados en token/HSM/proveedor que no permiten exportar una clave PKCS#12 requieren su integración específica, no se simulan con una imagen o certificado local atribuido a esa persona.

Páginas: `/pages/certificates.html` para la solicitud por RUT; `/pages/certificate-settings.html`, solo `users.manage`/superadministrador, para la ficha única enlazada desde Comunidades/Usuarios; `/pages/certificate-archive.html`, `certificates.read`, para los PDFs anteriores. Ocultar formularios no concede permisos: cada ruta HTML y endpoint conserva su gate de servidor. La información fiscal ausente es una tarea de Administración, no una carga del solicitante.

- **Compatibilidad:** `POST /certificate-issuance/lookup` conserva `{rut}`, sesión/contraseña, CSRF y alcance anteriores. Devuelve `ready|unavailable|not_found|review_required`, datos mínimos y `documents:[{type,label,property_id,unit_number}]` para los dos certificados legales. No es el catálogo principal nuevo: mantiene su disponibilidad de emisor, mientras la pantalla vigente usa `/documents/catalog` y `/documents/resolve` para separar tipos/referencias y no bloquear comprobantes financieros.
- Un RUT no es una contraseña: el solicitante normal solo consulta su identidad verificada vinculada y sus unidades actuales. Un emisor administrativo usa sus capacidades de gestión administrativa/financiera y de lectura de propietarios/arrendatarios para resolver el RUT exacto de registros vigentes de esa comunidad; no se vinculan cuentas por nombre/correo ni se guardan verificaciones por hacer una consulta. El superadministrador también puede utilizar identidades/residencias ya verificadas del propio espacio. Datos incompatibles o insuficientes se informan sin inventar una identidad o residencia.
- `POST /certificate-issuance/request` recibe `{rut,type,property_id}` y entrega el PDF privado. Reconsulta los datos/relación/permisos actuales y los saldos/corte en una instantánea coherente. No admite nombre, RUT alternativo, monto o fecha para forzar el contenido. Ambos POST son consultas sin efectos persistentes, protegidas por CSRF; el RUT no se guarda en almacenamiento, historial o URL del navegador. Las rutas de compatibilidad siguientes conservan sus límites propios anteriores.
- **Identificadores registrados de revisión:** `PRUEBA-PROP-001`, `PRUEBA-PROP-002` y `PRUEBA-ARR-003` conservan su procedencia y controles de comunidad/contacto/unidad. El campo interno `preview:true` no produce avisos visuales o prefijos de archivo y no se acepta como entrada del cliente. No se renombran datos guardados ni se convierten estos códigos en cédulas legales; la firma utilizada es la del sistema. Los datos fiscales ausentes no se inventan y no se incluyen como hechos en el QR. Sin coincidencia vigente/ancla no hay documentos; los RUT/configuraciones legales conservan el dígito verificador obligatorio.

Finalidad principal: que el usuario solicite y descargue un PDF personalizado desde dos formatos globales, sin cargar un documento. Datos de comunidad, identidad y residencia son registros verificados; no se emparejan personas por nombre/correo, no se atribuye residencia por propiedad o acceso y no se inventa una firma. Configuración: [CERTIFICADOS.md](CERTIFICADOS.md).

- `GET /certificate-issuance` requiere `portal.certificates` o `certificates.read`, además de sesión/contraseña y comunidad autorizadas. Devuelve `ready`, `issuer_configured`, `template_version`, `templates:[{code,label}]`, `person:{full_name,rut}|null` y `units:[{id,unit_number,relationship,residency_allowed}]`. Solo datos del actor y sus unidades activas autorizadas. Antes de activar estructura devuelve `ready:false`, no tablas vacías fabricadas ni DDL. Los tipos se filtran por los permisos vigentes; deuda requiere `portal.certificates` o `certificates.financial`.
- `GET /certificate-issuance/download?type=residency|debt_status&property_id=<UUID>` devuelve **200 application/pdf**, descarga de nombre genérico y `Cache-Control: private, no-store`. El servidor toma en una sola consulta MVCC la identidad, comunidad, responsable, unidad y corte; solo deuda consulta los saldos canónicos. No acepta nombre, RUT, solicitante alternativo, monto o fecha en el navegador. Campos de consulta desconocidos, repetidos o tipos inválidos: **400**; unidad no autorizada: **404**; permiso del tipo insuficiente: **403**; identidad/residencia requerida: **409 CERTIFICATE_RESIDENCE_REQUIRED**; comunidad sin datos de emisión: **409 CERTIFICATE_ISSUER_REQUIRED**. Un fallo de saldos no se convierte en un PDF de deuda cero. Un glifo no admitido impide emitir un nombre incompleto. El PDF incluye firma criptográfica del sistema autofirmada o, en modo completo, la credencial propia activa. Esto no equivale a una acreditación legal externa.
- Residencia exige identidad activa verificada, residencia vigente explícita y concesión actual de unidad. Propietario residente debe coincidir con el propietario activo y ocupación `owner_occupied`; arrendatario debe tener ocupación vigente y RUT coincidente; otro residente requiere verificación expresa de superadministrador y unidad no desocupada. Al retirar y reasignar acceso, una prueba anterior a la nueva concesión no basta. Deuda exige identidad verificada y acceso actual, no residencia; no imputa una obligación personal al arrendatario.
- `GET /certificate-issuance/admin`, exclusivo de superadministrador con sesión vigente revalidada, devuelve datos de emisión, `issuer_version` y cuentas autorizadas con sus unidades/verificaciones y versiones opacas. Sin acceso no enumera personas ajenas. Configuración ausente usa versión `null`.
- `PUT /certificate-issuance/issuer` recibe `rut,address,city,responsible_name,responsible_rut,responsible_title,logo_file_id|null,expected_version`. RUT con verificador válido y textos acotados. Logo opcional local de esta comunidad, carpeta `community-logos`, PNG/JPEG hasta 1 MB; `null` utiliza el provisional. Se guarda un único registro por espacio comunitario, no variantes de plantilla.
- `PUT /certificate-issuance/people/:profileId` recibe `full_name,rut,active,confirmed:true,expected_version,residences:[{property_id,relationship:owner|tenant|resident}]`. La cuenta debe estar activa/autorizada y cada unidad ya concedida. Identidad habilitada sin residencias permite deuda cuando corresponda, no un certificado de residencia. No modifica perfil, contactos, ocupación, propietario, roles o concesiones. Residencias quitadas se inactivan, no se borran sus registros.
- Ambos `PUT` revalidan al superadministrador, serializan con las mutaciones de cuentas y guardan/auditan diferencias en la misma transacción. Resultado idéntico confirma `changed:false` aun tras respuesta perdida, sin repetir fechas/auditorías. Otro cuerpo con versión anterior: **409 CERTIFICATE_CONFIGURATION_CHANGED** o **CERTIFICATE_PERSON_CHANGED**, sin combinar borradores. Falta de confirmación, RUT inválido o relación incoherente: **400**.
- Logos en modo completo: `POST /upload` con `folder=community-logos` es exclusivo de superadministrador por propósito/capacidad, PNG/JPEG hasta 1 MB; clave opcional de carga permite confirmar los mismos bytes sin duplicarlos. `GET /certificate-issuance/logo` entrega únicamente el logo de la comunidad autorizada, privado y sin rutas de disco. `logo_url` en las opciones incluye el contexto autorizado; el provisional público es `/img/community-logo-default.svg`, incluido desde la carpeta `frontend/img/` sin usar cargas.

La descarga es una lectura sin filas de emisión, archivos persistentes, auditorías de generación o efectos financieros nuevos. Repetirla obtiene una instantánea vigente; no recupera una supuesta deuda histórica usando importes actuales. La interfaz agrupa envíos de descarga, no conserva formularios/PDFs en almacenamiento y distingue datos faltantes, acceso perdido y consultas fallidas. La administración conserva borradores con su versión original; recargar deliberadamente la página permite descartarlos sin reenvío automático.

Estructura 8: `certificate_issuers`, `certificate_people`, `certificate_residences` locales por comunidad, con claves al perfil central y unidades/archivos del propio espacio. Fuente común/alta de nuevas comunidades habilitadas, sin copiar datos. Activación real autorizada tras respaldo nuevo cifrado: 54 tablas previas y vistas preservadas, seis tablas vacías nuevas, sin modificar credenciales/grants o cargar datos reales. No hay DDL en endpoints ni migración automática al iniciar.

### Publicación de PDFs anteriores y confirmación de intentos

Este apartado conserva el contrato de carga/publicación de PDFs anteriores. No es el flujo principal de solicitud de formatos generados, descrito arriba para esquema 8, ni lo sustituye. No envía correo. La evidencia de compatibilidad se registra en la [guía de pruebas](testing-strategy.md).

- `POST /upload` con `folder=certificates` admite únicamente un PDF válido de hasta 10 MB. `Idempotency-Key` opcional identifica una carga por actor/comunidad. Repetir la clave con nombre, tipo, tamaño y bytes idénticos confirma el mismo archivo; otro contenido devuelve **409 IDEMPOTENCY_CONFLICT** sin sobrescribirlo. No se deduplican operaciones independientes por nombre de archivo.
- `POST /certificates` recibe `property_id`, `file_id`, `title` (1–200 caracteres útiles) y `certificate_type` (`residency`, `other` o `debt_status`). Se conserva el permiso administrativo o financiero correspondiente, una unidad activa y un PDF local de certificados propio, salvo superadministrador. `status`/autor enviados por el cliente no deciden el estado ni la identidad. Un archivo solo puede corresponder a un certificado, como ya exige la restricción vigente.
- Con `Idempotency-Key`, publicar confirma un único UUID por actor/comunidad/intento, incluso después de una respuesta perdida, concurrencia o reinicio de la aplicación. Una repetición idéntica y todavía publicada devuelve **201** con `idempotencyReplayed:true` y cabecera `Idempotency-Replayed:true`, sin nueva fila/auditoría. Un cuerpo distinto devuelve **409 IDEMPOTENCY_CONFLICT**; si se revocó o archivó, **409 IDEMPOTENCY_ARCHIVED** y no restaura su publicación. Sin clave se conserva la compatibilidad, no la garantía de reintento entre peticiones independientes.
- `POST /certificates/:id/revoke` sigue devolviendo **200** y `data:true`. Verifica el permiso del tipo y bloquea el registro; si ya está revocado, no reescribe fecha, actor ni auditoría. No elimina el PDF ni implementa reactivación.
- Las descargas administrativas conservan la consulta de certificados revocados. El residente solo descarga los publicados de sus unidades activas actualmente asignadas, dentro de una comunidad autorizada. Los enlaces, incluso conocidos, vuelven a verificar sesión, comunidad, tipo y pertenencia. Un documento ausente o no permitido devuelve **404**, no un archivo de otro contexto.

La interfaz conserva solo la clave opaca del intento en almacenamiento de sesión, nunca título, unidad o PDF. La retiene desde antes de cargar hasta validar la confirmación de publicación; recargar exige volver a elegir el mismo PDF/datos para confirmarla. Un almacenamiento bloqueado impide ambos envíos. Dar el intento por revisado solo limpia esa referencia del navegador después de confirmación; no cancela, revoca ni borra documentos en la base.

El formulario captura y bloquea el borrador completo durante carga/publicación. Actualizar conserva selecciones válidas y el archivo en memoria. Una consulta fallida se distingue de una lista vacía, bloquea escrituras/exportaciones no verificadas y no convierte un guardado confirmado en fallido. Filtros, CSV e impresión son locales sobre metadatos autorizados; no modifican certificados ni generan un PDF legal. Recorrido y límites: [CERTIFICADOS.md](CERTIFICADOS.md).

## Contexto de comunidad — esquema 6

- `GET /community-access` devuelve `{ isolationReady, communities: [{ id, name, type, unit_count }], pendingCommunities: [...] }`. `communities` conserva exclusivamente comunidades preparadas y autorizadas. `pendingCommunities`, con los mismos campos de resumen, contiene registros pendientes solo para superadmin; para los demás cargos siempre está vacío, sin revelar nombres o UUID ajenos. No selecciona ni habilita nada y no devuelve nombres SQL ni datos financieros. En esquema 5 devuelve `isolationReady: false` y ambos arreglos vacíos.
- Las opciones pendientes se muestran deshabilitadas al superadmin. Figurar en `pendingCommunities` no autoriza consultas/escrituras: incluso superadmin recibe `403` si intenta operar antes de la preparación. La habilitación usa el `POST /communities/:id/prepare` existente y sigue requiriendo autorización por cuenta para los otros cargos.
- Toda solicitud de negocio incluye `X-Community-ID: <UUID>`; los enlaces privados pueden usar `?community_id=<UUID>`. Esto se exige aun con una sola asignación. Si ambos identificadores difieren o la consulta es ambigua: `400`.
- Contexto omitido: `409`, `code: COMMUNITY_SELECTION_REQUIRED`. Sin asignación o comunidad ajena: `403`, `code: COMMUNITY_ACCESS_DENIED`. Conocer un UUID de negocio de otra comunidad no permite resolverlo en la seleccionada.
- Las respuestas JSON de negocio mantienen sus formas y añaden `community_id` al sobre y a registros identificables. También usan cabecera `X-Community-ID`, `Vary` y `Cache-Control: no-store`. La carga multipart mantiene su sobre histórico `{ success, fileId, fileUrl, fileName }`, añadiendo contexto; no se encapsula en `data`.
- Una copia de registro que declara otra comunidad se rechaza con `409`. Los documentos locales deben existir en el espacio seleccionado; los enlaces no se reutilizan entre comunidades.
- `/users` y `/communities` son control central exclusivo de superadmin y no combinan finanzas. `/users` acepta `community_ids: [UUID,...]`; sustituye sus asignaciones activas solo si el campo está presente. `property_ids` modifica únicamente las unidades de la comunidad seleccionada y requiere que la cuenta tenga esa comunidad autorizada.
- Un `community_admin` activo requiere al menos una comunidad preparada. Para retirar todas, desactivar también la cuenta. El rol no puede solicitarse en el registro público ni administrar asignaciones.
- La única excepción operativa sin contexto es configurar la primera comunidad de una instalación vacía como superadmin. El marcador histórico `is_current` nunca se cambia al seleccionar una pestaña.

## Rutas

| Recurso | Métodos y rutas |
| --- | --- |
| Estado | `GET /api`, `GET /ping` (fuera de `/api`), `GET /api/health` |
| Contextos autorizados | `GET /community-access` |
| Comunidad seleccionada | `GET/PUT /community`; configuración manual exclusiva de superadmin para escribir |
| Registro y preparación | `GET/POST /communities`, `PUT /communities/:id`, `POST /communities/:id/prepare`; exclusivos de superadmin |
| Propietarios | `GET/POST /owners`, `GET/PUT/DELETE /owners/:rut` |
| Propiedades | `GET/POST /properties`, `GET/PUT/DELETE /properties/:id` |
| Arrendatarios | `GET/POST /tenants`, `GET/PUT/DELETE /tenants/:rut` |
| Historial de bajas | `GET /owners/archives`, `GET /tenants/archives`, según permiso de lectura del contacto |
| Cobros | `GET/POST /charges`, `GET/PUT/DELETE /charges/:id` |
| Consultas de cobros | `GET /charges/pending`, `/charges/overdue`, `/charges/summary`, `/charges/property/:propertyId` |
| Acciones de cobros | `POST /charges/generate`, `/charges/recalculate`, `/charges/:id/interest` |
| Pagos | `GET/POST /payments`, `GET/PUT/DELETE /payments/:id` |
| Consultas de pagos | `GET /payments/pending`, `/payments/summary`, `/payments/property/:propertyId`, `/payments/:id/details` |
| Acciones de pagos | `POST /payments/:id/approve`, `/payments/:id/reject` |
| Comprobantes financieros | `GET /payments/:id/receipt.pdf`, `/expenses/:id/receipt.pdf`; requieren `finance.read` |
| Egresos | `GET/POST /expenses`, `GET/PUT/DELETE /expenses/:id` |
| Consultas de egresos | `GET /expenses/pending`, `/expenses/summary`, `/expenses/provider/:providerRut`, `/expenses/category/:categoryId` |
| Acciones de egresos | `POST` o `PUT /expenses/:id/approve`, `/expenses/:id/pay` |
| Categorías | `GET /expense-categories` |
| Proveedores | `GET/POST /providers`, `GET/PUT/DELETE /providers/:rut`, `GET /providers/:rut/expenses` |
| Empleados | `GET/POST /employees`, `GET/PUT/DELETE /employees/:rut`, `GET /employees/active` |
| Contratos | `GET/POST /employees/:rut/contracts`, `PUT /employees/contracts/:id` |
| Licencias | `GET/POST /employees/:rut/licenses`, `PUT/DELETE /employees/licenses/:id` |
| Historial del empleado | `GET /employees/:rut/history` |
| Liquidaciones | `GET/POST /payslips`, `GET/PUT/DELETE /payslips/:id`, `GET /payslips/:id/pdf` |
| Consultas de liquidaciones | `GET /payslips/summary`, `/payslips/employee/:employeeRut` |
| Generación de liquidaciones | `POST /payslips/generate` |
| Compatibilidad de nómina | `GET/POST /employees/:rut/payrolls`, `PUT/DELETE /employees/payrolls/:id`, `GET /employees/payrolls/:id/print` |
| Dashboard | `GET /dashboard/kpis`, `/dashboard/chart/monthly?year=2026`, `/dashboard/chart/charges`, `/dashboard/chart/expenses`, `/dashboard/chart/debt`, `/dashboard/activity`, `/dashboard/alerts` |
| Morosidad | `GET /arrears?minMonths=1&sortBy=days`, `/arrears/stats`, `/arrears/property/:propertyId` |
| Aviso de deuda | `GET /arrears/property/:propertyId/notice`, `/arrears/property/:propertyId/notice.pdf`; consulta privada |
| Envío y estado del aviso | `POST /arrears/property/:propertyId/notifications`, `GET /arrears/property/:propertyId/notification-status` |
| Documentos | `POST /upload` con multipart, campo `file` y `folder` según cargo; respuesta `{success,fileId,fileUrl,fileName}` |
| Catálogo de reportes | `GET /reports/catalog`; solo metadatos de tipos permitidos y filtros |
| Reportes de registros | `GET /reports/records/:type`; consulta filtrada de un tipo permitido, sin escrituras |

Las rutas `/closures` y `/condominiums` de la propuesta antigua no están implementadas. Tampoco hay `POST /reports` o generación persistente de reportes. Las dos rutas GET nuevas se describen a continuación; las seis consultas financieras originales siguen leyendo las rutas existentes autorizadas.

Reportes utiliza `GET /payments`, `/expenses`, `/charges` y, para validar el corte de Morosidad, `/arrears?minMonths=1&sortBy=days`. No agrega un endpoint de generación ni escribe movimientos. Publica y exporta una consulta coherente de tipo/fechas/comunidad; una respuesta anterior, un fallo o criterios modificados no pueden relabelar o exportar datos como si fueran de otra consulta. Los saldos de Morosidad mantienen la condición canónica `balance > 0` y `due_date < as_of`, además del rango solicitado; no se recalculan importes o intereses. Ver [reglas y límites de Reportes](REPORTES.md).

### Reportes: catálogo y consultas por dominio

Ambas rutas exigen sesión, contraseña vigente, comunidad autorizada y `finance.read`. Cada tipo exige también el permiso de su recurso; los tipos sensibles exigen superadmin. No se conceden permisos nuevos ni se ejecuta DDL o una escritura desde estas consultas.

`GET /reports/catalog` devuelve `{maxRows:10000, types:[...]}`. Cada tipo incluye `key`, `label`, `group`, `title`, `note`, `mode: financial | records`, `endpoint` (solo para registros), `states:[{value,label}]`, `dateRequired`, `dateMode: range | none`, `dateLabel`, `unitStates`, `occupancyStates` y `commercialStates`. Solo aparecen tipos permitidos y compatibles con la estructura actual. Consultar este catálogo no consulta registros de reportes. La UI ordena las opciones de manera natural `es-CL`.

Los seis tipos financieros originales son `income`, `payments`, `expenses`, `charges`, `debt` y `balance`, con `mode=financial` y sin endpoint nuevo de datos. Los 24 tipos de `mode=records` son:

| Permiso adicional | Claves |
| --- | --- |
| `properties.read` | `units`, `configuration` |
| `owners.read` | `owners`, `owner_archives` |
| `tenants.read` | `tenants`, `tenant_archives`, `rentals` |
| `staff.read` | `employees`, `contracts`, `contract_drafts`, `licenses`, `vacations`, `payslips` |
| `finance.read` | `payments_all`, `providers`, `categories`, `dashboard`, `monthly_summary` |
| `certificates.read` | `certificates`; tipos de deuda solo con `certificates.financial` |
| `audit.read` | `audit`; tablas autorizadas para ese cargo, sin JSON anterior/nuevo |
| `users.manage` y rol superadmin | `accounts`, `roles`, `access_grants`, `documents` |

`GET /reports/records/:type` acepta los siguientes parámetros opcionales, además de `community_id` cuando se usa ese mecanismo de contexto:

| Parámetro | Contrato |
| --- | --- |
| `from`, `to` | Día válido `YYYY-MM-DD`, inclusivo; año mayor que cero; si ambos existen, `from <= to`. Obligatorios para `payments_all` y `monthly_summary`; opcionales, aun con un solo límite, para los otros registros con rango. |
| `status` | Valor exacto de `states` del tipo; omitir o vacío incluye todas las opciones permitidas. |
| `search` | Hasta 300 caracteres; subcadena literal sobre columnas proyectadas, normalizada para mayúsculas, acentos españoles y espacios repetidos. No consulta contenido privado omitido. |
| `occupancy`, `commercial` | Solo `units`; valores del catálogo. `unspecified` filtra estados no informados, sin inferirlos desde el dueño. |

`configuration`, `roles` y `dashboard` rechazan fechas porque representan estado actual, no un corte histórico. `monthly_summary` exige un mismo año admitido por la serie canónica (1900–9998), incluye meses completos entre ambos límites y no prorratea. Para registros con fecha/hora, el día se calcula en `America/Santiago`; períodos laborales usan su inicio o período, como declara `dateLabel`.

Ejemplo: `GET /reports/records/units?status=active&occupancy=rented&commercial=for_sale&search=Garc%C3%ADa`, con `X-Community-ID` autorizado. El sobre habitual conserva `community_id`; `data` contiene:

```json
{"type":"units","title":"Unidades y estados","note":"Alcance de la consulta","columns":[{"key":"unit","label":"Unidad","format":"text"},{"key":"state","label":"Estado","format":"text"}],"rows":[],"count":0,"totalKind":"count","total":0}
```

Las columnas reales dependen del tipo; el ejemplo abrevia la lista. `rows` contiene arreglos en el orden de `columns`. Los formatos permitidos son `text`, `money`, `number`, `date`, `datetime` y `period`; `null` es ausencia, no cero. Cada respuesta incluye todas las filas filtradas hasta 10.000, ordenadas por fecha descendente y clave estable; no hay cursor ni un recorte exportable silencioso. Si excede 10.000: **413**, sin `data` parcial; el usuario debe acotar fechas, estado o búsqueda. No se suma una colección de sueldos como si fuera un flujo de caja: `totalKind=count` y `total=count` en todos estos reportes nuevos.

Una clave desconocida o una de las seis claves financieras en `/records/` devuelve **404**. Valores repetidos, campos desconocidos, fechas/estados inválidos o filtros no aplicables devuelven **400**. Falta de permiso: **403**; tipo incompatible con la estructura: **503**. `POST`, `PUT`, `PATCH` y `DELETE` en Reportes devuelven **405**, con `Allow: GET, HEAD, OPTIONS` (tras los controles comunes de sesión/CSRF/alcance). Reintentar un GET no genera movimientos ni documentos.

Las proyecciones excluyen contraseñas, hashes, sesiones, tokens, rutas privadas, binarios, condiciones completas de borradores, notas clínicas y JSON de auditoría. Cuentas y asignaciones conservan solo relaciones con la comunidad seleccionada (y superadmins de alcance global), nunca asignaciones ajenas. `rentals` usa períodos de `tenant_history`, no una tabla de contratos/importes de renta inexistente; el propietario informado es el legal actual. CSV/impresión usan filtros y formatos de la consulta explícitamente confirmada, sin otra lectura ni escritura.

Los valores de `rows` están preparados para lectura en español: configuración informa **Casas/Edificio**, distribución **Piso N: cantidad de departamentos** o **No aplica a comunidades de casas**; indicadores usan **Pesos chilenos**. Auditoría traduce acción/recurso y acompaña la referencia con el nombre del recurso. Roles no exporta códigos de permisos: muestra nombre del rol, responsabilidad y descripciones de permisos. Métodos conocidos, tipos de contrato/certificado y metadatos de documentos también se describen en español.

Los UUID contenidos en celdas de texto se abrevian a cuatro caracteres iniciales, `…` y cuatro finales; la búsqueda compara sobre esa misma presentación y acepta referencias completas o abreviadas. Esto no cambia los UUID del sobre, contexto, autenticación o registros originales, ni traduce los parámetros técnicos de entrada: por ejemplo, el filtro de auditoría sigue recibiendo `status=INSERT` aunque muestre **Alta**. Las abreviaturas no son claves de operación, folios ni una garantía de anonimización/unicidad. Los textos libres guardados no se traducen automáticamente y los importes conservan su valor. El cliente aplica la misma protección a las seis consultas financieras y a los filtros confirmados antes de pintar/exportar/imprimir; el CSV usa un nombre derivado de la etiqueta en español, no de la clave interna.

Historial es una vista de consulta: carga los siete listados existentes de la comunidad autorizada y no emite escrituras de negocio. Sus formularios y acciones internas de edición/baja fueron retirados por decisión del usuario; los enlaces de gestión llevan al módulo propietario conservando `community_id`, sin abrir una edición automáticamente. No cambia los permisos o endpoints de escritura de esos módulos. La impresión usa la consulta válida completa, no una nueva liquidación, transferencia o certificación. Ver [alcance y límites de Historial](HISTORIAL.md).

## Mi cuenta — consulta verificada y pagos del residente

### Emisión y vista previa de documentos privados

Los listados de pagos y documentos publicados pueden plegarse, pero su encabezado, cantidad y acción de emisión permanecen visibles. Emitir usa todos los registros de la consulta autorizada, no solo las filas visibles de un desplegable. Vista previa, impresión y descarga no registran pagos, cambian estados o almacenan un PDF nuevo.

| GET | Permiso | Resultado |
| --- | --- | --- |
| `/portal/payments/report.pdf` | `portal.read` | Relación profesional de pagos informados por la cuenta y sus estados. |
| `/portal/payments/:id/receipt.pdf` | `portal.read` | Comprobante del registro de un pago propio, asignaciones informadas y excedente; no sustituye el comprobante bancario ni aprueba el pago. |
| `/portal/payments/:id/confirmation.pdf` | `portal.read` | Constancia profesional de un pago propio actualmente aprobado. Revalida `created_by`, unidad y estado; pendiente/rechazado devuelve **409 PAYMENT_NOT_APPROVED**. |
| `/portal/certificates/report.pdf` | `portal.certificates` | Relación de documentos publicados para sus unidades, sin sustituir o reescribir los PDF originales. |

Requieren sesión y comunidad vigente, y filtran unidades activas actualmente asignadas, incluso para el superadmin. Los pagos exigen además `created_by` de la cuenta. Una única sentencia SQL reúne el contexto y contenido de cada documento; errores financieros no se convierten en saldos cero. Pago inexistente/ajeno o unidad retirada: **404**; sin permiso: **403**; listado mayor a 1.000 registros o un registro que no puede maquetarse sin recortar: **413**, sin emitir un resultado parcial. Datos monetarios/asignaciones inconsistentes o caracteres no representables requieren revisión (**409**). Devuelven `application/pdf`, disposición `inline` y `Cache-Control: private, no-store`; no generan filas o archivos. Los listados vacíos confirmados se indican expresamente.

La vista previa conserva los bytes originales de los adjuntos PDF/PNG/JPEG y de los certificados firmados. Los PDF emitidos por el sistema pueden verse e imprimirse antes de descargarse; el original subido no se rediseña ni se invalida su firma. URLs temporales solo en memoria, retiradas al cerrar o perder acceso; sin datos personales en almacenamiento del navegador ni RUT en URL.

Las rutas existentes `/portal/properties`, `/portal/charges`, `/portal/payments` y `/portal/certificates` conservan su alcance: comunidad autorizada, unidades actualmente asignadas y, para el historial de pagos, solo los informados por esa cuenta. No se concede acceso por ser contacto/propietario o por abrir la pantalla como superadministrador. La consulta conserva los balances canónicos y no escribe datos.

La interfaz diferencia carga, vacío confirmado, última consulta no verificada y pérdida de autorización. **Actualizar/Reintentar** es una lectura agrupada, conserva selecciones vigentes, fecha/monto/medio/referencia, cobros marcados y comprobante, pero no habilita envío mientras la información no esté verificada. Una denegación limpia datos personales y adjuntos. Selectores revisados: **Seleccione una opción**, sin medio financiero preseleccionado y orden natural `es-CL`. La fecha inicial es local y no se modifica al actualizar.

`POST /portal/payments` no realiza transferencias ni aprueba pagos: conserva la clave por actor/comunidad y las asignaciones/validaciones vigentes. El cliente verifica la confirmación antes de cerrar el intento; una respuesta perdida/incompleta no libera su clave. Un guardado confirmado no se informa como fallido si después falla la consulta del listado. La comunidad y el borrador quedan bloqueados durante toda la operación, incluido hash/carga y refresco.

`POST /upload` en carpeta `receipts` admite `Idempotency-Key` opcional: misma cuenta/comunidad/clave/bytes/metadatos devuelve el mismo archivo privado; otros bytes/datos bajo esa clave producen **409** sin otra fila. Sin clave se mantiene compatibilidad anterior, sin garantía de confirmación persistente. El portal deriva una clave de carga de su intento de pago y contenido del archivo; no almacena datos financieros, documentos o contraseñas en el navegador, solo la clave opaca existente. Las otras carpetas/espacios de idempotencia no cambian y no se requiere DDL.

## Usuarios: cuentas y operaciones repetibles

### Estado visual compartido de unidades

`GET /unit-states?ids=<UUID,...>&unit_numbers=<arreglo JSON>` consulta hasta 100 referencias concretas dentro de la comunidad autorizada. Devuelve `{units:[{id,unit_number,active,occupancy_status,commercial_status,owner_registered,updated_at}]}` sin contactos, RUT, deuda, archivos o credenciales. No es un directorio completo: requiere referencias y rechaza filtros desconocidos, duplicados y tamaños/tipos inválidos con **400**. Nombres de unidad ambiguos no seleccionan una fila arbitraria.

Superadmin y lectores de unidades, propietarios, arrendatarios o finanzas consultan sus comunidades permitidas. Un residente solo consulta sus unidades asignadas; no puede usar el endpoint para enumerar otras. Lectores exclusivos de certificados se limitan a unidades con certificados permitidos. Un estado nunca concede acceso, modifica dueño/arrendatario ni ejecuta una compraventa. Lecturas sin sesión: **401**; sin capacidad de consulta: **403**; el contexto de comunidad conserva sus controles existentes.

El catálogo comercial ampliado de esquema **10** agrega `available` (**Disponible**, morado) y `sold` (**Vendida**, turquesa), sin alterar valores anteriores. `for_sale` (**En venta**, rojo) y `for_rent` (**En arriendo**, ámbar) permanecen distintos de una venta realizada o de `rented` (**Arrendada**, azul). Ocupación `owner_occupied` es verde y `vacant`, café; la inhabilitación administrativa es gris. El superadministrador guarda los estados mediante la actualización de unidades existente; los demás permisos de escritura no se amplían. La nueva compatibilidad se habilita mediante una ampliación transaccional de restricciones, no mediante semillas ni sustitución de datos.

Todas las pantallas que muestran referencias de unidades usan el mismo componente y paleta con etiquetas de texto. Los estados son actuales al consultar/actualizar; la vista revalida referencias visibles al recuperar foco y periódicamente, sin reemplazar formularios sin guardar. No se repintan documentos originales, archivos firmados ni instantáneas históricas como si su estado fuera actual.

### Consultas acotadas del directorio y las unidades

El navegador utiliza lecturas paginadas, exclusivas del superadministrador; no descarga todas las cuentas ni el catálogo completo de unidades para dibujar una pantalla. El `GET /users` anterior conserva su arreglo por compatibilidad. Estas lecturas no asignan accesos ni modifican cuentas.

- `GET /users/directory?page=1&page_size=20&search=&status=` devuelve `{items,total,active_total,page,page_size}`. Tamaño de 1 a 50, página de 1 a 1.000.000 y búsqueda literal de hasta 200 caracteres por usuario/nombre/correo. `status` admite vacío, `active`, `inactive` o `pending` (autorregistro sin correo confirmado). Orden estable por nombre sin distinguir mayúsculas y UUID. Comunidades del perfil son centrales; sus unidades siguen limitadas al contexto elegido. Los campos privados de autenticación no se devuelven.
- `GET /users/:id` recupera una cuenta por UUID para continuar una edición aunque no esté en la página visible; conserva el mismo límite de contexto de sus asignaciones. No da acceso al titular para administrarse a sí mismo.
- `GET /users/assignment-options?page=1&page_size=12&search=&tower=&floor=&profile_id=` devuelve `{items,total,page,page_size}` de la comunidad seleccionada. Tamaño de 1 a 50; búsqueda literal por identificador, edificio/torre, propietario o RUT, torre/edificio por texto y piso entero opcional. Incluye unidades no eliminadas, también inactivas como referencias no concedibles. Cada unidad contiene los estados y contactos registrados, hasta cinco `other_accounts` individuales y su `other_account_count`, excluyendo `profile_id` y el acceso global de superadmin; `community_authorized` distingue un enlace conservado de una concesión vigente. La consulta no mezcla esquemas ni enumera unidades de otras comunidades.

Parámetros duplicados, tipos/límites no válidos o filtros desconocidos: **400**. Cuenta no encontrada en `GET /users/:id`: **404**. Sin comunidad para unidades en esquema 6 o posterior: **409 COMMUNITY_SELECTION_REQUIRED**. Sesión ausente: **401**; residente, tesorero, secretario y administrador de comunidad: **403**. No se amplían los permisos de esos cargos. Los tamaños acotan la respuesta; no certifican por sí solos latencia ni capacidad de producción.

Las rutas existentes `/users` y sus acciones son control central exclusivo de un superadministrador activo, sin contraseña inicial pendiente y con sesión vigente. Cada mutación vuelve a comprobar ese estado dentro de la transacción, incluso si la identidad era válida al empezar la solicitud. Se conservan CSRF y los límites/estados de autorregistro. No hay un endpoint de eliminación física ni una conversión de contactos/empleados a cuentas.

`GET /users` conserva su listado y añade `credential_version`, una referencia textual opaca a la versión de contraseña, solo para este directorio privado. No es contraseña, hash ni token y no autoriza nada. Las comunidades son autorizaciones centrales; `properties` contiene solo las asignaciones del contexto seleccionado. Sin contexto, la operación de control no combina unidades de varias comunidades.

`POST /users` conserva `{full_name,email,password,role,active?,community_ids?,property_ids?}`. Admite `Idempotency-Key: <UUID>`: el mismo actor/contexto/clave y los mismos datos normalizados confirman **201** con el UUID original, `idempotencyReplayed: true` y cabecera `Idempotency-Replayed: true`. Se comprueban el estado actual y la contraseña inicial contra el verificador existente, sin reemplazarlos. Otros datos, autorizaciones o una cuenta modificada producen **409 IDEMPOTENCY_CONFLICT**; una cuenta suspendida produce **409 IDEMPOTENCY_ARCHIVED** y no se reactiva. La unicidad del correo normalizado permanece vigente. La contraseña no se incorpora a trazas de operación ni almacenamiento del navegador. Omitir la clave mantiene compatibilidad, sin garantía de confirmación persistente ante respuesta perdida.

`PUT /users/:id` mantiene actualización parcial: los campos omitidos se conservan. El cliente envía únicamente diferencias; el servidor no actualiza un perfil idéntico, no reasigna concesiones activas iguales ni elimina/recrea relaciones de unidades sin cambios. Las asignaciones nuevas requieren unidades activas de la comunidad seleccionada; se pueden conservar relaciones históricas de esa misma cuenta sin ofrecerlas para otra. Los cambios de otras comunidades no se efectúan mediante `property_ids`. Habilitar o convertir un administrador de comunidad exige confirmar expresamente `community_ids` y al menos una preparada. Se protege al último superadministrador activo no suspendido.

`POST /users/:id/reset-password` conserva `{password}` y admite `expected_credential_version` opcional, obtenida de `GET /users`, más `Idempotency-Key` opcional:

| Entrada/estado | Respuesta y efecto |
| --- | --- |
| Nueva clave válida y versión esperada actual | **200**, una operación atómica: contraseña temporal con cambio obligatorio, revocación de sesiones/enlaces y traza `RESET_PASSWORD` en auditoría central. Una clave nueva es una decisión nueva, aunque el valor temporal coincida. |
| Misma clave y contraseña temporal, versión resultante todavía vigente | **200** con confirmación de repetición, sin cambiar credenciales ni invalidar sesiones creadas después. |
| Misma clave para otro destinatario/contraseña o credenciales modificadas después | **409 IDEMPOTENCY_CONFLICT**, sin restaurar la contraseña anterior. |
| Primera confirmación con `expected_credential_version` desactualizada | **409 ACCOUNT_CREDENTIALS_CHANGED**, sin modificar credenciales. |
| Sin clave y mismo valor temporal ya pendiente de cambio | **200** sin reescribir el verificador ni volver a revocar; no identifica persistentemente una operación anterior después de otros cambios. |

La traza con clave usa las tablas existentes y solo incluye UUID del destinatario y versión resultante, nunca contraseñas, verificadores ni resúmenes de ellos. Un fallo tardío de la traza revierte también cambio y revocaciones. Una respuesta de creación/restablecimiento no envía correo ni implica entrega de la contraseña; comuníquela por un canal seguro. Si se revoca la sesión del propio administrador, la interfaz vuelve al ingreso sin repetir la operación.

Repetir la misma aprobación/rechazo de cargo ya aplicado devuelve el estado vigente sin otra transición o revocación. Una decisión opuesta o una solicitud que dejó de corresponder sigue rechazándose. Repetir `/allow-verification` cuando la cuenta ya está habilitada para verificar no cancela enlaces nuevos ni activa la cuenta.

La interfaz mantiene una clave por intento de creación o restablecimiento, también tras recarga. Almacenamiento bloqueado impide el envío; revisar/descartar la clave afecta solo al navegador. Actualizar el directorio conserva borradores y no vuelve a enviar un guardado. Un fallo de refresco no convierte un guardado confirmado en fallido. Guía de uso y límites: [USUARIOS.md](USUARIOS.md).

### Privilegios globales por rol

La elección del usuario es una política única por rol para todas las comunidades. Las dos rutas siguientes son control central dentro de `/users`, exclusivo de superadministrador con sesión/contraseña vigentes. No conceden comunidades ni unidades y no aceptan ese contexto como campo modificable de la política.

La página central de Usuarios permite al superadministrador consultar/configurar estos privilegios sin seleccionar comunidad. Las asignaciones de unidades siguen requiriendo el contexto explícito; su ausencia se informa como consulta pendiente, no «sin unidades asignadas».

- `GET /users/role-permissions` devuelve `{scope:"global",permissions:[...],roles:[...]}` sin escribir. Cada permiso incluye `code`, `label`/`group` en español, `note`, `requires:[code]` y `allowed_roles:[code]`. Cada rol incluye `code`, `label`, descripción de referencia, `permissions:[code]`, `version`, `editable`, `accounts` y `active_accounts`. Las cantidades describen la última consulta global; no son usuarios de una sola comunidad. `GET /users/roles` conserva su forma anterior para el formulario de asignación de cargos.
- `PUT /users/roles/:role/permissions` recibe exactamente `{permissions:[code,...],expected_version}`. `expected_version` es una referencia opaca de 64 caracteres hexadecimales de la consulta, no un permiso ni contraseña. Lista sin duplicados, códigos existentes y dependencias requeridas son obligatorios. Campos desconocidos —incluido `community_id` en el cuerpo— se rechazan, para no fingir una variante local.

El acceso total de `super_admin` es protegido/no editable (**403 ROLE_PERMISSIONS_PROTECTED**). `users.manage` solo corresponde a ese cargo; `user` residente solo admite portal/documentos dentro de su alcance (**403 ROLE_PERMISSION_RESERVED** si se intenta ampliarlo). Los otros cargos pueden configurarse dentro de los límites existentes. Gestión requiere consulta del recurso; `finance.write` requiere además `properties.read`. Las restricciones específicas de importes de Gastos Comunes, documentos y asignación siguen aplicándose.

Una actualización distinta bloquea/revalida al actor, verifica la versión, modifica solo diferencias de `role_permissions`, actualiza la referencia interna de versión del rol sin cambiar código/nombre/descripcion, elimina sesiones de cuentas que actualmente tengan ese cargo y agrega una traza central `ROLE_PERMISSIONS_UPDATE`. Todo es atómico. La traza conserva alcance global, permisos anteriores/nuevos y cantidades de cuentas/sesiones, nunca credenciales o archivos. Las contraseñas, estados de las cuentas, concesiones y registros operativos se conservan; los enlaces de autenticación no se cancelan por este cambio de privilegios.

Respuesta **200**: `{scope:"global",changed,role:<rol actualizado>,affected_accounts,revoked_sessions}`. Si la configuración ya coincide con la solicitada, devuelve `changed:false` sin otra auditoría/revocación, incluso al repetir una respuesta perdida. Si hay una configuración distinta y la versión quedó obsoleta: **409 ROLE_PERMISSIONS_CHANGED**, sin combinar ni restaurar silenciosamente. La referencia incluye versiones MVCC de rol/concesiones, detectando también cambios de ida y vuelta o conjuntos vacíos; esos identificadores internos no se muestran en la interfaz.

Datos/códigos/dependencias inválidos: **400**; rol inexistente: **404**; falta de autorización o CSRF: **403**, sesión revocada: **401**. Las sesiones del cargo modificado quedan inválidas en todas las comunidades y los permisos nuevos se obtienen al ingresar. Las solicitudes de datos revalidan sesión incluso en la compatibilidad anterior; auditoría no permite recuperar áreas cuyo permiso de consulta fue retirado.

No hay tablas nuevas, DDL desde endpoints ni migración de versión 7. La fuente de inicialización solo concede valores iniciales a roles nuevos: no reintroduce permisos quitados en roles existentes. Las consultas/panel no cambian políticas al abrirse. La interfaz conserva borradores, valida respuestas incompletas, pide confirmación global y bloquea envíos superpuestos. Portal/certificados/historial omiten consultas a secciones no permitidas, manteniendo las partes autorizadas disponibles. Guía: [ROLE_PRIVILEGES.md](ROLE_PRIVILEGES.md).

## Comunidad, unidades y ocupantes

- `GET /health` devuelve la versión y `unitStatesReady`, `communitySchemaReady`, `communityIsolationReady`. Este último es verdadero desde esquema 6. No confirma que una comunidad esté configurada ni que el usuario tenga acceso.
- `PUT /community` recibe el nombre, tipo y cantidades manuales propias, además de la vinculación explícita de UUID antiguos a posiciones. Casas `1..N`; edificios con cantidades distintas por piso físico. No crea personas, cuentas ni cobros. Ver campos, respuestas y errores en [COMMUNITY_SETUP.md](COMMUNITY_SETUP.md).
- La entrada compacta de edificios recibe en pantalla pisos y departamentos por piso, más ajustes opcionales. El navegador envía el mismo arreglo explícito `floor_counts`; no hay un nuevo campo HTTP ni una capacidad global compartida. Limpiar/Volver no escriben; Recargar datos guardados solo ejecuta las consultas existentes.
- `/communities` permite listar, crear y corregir registros adicionales con nombre/tipo/cantidades propios. Las escrituras devuelven `{ community, operationReady: false, physicalUnitsCreated: 0 }`, con `201` al crear y `200` al editar. Exigen comunidad en uso configurada; un duplicado, un intento de editar su operación o un registro con inventario físico producen `409`. Campos internos o cantidades inválidas producen `400`. No crea unidades, cuentas o movimientos, no acepta `is_current` ni activa otro contexto.
- `/communities/:id/prepare` exige esquema 6 y crea atómicamente un espacio de negocio independiente con catálogo propio, sin copiar datos operativos ni conceder cuentas. Devuelve `{ community: { id, name }, operationReady: true, prepared: true }`; repetir devuelve `prepared: false` sin duplicar unidades. Los nombres SQL internos no forman parte del contrato público.
- Tras una escritura confirmada, la pantalla muestra un aviso persistente y actualiza registro/selector mediante consultas. Fallar esa actualización no convierte un guardado exitoso en fallido ni dispara otra creación. Guardar y preparar permanecen acciones separadas; la comunidad de trabajo no cambia automáticamente.
- Con catálogo configurado, no se crean posiciones con `POST /properties` ni se renombran desde el CRUD ordinario: ambas operaciones devuelven `409`. `PUT /properties/:id` actualiza la unidad seleccionada por UUID, sin superar la capacidad. Ver [PROPERTIES.md](PROPERTIES.md).
- Los propietarios consultados incluyen sus unidades y `current_tenant`; las unidades devuelven `owners` como propietario legal, separado del arrendatario actual. Los contactos no son cuentas de acceso.
- Crear/editar un arrendatario acepta `property_id` y `start_date` opcional. Cambiar la unidad cierra el uso anterior y registra el nuevo en `tenant_history`, sin reemplazar al propietario. Las referencias nuevas se eligen por UUID del catálogo; `property_number` queda como compatibilidad de datos antiguos.
- En esquema 5, `DELETE /owners/:rut` y `DELETE /tenants/:rut` archivan persona/relaciones y cierran su uso correspondiente. Aceptan `reason` opcional y devuelven un arreglo con `archive_id` y `access_review_required`. No eliminan unidades, propietarios legales, terceros, movimientos ni cuentas. Los detalles y límites están en [OWNERS.md](OWNERS.md).

## Formas y reglas principales

Un cobro requiere `property_id`, `period` (`YYYY-MM` o primer día `YYYY-MM-01`), `amount` entero positivo y `due_date`. `interest` y `late_fee` son enteros no negativos. `total` y `status` no se aceptan como verdad contable: se calculan. Las escrituras de Gastos Comunes son exclusivas de superadmin; tesorería conserva lectura, pagos y otros procesos financieros. Generar un mes recibe `{period,amount,dueDate,property_ids}` y devuelve `{count,charges}`; con comunidad configurada exige una selección explícita no vacía de unidades de esa comunidad. Repetir omite los cobros existentes, sin cambiar sus importes. Ver [COMMON_CHARGES.md](COMMON_CHARGES.md).

En edificios, la pantalla resuelve Edificio/torre, Piso y Departamento contra el catálogo cargado de esa misma comunidad. Los dos primeros son filtros de selección, no campos nuevos de escritura: el destinatario sigue siendo exclusivamente el UUID `property_id`. Cambiar un nivel invalida sus dependientes; editar un cobro conserva su UUID original. La jerarquía no crea posiciones ni permite mover un cobro entre unidades/comunidades.

Un pago requiere `property_id` y `amount` entero positivo; admite `payment_date`, `method`, `reference`, `receipt_url` y `details: [{charge_id,amount}]`. Siempre se crea pendiente. El total asignado no puede superar el monto y cada cobro debe pertenecer a esa propiedad. Un saldo sin asignar es un anticipo, no un pago automático de otro período. Aprobar es repetible sin duplicar asignaciones. Rechazar recibe `{reason}` no vacío; editar hacia estado rechazado requiere `rejection_reason`. No se traslada un pago o cobro existente a otra propiedad.

En `PUT /payments/:id`, omitir `details` conserva las asignaciones vigentes y sus UUID. La pantalla los omite al editar únicamente referencia, fecha, método o estado; solo envía una distribución nueva cuando se modifica explícitamente el monto o la selección de cobros. No redistribuye períodos ni consume anticipos al abrir/guardar una edición incidental. Una carga incompleta o fallida de cobros bloquea Guardar y permite reintentar. Las unidades inactivas/históricas se restauran por su UUID solo para editar el pago existente, nunca como opción para un pago nuevo; tampoco se inventa un método que no estaba informado.

**Ver/Editar** abren con carga visible y usan `GET /payments/:id`. Una sola sentencia de contenido devuelve las asignaciones en `payment_details` y los cobros con saldo o asociados en `available_charges`, con sus saldos vigentes. Guardar se bloquea durante la carga/fallo, incluso ante envío sintético; cerrar invalida respuestas tardías. No se añade caché de autorización ni un saldo inventado. Consultar/cerrar no escribe ni aprueba el pago. El resumen `total` mantiene la suma de pagos vigentes de todos los estados: su tarjeta se denomina **Total registrado**, no recaudación aprobada. Filtros y paginación se conservan coherentes tras una escritura, incluso al eliminar la última fila de una página.

Los listados/detalle de pagos añaden `as_of` (`YYYY-MM-DD` de la base), `overdue_balance` (entero) y `has_overdue_debt` (booleano), calculados por unidad desde saldos positivos con `due_date < current_date`. No cambian `status: pending|approved|rejected`. El filtro de RUT normaliza puntos, guion, espacios y mayúsculas **solo al buscar localmente**; la opción de morosidad filtra la deuda actual de la unidad, no el estado histórico del pago ni la identidad guardada. Una unidad sin pagos no aparece como un movimiento ficticio. El enlace desde Morosidad prepara un formulario con saldo actualizado y requiere `finance.write`; no envía un POST al navegar. Guía: [Pagos](PAGOS.md).

### Comprobantes profesionales de pagos y egresos

`GET /payments/:id/receipt.pdf` y `GET /expenses/:id/receipt.pdf` requieren sesión, contraseña vigente, comunidad autorizada y `finance.read`. Devuelven **200 application/pdf**, disposición `inline` y `Cache-Control: private, no-store`. Cada consulta genera en memoria un registro profesional con comunidad, cuenta consultante, movimiento, referencia, fecha, monto y estado. Pagos añade unidad, propietario/RUT actualmente registrado, asignaciones, anticipos y detalle de cobros; Egresos añade proveedor/RUT, categoría y descripción. Datos y saldos son del corte actual, no una prueba histórica de titularidad.

`GET /payments/:id/confirmation.pdf` mantiene ese alcance financiero y genera una **Constancia de pago aprobado**. Exige estado aprobado al corte; pendiente o rechazado devuelve **409 PAYMENT_NOT_APPROVED**, baja/registro ajeno **404**. Está disponible en el detalle de Pagos; la versión `/portal/` conserva además cuenta informante/unidad propias. Ninguna variante modifica, aprueba o transfiere dinero ni necesita completar la ficha fiscal de certificados.

Movimiento inexistente/dado de baja/ajeno: **404**; permiso insuficiente: **403**; inconsistencias monetarias/asignaciones o caracteres no representables: **409**; documento demasiado extenso para emitirlo completo: **413**. No guardan PDFs, archivos, auditorías nuevas o cambios de estado. **Ver comprobante** abre el registro generado; **Adjunto bancario original** mantiene su enlace privado y bytes intactos. El registro no reemplaza el comprobante bancario, ejecuta pagos ni certifica su entrega. Los GET del portal conservan sus restricciones adicionales de cuenta/unidades propias.

### Reintentos de registro de pagos

En esquema 6, `POST /payments` y `POST /portal/payments` requieren `Idempotency-Key: <UUID>`, además de sesión, CSRF y comunidad autorizada. El cliente genera una clave al iniciar el intento y **reutiliza esa misma clave** si pierde la respuesta o reintenta. No debe generar otra para resolver un resultado incierto.

| Situación | Resultado |
| --- | --- |
| Primera solicitud válida | `201`, un pago pendiente y sus asignaciones en una sola transacción |
| Misma clave, cuenta, comunidad y datos | `201`, el mismo UUID y su estado actual; sobre `idempotencyReplayed: true` y cabecera `Idempotency-Replayed: true` |
| Misma clave con otros datos, asignaciones o un pago posteriormente editado | `409`, `code: IDEMPOTENCY_CONFLICT`; no crea ni modifica otro pago |
| El pago de ese intento ya fue dado de baja | `409`, `code: IDEMPOTENCY_ARCHIVED`; no lo restaura |
| Clave ausente o mal formada | `400`, `IDEMPOTENCY_KEY_REQUIRED` o `INVALID_IDEMPOTENCY_KEY` |

La autorización y la asignación vigente a la unidad se vuelven a comprobar en cada intento. La clave está acotada por cuenta y comunidad: no permite leer otro contexto ni sustituye permisos. La repetición devuelve el estado vigente, no una respuesta pendiente antigua si el pago ya fue aprobado. Una clave distinta identifica un pago independiente, aunque sus valores coincidan; no se fusionan pagos por importe, fecha, referencia o unidad. La compatibilidad de esquema 5 permite solicitudes sin clave, sin esa garantía de reintento.

Pagos y el portal bloquean sincrónicamente el formulario mientras guardan. Conservan una clave pendiente por cuenta/comunidad/pestaña incluso después de recargar; el almacenamiento de sesión contiene solo identificadores opacos, no importes, documentos ni credenciales. Si el navegador no puede conservarla, se detiene antes de enviar el pago: se requiere habilitar el almacenamiento de sesión, no se usa una alternativa insegura solo en memoria. Ante un resultado incierto se confirma el mismo intento antes de iniciar otro; ni siquiera un `400` posterior prueba que el intento anterior no se haya guardado. Un conflicto confirmado ofrece **Dar por revisado este intento**, con confirmación explícita después de revisar el listado: solo descarta el intento del navegador, nunca elimina/modifica el pago existente. Un fallo del refresco posterior no convierte un guardado confirmado en un error de registro.

El cliente compartido también agrupa escrituras JSON idénticas mientras están en curso. Esto no implica idempotencia persistente de todos los demás endpoints ni incluye cargas multipart independientes. Los registros duplicados anteriores permanecen visibles y no se limpian automáticamente.

Los cobros devuelven `total`, `paid_amount`, `balance`, `status` y `properties.owners`. Las relaciones anidadas se mantienen para los clientes existentes; las unidades sin propietario no desaparecen de los listados.

Una liquidación requiere `employee_rut`, `period`, `base_salary`; admite `bonuses`, `deductions`, `notes`, `pdf_url`. No se puede descontar más que sus haberes. Las licencias requieren `license_type`, `start_date` y `end_date`; sus días se calculan en la base. Un empleado desvinculado requiere `termination_date`.

Las URLs antiguas de nómina aceptan `gross_amount` como alias de `base_salary` y `file_url` como alias de `pdf_url`, y devuelven `gross_amount`, `net_amount`, `file_url` además de los campos actuales. Nunca usan una segunda tabla `employee_payrolls`.

### Liquidaciones: identidad, documentos y reintentos

En comunidades aisladas, `POST /payslips`, su alias de nómina y `POST /payslips/generate` requieren `Idempotency-Key: <UUID>`, sesión, CSRF y permiso `staff.write`. Repetir una clave en la misma cuenta/comunidad confirma la operación original con `idempotencyReplayed: true`; no crea otras filas. Una clave ausente produce `400 IDEMPOTENCY_KEY_REQUIRED`; contenido diferente produce `409 IDEMPOTENCY_CONFLICT` y una liquidación dada de baja no se restaura (`409 IDEMPOTENCY_ARCHIVED`). La clave no sustituye permisos ni permite cambiar de comunidad.

La generación conserva su entrada `{period}` y respuesta `{count,payslips}`. Registra una traza de operación `GENERATE` en la auditoría existente, finalizada en la misma transacción que las liquidaciones, incluso si `count` es cero. La traza conserva período y UUID de sus filas, no importes inventados. Un reintento devuelve ese conjunto, no incorpora personas registradas después ni cambia salarios. Una nueva clave identifica otra generación deliberada; se siguen omitiendo las filas vigentes del empleado/período. No se agregan tablas, fórmulas de cotización ni pagos bancarios.

`PUT /payslips/:id` conserva empleado y período; intentar cambiarlos devuelve `409`. Omitir campos mantiene su valor actual. Repetir el mismo PUT o DELETE no genera otra actualización/auditoría; la baja es lógica. Una nueva referencia `pdf_url` debe ser un PDF local cargado en `payslips` o `payrolls` de la comunidad actual. Los documentos históricos sin cambios se conservan, pero no se aceptan nuevas referencias externas o a archivos ajenos. El cliente incluye `expected_pdf_url` (URL o `null`) al vincular: si la referencia vigente cambió a otro documento, devuelve `409 PAYSLIP_DOCUMENT_CHANGED`. Repetir la vinculación del mismo PDF conserva el éxito aunque la expectativa fuera anterior. Los clientes antiguos pueden omitir esa precondición; no deben inferir protección de reemplazo concurrente si la omiten.

`POST /upload` con carpeta `payslips`/`payrolls` y clave UUID reutiliza el mismo archivo ante repetición de metadatos y bytes; otros datos bajo esa clave producen `409`. La carga y la vinculación son dos pasos: un fallo de vinculación permite volver a seleccionar el mismo archivo, sin borrar otros documentos. Las descargas siguen siendo privadas y verifican acceso vigente. El cliente conserva solo claves opacas, no salarios, RUT ni archivos en almacenamiento de sesión.

El interés manual requiere `{interestRate}` numérico explícito, entre 0 y 1; no hay una tasa predeterminada. Conserva el cálculo plano y el redondeo a pesos enteros anteriores, sin acumularlo en cada repetición. Saldo, vencimiento, cálculo, escritura y estado se comprueban bajo el bloqueo de la unidad con el mismo cliente/transacción. Un cobro completamente pagado antes de adquirir el bloqueo devuelve **409** sin reabrirse; si el interés se confirmó primero, el pago posterior descuenta del total actualizado. Se conserva el mínimo protegido por pagos aprobados. No existe un proceso automático diario de intereses ni cambia el calendario contable por esta corrección.

## Flujos laborales de Empleados — contrato de la ampliación 7

Esta ampliación ya se activó con autorización y respaldo en la instalación real. No se ejecuta DDL desde una consulta ni desde el inicio normal. `GET /employees/labor-capabilities` informa si la estructura laboral está disponible en el contexto autorizado. En instalaciones anteriores o incompletas, vacaciones y borradores responden `503 LABOR_UPGRADE_REQUIRED`; el historial anterior permanece consultable. Se conservan permisos `staff.read`/`staff.write`, CSRF y comunidad autorizada. El historial de liquidaciones es de consulta y enlaza al módulo Liquidaciones, sin otra emisión ni carga de PDF allí.

- `GET/POST /employees/:rut/contract-drafts` guarda **borradores sin firma** con tipo `indefinido`, `plazo_fijo` o `honorarios`, datos explícitos del empleador/representante/trabajador y condiciones. La identidad del trabajador procede de su ficha local. No termina contratos vigentes ni cambia sueldos o genera liquidaciones. `GET /employees/contract-drafts/:id/document` entrega HTML privado imprimible/guardable como PDF, con datos escapados, versión de plantilla y aviso de revisión/firma pendiente. Los contratos/documentos anteriores se conservan.
- `POST /employees/:rut/licenses` en estructura 7 requiere el archivo preparado de `licenses` en esa comunidad y sus metadatos/fechas; no crea una licencia médica ni verifica la autenticidad del emisor. La carga protegida `POST /upload` con `folder=licenses` y clave UUID reutiliza los mismos bytes/archivo. Una licencia posterior a una planificación no se rechaza por ese motivo: la planificación afectada muestra conflicto para revisión, sin cancelar ni descontar derechos automáticamente.
- `GET /employees/:rut/replacements?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` lista empleados locales activos/registrados y su disponibilidad conocida. **No exige el mismo cargo**. Incluye personal part-time registrado como empleado, sin inferirlo de su sueldo o de ser honorarios. Excluye autorreemplazo, altas futuras, bajas y cruces con licencias, vacaciones o reemplazos ya asignados.
- `GET/POST /employees/:rut/vacations` consulta/programa un período inclusivo con `replacement_rut`, `start_date`, `end_date` y observación opcional. No calcula saldo legal de feriado, paga remuneraciones ni cambia el estado contractual del empleado. `DELETE /employees/vacations/:id` cancela lógicamente y conserva historial; es repetible sin otro efecto.

Las tres creaciones laborales usan `Idempotency-Key: <UUID>` por actor/comunidad/intento. Repetir devuelve el mismo UUID/estado con `idempotencyReplayed`, sin otro registro/auditoría; contenido diferente o baja previa devuelve `409`. La reserva de vacaciones bloquea empleado y reemplazante en orden estable antes de validar cruces. Una consulta nunca crea, cancela o asigna períodos. La compatibilidad de esquema 5/6 conserva sus rutas y registros previos.

## Egresos — un registro por intento y estados coherentes

En esquema 6, `POST /expenses` requiere `Idempotency-Key: <UUID>` además de sesión, CSRF, permiso financiero y comunidad autorizada. Repetir la misma clave/cuenta/comunidad/datos devuelve el mismo UUID y su estado vigente, con `idempotencyReplayed: true`; no crea otra factura ni otro asiento de auditoría. Datos distintos o baja previa producen `409` con `IDEMPOTENCY_CONFLICT` o `IDEMPOTENCY_ARCHIVED`, sin recrear registros. Otra clave identifica una operación independiente, incluso con valores iguales. La compatibilidad de esquema 5 conserva solicitudes sin clave.

El egreso se crea pendiente e ignora aprobación o actor declarados por el cliente. Aprobar y registrar como pagado se validan bajo bloqueo del registro en una transacción; repetir una transición ya completada no vuelve a actualizarlo. No se puede pasar directamente de pendiente a pagado ni revertir por edición un egreso ya pagado. La misma validación se aplica a `PUT /expenses/:id`, sin permitir un bypass de los endpoints de aprobación/pago. Las correcciones de datos conservan el estado vigente si no se solicita uno distinto. Dar de baja es lógico, conserva historial y es repetible sin otro efecto.

Registrar un egreso como pagado **no ejecuta una transferencia bancaria**. Se conservan importes enteros, cálculos de resumen y referencias de la comunidad. Un comprobante nuevo debe corresponder a un archivo de la aplicación en el espacio seleccionado; no se intercambian documentos entre comunidades ni se aceptan actores del navegador como autorización.

`POST /upload` con `folder=expenses` admite una `Idempotency-Key` UUID para reutilizar el mismo archivo por cuenta/comunidad/intento. Repetir los mismos metadatos y bytes devuelve el mismo `fileId`/`fileUrl`; otros datos bajo esa clave producen `409`, sin sobrescribir el documento. La fila de metadatos se confirma después de escribir el archivo; conserva cargador y fecha, sin introducir un trigger de auditoría nuevo. Si el proceso se interrumpe antes del commit, el reintento puede recuperar los mismos bytes; no se hace limpieza automática de documentos huérfanos. Las cargas sin clave y las carpetas de otros módulos conservan su contrato anterior.

## Morosidad — consultas sin movimientos

`GET /arrears` recibe `minMonths` entero positivo opcional (por defecto `1`), `sortBy: days | debt | months` y el filtro histórico opcional `status: pending | overdue`. Devuelve `{ as_of, total_debtors, total_debt, critical_count, warning_count, arrears }`. `as_of` es la fecha `YYYY-MM-DD` de la base de datos, leída en la misma transacción que los saldos, incluso cuando `arrears` está vacío. No es un parámetro de entrada ni usa el reloj del cliente. Cada fila conserva `property_id`, unidad, propietario legal/contacto, `total_debt`, `months_overdue`, `days_overdue`, `oldest_due_date`, `last_due_date` y estado. `GET /arrears/property/:propertyId` devuelve el agregado de una unidad autorizada o `404`; no resuelve unidades de otra comunidad. `GET /arrears/stats` mantiene sus métricas y añade esa misma metainformación de fecha del resumen.

Se agrupa por UUID de unidad. La deuda suma únicamente saldos positivos con vencimiento anterior a hoy; los meses cuentan períodos distintos, no una tarifa inferida. Los abonos son solo asignaciones aprobadas y no dadas de baja. Los cálculos existentes, clasificación por días y redondeos no cambian.

La pantalla conserva las tarjetas globales de la comunidad y aplica búsqueda/mínimo/orden localmente sobre la consulta completa autorizada. Actualizar agrupa solicitudes simultáneas y conserva filtros; una falla retiene la última consulta con aviso, o muestra saldo desconocido si nunca se pudo consultar. CSV e impresión usan todos los resultados filtrados, no la página visible. Ninguna de estas acciones crea o modifica registros ni envía notificaciones. Ver [recorrido y límites de Morosidad](MOROSIDAD.md).

El selector de RUT reutiliza el `GET /owners` autorizado de esa comunidad, no un nuevo directorio global ni una lista de cuentas. Incluye propietarios sin mora y referencias históricas presentes en la consulta de morosidad. La selección local se compara con todas las unidades vencidas del RUT, antes de los otros filtros; solo con saldos, directorio y `as_of` verificados puede mostrarse «no registra morosidades a la fecha DD-MM-YYYY en esta comunidad». Fallos, carga pendiente, una selección ya no disponible o ausencia de fecha producen estado no confirmado, nunca una certificación de ausencia de mora. Las reglas de permisos y las claves de propietarios no cambian.

### Vista previa, PDF y envío de aviso de deuda

Todas las rutas siguientes exigen comunidad autorizada y sesión/contraseña vigente. La preparación usa una instantánea SQL de propietario/contacto, saldos canónicos y fecha de la base. No recalcula intereses ni crea movimientos.

| Ruta | Permiso/entrada | Respuesta y efectos |
| --- | --- | --- |
| `GET /arrears/property/:propertyId/notice` | `finance.read` | **200** con unidad, propietario/contacto, `as_of`, `generated_at`, `charges`, `total_debt`, `months_overdue`, `days_overdue`, pagos pendientes, anticipo sin asignar, `html`, `text`, `version`, `can_send`, `delivery_reason`. No SMTP/escrituras. |
| `GET /arrears/property/:propertyId/notice.pdf?version=<digest>` | `finance.read`; `version` opcional de vista previa | PDF privado profesional completo; no SMTP/escrituras. Si la versión provista cambió: **409 NOTICE_CHANGED**. |
| `POST /arrears/property/:propertyId/notifications` | `finance.write`, CSRF, `Idempotency-Key: <UUID>` y cuerpo exacto `{expected_version:<digest>}` | Reserva un intento duradero en la auditoría local, verifica SMTP y vuelve a consultar versión antes del despacho. Devuelve **200** con el estado, no necesariamente un correo enviado. |
| `GET /arrears/property/:propertyId/notification-status` | `finance.read` y la misma `Idempotency-Key` | Consulta exclusivamente el intento de esa cuenta/comunidad/unidad; `none` si no está registrado. No reenvía. |

`version` es un SHA-256 opaco de saldo, destinatario, comunidad, unidad y corte; no una autorización. `charges` incluye período, concepto, base, interés, recargo, total, abonos aprobados, saldo, vencimiento y atraso. La fecha de preparación no invalida por sí sola una versión sin cambios. No se acepta correo alternativo en el cuerpo; solo el propietario registrado, no residentes inferidos por email/RUT. `can_send` describe deuda/contacto/SMTP; el permiso de escritura se verifica además al enviar.

| Estado del intento (`data.status`) | `accepted` | Decisión del cliente |
| --- | --- | --- |
| `none` | `false` | No existe un intento con esa clave; puede confirmar una vista previa vigente. |
| `sending` | `null` | En curso o resultado aún no confirmado; consultar, no iniciar otro correo. |
| `sent` | `true` | SMTP aceptó el aviso; no confirma buzón/lectura. |
| `failed` | `false` | No se inició el envío; preparación/verificación fallida o versión cambiada antes del despacho. Revisar y preparar un intento nuevo, no esperar que repetir esa clave lo envíe. |
| `uncertain` | `null` | El transporte pudo haber enviado el correo; no reintentar con otra clave sin revisión autorizada. |

La respuesta también incluye `message`, `version`, `accepted_at` y `retry_safe` (solo `failed`). Repetir la misma clave y versión devuelve su estado sin otro envío, incluso tras reiniciar la aplicación; el sobre puede incluir `idempotencyReplayed`. Otra versión/unidad bajo la misma clave: **409 IDEMPOTENCY_CONFLICT**. Una clave nueva es otra operación deliberada; un envío `sending|sent|uncertain` en el último minuto para esa unidad devuelve **429 NOTICE_RECENT**. No hay campañas programadas, reintento SMTP automático ni promesa de entrega exactamente una vez con claves diferentes.

Clave ausente/mal formada o cuerpo/destinatario libre: **400**; versión inicial obsoleta: **409 NOTICE_CHANGED**; deuda inexistente, contacto inválido/`.invalid` o SMTP sin configurar: **409 NOTICE_NOT_SENDABLE**, con motivo visible antes de enviar. Los PDF/vistas siguen disponibles para un contacto ficticio. Datos monetarios inconsistentes: **409**; exceso de 1.000 cobros o tamaño no representable completo: **413**. Si no se confirma la traza después de un posible despacho: **503 NOTICE_OUTCOME_UNCERTAIN**; consultar el mismo intento, no asumir fracaso ni reenvío seguro.

El envío es síncrono respecto a esa operación, pero SMTP no retiene el bloqueo de unidad: los pagos pueden continuar mientras se verifica el servidor. La nueva comprobación evita enviar una versión ya obsoleta detectada antes del despacho; no congela datos después de esa comprobación. Se envían texto, HTML escapado y PDF desde memoria. La auditoría guarda identificador, actor, versión, referencia hash del destinatario y estado, nunca dirección en claro/HTML/PDF; no modifica ledger, contactos o permisos. La UI conserva solo la clave opaca hasta confirmar/revisar el intento y distingue un envío previo de una vista nueva. Guía: [Morosidad](MOROSIDAD.md).
