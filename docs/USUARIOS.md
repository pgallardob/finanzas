# Usuarios: cuentas, borradores y autorizaciones verificadas

Usuarios es exclusivo del superadministrador. Administra cuentas de acceso, cargos, comunidades y unidades; no convierte contactos o empleados en usuarios ni copia personas, movimientos o valores entre comunidades. Crear una cuenta o restablecer una contraseña no envía correos desde este módulo.

La página comienza con **Usuarios registrados**: búsqueda por usuario, nombre o correo y filtro de estado, aplicados con **Filtrar** o Enter. El listado muestra **20 cuentas por página**, consultadas en el servidor; escribir por sí solo no vuelve a consultar. Cada fila tiene únicamente **Editar**. Las acciones sensibles quedan dentro de la ficha seleccionada, identificadas como administrativas, no como permisos del titular. Se retiró el enlace redundante **Ver usuarios**.

**Nueva cuenta** y **Privilegios por rol** quedan separados del listado. El editor global de privilegios comienza plegado; se abre desde su título o el botón de la cabecera, sin guardar cambios. Los residentes y administradores de comunidad no administran cuentas en este módulo; no se ampliaron sus cargos.

## Recorrido

1. Espere **Consulta verificada**, busque la cuenta y pulse **Filtrar** o Enter. Una coincidencia única abre automáticamente **esa cuenta**, con su usuario, correo y asignaciones; no conserva la ficha de una búsqueda anterior. Con varios resultados, elija **Editar** en la fila correcta. Sin resultados o al limpiar filtros, la ficha anterior se limpia y se oculta. **Nueva cuenta** abre un formulario vacío.
2. Para consultar o asignar unidades, seleccione la **Comunidad de trabajo** correspondiente. La ficha identifica expresamente las comunidades autorizadas de la cuenta; ese dato es distinto del contexto de trabajo. Si la comunidad de trabajo no está autorizada para ella, no se muestra su catálogo de unidades como si fuera una asignación: elija una comunidad autorizada o marque expresamente una nueva autorización. Buscar una cuenta no concede ni cambia comunidades automáticamente.
3. Busque comunidades autorizadas en grupos de diez; las selecciones de otras páginas se conservan. Las unidades se consultan en grupos de doce, con búsqueda por identificador/propietario/RUT, **Edificio o torre** y **Piso** registrados. Revise el estado antes de marcar. **Revisar unidades seleccionadas** permite consultar o retirar selecciones aunque estén fuera de la página visible.
4. Pulse **Guardar cuenta**: solo entonces se envían los cambios del formulario. Campos, cancelación, otras acciones y cambio de comunidad permanecen bloqueados mientras se confirma. Editar envía únicamente valores modificados; cambiar un nombre no reenvía cargo, activación ni autorizaciones antiguas.
5. Revise la confirmación persistente y la fila actualizada. Si el guardado tuvo éxito pero falló el refresco, el aviso conserva **Cuenta guardada** y pide actualizar, no volver a crearla. **Actualizar cuentas y asignaciones** y las búsquedas/páginas de unidades o comunidades conservan el borrador de esa misma cuenta. Cambiar la búsqueda o página de **cuentas** cierra la ficha anterior; si hay cambios sin guardar, exige confirmar su descarte. Cancelar conserva la cuenta, el borrador y los criterios que estaban aplicados.

Mientras se resuelve una búsqueda nueva, o si falla, no quedan visibles datos/asignaciones del usuario anterior. Tampoco se recuperan desde el antiguo UUID `edit` de la URL. Un intento de creación/restablecimiento pendiente debe revisarse antes de cambiar de cuenta; la búsqueda no borra su clave ni cambia credenciales.

Para dar de alta otra cuenta use **Nueva cuenta**; para modificar datos de una existente, **Editar**. El selector de cargo parte con **Seleccione una opción**, ordenado en español. Las comunidades y unidades se ordenan naturalmente. Cambiar de comunidad conserva la identidad de la cuenta abierta, pero requiere confirmar el descarte de cambios no guardados; no traslada el borrador a otra comunidad. La URL solo conserva el UUID de edición, nunca credenciales o valores del formulario, y no concede autorización.

## Usuario, cargo y comunidad no son lo mismo

| Dato | Qué identifica o concede |
| --- | --- |
| Usuario de acceso | Una cuenta única. Es el dato que debe usarse para ingresar, especialmente con correo compartido. |
| Cargo | Los privilegios de esa cuenta. Varias cuentas pueden tener el mismo cargo, sin compartir identidad ni comunidades. |
| Comunidad autorizada | La concesión guardada para el UUID de esa cuenta concreta. No se transfiere por coincidencia de correo o cargo. |
| Cargo solicitado en el registro | Una solicitud pendiente; confirmar el correo no la convierte en un cargo aprobado. |

