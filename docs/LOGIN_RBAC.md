# Ingreso por usuario y permisos

La aplicación usa cuentas reales, sesiones revocables y autorización del backend. [`schema.sql`](../schema.sql) y esta entrega utilizan la versión **10**, que conserva el usuario único incorporado en la versión 9 y los cinco cargos y privilegios existentes. La instalación publicada ya pasó la comprobación de ese esquema; ver [actualización de la copia actual](CLIENT_INSTALLATION.md#actualización-de-la-copia-actual). No repetir migraciones, preparación ni bootstrap para iniciar o desplegar esta corrección.

## Instalación nueva y vacía

1. Cargar `schema.sql` en una base nueva de Neon y guardar su conexión en `backend/.env` como `DATABASE_URL`.
2. Ejecutar `pnpm --dir backend auth:bootstrap` en una terminal interactiva. Elegir usuario único, correo de contacto, nombre y contraseña; esta última no se muestra.
3. Ejecutar `pnpm --dir backend dev` y abrir `http://127.0.0.1:3001/login.html`.
4. El superadmin configura la primera comunidad y prepara las adicionales. En **Usuarios** asigna cargos y comunidades; los residentes requieren además unidades locales. Comunicar la contraseña inicial por un canal seguro; deberán cambiarla al ingresar. Los contactos no conceden acceso automáticamente.

El comando inicial no reemplaza cuentas existentes ni permite añadir administradores sin iniciar sesión cuando ya hay un super admin activo. No existe un endpoint remoto de bootstrap. El registro público verificado permite solicitar los otros tres roles sin autoasignarse privilegios de cargo; ver [REGISTRATION_RECOVERY.md](REGISTRATION_RECOVERY.md).

La [guía de Usuarios](USUARIOS.md) describe borradores, asignaciones, activación y respuestas inciertas. Las creaciones/restablecimientos de la interfaz conservan su clave de intento; no guardan contraseñas en el almacenamiento del navegador ni reescriben permisos al editar solo un nombre.

El [editor de privilegios por rol](ROLE_PRIVILEGES.md) es global y exclusivo del superadministrador. Cambiar casillas no guarda: confirmar su política revoca las sesiones del cargo afectado, sin asignarle comunidades/unidades nuevas. El propio superadministrador y los límites del residente permanecen protegidos.

## Ingresar en una instalación existente

Utilizar el **usuario de acceso exacto** y la contraseña privada de esa cuenta. Un correo anterior funciona solo si identifica una cuenta única; cuando se comparte, no se elige por cargo, actividad o primera coincidencia. El mensaje genérico de credenciales no implica necesariamente que la contraseña haya cambiado.

Ante **Sin comunidades asignadas**, verificar el usuario que inició sesión y la fila a la que se concedió la comunidad. Tener el mismo correo o solicitar el mismo cargo no comparte asignaciones. Un autorregistro verificado todavía necesita aprobación de tesorería/secretaría y concesiones expresas; crear otra cuenta desde administración no aprueba ni modifica la solicitud anterior. Vea el [recorrido de cuentas y comunidades](USUARIOS.md#usuario-cargo-y-comunidad-no-son-lo-mismo).

## Accesos

La [matriz de roles](roles-permissions.md) define los cargos. En esquema 6, Administrador de comunidad gestiona el negocio solo en comunidades asignadas. Solo superadmin autoriza comunidades/cargos y carga valores de Gastos Comunes. Tesorería y secretaría mantienen sus responsabilidades; un residente requiere comunidad y unidades autorizadas. Ninguna selección combina finanzas de varias comunidades.

Informar un pago **no ejecuta una transacción bancaria**: conserva el estado pendiente hasta que tesorería lo apruebe. Los certificados son documentos PDF auténticos que carga el cargo autorizado; no se genera contenido legal ficticio.

## Protección aplicada

- Contraseñas scrypt con sal aleatoria de 16 bytes y configuración `N=32768, r=8, p=3`, incluida entre las alternativas recomendadas por OWASP; trabajo de derivación limitado para evitar agotamiento de memoria.
- Sesiones de ocho horas, token opaco aleatorio de 256 bits almacenado como hash, cookie HttpOnly/SameSite y token CSRF para escrituras. En producción la cookie exige HTTPS.
- Cambio obligatorio de contraseñas iniciales/restablecidas. Cambiar/restablecer la contraseña, cambiar usuario o rol, o desactivar una cuenta revoca sus sesiones anteriores.
- Control de rol en rutas y de propiedad en consultas, pagos y documentos. Conocer un UUID o URL no concede permiso. La publicación/revocación de certificados se separa entre secretaría y tesorería.
- HTML privado registrado explícitamente, sin salida estática alternativa: dobles separadores, barras codificadas y variantes de mayúsculas no evitan el login, los permisos ni el cambio obligatorio de contraseña. Las variantes autorizadas usan redirección canónica con consulta conservada; las rutas mal codificadas fallan con `400` y el HTML desconocido con `404`.
- Descargas privadas y revisión de asignaciones actuales. Las auditorías registran al actor sin duplicar hashes ni tokens. Se conserva al menos un super admin activo.
- Límite de intentos por IP en memoria, aislado por instancia de aplicación; los límites compartidos entre procesos se resolverán en la publicación.

## Verificación y límites

Los 115 casos anteriores se conservan como compatibilidad de esquema 5. Las regresiones nuevas prueban el quinto rol, asignaciones y datos/documentos separados por comunidad. La evidencia vigente y sus límites están en [testing-strategy.md](testing-strategy.md).

Ejecutar `pnpm --dir backend build`, `pnpm --dir backend test` y `pnpm --dir backend audit`. Las pruebas usan PostgreSQL embebido aislado, solicitudes HTTP y Chrome reales, sin usar la conexión Neon configurada como destino.

Se verifican autenticación, permisos positivos/negativos de los cargos, variantes de URL de páginas privadas, referencias a unidades/documentos ajenos, revocación/expiración y flujos de navegador. Las pruebas aisladas no crean administradores reales; la migración autorizada y su restauración ensayada se registran por separado en la guía de pruebas. El estado operativo, las cuentas y la continuación están en [gu?a de despliegue](../deploy/RENDER.md).

La publicación sigue pendiente por solicitud del usuario. El correo de recuperación está implementado y requiere SMTP real configurado; no se configuraron MFA ni pasarela bancaria. Los [certificados](CERTIFICADOS.md) conservan sus requisitos de identidad, residencia y permisos propios; su solicitud no amplía comunidades, unidades o privilegios.
