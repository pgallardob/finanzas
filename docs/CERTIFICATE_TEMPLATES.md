# Formatos comunes de certificados

**Alcance:** emisión de documentos generados, no carga obligatoria de un PDF. Los dos certificados legales son comunes a todas las comunidades; cambian su logo, identificación, responsable y datos del solicitante/unidad. Desde el 27 de noviembre el catálogo incluye además los comprobantes financieros y la constancia de pago aprobado, sin convertirlos en certificados legales.

**Estado:** formatos implementados en PDF, versión común `cl-certificates-2026-11-v1`. La ampliación aditiva **8** fue autorizada y activada con respaldo nuevo y preservación de los datos anteriores. Las tablas se crearon vacías durante esa activación: los datos reales de emisión/solicitante para certificados deben verificarse desde Administración, no inventarse o deducirse de una cuenta de acceso. Los comprobantes financieros usan sus registros existentes sin esa ficha fiscal. Vea el [recorrido de configuración y descarga](CERTIFICADOS.md).

## Residencia

La residencia acredita dónde vive la persona, tanto si es propietaria como arrendataria. No acredita dominio ni se deduce de tener una cuenta, acceso a una unidad o de figurar como propietario de un inmueble arrendado.

> **CERTIFICADO DE RESIDENCIA**  
> [LOGO DE LA COMUNIDAD]  
> [NOMBRE DE LA COMUNIDAD / CONDOMINIO]  
> RUT: [RUT DE LA COMUNIDAD]  
> Dirección: [DIRECCIÓN DE LA COMUNIDAD]
>
> Por medio del presente documento, la Administración de [NOMBRE DE LA COMUNIDAD / CONDOMINIO] certifica que don/doña [NOMBRE Y APELLIDOS DEL SOLICITANTE], cédula de identidad / RUT N.º [RUT DEL SOLICITANTE], reside en la unidad [NÚMERO O IDENTIFICACIÓN DE LA UNIDAD], perteneciente a esta comunidad, ubicada en [DIRECCIÓN DE LA COMUNIDAD].
>
> Se extiende el presente certificado para acreditar su residencia en la comunidad antes individualizada.
>
> Se deja constancia de que este certificado se emite a petición expresa del interesado, para los fines que estime convenientes.
>
> En [COMUNA / CIUDAD], a [DÍA] de [MES] de [AÑO].
>
> **FIRMA DEL SISTEMA** — o firma electrónica con certificado propio configurado  
> [NOMBRE Y APELLIDOS DEL RESPONSABLE]  
> RUT: [RUT DEL RESPONSABLE]  
> Cargo: [ADMINISTRADOR / REPRESENTANTE DE LA COMUNIDAD]  
> [QR CON LA FICHA DE LA COMUNIDAD] · Código: [REFERENCIA DEL DOCUMENTO]  
> [TITULAR Y HUELLA DEL CERTIFICADO / FECHA DE FIRMA, CUANDO ESTÁ FIRMADO]  
> Certificado autofirmado del sistema, cuando no existe certificado propio activo. Compruebe la firma en el PDF original.  
> [NOMBRE DE LA COMUNIDAD / CONDOMINIO]

## Situación de deuda

Informa los saldos registrados de una unidad autorizada a una fecha de corte. Requiere identidad verificada y permiso del tipo, pero no afirmar que el solicitante vive allí; un propietario no residente también puede solicitarlo. No convierte la deuda de una unidad en una obligación personal del arrendatario ni determina responsabilidades de un contrato de arriendo.

