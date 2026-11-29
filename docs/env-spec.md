# Variables vigentes

Configurar únicamente en `backend/.env` o en el gestor de secretos del entorno. El ejemplo versionado es `backend/.env.example`, sin valores reales.

| Variable | Uso | Valor predeterminado |
| --- | --- | --- |
| `DATABASE_URL` | Conexión PostgreSQL de ejecución; admite el endpoint pooled de Neon | Sin configurar; las rutas de datos responden 503 |
| `DIRECT_DATABASE_URL` | Conexión directa para `pnpm db:setup` | `DATABASE_URL` |
| `PORT` | Puerto HTTP | `3001` |
| `HOST` | Interfaz de escucha | `127.0.0.1` |
| `NODE_ENV` | Activa cookies Secure cuando vale `production`; requiere HTTPS | Desarrollo |
| `UPLOAD_DIR` | Directorio de documentos, relativo al directorio de ejecución o absoluto | `./uploads` desde `backend` |
| `CHROME_PATH` | Ejecutable Chrome/Chromium para pruebas de interfaz | Detección en ubicaciones comunes |
| `APP_BASE_URL` | Origen confiable de enlaces de correo; nunca se toma del encabezado Host | `http://127.0.0.1:3001` solo en desarrollo |
| `SMTP_HOST` | Servidor SMTP | Sin configurar |
| `SMTP_PORT` | Puerto SMTP | `587` |
| `SMTP_SECURE` | `true`: TLS directo (normalmente 465); `false`: STARTTLS obligatorio en servidores remotos | Según puerto |
| `SMTP_USER`, `SMTP_PASS` | Credenciales privadas de SMTP; necesarias para servidores remotos | Sin configurar |
| `MAIL_FROM` | Correo emisor autorizado, sin nombre ni encabezados adicionales | Sin configurar |

Esta versión utiliza las variables de la tabla; las configuraciones de proveedores anteriores se retiraron. No hay tareas periódicas. El login usa sesiones opacas, no JWT; no requiere una contraseña predeterminada ni un secreto de sesión incorporado al repositorio.

No desactivar la verificación de certificados de SMTP. Solo se admite SMTP sin TLS/autenticación para un servidor explícito de loopback fuera de producción, como el utilizado en las pruebas. `pnpm --dir backend mail:check` verifica conexión/TLS/autenticación sin enviar un correo; no certifica aceptación del remitente ni llegada al buzón.

El frontend usa `/api` en el mismo origen. No recibe contraseñas de PostgreSQL, claves de servicio ni una URL fija a `localhost`.
