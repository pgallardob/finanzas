# Condominio en Render gratuito

**Publicación gratuita autorizada; servicio todavía no creado.** El usuario rechazó planes de pago y autorizó el modo de emisión/descarga sin archivo de adjuntos ni custodia de firmas propias. El repositorio es `pgallardob/finanzas`. No reutilizar Los-Olivos, LifeOS o GPS. Neon conserva los datos; no se autorizó crear otra base, migrar, sembrar, borrar registros o modificar privilegios SQL existentes.

## Configuración de la futura entrega

Mantener frontend y API juntos en un servicio **Node Web Service**, con la raíz del repositorio como directorio de trabajo. Esto conserva sesiones, permisos y `/api` en el mismo origen; no requiere GitHub Pages.

El [Blueprint gratuito](../render.yaml) declara explícitamente `plan: free`, sin discos, bases nuevas, tareas de migración o servicios adicionales. Los despliegues automáticos están desactivados para que un push posterior no sustituya una revisión sin control. Los secretos se solicitan mediante `sync: false`, nunca se incluyen sus valores en el repositorio.

| Campo | Valor preparado |
| --- | --- |
| Plan | **Free**, sin complementos de pago |
| Build command | `pnpm --dir backend install --frozen-lockfile --prod=false && pnpm --dir backend build:css && pnpm --dir backend build` |
| Start command | `pnpm --dir backend start:render` |
| Health check | `/api/health` |
| Node | `22.23.5`, versión de la verificación local; revisar soporte y parches antes de publicar |
| Variables públicas | `DOCUMENT_STORAGE_MODE=emit-only`, `NODE_ENV=production`, `HOST=0.0.0.0`, `SMTP_PORT=2525`, `SMTP_SECURE=false` |
| Secretos | `DATABASE_URL`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, completar privadamente en Render |

El arranque usa `0.0.0.0` y `PORT`, toma `RENDER_EXTERNAL_URL` si no se indicó un dominio propio y exige producción, HTTPS y rol SQL restringido. En `emit-only` no requiere disco: las operaciones de archivo están bloqueadas en API e interfaz. El perfil `full` sigue exigiendo almacenamiento persistente confirmado; el portable privado mantiene loopback. El inicio solo consulta capacidades SQL mediante READ ONLY y no ejecuta migraciones.

No copiar la plantilla anterior de almacenamiento completo como configuración del modo gratuito. Para este despliegue se utilizan el Blueprint y los valores de esta guía. No se cambió ningún archivo de configuración privada ni se copiaron conexiones al código.

## Bloqueos que siguen vigentes

1. **Acceso SQL:** resuelto para Render mediante el usuario técnico `condominio_runtime`, creado con autorización. La conexión nueva pasó la comprobación real de esquema 10 y rol restringido. La conexión de mantenimiento original conserva sus privilegios y no debe copiarse al servicio de Internet. La huella de registros de las 61 tablas no cambió.
2. **Secretos:** completar la conexión restringida y credenciales de correo de forma privada, nunca por chat o Git. La cuenta superadministradora de la aplicación es distinta del usuario SQL.
3. **Correo:** Render Free bloquea SMTP 25/465/587. Brevo documenta 2525 y se verificó STARTTLS con certificado válido desde el equipo local, sin autenticación ni envío. Se conserva TLS obligatorio; falta comprobar conexión, credenciales y entrega desde Render. No se degrada a correo sin cifrado.
4. **Límites gratuitos:** el servicio puede suspenderse por inactividad o límites de cuota y tardar en despertar. No se promete operación continua, capacidad productiva o SLA por elegir Free. No contratar recursos, elevar planes o activar extras para resolver esos límites sin autorización.
5. **Operación y proxy:** comprobar respaldo de datos, calendario, vigilancia y límites por cliente real. Se conserva la confianza de proxy loopback; no se habilitó confianza global en encabezados reenviados para hacer pasar pruebas. Ver los [P0/P1](../docs/PRODUCTION_READINESS.md).
6. **Código vigente:** los cambios permanecen locales hasta una publicación revisada. No desplegar el código antiguo de GitHub suponiendo que ya incluye estos cambios.

