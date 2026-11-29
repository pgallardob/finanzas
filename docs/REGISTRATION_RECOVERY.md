# Registro por usuario y recuperación por correo

El ingreso incluye mostrar/ocultar contraseña, **¿Olvidaste tu contraseña?** y **Regístrate aquí**. Los flujos están implementados con SMTP real y se prueban con un servidor SMTP/TCP local; no se inventan correos enviados cuando falta configuración.

## Preparación

1. En una instalación nueva y vacía, cargar `schema.sql` versión 9, que incluye usuario, registro y recuperación. Esta instalación ya recibió la [actualización autorizada de acceso](CLIENT_INSTALLATION.md): no repetir preparación, migraciones ni bootstrap. Se conservaron credenciales y cargos anteriores; el administrador de comunidad solo se asigna desde Usuarios por superadmin.
2. Configurar `DATABASE_URL` y crear el primer super admin con `pnpm --dir backend auth:bootstrap`, solo si todavía no existe.
3. El proveedor elegido es **Brevo**. Crear la cuenta y verificar el remitente; en **SMTP & API → SMTP**, obtener el usuario y generar una clave **SMTP**, que no es una clave API. Agregar los datos reales en `backend/.env`, nunca en Git o en conversaciones:

```dotenv
APP_BASE_URL=http://127.0.0.1:3001
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=USUARIO_SMTP
SMTP_PASS=CONTRASENA_SMTP_PRIVADA
MAIL_FROM=correo-emisor@su-dominio.cl
```

