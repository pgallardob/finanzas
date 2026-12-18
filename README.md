# Administrador Condominio

Aplicación de administración de comunidades con backend Express/TypeScript, frontend JavaScript y PostgreSQL. Incluye comunidades y unidades, personas, cobros, pagos, morosidad, egresos, personal, liquidaciones, reportes, usuarios y documentos.

Esta publicación contiene las fuentes e insumos necesarios para compilar, ejecutar y distribuir el producto. No incluye datos de clientes, contraseñas, pruebas, demostraciones, capturas, informes de revisión, copias ni notas operativas internas. Los archivos privados de una instalación nunca se sustituyen por los del repositorio.

## Requisitos

- Node.js 22 o superior y `pnpm` 10.33.0, según `backend/package.json`.
- PostgreSQL compatible con el esquema 10.
- Configuración privada de conexión y correo, cuando se utilice el envío de mensajes.

## Compilar y ejecutar

Desde la raíz:

```sh
pnpm --dir backend install --frozen-lockfile
pnpm --dir backend typecheck
pnpm --dir backend build:css
pnpm --dir backend build
pnpm --dir backend start
```

Configure `backend/.env` de forma privada antes de ejecutar. El servidor local utiliza el puerto configurado; no reutilice un puerto ocupado por otro sistema. `/ping` comprueba el servidor y `/api/health` la conexión y versión del esquema.

**No ejecute preparación, semillas, bootstrap o migraciones para arrancar una instalación que ya contiene datos.** Una primera instalación y una actualización son operaciones diferentes. Consulte [instalación y actualización](deploy/INSTALL.md).

## Acceso y permisos

Los permisos se comprueban en el servidor. Usuario de acceso, cargo, comunidad autorizada, unidad, propietario y residente son relaciones distintas. Una pestaña trabaja con una sola comunidad y el portal solo muestra las unidades y operaciones expresamente autorizadas para su cuenta.

La interfaz conserva las funciones operativas y utiliza composiciones por tarea: directorio de entrada, registros para cotejar movimientos y formularios para actuar. La presentación no concede permisos, altera importes ni ejecuta pagos bancarios.

## Datos y documentos

- Solo las asignaciones de pagos aprobados y no eliminados reducen la deuda.
- Los importes son pesos chilenos enteros; los estados contables se derivan de los registros.
- El modo `emit-only` permite emitir y descargar PDF generados, pero no cargar adjuntos, archivarlos o custodiar certificados privados de firma.
- El modo completo requiere almacenamiento privado persistente y configuración expresamente preparada.
- El certificado autofirmado del sistema no se declara firma electrónica avanzada ni acredita por sí solo la identidad legal de una persona.

El [manual de uso PDF](frontend/manual/condominio-manual-de-uso.pdf) se incluye como recurso del producto y está disponible desde ingreso, inicio y Mi cuenta. La API sirve únicamente su ruta pública fija; no expone un directorio de documentos privados.

## Distribución e instalación

`client:package` prepara una entrega compilada mediante un inventario explícito de archivos y exige `--out` con una carpeta nueva fuera del repositorio. Incluye el verificador, las licencias, el manual y una plantilla sin credenciales. No incluye dependencias instaladas ni datos de una comunidad. Siga [INSTALL.md](deploy/INSTALL.md) para configurar el paquete resultante.

El [lanzador de Windows](desktop/README.md) abre una instalación web autorizada; no contiene una base de datos ni funciona como servidor sin conexión.

## Render

`render.yaml` describe un servicio Free con despliegue manual y secretos suministrados privadamente. Publicar código y desplegarlo son operaciones distintas; compruebe siempre la rama vinculada y los controles reales del proveedor antes de publicar cambios.

## Licencias

Conserve la [licencia de las fuentes Noto Sans](backend/assets/fonts/LICENSE) y las licencias de [Bootstrap Icons](frontend/css/vendor/BOOTSTRAP-ICONS-LICENSE.txt) y [Tailwind CSS](frontend/css/vendor/TAILWIND-LICENSE.txt). Los créditos humanos existentes de la aplicación se mantienen.