Antes de asignar, verifique el **Usuario** que aparece bajo el nombre de la fila y abra esa misma cuenta. Marque la comunidad preparada, pulse **Guardar cuenta** y compruebe **Comunidades autorizadas** en la fila. Después ingrese con ese usuario exacto. Una cuenta creada por administración debe cambiar su contraseña inicial; no necesita otro autorregistro para activarse.

Si aparece **Sin comunidades asignadas**, compruebe primero qué cuenta inició sesión y compare su usuario con la fila a la que se concedió acceso. Una segunda cuenta puede tener una solicitud del mismo cargo pero ninguna concesión. No crear duplicados, copiar permisos o eliminar cuentas para resolver esa confusión. Si se quiere habilitar la cuenta de autorregistro existente, aprobar su solicitud verificada y asignar las comunidades expresamente a **esa cuenta**.

**Volver** y **Cerrar sesión** tienen botones visuales con fondo, borde, foco de teclado y área mínima de 44 px. Volver conserva el módulo de origen validado y, sin él, regresa al panel principal; Cerrar sesión utiliza el cierre autenticado existente. La única acción de la fila es compacta, con texto explícito y área de teclado/tacto de 44 px; no depende de íconos ambiguos.

## Estado de unidades y acceso de cuentas

Las tarjetas corresponden únicamente a la comunidad de trabajo y muestran el estado administrativo, la ocupación y oferta registradas, el propietario/RUT, el arrendatario vigente y hasta cinco asignaciones de otras cuentas individuales, con cantidad total cuando hay más. Una cuenta inactiva o sin autorización de esa comunidad se identifica como tal; su enlace conservado no se presenta como un acceso habilitado. El listado de cuentas resume hasta tres nombres de comunidades/unidades y muestra el total restante; la ficha conserva sus autorizaciones completas.

**Ocupación no es autorización:** una vivienda arrendada o habitada puede tener varias cuentas autorizadas. Asignarla a otra cuenta no reemplaza al propietario o arrendatario, no retira otros accesos ni la reserva de forma exclusiva. El acceso global del superadministrador tampoco reserva viviendas. Estas referencias administrativas no sustituyen una verificación legal de residencia.

Las unidades inactivas se muestran para informar, deshabilitadas para una asignación nueva. Las referencias inactivas o históricas que la cuenta ya tenía se pueden conservar o retirar expresamente. Si una unidad seleccionada se vuelve inactiva y se actualiza la consulta, se permite desmarcarla pero se impide guardarla como una concesión nueva. El servidor vuelve a validar el estado al guardar; no se borran y recrean todas las relaciones ni se modifican otras comunidades.

**Privilegios por rol** configura una política compartida por las comunidades **de esta instalación**, solo como superadministrador. No conecta instalaciones de otros clientes ni es necesario abrirlo para asignar una unidad. Es distinto de asignar un cargo a una cuenta; el reporte **Roles y permisos** sigue siendo de consulta. Vea el [recorrido y límites del editor](ROLE_PRIVILEGES.md).

## Cargos, activación y comunidades

- Solo superadministrador crea cuentas, modifica cargos y concede comunidades. El servidor vuelve a verificar su sesión y habilitación dentro de cada transacción de escritura; ocultar botones no sustituye esa autorización.
- Un administrador de comunidad activo requiere al menos una comunidad preparada. Desde su ficha, **Activar cuenta** abre un borrador: hay que revisar las comunidades y guardar su confirmación expresa; abrir la ficha no activa nada.
- El superadministrador tiene acceso global, no necesita asignaciones de comunidades. Elegir ese cargo exige una confirmación adicional antes de guardarlo. Cambiar temporalmente la selección de cargo no borra las comunidades del borrador.
- El último superadministrador habilitado no puede desactivarse ni degradarse. Una cuenta marcada activa pero suspendida no cuenta como reemplazo utilizable.
- La suspensión conserva la cuenta y sus relaciones, cierra sesiones y bloquea enlaces pendientes. Para un autorregistro sin correo confirmado se ofrece una suspensión explícita; editar solo su nombre no bloquea accidentalmente la confirmación de correo.
- Un autorregistro no puede activarse ni recibir un cargo privilegiado antes de confirmar su correo. Aprobar/rechazar utiliza la solicitud y permisos predefinidos del servidor; repetir una decisión ya aplicada no cambia otra vez el cargo ni revoca una sesión posterior. Permitir confirmación no activa la cuenta ni envía un mensaje; repetirlo no invalida un enlace nuevo.

## Contraseñas y respuestas inciertas

Las contraseñas iniciales y restablecidas deben cambiarse al ingresar. El diálogo identifica la cuenta por nombre/correo, mantiene la contraseña oculta y la limpia al cerrarse o confirmar. Escape y Cancelar no interrumpen una escritura en curso. Restablecer la propia contraseña o cambiar datos que revocan la sesión lleva nuevamente al ingreso.

