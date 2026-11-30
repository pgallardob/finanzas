# Registrar y revisar pagos recibidos

**Pagos** permite a tesorería y administración registrar pagos ya recibidos y revisar los informados por residentes. La aplicación no cobra tarjetas, recibe dinero en una cuenta propia ni ejecuta transferencias bancarias.

## Persistencia y archivos

**Guardar un pago actualiza la base de datos.** El movimiento no existe solo mientras el formulario está abierto: después de confirmar el guardado puede consultarse otra vez, incluso desde una sesión nueva, con los permisos correspondientes.

El modo `emit-only` limita el almacenamiento de archivos, no los registros financieros. En la instalación publicada, los pagos, egresos y liquidaciones se guardan en Neon; no requieren adjuntar un comprobante para persistir. Los PDF generados se descargan sin archivarse en el servidor. Los adjuntos nuevos no están disponibles en esta modalidad.

**Pendiente no significa temporal:** el pago ya está guardado, pero sus asignaciones solo descuentan deuda después de **Aprobar**. Cambiar de pantalla, generar un PDF o descargarlo no aprueba ni elimina un pago.

## Recorrido de tesorería

1. Seleccione la comunidad autorizada y abra **Pagos**. Busque por **RUT del propietario** —con o sin puntos y guion—, unidad o nombre. El filtro de RUT busca subcadenas en los pagos cargados; no modifica ni fusiona identidades.
2. Para localizar pagos de unidades morosas, elija **Morosidad de la unidad → Moroso: con deuda vencida**. **Estado del pago** conserva Pendiente, Aprobado y Rechazado: un abono aprobado puede dejar deuda vencida.
3. Abra **Nuevo Pago**, o desde **Morosidad → Ver detalle → Registrar pago recibido**. Este último recorrido prepara la unidad y su saldo vencido actualizado; no guarda ni aprueba nada al navegar. La intención se consume para no reabrir el formulario al recargar.
4. Indique fecha, medio, monto recibido, referencia y cobros asociados. Puede abonar parcialmente o dejar un anticipo sin asignar. Un RUT exacto con una única unidad disponible permite preparar esa unidad, pero no crea un pago automáticamente.
5. **Guardar** crea un pago pendiente. Revise la evidencia y use **Aprobar** en el listado para que sus asignaciones descuenten deuda. **Rechazar** exige un motivo y no reduce saldos.

El filtro de morosidad describe la deuda **actual de la unidad**, no la situación histórica del día de pago. Pagos lista movimientos existentes: una unidad morosa sin pagos se localiza en Morosidad, no como un pago inexistente.

## Quién puede operar

| Cuenta con la configuración de referencia | Dónde | Alcance |
| --- | --- | --- |
| Superadministrador, administrador de comunidad y tesorero | Pagos; acceso desde Morosidad | Registrar y revisar en una comunidad autorizada; aprobar/rechazar. |
| Usuario/residente | Mi cuenta → Informar un pago | Solo unidades concedidas; siempre pendiente de revisión administrativa. |
| Secretario | Sin acceso financiero de referencia | No registra ni aprueba pagos. |

Los privilegios vigentes son los del servidor y del [panel de roles](ROLE_PRIVILEGES.md); la navegación no los amplía. Ser propietario/contacto no concede una cuenta ni unidades automáticamente.

## Ver, editar y emitir comprobantes

- **Ver/Editar** abren inmediatamente con un mensaje de carga. Editar reúne pago, asignaciones y saldos en una consulta de contenido; **Guardar** permanece bloqueado hasta verificarla. Una respuesta tardía no rellena un formulario cerrado. No se oculta la latencia real con una copia antigua.
- Una edición incidental conserva los UUID/importes de asignaciones. Solo cambiar monto o selección solicita una redistribución. Una unidad histórica puede conservarse para ese pago, no ofrecerse como nueva.
- **Ver comprobante** genera un PDF profesional del registro: comunidad, unidad, propietario/RUT actual registrado, fecha, medio, referencia, estado, montos, anticipos y cobros asociados. Los saldos son del corte actual, no una reconstrucción histórica.
- **Constancia de pago aprobado** respalda la aprobación vigente del movimiento. Aparece solo para aprobados y el servidor lo comprueba de nuevo; no identifica al ordenante bancario ni afirma que se cancelaron todas las deudas. También se ofrece en Mi cuenta para pagos informados por la propia cuenta y en el catálogo de documentos por RUT autorizado.
- **Adjunto bancario original**, cuando el archivo está disponible en una instalación con almacenamiento completo, conserva sus bytes y formato. En `emit-only` no se cargan ni descargan adjuntos archivados; las referencias históricas no se borran. El PDF de la aplicación se entrega por separado, no sustituye un original ni acredita una operación bancaria ejecutada por el sistema.

## Respuestas perdidas

Durante el guardado se bloquean formulario y cierre. Si no se confirma el resultado, reintente **el mismo guardado**; no registre otro pago. La clave opaca se conserva por cuenta/comunidad/pestaña, no el formulario ni credenciales. Si el almacenamiento está bloqueado, no se envía la creación. Dar un intento por revisado no borra ni cancela un movimiento.

Contrato: [API vigente](api-spec.md). Avisos al deudor: [Morosidad](MOROSIDAD.md). Evidencia y límites: [pruebas](testing-strategy.md).
