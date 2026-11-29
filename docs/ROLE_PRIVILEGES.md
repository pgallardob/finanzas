# Privilegios globales por rol

El superadministrador configura los privilegios en **Usuarios y permisos → Privilegios por rol**, mediante el botón de la cabecera o el panel desplegable del mismo nombre, debajo del formulario de cuenta. Comienza plegado para priorizar el listado **Usuarios registrados** y la asignación individual de accesos. Abrirlo no guarda cambios. Hay una sola configuración por rol: se aplica por igual en todas las comunidades. No se crean cargos nuevos ni variantes por comunidad.

No necesita elegir una comunidad para abrir esta administración global. La selección de comunidad en Usuarios se utiliza para consultar/asignar unidades; sin ella, esas operaciones permanecen deshabilitadas y no se presenta un listado vacío como si la cuenta careciera de asignaciones.

## Configurar un rol

1. Abra **Privilegios por rol**, espere la consulta verificada y seleccione un rol. El selector parte con **Seleccione una opción**, ordenado en español. Elegir un cargo o marcar casillas no guarda nada.
2. Revise las casillas vigentes, las restricciones y la cantidad de cuentas del cargo. Las casillas solo preparan un borrador; debajo se enumeran los privilegios que se habilitarán o quitarán.
3. Pulse **Guardar privilegios** y confirme que el cambio será global para las cuentas actuales y futuras del rol, no solo para la comunidad seleccionada.
4. Espere la confirmación. La aplicación cierra las sesiones de ese cargo para que el próximo ingreso utilice la configuración vigente. La sesión del superadministrador y los otros roles no se alteran.

**Asignar un rol a una cuenta** y **configurar los privilegios del rol** son acciones distintas. El formulario Nueva cuenta/Editar conserva esa asignación individual; este panel cambia la definición compartida del cargo.

## Límites protegidos

| Límite | Regla |
| --- | --- |
| Superadministrador | Acceso total protegido y de consulta en este editor; no puede perder la administración modificando sus casillas. |
| Cuentas, cargos, comunidades y privilegios | Administración exclusiva del superadministrador. No puede concederse a otro rol mediante una casilla. |
| Usuario residente | Solo privilegios de su portal y documentos permitidos; nunca recibe directorios, finanzas generales o fichas de personal de otras unidades. |
| Comunidades/unidades | Sus asignaciones no cambian al guardar un rol. Un privilegio no autoriza una comunidad no asignada ni transfiere registros. |
| Gastos Comunes | Cargar/modificar importes sigue siendo exclusivo del superadministrador. Gestionar pagos/egresos no elimina esa restricción. |
| Dependencias | Gestión requiere consulta del recurso; registrar pagos también requiere consultar unidades. El catálogo explica lo necesario y el servidor rechaza combinaciones incompletas. |

Algunos permisos abarcan los datos relacionados necesarios de su módulo: por ejemplo, finanzas consulta unidades y contactos asociados a los movimientos. Adjuntar documentos no concede lectura de archivos ajenos. La auditoría respeta su límite por cargo y los permisos de consulta de los recursos; quitar Personal también impide recuperar datos laborales mediante auditoría.

## Borradores, errores y concurrencia

- **Actualizar privilegios** conserva un borrador válido. Si otro administrador guardó una versión nueva, no lo combina ni lo aplica automáticamente: el guardado queda bloqueado hasta revisar/descartar el borrador y usar la configuración verificada.
- **Descartar cambios** solo modifica el formulario, nunca la base. Cambiar de rol con un borrador exige confirmar que se descartará.
- Mientras guarda, se bloquean el selector, casillas, otras acciones y el cambio de comunidad. El borrador de una cuenta individual se conserva.
- Una respuesta perdida no invita a cambiar de intento: repetir los mismos privilegios confirma el estado si ya coincide, sin otra auditoría o cierre de sesiones. Si el estado cambió a otra configuración, la versión obsoleta se rechaza en lugar de restaurar el borrador antiguo.
- Carga fallida o respuesta incompleta no equivalen a «sin privilegios»: se informa el problema y se bloquea Guardar hasta verificar. Perder autorización limpia los datos administrativos de la vista.

El servidor comprueba superadministrador, contraseña vigente, sesión, CSRF, catálogo y versión. Cambios, revocación de sesiones y auditoría se confirman en la misma transacción; un fallo tardío revierte todo. La traza contiene permisos y cantidades, no contraseñas, tokens ni archivos privados.

## Persistencia y datos reales

Se utilizan las tablas existentes de roles, privilegios, sesiones y auditoría; no hay tablas nuevas ni migración de datos. La inicialización del esquema entrega privilegios por defecto **solo a roles recién creados**: repetirla no repone permisos que el superadministrador quitó. No se ejecuta inicialización ni se modifica una política al abrir el panel o iniciar el servidor.

La implementación y sus pruebas no modifican privilegios reales. En la aplicación real el cambio solo ocurre cuando el superadministrador elige sus casillas y confirma **Guardar privilegios**. Quitar privilegios impide nuevas solicitudes; no puede retirar información que una sesión ya había descargado legítimamente.

La matriz específica aprobó **21/21** casos y las regresiones relacionadas suman **154 comprobaciones enfocadas** en cinco lotes; además aprobaron 32 vistas con estilos reales. No es una nueva suite completa de los 330 casos definidos ni una modificación de privilegios reales.

Vea el [contrato HTTP](api-spec.md#privilegios-globales-por-rol), la [guía de Usuarios](USUARIOS.md) y la [evidencia de pruebas](testing-strategy.md).