> **CERTIFICADO DE SITUACIÓN DE DEUDA**  
> [LOGO DE LA COMUNIDAD]  
> [NOMBRE DE LA COMUNIDAD / CONDOMINIO]  
> RUT: [RUT DE LA COMUNIDAD]  
> Dirección: [DIRECCIÓN DE LA COMUNIDAD]
>
> Por medio del presente documento, la Administración de [NOMBRE DE LA COMUNIDAD / CONDOMINIO], a petición de don/doña [NOMBRE Y APELLIDOS DEL SOLICITANTE], cédula de identidad / RUT N.º [RUT DEL SOLICITANTE], informa que la unidad [NÚMERO O IDENTIFICACIÓN DE LA UNIDAD], ubicada en [DIRECCIÓN DE LA COMUNIDAD], presenta la siguiente situación según los registros del sistema al [FECHA DE CORTE]:
>
> Saldo pendiente registrado: $[SALDO PENDIENTE] pesos chilenos.  
> Del saldo anterior, monto vencido: $[SALDO VENCIDO] pesos chilenos.  
> Del saldo anterior, monto aún no vencido: $[SALDO NO VENCIDO] pesos chilenos.
>
> [SI EL SALDO PENDIENTE VERIFICADO ES CERO: A la fecha de corte indicada, la unidad no registra saldo pendiente en el sistema.]
>
> Los saldos consideran los abonos asignados a cobros mediante pagos aprobados y no eliminados registrados al momento de la consulta. El monto vencido forma parte del saldo pendiente; no se suma nuevamente a él. Este documento informa la situación de la unidad y no atribuye al solicitante una obligación personal por su calidad de residente o arrendatario.
>
> Se extiende a petición expresa del interesado, para los fines que estime convenientes.
>
> En [COMUNA / CIUDAD], a [DÍA] de [MES] de [AÑO].
>
> **FIRMA DEL SISTEMA** — o firma electrónica con certificado propio configurado  
> [NOMBRE Y APELLIDOS DEL RESPONSABLE]  
> RUT: [RUT DEL RESPONSABLE]  
> Cargo: [ADMINISTRADOR / REPRESENTANTE DE LA COMUNIDAD]  
> [QR CON LA FICHA DE LA COMUNIDAD] · Código: [REFERENCIA DEL DOCUMENTO]  
> [TITULAR Y HUELLA DEL CERTIFICADO / FECHA DE FIRMA, CUANDO ESTÁ FIRMADO]  
> Certificado autofirmado del sistema, cuando no existe certificado propio activo. Compruebe la firma en el PDF original.  
> [NOMBRE DE LA COMUNIDAD / CONDOMINIO]

## Comprobantes y constancia de pago

Los formatos administrativos profesionales utilizan la misma familia visual de cabecera, recuadros, tipografía Unicode y pie/numeración. No requieren ficha fiscal de certificados ni agregan automáticamente su firma o QR legal.

| Documento | Contenido / límite |
| --- | --- |
| Comprobante de registro de pago | Comunidad, unidad, fecha, medio, referencia, monto, estado, asignaciones y anticipo. Un estado pendiente no acredita aprobación. |
| Constancia de pago aprobado | Identifica ese movimiento y confirma su aprobación actual, con monto/asignaciones/alcance. No afirma quién ordenó la transferencia ni ausencia de otras deudas. |
| Comprobante de registro de egreso | Comunidad, proveedor/RUT, categoría/concepto, fecha, monto y estado del egreso. Se consulta por RUT del proveedor con permiso financiero. |

Los adjuntos bancarios y documentos firmados anteriores se conservan por separado e intactos. Las constancias no se generan para pagos pendientes, rechazados o eliminados. Elegir otro tipo o una referencia no genera un PDF hasta la acción expresa. Vea el [recorrido del catálogo](CERTIFICADOS.md#tipos-del-catálogo).

## Reglas de completado de certificados

- Los corchetes de esta especificación no deben llegar a un certificado emitido. Un dato requerido ausente, una consulta fallida o una identidad/vinculación sin verificar deben bloquear la emisión; no convertirse en un RUT inventado, una deuda cero o una afirmación de residencia.
- El saldo pendiente proviene de `charge_balances.balance`, sin cambiar fórmulas o redondeos. Vencido significa saldo positivo con `due_date < as_of`; un vencimiento en la propia fecha de corte aún no está vencido. `as_of` debe obtenerse de la base, como ya hace Morosidad, no del reloj o monto enviado por el navegador.
- La consulta financiera debe usar un mismo contexto de comunidad/unidad y una instantánea coherente con su corte. No se infieren documentos históricos usando saldos actuales ni se reutiliza un PDF con datos personales de otra persona.
- Propietarios, arrendatarios y cuentas de acceso siguen separados. La identidad del solicitante y su residencia deben estar vinculadas y verificadas explícitamente; no se emparejan por coincidencia de nombre o correo.
- Los textos/estructura son globales. Cada comunidad configura sus datos reales y logo, no un formato alternativo que cambie la finalidad del certificado.
- El logo provisional está incluido en `frontend/img/community-logo-default.svg` y la interfaz lo obtiene desde `/img/community-logo-default.svg`, sin cargarlo como adjunto ni depender de almacenamiento privado. La URL anterior `/assets/community-logo-default.svg` conserva compatibilidad con el mismo archivo. Es una marca genérica, no un sello, firma ni prueba de autorización. Una imagen de firma no debe presentarse como una firma digital criptográfica.
- La preparación de [firma electrónica](FIRMAS_ELECTRONICAS.md) conserva los registros, documentos, permisos y relaciones existentes y no añade DDL. No crea usuarios, residencias o datos operativos. La presentación común no muestra avisos o marcas de agua de demostración; los identificadores existentes se conservan sin convertirlos en cédulas legales. El sello identifica al sistema como autofirmado, no como firma contratada/acreditada. El QR contiene la ficha del emisor, no datos particulares o saldos del solicitante.