El usuario, la contraseña y el remitente del ejemplo son marcadores, no credenciales funcionales. Usar el usuario mostrado en [los ajustes SMTP de Brevo](https://app.brevo.com/settings/keys/smtp), no asumir que coincide con el correo de inicio de sesión. En puerto 587 se exige STARTTLS para servidores remotos; para TLS directo en 465 usar `SMTP_SECURE=true`. Los certificados siempre se verifican. El remitente debe estar autorizado por el proveedor. El plan gratuito tiene un límite de 300 envíos diarios y marca del proveedor; comprobar sus [límites vigentes](https://help.brevo.com/hc/en-us/articles/208580669-Get-started-with-Brevo-Free-plan).

`APP_BASE_URL` es el origen real de la aplicación. En desarrollo local el enlace abre este mismo PC; no hará aparecer una aplicación pública en otro teléfono o equipo. Al publicar deberá usar el dominio HTTPS elegido, nunca un Host recibido del navegador.

La preparación local deja `SMTP_USER=""` y `SMTP_PASS=""` si todavía faltan las credenciales. Completar ambos valores de forma privada, conservando las comillas: el primero es el usuario SMTP mostrado por Brevo y el segundo es la clave SMTP generada, no la contraseña de ingreso a la cuenta. No copiar estos valores a conversaciones ni modificar la conexión de Neon. Mientras falten, el correo permanece deshabilitado.

Editar y guardar el archivo con un editor local: agregar comentarios en el panel de revisión no modifica `.env` y puede enviar su contenido a la conversación. Si una clave se compartió de esa manera, se recomienda reemplazarla por una nueva; no pegarla de nuevo como comentario ni adjuntar capturas que la muestren.

4. Reiniciar el servidor y ejecutar `pnpm --dir backend mail:check`. El comando comprueba conexión, TLS y autenticación sin enviar mensajes; aceptación del remitente, entrega y spam requieren una prueba real posterior.

En esta instalación local, la comprobación de Brevo ya terminó correctamente y el servidor devuelve `emailConfigured: true`, con Neon conectado. El 13 de noviembre de 2026 el usuario confirmó que recibió sin problemas el único correo de prueba autorizado del día anterior. No se enviaron nuevas pruebas. Esto confirma ese mensaje, no todos los flujos reales de registro/recuperación ni la preparación para producción. Los errores del CLI muestran únicamente estado de configuración, código técnico y respuesta numérica, sin mensajes internos ni credenciales.

Sin SMTP configurado, los endpoints correspondientes devuelven `503` y explican que el correo no está habilitado. El login y el restablecimiento administrativo existente continúan disponibles.

### Pruebas locales sin dominio propio

El sistema puede utilizarse de forma privada sin publicar una web. Un dominio de correo sirve para autenticar el remitente, no obliga a alojar una página pública.

Para una prueba local con un remitente gratuito autorizado, Brevo documenta un [reemplazo temporal de la dirección del remitente](https://help.brevo.com/hc/es/articles/14925263522578). Los mensajes transaccionales pueden llegar desde un dominio asignado por Brevo, no desde la dirección original visible en la configuración. No inventar ese alias ni reemplazar manualmente `MAIL_FROM` por una dirección de ejemplo. Esta medida no garantiza recepción ni sustituye una configuración definitiva de entregabilidad; comprobar un envío real, encabezados y carpeta de spam antes de declarar que funciona.

Verificar un buzón no equivale a autenticar su dominio mediante DKIM/DMARC. No intentar modificar DNS de dominios públicos de terceros como `hotmail.com`; el usuario no los administra.

### Otras cuentas de correo

Brevo fue elegido para esta instalación, no por una restricción que prohíba otros proveedores. Para pruebas de bajo volumen, Gmail puede usar el transporte SMTP actual con verificación en dos pasos y una [contraseña de aplicación](https://support.google.com/accounts/answer/185833?hl=es), si la política de la cuenta lo permite. No utilizar la contraseña habitual de la cuenta. Gmail aplica límites y controles contra envíos automatizados; no es un servicio ilimitado.

El servidor SMTP de Hotmail/Outlook.com exige [OAuth2](https://support.microsoft.com/en-us/office/pop-imap-and-smtp-settings-for-outlook-com-d088b986-291d-42b8-9564-9c414e2aa040). La biblioteca admite OAuth2, pero el adaptador actual solo configura usuario/contraseña; usar el servidor de Microsoft requeriría una integración adicional. Esta instalación utiliza Brevo, no el SMTP de Hotmail: la autenticación de transporte se verificó y el usuario confirmó la recepción del único mensaje de prueba. Abrir `.env` por sí solo no configura ni valida el envío.

## Usuarios de acceso e instalaciones independientes — esquema 9

El modelo aprobado entrega una instalación/base/archivos privados por comunidad cliente. Cada dueño crea su administrador con usuario y contraseña propios; los privilegios de los cargos no cambian y no se crea una cuenta universal del desarrollador. Véase [instalación y actualización](CLIENT_INSTALLATION.md).

- En 9 el registro solicita **usuario de acceso único** y el correo se conserva como contacto verificado. Un usuario nuevo explícito puede compartir buzón con otra cuenta; no sobrescribe sus credenciales ni su cargo.
- Ingreso, recuperación y reenvío identifican el **usuario exacto**. El correo anterior funciona únicamente cuando corresponde a una sola cuenta; no se elige por estado, rol o primera coincidencia si hay varias. Antes de activar la migración el dueño debe conservar sus identificadores con `auth:usernames`, para no depender de un correo que luego se comparta.
- Los mensajes identifican la cuenta solicitada. Si cambia el usuario mientras un envío está en cola, ese intento no puede emitir un enlace nuevo para el nombre anterior. Los tokens siguen vinculados al UUID, correo, credencial vigente y propósito, nunca al nombre del cargo.
- Cambiar el usuario desde la gestión autenticada cierra sus sesiones y elimina enlaces pendientes; no cambia contraseña, rol, comunidades o unidades.
- Compartir correo también comparte el control del factor de recuperación. Se admite para cuentas del mismo titular/responsable; no se debe usar un buzón accesible por otras personas para el superadministrador. No equivale a aislar responsabilidades entre personas que comparten la casilla ni concede comunidades por coincidencia de correo.
- La actualización 8 → 9 ya se aplicó aquí con autorización, un solo respaldo cifrado restaurado en aislamiento y mantenimiento controlado; `usernameLoginReady:true`. No cambió cuentas, contraseñas, roles o sesiones. En instalaciones anteriores las pantallas conservan el procedimiento previo mientras esa capacidad sea falsa; no se migra desde el navegador ni al iniciar.

## Registro y permisos

- Se puede solicitar **Usuario**, **Tesorero** o **Secretario**; el formulario muestra sus permisos predefinidos desde la base. Super admin nunca se ofrece públicamente.
- Una cuenta nueva queda inactiva con rol mínimo hasta confirmar el correo. El enlace es de un uso y vence en 24 horas.
- Al confirmar, puede ingresar como usuario mínimo. Tesorero/secretario requieren una aprobación explícita desde **Usuarios**; no se confía en el cargo, permisos o unidades declarados por un visitante.
- Al aprobar, se asigna el rol solicitado y sus permisos existentes automáticamente; se revocan las sesiones anteriores y debe volver a ingresar. El super admin sigue asignando las unidades a residentes.
- Rechazar un cargo conserva el acceso mínimo. Suspender una cuenta impide usar sus enlaces; para un autorregistro no confirmado, **Permitir confirmación de correo** habilita pedir un enlace nuevo sin activar la cuenta ni recuperar enlaces antiguos.
- Repetir un registro no reemplaza contraseñas existentes. Solo el propietario del correo puede confirmar y recuperar la cuenta.

**Compatibilidad anterior a 9 o solicitud sin usuario explícito:** un correo no crea otra cuenta ni modifica su cargo/contraseña al repetir el registro. En particular no se sustituye al superadministrador ni se le envía verificación de autorregistro. El acuse es genérico para no revelar direcciones registradas. En 9 sí se admite una cuenta adicional con ese correo si se elige **otro usuario único**, conservando verificación/aprobación independientes.

### Evitar confundir dos cuentas del mismo cargo

El usuario de acceso, el cargo solicitado y la comunidad son datos distintos. Si ya existe un autorregistro y se pretende habilitar **esa misma cuenta**, confirmar su correo, aprobar el cargo y asignarle sus comunidades desde su propia fila. Crear otra cuenta desde Usuarios produce otra identidad; no aprueba ni transfiere comunidades a la primera, aunque coincidan correo o cargo.

Si el correo se comparte, ingresar por usuario. Si una sesión informa **Sin comunidades asignadas**, comprobar que pertenece a la cuenta a la que se guardó la concesión antes de restablecer una contraseña, crear duplicados o modificar permisos. Las cuentas creadas por administración exigen cambiar su contraseña inicial; los autorregistros que solicitan tesorería o secretaría siguen requiriendo aprobación independiente.

### Corregir un correo mal escrito antes de verificar

El acuse público no confirma entrega. Primero comprobar el usuario exacto y el correo realmente guardado; un dominio válido pero mal escrito puede dirigir la verificación a otro buzón. No repetir el registro para sobrescribir una cuenta ni utilizar la contraseña compartida en una conversación para diagnosticarla.

La edición pública/ordinaria de correos de autorregistro conserva sus protecciones. Para una **corrección excepcional autorizada de una cuenta todavía inactiva, no verificada y pendiente**, existe el operador local `backend/scripts/correct-pending-signup-email-data.ts`:

- Vista previa de solo lectura y aplicación con UUID, usuario, correo anterior/nuevo y confirmación fresca. Rechaza otra identidad, cuenta activa/verificada/suspendida, sesión inesperada o estado cambiado.
- Conserva UUID, contraseña, cargo y concesiones. Invalida únicamente los enlaces anteriores de esa cuenta, no la activa y compara las huellas de los demás registros dentro de la transacción. Un fallo tardío revierte correo e invalidación; repetir una corrección ya aplicada no elimina el enlace nuevo.
- El reenvío usa el flujo existente, vinculado al UUID revisado y al correo corregido, con una sola operación explícita. No se expone una nueva ruta HTTP ni se permite activar la cuenta sin confirmar el correo.

El operador no envía mensajes por sí solo. Después del cambio, solicitar una verificación por **usuario**, no por el correo compartido. Aceptación SMTP no prueba recepción en el buzón; revisar el mensaje de la cuenta indicada y usar su enlace más reciente. No repetir envíos automáticamente cuando su resultado sea incierto.

## Recuperación

La solicitud siempre devuelve un mensaje genérico, exista o no la cuenta. El envío se procesa aparte para no revelar cuentas por la espera de SMTP. Los enlaces son aleatorios, vinculados a la cuenta/correo y se almacenan únicamente como hashes; no se devuelven por API ni se registran en logs.

Un enlace de recuperación vence en 30 minutos. El formulario solicita y confirma una contraseña nueva, consume el enlace una sola vez, revoca sesiones/enlaces anteriores y vuelve al ingreso normal. Se intenta notificar el cambio por correo, sin incluir la contraseña. Cambiar el correo o contraseña invalida los enlaces previos. Solicitudes repetidas dentro de un minuto no inundan el buzón ni invalidan un enlace recién enviado.

Los tokens viajan en el fragmento del enlace, se retiran de la barra al abrir el formulario y las páginas usan `no-referrer`. Estas pantallas cargan CSS y JavaScript locales, sin scripts de terceros que puedan leer el enlace o la contraseña.

### Visibilidad y resultado de las contraseñas

Los once campos de contraseña de la aplicación comparten controles locales para mostrar/ocultar, con nombres accesibles y sin enviar el formulario al pulsarlos. Campos deshabilitados no permiten revelar contenido; al restablecer o cerrar el formulario se vuelve al estado oculto. Incluye la contraseña del certificado sin cambiar su transporte o almacenamiento cifrado.

Primer cambio, recuperación y restablecimiento administrativo muestran éxito en pantalla; las confirmaciones distintas se informan antes de enviar la solicitud. No se utiliza `window.alert`. Un código fijo y público permite mostrar el éxito después de redirigir al inicio, portal o ingreso y se elimina al consumirlo; no contiene credenciales ni identidad. Si no puede guardarse, se conserva el aviso y un enlace **Continuar**, sin afirmar que el cambio falló.

## Entrega y límites

La cola de correo está acotada, conserva el contexto de cada operación y espera sus tareas al apagar limpiamente. Actualmente está en memoria: un reinicio abrupto puede perder tareas; el usuario puede solicitar otro enlace. Antes de publicar corresponde decidir una cola persistente con protección de secretos y reintentos. Un `200/202` público confirma la recepción de la solicitud, no la entrega al buzón. Los fallos de SMTP se registran por código, sin destinatarios, credenciales o enlaces.

## Limpieza de datos

En la revisión inicial no había conexión configurada ni archivos en el directorio local de cargas. Neon se configuró posteriormente, sin purgar bases remotas ni documentos. El esquema no carga propietarios, pagos o saldos de ejemplo. El ingreso elimina únicamente las claves antiguas `token`/`user` de almacenamiento del navegador; conserva preferencias y la sesión actual en cookie. Se retiraron nombres de ejemplo de campos de búsqueda y captura. Los SQL históricos se eliminaron de la carpeta de trabajo y permanecen recuperables en el historial Git; no se ejecutan.

## Verificación

La entrega histórica de registro/recuperación tuvo **76 pruebas aprobadas** y posteriormente **115/115**; esas cifras corresponden a sus hitos, no a una nueva ejecución completa de la versión actual. Se recorrieron entonces veintidós páginas y flujos con SMTP/TCP local. La evidencia posterior está en [testing-strategy.md](testing-strategy.md), con sus etapas y límites.

La corrección excepcional de correo pendiente añadió tres casos y cerró **6/6 comprobaciones enfocadas**, con conservación de otras cuentas, identidad exacta, rollback, enlace nuevo de un uso y cooldown público. El único reenvío real posterior fue autorizado expresamente y aceptado por SMTP; no equivale a recepción o activación confirmadas. No repetirlo al retomar una sesión. El estado de continuación y la pausa solicitada están en [gu?a de despliegue](../deploy/RENDER.md).

Ejecutar `pnpm --dir backend build`, `pnpm --dir backend test` y `pnpm --dir backend audit`. Se prueban registro y recuperación completos con PostgreSQL, HTTP, SMTP y Chrome reales aislados de las credenciales de producción. Esta suite no reemplaza la prueba de recepción real, DNS, spam ni concurrencia entre conexiones de Neon. La comprobación real separada de SMTP acredita transporte/autenticación, no llegada al buzón.