No se crean ni sincronizan recursos por agregar el Blueprint al disco. La creación en Render es un paso explícito posterior; no hay servicios creados o cargos generados durante esta preparación.

## Cuenta técnica y credenciales privadas

`condominio_runtime` no es una cuenta de la interfaz: no reemplaza ni modifica al superadministrador. No tiene superusuario, creación de bases/roles, replicación, `BYPASSRLS`, herencia o membresías administrativas. Sus permisos se limitan a objetos canónicos de esta instalación; dispone de `CREATE` únicamente en esta base para que el superadministrador siga preparando comunidades independientes. No puede crear objetos en `public` ni escribir `schema_migrations`; no se transfirieron propietarios ni se cambiaron privilegios predeterminados del administrador.

La conexión nueva está guardada en **`backend/private/render/runtime.env`**, excluido de Git y con acceso NTFS solo para el usuario actual de Windows y SYSTEM. Su contenido no se muestra en conversaciones ni se incorpora al código. No se cambió `backend/.env`. Durante la configuración de Render, utilizar esta conexión técnica de forma privada, no la conexión administrativa anterior.

La creación utilizó un operador con vista previa READ ONLY, confirmación de huella fresca y transacción. Los casos aislados aprobaron **8/8**, incluidos reversión de fallo, rechazo de una cuenta existente y preparación real de otra comunidad por el superadministrador con el SQL limitado. La conexión e identidad nuevas se verificaron realmente en Neon.

El cierre final añadió la protección del archivo privado en Git: **9/9**, cero fallos u omisiones, `27170.8196 ms`. La compilación y el chequeo estricto del operador/pruebas pasaron. La ACL del archivo real se verificó protegida, con dos entradas explícitas y sin mostrar valores.

**Particularidad de Neon:** no admite contraseñas pre-cifradas al crear roles mediante SQL. El primer intento con un verificador SCRAM se revirtió al confirmar; se comprobó ausencia de la cuenta y conservación de los registros antes de reintentar. Se usó el formato admitido sobre TLS, con cifrado del servidor y **la misma clave privada ya generada**, sin rotar ninguna contraseña existente. No repetir el operador de creación sobre una cuenta ya creada ni mostrar su SQL/valores en logs.

## Archivos eliminados por autorización

Se eliminaron exactamente **120 PDF**, **1.234.842 bytes**, de `backend/uploads/`, con comprobación previa de ruta, cantidad y estabilidad. No se siguieron enlaces, leyeron contenidos o borraron directorios. Quedaron **cero PDF**. No se hicieron copias nuevas ni operaciones de base de datos para esa eliminación; se conservaron los registros históricos y sus referencias, sin fingir que un archivo eliminado puede descargarse.

## Acceso desde el escritorio

El [lanzador de escritorio](../desktop/README.md) abre la URL HTTPS de la instalación en Chrome, o en el navegador predeterminado si Chrome no está disponible. No aloja el backend ni necesita Node en el computador del usuario. Sin una publicación y dirección reales, muestra la configuración; no inventa un servicio ni usa Los-Olivos como destino.

## Verificar antes de habilitar usuarios

- [ ] Confirmar repositorio, revisión y URL de este cliente, sin sobrescribir otros proyectos.
- [ ] Comprobar `/ping`, `/api/health`, ingreso/salida, permisos y aislamiento con cuentas autorizadas.
- [ ] Comprobar que no se aceptan cargas, archivo o firmas propias y que la emisión/descarga sigue funcionando después de un reinicio.
- [ ] Revisar proxy, correo real, vigilancia y recuperación; no declarar producción aprobada por compilar localmente.

Referencias oficiales: [servicios web](https://render.com/docs/web-services), [variables](https://render.com/docs/environment-variables) y [discos persistentes](https://render.com/docs/disks).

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
