# Instalaciones independientes por cliente

Cada instalación utiliza su propia base PostgreSQL, configuración privada y superadministrador creado por su responsable. El código es común; no existe una cuenta universal del desarrollador ni acceso entre clientes.

## Datos existentes

No ejecutar `db:setup`, bootstrap, semillas o migraciones para arrancar una base ya configurada. Conservar UUID, contraseñas, cargos, asignaciones y movimientos. Las actualizaciones requieren un procedimiento revisado y autorización propia.

## Actualización de la copia actual

Esta entrega utiliza el esquema **10**, que incluye el acceso por usuario incorporado en la versión 9 y el catálogo ampliado de estados de unidad. La instalación publicada ya fue verificada con ese esquema; iniciar o desplegar esta corrección de interfaz no requiere migrar datos, crear cuentas o repetir bootstrap. En otra instalación, comprobar primero `/api/health` y seguir un procedimiento de actualización revisado, con respaldo y autorización propios.

## Perfil gratuito de esta entrega

Frontend y API se sirven desde el mismo origen HTTPS de Render, con datos en Neon. `DOCUMENT_STORAGE_MODE=emit-only` permite generar y descargar PDFs sin archivar adjuntos ni certificados de firma propios en el servidor. La firma autofirmada del sistema no acredita identidad legal externa.

El [Blueprint](../render.yaml) declara solamente un servicio Free; las credenciales se configuran privadamente mediante `sync: false`. No hay discos, bases nuevas o tareas automáticas de migración. Los límites, suspensión por inactividad y ausencia de SLA del plan gratuito siguen vigentes.

## Operación segura

Utilizar un usuario SQL técnico sin privilegios globales o membresías administrativas, no el administrador del proveedor. Los permisos sobre objetos se limitan a esta instalación. El superadministrador de la aplicación y el usuario SQL son identidades diferentes.

No incluir conexiones, claves, archivos bancarios, documentos personales o respaldos en Git. Preparar recuperación de la base y custodiar secretos fuera del repositorio. Ver [configuración de Render](../deploy/RENDER.md), [instalación privada alternativa](../deploy/INSTALL.md) y [verificaciones](PRODUCTION_READINESS.md).
