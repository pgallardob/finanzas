# Instalación privada de Administrador Condominio

Este paquete corresponde a **un cliente independiente**. No incluye cuentas, claves, conexiones, documentos ni datos del desarrollador. El superadministrador del cliente conserva todos sus privilegios dentro de esta instalación; no existe una cuenta universal de soporte.

## Preparar el entorno

1. Utilizar Node **22 o superior**, `pnpm` **10.33.0**, una base PostgreSQL vacía exclusiva del cliente y un proxy HTTPS local. Esta primera entrega portable inicia el backend únicamente en loopback; el proxy es quien publica el acceso HTTPS.
2. Crear un usuario SQL **sin** superusuario, creación de bases/roles o `BYPASSRLS`. Debe administrar exclusivamente la base y los objetos de este cliente. La cuenta de operación no debe ser la cuenta administrativa del servidor PostgreSQL.
3. Aplicar `schema.sql` **solo a esa base nueva y vacía**, conectado como dueño de sus objetos con el usuario SQL de operación preparado para este cliente. No utilizarlo para actualizar instalaciones con datos; las actualizaciones llevan su propio procedimiento revisado.
4. Utilizar un usuario de servicio del sistema distinto por cliente. Crear dos directorios persistentes privados y separados fuera de la aplicación: documentos y firmas, accesibles solo a ese usuario y al responsable del respaldo. El directorio de firmas no debe estar dentro del de documentos. Compartir usuario de sistema o permisos de lectura entre clientes debilita el aislamiento aunque sus bases sean distintas.
5. Copiar `backend/client.env.example` como `backend/.env` y completar las credenciales, rutas absolutas y URL HTTPS del cliente de forma privada. Restringir el archivo al dueño/usuario del servicio (por ejemplo `0600` en Unix o ACL equivalente en Windows) y los directorios privados (por ejemplo `0700` o equivalente). El correo se configura con el proveedor/remitente del cliente; una comprobación de conexión no demuestra entrega al buzón.

## Instalar y comprobar

Desde `backend`, ejecutar:

```sh
pnpm install --prod --frozen-lockfile --ignore-scripts
pnpm client:check
pnpm auth:bootstrap
pnpm start
```

`auth:bootstrap` solicita un usuario de acceso único, correo, nombre y contraseña oculta; solo funciona en una terminal interactiva y si todavía no existe un administrador. No admite credenciales como argumentos ni genera una contraseña común. Una vez creado el dueño, el registro público no puede otorgarse cargos o comunidades automáticamente.

El ingreso utiliza usuario y contraseña. Una misma dirección de correo puede recibir mensajes para cuentas con usuarios distintos; recuperación y verificación deben identificar la cuenta exacta por su usuario. Las sesiones, permisos y relaciones se vinculan al UUID interno, no al nombre del cargo ni al buzón compartido.

**El buzón también es un factor de recuperación.** Solo comparta correo entre cuentas que controle el mismo titular o responsable autorizado. Si varias personas acceden al buzón, pueden recuperar las cuentas vinculadas: un usuario distinto no elimina ese riesgo. El superadministrador debe utilizar un buzón bajo control exclusivo de su responsable, no un correo compartido con personal ajeno ni el del desarrollador.

Antes de configurar o ejecutar el paquete puede comprobar sus archivos con `node verify-release.mjs` desde la raíz. Este comando comprueba los archivos declarados en el manifiesto, no los archivos locales adicionales (por ejemplo, las dependencias ya instaladas o la configuración privada). Al preparar una entrega nueva, el generador comprueba además que la carpeta coincida con el inventario de archivos aprobado. Las huellas permiten detectar cambios respecto del manifiesto; no autentican el origen del paquete. La firma y la distribución verificable de versiones son requisitos de la entrega definitiva.

## Antes de habilitar uso real

- Configurar el proxy para la URL HTTPS elegida y verificar certificado, origen y cookies seguras. No publicar el puerto HTTP del backend ni usar esta entrega como servidor TLS directo. En producción solo se confía en el proxy conectado por loopback: debe sobrescribir/normalizar `X-Forwarded-For`, `X-Forwarded-Host` y `X-Forwarded-Proto`. Esto permite limitar intentos por IP real sin confiar en encabezados arbitrarios de conexiones directas.
- Configurar un servicio del sistema con inicio/reinicio controlados; no depender de una terminal abierta.
- Probar que otro cliente no puede usar las credenciales SQL ni leer los directorios de esta instalación.
- Ejecutar los recorridos de creación, ingreso, consultas y documentos contra esa base con el usuario SQL de operación: el chequeo de solo lectura no certifica todos los permisos de escritura o de preparación de comunidades.
- Preparar respaldos cifrados de base, documentos, firmas y configuración. Mantener claves separadas y probar la restauración en un entorno aislado.
- Configurar alertas de salud, espacio y respaldo. Definir quién aplica actualizaciones y atiende incidentes; instalar una base separada no sustituye esa operación.
- Comprobar registro, confirmación y recuperación con un buzón real autorizado. No afirmar entrega por un `200/202` público.

El manifiesto describe archivos y hashes del paquete, no certifica TLS, aislamiento del proveedor, entrega SMTP o recuperación real de datos. La primera puesta en producción requiere esas comprobaciones en el entorno del cliente.

## Actualizar una instalación existente

No sustituir la configuración privada ni sus directorios persistentes por archivos del paquete. Revisar la versión de origen, realizar un respaldo actual y verificable, detener el servicio durante las migraciones y ejecutar el procedimiento correspondiente. La actualización de usuarios 8 → 9 dispone de una vista previa de solo lectura y requiere confirmar su estado, respaldo y mantenimiento; no ocurre al iniciar el servidor.

**Antes de activar el nuevo acceso**, ejecutar localmente `pnpm auth:usernames` con la configuración privada del dueño y conservar su usuario generado. En esquema 8 es una vista previa; en 9 es el nombre de acceso efectivo. No imprime contraseñas, direcciones ni tokens y no es una consulta pública. Así el dueño no depende del correo anterior cuando varias cuentas lo compartan. Después puede elegir un usuario más legible desde Usuarios; cambiarlo revoca las sesiones de esa cuenta.

Desde `backend`, `pnpm db:migrate:usernames` muestra únicamente el plan y su huella. Solo el responsable, después del respaldo y con el servicio detenido, puede aplicar `pnpm db:migrate:usernames --apply --expect HUELLA_DE_LA_VISTA_PREVIA --backup-confirmed --maintenance-confirmed`. Una huella desactualizada o estructura parcial se rechaza. El comando no cambia contraseñas ni cargos, no crea un administrador y no envía correos.

Para una instalación en esquema 9 que necesite Disponible/Vendida, `pnpm db:migrate:unit-states-catalog` consulta el plan sin cambios. Solo después de un respaldo verificado y mantenimiento se admite `pnpm db:migrate:unit-states-catalog --apply --confirm HUELLA_DE_LA_VISTA_PREVIA --backup-confirmed --maintenance-confirmed`. Amplía las restricciones a esquema 10 sin asignar estados a unidades. Una instalación ya actualizada no debe repetir migraciones para arrancar ni ejecutar el esquema completo sobre datos existentes.