Todos los campos de contraseña ofrecen un ojo accesible que no envía el formulario. El estado visible se revierte al restablecer el formulario, cerrar el diálogo o deshabilitar el campo. Los botones del cambio y del restablecimiento permanecen juntos horizontalmente en móvil y escritorio.

El éxito y las discrepancias se muestran en pantalla, no mediante alertas nativas. Después de un cambio personal o un restablecimiento propio, el aviso también aparece en la página de destino. Si el almacenamiento de sesión no permite conservar el código de resultado, el aviso permanece en la página actual con **Continuar**. Esto no guarda contraseñas ni elimina la confirmación previa necesaria para restablecer la clave propia.

| Situación | Resultado |
| --- | --- |
| Se pierde la respuesta de una creación | El navegador conserva una clave opaca por cuenta administradora/comunidad/intento. Reingresar los mismos datos y contraseña inicial confirma el mismo UUID, sin otra cuenta ni otra asignación. |
| La cuenta de ese intento cambió, se suspendió o cambió su contraseña inicial | Conflicto explícito; no se reactivan permisos, restauran contraseñas o reemplazan datos para hacer coincidir el reintento. |
| Se pierde la respuesta de un restablecimiento | Se conserva su propia clave por destinatario/contexto. Repetirla confirma el resultado original sin otro cambio de credenciales o cierre de sesiones posteriores. |
| El titular eligió una contraseña personal después del restablecimiento | Repetir la clave antigua devuelve un conflicto y nunca restaura la temporal anterior. |
| La contraseña cambió desde que se abrió el diálogo | Una confirmación nueva con esa versión antigua se rechaza; actualice y revise la cuenta. |
| Se inicia deliberadamente otra clave de restablecimiento | Es otra operación: cierra sesiones incluso si se eligió el mismo valor temporal. No debe usarse para resolver una respuesta incierta anterior. |
| El almacenamiento de sesión está bloqueado | La interfaz se detiene antes de enviar creación/restablecimiento. No guarda la contraseña ni reemplaza la clave con otra insegura en memoria. |

**Dar por revisado este intento** exige confirmar que se comprobó su resultado. Solo elimina la clave pendiente del navegador y limpia el formulario; no elimina cuentas, cambia contraseñas o revierte operaciones. Un error de validación posterior no demuestra que una solicitud anterior con la misma clave no se haya confirmado.

El almacenamiento de sesión contiene claves opacas de intento, el contexto existente y, después de un cambio confirmado, un código público de aviso de un solo uso. Nunca guarda nombres, correos, contraseñas, verificadores o contenido de formularios. Los identificadores internos no se muestran como nombres de personas. Las solicitudes, el contexto y las referencias privadas conservan sus UUID reales.

## Contrato y comprobación

Se mantienen los cinco cargos, scrypt, sus privilegios y las rutas de escritura. Se agregan lecturas paginadas del directorio, las unidades y una cuenta individual; el `GET /users` anterior se conserva por compatibilidad, pero esta pantalla no lo descarga. El usuario único utiliza el esquema **9**, ya aplicado en esta instalación; no volver a migrar para editar cuentas. Las claves HTTP son opcionales por compatibilidad de API, pero la interfaz las conserva para creación y restablecimiento. Las actualizaciones iguales de perfil/asignaciones son de un solo efecto; una contraseña temporal idéntica sin clave no vuelve a reescribir su verificador.

Los límites de pantalla evitan dibujar catálogos completos, pero no certifican capacidad o latencia de producción. El modelo existente mantiene un edificio configurado por comunidad y un máximo de 10.000 unidades por catálogo; estos cambios no crean un modelo nuevo de múltiples edificios ni aumentan ese máximo. Las cantidades totales son las devueltas por la consulta, no datos de demostración agregados a la instalación real.

La traza de un restablecimiento con clave conserva únicamente destinatario y versión resultante en la auditoría central existente. Se confirma en la misma transacción que el cambio y la revocación, sin guardar contraseñas, verificadores o sus resúmenes. La auditoría anterior no se reescribe.

La corrección de identidad del filtro aprobó **19/19** comprobaciones enfocadas: seis nuevas de cambio de cuenta/asignaciones, paginación y conservación de datos guardados, protección de borradores/errores/concurrencia y las 25 páginas. Las pruebas anteriores de escala usan 500 cuentas adicionales y 1.000 departamentos exclusivamente en una base aislada. La evidencia exacta y sus límites están en la estrategia de pruebas; no se afirma una nueva suite completa ni una prueba de carga de producción.

Las pruebas usan PGlite y Chrome aislados. La evidencia y los límites respecto de la suite completa y de la revisión autenticada real están en [testing-strategy.md](testing-strategy.md). No crear cuentas, restablecer credenciales o cambiar asignaciones reales para comprobar el módulo sin una solicitud explícita del usuario.

Vea el [contrato HTTP](api-spec.md#usuarios-cuentas-y-operaciones-repetibles) y la [matriz de permisos](roles-permissions.md).
