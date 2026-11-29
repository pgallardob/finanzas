# Arquitectura vigente

El mismo servidor Express entrega el frontend y la API. PostgreSQL/Neon conserva los datos y el disco privado conserva los documentos; la autenticación y autorización se implementan en el backend.

**Entrega comercial adoptada:** el mismo producto se instala por separado para cada comunidad cliente, con base, credenciales SQL, documentos, firmas y configuración privados propios. El superadmin conserva sus privilegios dentro de su instalación; no es una cuenta del desarrollador que atraviese clientes. El paquete portable y sus límites se describen en [instalación independiente](CLIENT_INSTALLATION.md). No se implementa una plataforma SaaS de dueños independientes con la autorización global actual.

El acceso usa usuario único y contraseña; el UUID interno permanece como identidad estable y el correo como contacto verificable, incluso cuando se comparte. La copia real ya utiliza 9, activado el 26 de noviembre con autorización, respaldo mínimo verificado y datos/privilegios intactos; no se migra automáticamente al iniciar. [Contrato de acceso](api-spec.md#autenticación-y-permisos).

## Recorrido de una solicitud

La [navegación entre módulos](NAVIGATION.md) transmite un contexto de regreso local y acotado mediante el helper de `frontend/js/shared.js`. Las páginas marcan sus enlaces de regreso con `data-module-back`; `auth.js` expone una comprobación de permiso de página utilizando la sesión y comunidades ya consultadas. No se crea otra caché de privilegios ni una autorización basada en URL: los controles de backend que siguen se mantienen intactos.

```text
Navegador: frontend/*.html y frontend/js/
  → Express: backend/scr/app.ts
  → Sesión, CSRF, permisos y comunidad autorizada (v6)
  → Rutas/controladores → servicios → transacción en un solo esquema de negocio
```

Las rutas públicas de autenticación tienen controles propios. Las rutas privadas verifican permisos en el servidor; el portal y las descargas también comprueban la unidad, titularidad o finalidad del documento. Ocultar un botón no concede ni sustituye autorización.

Las páginas HTML se registran explícitamente en `app.ts`; no se publica todo el directorio del frontend mediante un servidor estático genérico. Primero se decodifica y normaliza la ruta para aplicar los mismos controles a sus variantes; los accesos permitidos se redirigen a la URL canónica conservando la consulta. Un HTML no registrado devuelve `404` y una ruta mal codificada devuelve `400`. Solo `css/` y `js/` se sirven como directorios estáticos; Chart.js mantiene su ruta explícita.

## Responsabilidades

| Ruta | Responsabilidad |
| --- | --- |
| `backend/scr/server.ts` | Inicia el servidor y coordina su cierre |
| `backend/scr/app.ts` | Compone middleware, API, páginas protegidas y archivos privados |
| `backend/scr/auth/` | Contraseñas, sesiones revocables, CSRF, enlaces de correo y cola SMTP |
| `backend/scr/routes/`, `controllers/` | Entrada HTTP y delegación a servicios |
| `backend/scr/services/` | Validación, alcance de datos, reglas financieras y transacciones |
| `backend/scr/config/database.ts`, `communityScope.ts` | Pool, contexto de comunidad/actor por transacción y acceso central separado |
| `backend/scr/services/communityAccessService.ts`, `communityProvisioningService.ts` | Asignaciones autorizadas y preparación desde DDL canónico sin copiar datos operativos |
| `schema.sql` | Esquema/actualizaciones y fuente canónica de estructura para preparar comunidades; debe acompañar al runtime |
| `frontend/` | Páginas y JavaScript sin framework; cliente HTTP del mismo origen |
| `frontend/js/footer.js`, `frontend/css/footer.css` | Pie compartido fijo en las 23 pantallas, con altura y espacio inferior adaptables; sin dependencias de rol o API |

Las transacciones financieras validan cobros/pagos con el mismo cliente y bloqueo por propiedad. Los detalles e invariantes están en [database.md](database.md); las rutas y respuestas, en [api-spec.md](api-spec.md).

La [configuración de comunidad](COMMUNITY_SETUP.md) prepara un catálogo a partir de cantidades manuales del superadmin. Los contactos, la propiedad legal, el uso y las cuentas siguen separados. Los arrendamientos usan `tenant_history` y las bajas conservan `person_archives`.

La [independencia de esquema 6](COMMUNITY_ISOLATION.md) mantiene solo identidad, roles, registro y autorizaciones centrales; las tablas, referencias, saldos, auditoría y documentos de negocio son locales. Cada solicitud selecciona una comunidad autorizada y cada pestaña conserva su contexto. El registro no crea inventario; la preparación explícita usa únicamente estructura canónica y cantidades propias. Nunca se cambia `is_current` al seleccionar una pestaña. Neon ya usa 6; la actualización no preparó comunidades adicionales ni creó datos de ejemplo.

El [footer común](FOOTER.md) conserva el crédito personalizado y queda al borde inferior sin cubrir controles. Se renderiza sin consultar API; cuando existe un contexto autorizado, AppAuth añade únicamente el nombre de esa comunidad. Las pantallas públicas usan el nombre genérico, no el de otra comunidad.

## Documentos y correo

- Los binarios están en `UPLOAD_DIR` o `backend/uploads/`, no en Neon. `files` guarda sus metadatos; cada descarga requiere autorización. El respaldo de la base no incluye los documentos.
- Nodemailer entrega verificación y recuperación al SMTP configurado. La cola actual es local y en memoria; aceptar una solicitud no confirma entrega al buzón y un cierre abrupto puede perder trabajos pendientes.
- `backend/.env` contiene configuración privada y está excluido de Git. El navegador nunca recibe credenciales SQL ni SMTP.

## Desarrollo y verificación

`backend/scr/` es el nombre real del directorio fuente. La compilación genera `backend/dist/`; no incluye `backend/tests/`. Las pruebas levantan PostgreSQL embebido, HTTP, SMTP/TCP y Chrome aislados, sin usar Neon como destino. Ver [testing-strategy.md](testing-strategy.md).

La publicación y los procesos todavía no implementados se clasifican en [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md). Los planes e informes históricos fueron consolidados para no presentar versiones o recuentos antiguos como instrucciones vigentes.
