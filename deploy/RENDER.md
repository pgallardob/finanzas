# Condominio en Render gratuito

**Servicio publicado y verificado el 29 de noviembre de 2026:** [https://condominio-06t6.onrender.com/](https://condominio-06t6.onrender.com/). Render muestra **Free** y **Live**. El usuario rechazó planes de pago y autorizó emisión/descarga sin archivo de adjuntos ni custodia de firmas propias. Neon conserva los datos; no se crearon otra base o discos ni se ejecutaron migraciones para iniciar el servicio. No reutilizar Los-Olivos, LifeOS o GPS.

## Acceso y revisión publicada

- Web y dirección del lanzador: **`https://condominio-06t6.onrender.com/`**. Si el ejecutable solicita la URL, ingresar esa dirección y pulsar **Guardar y abrir**.
- Repositorio: `pgallardob/finanzas`, rama **`deploy/render-free`**. Publicación inicial del 29 de noviembre: **`f6aebe1516bd2933ea4821c6f7d1478776b02d6f`**; la corrección del 30 se identifica por su commit posterior en esta rama. Comprobar el SHA activo en los eventos de Render después del despliegue. La rama `main` no es esta entrega.
- Servicio existente: **`condominio`**; Blueprint: **`Condominio Free`**. No crear duplicados para continuar la configuración.
- Pendientes: ingreso privado del operador, permisos después del ingreso, correo real y controles operativos descritos abajo. Estar publicado no certifica todos esos recorridos.

## Configuración del servicio activo

**Datos y archivos son independientes:** `emit-only` no desactiva escrituras en Neon. Guardar pagos, egresos o liquidaciones sigue creando registros persistentes; los pagos pendientes solo descuentan deuda después de su aprobación. Lo que no se conserva en Render es un archivo de adjuntos/PDF generados o certificados privados de firma. Ver [Pagos](../docs/PAGOS.md#persistencia-y-archivos).

Mantener frontend y API juntos en un servicio **Node Web Service**, con la raíz del repositorio como directorio de trabajo. Esto conserva sesiones, permisos y `/api` en el mismo origen; no requiere GitHub Pages.

El [Blueprint gratuito](../render.yaml) declara explícitamente `plan: free`, sin discos, bases nuevas, tareas de migración o servicios adicionales. Hay **dos controles independientes**, ambos verificados: servicio **Auto-Deploy: Off** (`autoDeployTrigger: off`) y Blueprint **Settings → Auto Sync: No**. Un push no autoriza por sí mismo un despliegue o una sincronización manual.

Los secretos se solicitaron mediante `sync: false` y se ingresaron privadamente. Render ignora esas entradas en sincronizaciones posteriores: corregirlas en **Environment** del servicio existente, nunca incorporarlas al YAML o al chat.

| Campo | Valor configurado |
| --- | --- |
| Plan | **Free**, sin complementos de pago |
| Build command | `pnpm --dir backend install --frozen-lockfile --prod=false && pnpm --dir backend build:css && pnpm --dir backend build` |
| Start command | `pnpm --dir backend start:render` |
| Health check | `/api/health` |
| Node | `22.23.5`, usada en la compilación y el despliegue; revisar soporte y parches en futuras actualizaciones |
| Variables públicas | `DOCUMENT_STORAGE_MODE=emit-only`, `NODE_ENV=production`, `HOST=0.0.0.0`, `SMTP_PORT=2525`, `SMTP_SECURE=false` |
| Secretos | `DATABASE_URL`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, configurados privadamente en Render |

El arranque usa `0.0.0.0` y `PORT`, toma `RENDER_EXTERNAL_URL` si no se indicó un dominio propio y exige producción, HTTPS y rol SQL restringido. En `emit-only` no requiere disco: las operaciones de archivo están bloqueadas en API e interfaz. El perfil `full` sigue exigiendo almacenamiento persistente confirmado; el portable privado mantiene loopback. El inicio solo consulta capacidades SQL mediante READ ONLY y no ejecuta migraciones.

No copiar la plantilla anterior de almacenamiento completo como configuración del modo gratuito. Para este despliegue se utilizan el Blueprint y los valores de esta guía. No se cambió ningún archivo de configuración privada ni se copiaron conexiones al código.

## Estado y controles pendientes

1. **Acceso SQL:** resuelto para Render mediante el usuario técnico `condominio_runtime`, creado con autorización. La conexión nueva pasó la comprobación real de esquema 10 y rol restringido. La conexión de mantenimiento original conserva sus privilegios y no debe copiarse al servicio de Internet. La huella de registros de las 61 tablas no cambió.
2. **Secretos:** configurados privadamente; el arranque real pasó la protección de rol SQL. La cuenta superadministradora de la aplicación es distinta del usuario SQL. La presencia de credenciales de correo no demuestra autenticación SMTP ni entrega.
3. **Correo:** Render Free bloquea SMTP 25/465/587. Brevo documenta 2525 y se verificó STARTTLS con certificado válido desde el equipo local, sin autenticación ni envío. Se conserva TLS obligatorio; falta comprobar conexión, credenciales y entrega desde Render. No se degrada a correo sin cifrado.
4. **Límites gratuitos:** el servicio puede suspenderse por inactividad o límites de cuota y tardar en despertar. No se promete operación continua, capacidad productiva o SLA por elegir Free. No contratar recursos, elevar planes o activar extras para resolver esos límites sin autorización.
5. **Operación y proxy:** comprobar respaldo de datos, calendario, vigilancia y límites por cliente real. Se conserva la confianza de proxy loopback; no se habilitó confianza global en encabezados reenviados para hacer pasar pruebas. Ver los [P0/P1](../docs/PRODUCTION_READINESS.md).
6. **Código vigente:** usar únicamente la revisión aprobada de `deploy/render-free`, preparada en una copia aislada. El árbol local de desarrollo puede conservar trabajo no publicado; no incorporarlo automáticamente ni desplegar `main` suponiendo que contiene la entrega.

La creación inicial ya se completó en el plan gratuito. Agregar o editar documentación local no sincroniza recursos, crea servicios ni cambia el plan.

## Corrección del 30 de noviembre: avisos y carpeta de imágenes

Esta revisión deja de insertar el aviso general de emisión/descarga y el anuncio equivalente de firma; conserva errores reales, permisos, bloqueo de adjuntos y guardado financiero. Conservar errores significa informar un guardado fallido o falta de autorización, no dejar fallas conocidas sin corregir ni mostrar un éxito falso. El logo estático se incluye en **`frontend/img/`**, servido por `/img/community-logo-default.svg`; no es una carga de archivos y no requiere disco persistente.

La corrección aprobó **32/32** casos aislados, incluidos registros financieros consultables con una sesión nueva, ausencia de avisos y compatibilidad de firma del modo completo. Aplicarla mediante despliegue manual del mismo servicio gratuito y verificar la revisión activa, `/api/health`, el script actualizado y `/img/community-logo-default.svg`. No modificar `DOCUMENT_STORAGE_MODE` para ocultar el aviso ni crear recursos nuevos.

## Fallo inicial de arranque y corrección

La primera compilación terminó correctamente, pero el arranque rechazó la conexión configurada con **`CLIENT_RESTRICTED_DATABASE_ROLE_REQUIRED`**. Se corrigió `DATABASE_URL` del mismo servicio para usar la cuenta limitada existente; no se debilitó el control, recreó el rol ni modificaron datos o permisos de la aplicación. El despliegue posterior quedó activo.

Si reaparece ese código, revisar privadamente la conexión de **Environment**: usar el valor de `backend/private/render/runtime.env`, no la conexión administrativa de `backend/.env`. **Import from .env** agrega filas y puede duplicar claves; conservar una sola fila activa por clave antes de guardar. Usar **Save and deploy** para aplicar el cambio; seleccionar esa opción puede enviar el formulario inmediatamente, sin un segundo clic. No crear otro Blueprint o servicio para corregir una variable.

## Cuenta técnica y credenciales privadas

`condominio_runtime` no es una cuenta de la interfaz: no reemplaza ni modifica al superadministrador. No tiene superusuario, creación de bases/roles, replicación, `BYPASSRLS`, herencia o membresías administrativas. Sus permisos se limitan a objetos canónicos de esta instalación; dispone de `CREATE` únicamente en esta base para que el superadministrador siga preparando comunidades independientes. No puede crear objetos en `public` ni escribir `schema_migrations`; no se transfirieron propietarios ni se cambiaron privilegios predeterminados del administrador.

La conexión nueva está guardada en **`backend/private/render/runtime.env`**, excluido de Git y con acceso NTFS solo para el usuario actual de Windows y SYSTEM. Su contenido no se muestra en conversaciones ni se incorpora al código. No se cambió `backend/.env`. Durante la configuración de Render, utilizar esta conexión técnica de forma privada, no la conexión administrativa anterior.

La creación utilizó un operador con vista previa READ ONLY, confirmación de huella fresca y transacción. Los casos aislados aprobaron **8/8**, incluidos reversión de fallo, rechazo de una cuenta existente y preparación real de otra comunidad por el superadministrador con el SQL limitado. La conexión e identidad nuevas se verificaron realmente en Neon.

El cierre final añadió la protección del archivo privado en Git: **9/9**, cero fallos u omisiones, `27170.8196 ms`. La compilación y el chequeo estricto del operador/pruebas pasaron. La ACL del archivo real se verificó protegida, con dos entradas explícitas y sin mostrar valores.

**Particularidad de Neon:** no admite contraseñas pre-cifradas al crear roles mediante SQL. El primer intento con un verificador SCRAM se revirtió al confirmar; se comprobó ausencia de la cuenta y conservación de los registros antes de reintentar. Se usó el formato admitido sobre TLS, con cifrado del servidor y **la misma clave privada ya generada**, sin rotar ninguna contraseña existente. No repetir el operador de creación sobre una cuenta ya creada ni mostrar su SQL/valores en logs.

## Archivos eliminados por autorización

Se eliminaron exactamente **120 PDF**, **1.234.842 bytes**, de `backend/uploads/`, con comprobación previa de ruta, cantidad y estabilidad. No se siguieron enlaces, leyeron contenidos o borraron directorios. Quedaron **cero PDF**. No se hicieron copias nuevas ni operaciones de base de datos para esa eliminación; se conservaron los registros históricos y sus referencias, sin fingir que un archivo eliminado puede descargarse.

## Acceso desde el escritorio

El [lanzador de escritorio](../desktop/README.md) abre la URL real indicada arriba en Chrome, o en el navegador predeterminado si Chrome no está disponible. No aloja el backend ni necesita Node en el computador del usuario. Guarda solo el origen público en `%LOCALAPPDATA%\CondominioLauncher\app-url.txt`; no guarda contraseñas o conexiones de Neon.

## Verificación pública del despliegue

Comprobación puntual de solo lectura contra la URL real: **7/7 casos y 40/40 verificaciones**, sin credenciales, escrituras de aplicación ni envío de correos. No se suma a los casos locales ni es una prueba de carga.

| Comprobación | Resultado |
| --- | --- |
| `/ping` | **200**, `success: true`, `pong` |
| `/api/health` | **200**, Neon conectado, esquema **10**, capacidades listas |
| `/api/auth/status` | **200**, instalación y acceso por usuario listos; `emit-only`, sin cargas, archivo o firma propia |
| `/api/auth/me` y `/api/users`, sin sesión | **401**, sin datos de cuentas |
| `/api/health`, origen extranjero | **403**, sin datos |
| `/api/health`, origen de la instalación | **200** |

Se comprobaron HTTPS, encabezados de seguridad y `no-store` en respuestas sensibles de API. La navegación real llegó a `/login.html`, con recursos sin errores. `emailConfigured: true` solo confirma la forma de configuración: no acredita SMTP, recepción en un buzón, ingreso del operador o permisos autenticados.

## Verificar antes de habilitar usuarios

- [x] Confirmar repositorio, revisión, URL real y plan Free de este cliente, sin sobrescribir otros proyectos.
- [x] Comprobar `/ping`, `/api/health`, capacidades públicas y denegaciones sin sesión/origen extranjero.
- [x] Desactivar Auto-Deploy del servicio y Auto Sync del Blueprint.
- [ ] Comprobar ingreso/salida, permisos y aislamiento en Render con cuentas autorizadas.
- [ ] Comprobar que no se aceptan cargas, archivo o firmas propias y que la emisión/descarga sigue funcionando después de un reinicio.
- [ ] Revisar proxy, correo real, vigilancia y recuperación; no declarar producción aprobada por compilar localmente.

Referencias oficiales: [servicios web](https://render.com/docs/web-services), [variables](https://render.com/docs/configure-environment-variables), [Blueprints y sincronización](https://render.com/docs/infrastructure-as-code), [especificación del Blueprint](https://render.com/docs/blueprint-spec) y [discos persistentes](https://render.com/docs/disks).

## Verificación local de esta preparación

La preparación anterior aprobó 14/14 casos de cliente/Render. La ampliación gratuita aprobó **12/12** en `emit-only.test.ts` y `render-hosting.test.ts`, `42414.9967 ms`, cero fallos u omisiones en el cierre; aplicación compilada y chequeo TypeScript estricto aprobados. La ejecución inicial 10/12 detectó dos errores de fixture: una referencia de archivo inexistente se rechazaba correctamente por alcance antes del guard de almacenamiento, y la respuesta de carga era plana, no `data`. Se corrigieron las pruebas sin quitar esos controles.

La regresión posterior de **quince archivos completos aprobó 169/169**, `1313368.0496 ms`, cero fallos u omisiones: autenticación, finanzas, personal, firma criptográfica, documentos, portal, las 25 páginas, empaquetado y perfiles. No es toda la suite del repositorio. Después se reforzó la prueba de navegador para comprobar también que un enlace histórico agregado dinámicamente no envía ninguna petición y que los documentos generados siguen habilitados; cierre de `emit-only.test.ts` **6/6**, `62075.4341 ms`. Los seis ya pertenecen al lote de 169: no se suman como 175 escenarios distintos. No quedan pruebas pendientes.

Auditoría de producción: cero vulnerabilidades informadas en 150 paquetes. Revisión de patrones de credenciales en 172 archivos públicos de código: sin coincidencias, sin leer configuración privada. Estas comprobaciones no son una prueba de penetración ni validan por sí mismas la infraestructura de Render.

El recorrido HTTP ejecutó el enlace público configurado sobre un servidor aislado: `/ping`, página de ingreso y JavaScript correctos; API sin sesión **401**, origen extranjero **403**, **cero consultas SQL**. El arranque compilado del perfil completo rechazó almacenamiento no confirmado antes de conectar o escuchar; el gratuito admite `emit-only` sin disco y conserva los demás controles. Esto no equivale a un despliegue real, a una prueba de carga ni a la verificación de proxy del proveedor.

Repetir desde `backend`, con Node 22 y después de `pnpm exec tsc`:

```powershell
$env:CLIENT_PACKAGE_TEST_ROOT = (Resolve-Path '..').Path
node --import tsx --test --test-concurrency=1 tests/emit-only.test.ts tests/render-hosting.test.ts tests/client-package.test.ts tests/client-preflight.test.ts tests/client-proxy.test.ts tests/repository-hygiene.test.ts
```
