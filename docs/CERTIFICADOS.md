# Elegir, emitir y descargar certificados y comprobantes

**Ingrese el RUT, elija el tipo de documento en el selector visible y pulse Continuar.** Después emita el documento elegido o abra su vista previa para imprimir/descargar. El sistema utiliza los registros autorizados; no busca PDFs archivados ni exige cargar un archivo o completar datos administrativos en este trámite.

## Obtener un documento

1. Abra **Certificados** desde el menú o su portal, dentro de su comunidad autorizada.
2. Ingrese su RUT y elija **Documento a emitir**. Se admiten puntos/guion o solo números y dígito verificador; `k` también se reconoce. El catálogo comienza en **Seleccione una opción** y se ordena naturalmente; no depende de tener un PDF anterior o una ficha de emisor ya completada.
3. Pulse **Continuar** para verificar el RUT y las referencias del tipo elegido. Si hay varias unidades o movimientos, márquelos mediante las opciones individuales: no se elige el primero automáticamente. Si hay exactamente uno, la referencia queda identificada expresamente en pantalla.
4. Pulse **Emitir y descargar PDF**. Se genera únicamente el documento elegido. Cambiar el RUT/tipo, consultar referencias o elegir un movimiento **no genera ni descarga PDF alguno**.
5. **Vista previa** genera únicamente ese PDF y abre el visor privado con **Imprimir/Descargar/Cerrar**. Descargar o imprimir desde el visor reutiliza los mismos bytes, sin otra emisión ni firma.

Hay **un único selector de tipos**, visible desde el inicio, una descarga y una vista previa opcional. Solo cuando es necesario se pide elegir la unidad/movimiento, no datos personales adicionales. Antes de emitir, repetir una consulta conserva una referencia todavía válida; cambiar RUT/tipo limpia personas/referencias anteriores y cierra la vista previa. El tipo elegido puede conservarse al editar el RUT: es un dato de presentación, no autorización ni una referencia personal.

### Después de emitir

Cada consulta prepara un documento. Tras verificar el PDF e iniciar su descarga, el trámite vuelve al inicio: RUT vacío, selector en **Seleccione una opción**, sin persona, unidades o movimientos anteriores y con foco en el RUT. Conserva el catálogo, la comunidad, la sesión y un aviso de éxito. Para emitir otro documento debe hacer una consulta nueva.

Una vista previa preparada también limpia la consulta de origen, pero conserva **ese mismo PDF** en el visor para imprimir o descargar, sin otra emisión. Al cerrar vuelve al RUT vacío. Los visores de Pagos/Mi cuenta no descartan los campos sin guardar de sus formularios por este cambio.

Después de cerrar el visor, el aviso de la página es únicamente **Puede iniciar una nueva consulta.** Las instrucciones para imprimir/descargar permanecen dentro del modal mientras está abierto; no se solicita usar un visor que ya se cerró.

Un error o un archivo inválido no se anuncia como éxito ni consume la entrada: conserva RUT/tipo para corregir o verificar otra vez. El navegador no permite comprobar que el archivo se guardó físicamente o que se aceptó su diálogo de guardado; por eso el aviso indica **PDF preparado para descargar**. Repetir una emisión autorizada sigue siendo una lectura en la API, no otro pago o movimiento: el reinicio es una decisión del trámite, no su autorización.

La emisión aparece después de verificar la solicitud. Una ficha legal incompleta bloquea **solo el certificado que la requiere**, no el selector ni los comprobantes financieros. El mensaje distingue datos de emisión faltantes y servicio de certificados no habilitado, sin pedir al solicitante ingresar información administrativa. No se inventan direcciones, identidad, residencia o saldo cero para conseguir una descarga.

## Tipos del catálogo

| Tipo | Requisito y alcance |
| --- | --- |
| Certificado de residencia | Mantiene ficha de emisor, datos de identidad/residencia y permisos existentes. Ser dueño de una unidad arrendada no acredita residir en ella. |
| Certificado de situación de deuda | Mantiene ficha de emisor, autorización y saldo canónico a la fecha de corte; no atribuye la deuda al arrendatario. |
| Comprobante de registro de pago | Registro del movimiento con su estado, asignaciones y anticipo; no acredita por sí solo aprobación. |
| Constancia de pago aprobado | Respalda que el movimiento concreto está aprobado **al emitir**; pendiente, rechazado o dado de baja no permite emitirla. |
| Comprobante de registro de egreso | Disponible con lectura financiera para el **RUT del proveedor registrado**, no el RUT de cualquier propietario. |

Los tres documentos financieros no necesitan la ficha fiscal del emisor de certificados. Usan el formato profesional, los datos guardados y su corte actual. La constancia no identifica al ordenante bancario ni afirma que el propietario actual efectuó la transferencia; tampoco prueba que no queden otras deudas. No reemplaza el adjunto bancario original, que conserva sus bytes y firmas. La aprobación no se modifica al descargar.

Tesorería/administración consultan los movimientos autorizados de su comunidad con lectura financiera y del contacto correspondiente. El residente solo obtiene pagos **informados por su cuenta** y de unidades actualmente concedidas; ingresar el RUT de otra persona no concede acceso. Los tipos no permitidos no aparecen y el servidor rechaza también su solicitud directa.

La constancia está disponible además en **Pagos → Ver** y **Mi cuenta → Pagos que informé** cuando el pago está aprobado. En esos módulos no se pide escribir otro RUT ni pasar por la ficha de certificados. Las referencias y el estado se vuelven a verificar antes de generar el PDF.

Un RUT identifica un registro, no reemplaza iniciar sesión. El solicitante normal solo obtiene sus datos vinculados y unidades autorizadas. Un emisor administrativo, con sus permisos existentes de gestión del tipo y lectura del contacto, puede preparar documentos del RUT exacto de un propietario activo o arrendatario vigente registrado en esa comunidad. No se crean asociaciones de cuenta, verificaciones o permisos por buscar un RUT. Nombres incompatibles requieren revisión, no una coincidencia aproximada por nombre/correo.

La ampliación **8** fue autorizada y activada el 24 de noviembre con un respaldo cifrado nuevo. Conservó las filas de las 54 tablas anteriores y sus vistas; agregó seis tablas vacías entre los dos espacios preparados. No se inventaron datos de emisión, personas o residencias: **el superadministrador debe registrar y verificar los datos reales antes de habilitar los certificados que los requieren**. Esto no es un requisito general de los comprobantes financieros.

## Identificadores ya registrados

Los identificadores y cargas de revisión históricos no se restauran ni se convierten automáticamente en identidades o residencias verificadas. La lógica de procedencia de códigos reservados permanece protegida en el código. La presentación común no añade marcas de demostración a los documentos; los requisitos reales de emisor e identidad siguen siendo obligatorios. Ver [datos y documentos](PRODUCTION_READINESS.md#datos-y-documentos).

Se utilizan únicamente registros vigentes y autorizados de esa comunidad. Los datos fiscales ausentes no se inventan y no aparecen como hechos en el QR. No se aceptan códigos arbitrarios ni se cambia la validación de RUT o configuración legal. Los nombres e identificadores guardados no se renombran. La pantalla inicial muestra RUT y selector de tipos, sin las explicaciones sobre ingreso de datos retiradas a petición del usuario.

## Ficha única de comunidad — fuera del trámite del solicitante

La ficha y su guardado **ya están integrados**. No requieren otro desarrollo o migración para completarlos: Administración debe registrar una vez los datos reales que no existen en la configuración de nombre/distribución de unidades. No se toma el RUT/domicilio de un propietario como si fuera el de la comunidad ni se inventa un responsable para habilitar la descarga.

**Registrar una comunidad y configurar sus documentos son gestiones distintas.** El alta se realiza en **Administrar comunidades → Nueva comunidad → Crear comunidad**; luego se prepara y selecciona para trabajar. La ficha siguiente no crea comunidades, unidades o cuentas: guarda únicamente los datos que aparecerán en sus documentos.

1. Como superadministrador, seleccione la comunidad ya registrada y abra **Administrar comunidades → Configurar ficha de documentos**. Esta configuración no está en la página del solicitante; el sistema reutiliza los datos guardados.
2. Complete RUT y dirección de la comunidad, comuna/ciudad, nombre completo, RUT y cargo del responsable. El nombre de la comunidad proviene de su configuración existente. Los RUT deben tener dígito verificador válido, por ejemplo `12.345.678-5`.
3. Pulse **Guardar ficha** para registrar esos datos. En modo completo puede cargar un logo PNG/JPEG de hasta 1 MB o marcar **Usar logo provisional**; seleccionar una imagen no guarda por sí solo. En `emit-only` no se cargan logos: la interfaz usa el logo estático de `frontend/img/`. El logo no es una firma ni un sello oficial.
4. En **Cuenta autorizada**, seleccione la cuenta del solicitante. Ingrese su nombre y apellidos legales y RUT verificados, y habilite esa identidad para certificados. No se copia automáticamente el nombre de ingreso ni se busca una persona por coincidencias de correo/nombre.
5. Para **Residencia**, marque únicamente dónde vive realmente y seleccione el vínculo que pueda comprobar. Solo aparecen unidades activas ya autorizadas para esa cuenta; este formulario no concede acceso a otras unidades o comunidades.
6. Confirme que verificó la identidad y residencia, y pulse **Guardar verificación**. Para **Situación de deuda** puede verificar la identidad sin declarar una residencia si la persona no vive en esa unidad.

| Vínculo de residencia | Comprobación adicional |
| --- | --- |
| Propietario residente registrado | RUT del propietario legal activo y unidad marcada como habitada por su dueño. Tener propiedad por sí solo no acredita residencia. |
| Arrendatario vigente registrado | RUT del arrendatario activo y ocupación vigente de esa unidad. Al terminar o trasladar el arriendo deja de poder certificar ese domicilio. |
| Otro residente verificado expresamente | Verificación explícita del superadministrador; no afirma dominio ni crea un propietario/arrendatario. No admite una unidad marcada como desocupada. |

La verificación de certificados no modifica nombre/correo/contraseña de la cuenta, roles, permisos, concesiones, propietario legal o historial de ocupación. Estos registros siguen separados. Quitar y volver a asignar una unidad exige una nueva confirmación de residencia; no revive silenciosamente una prueba anterior.

Los emisores administrativos reutilizan directamente los RUT/nombres/ocupaciones registrados cuando sus permisos lo permiten, sin duplicarlos en otra ficha de persona. La vinculación de identidad verificada a una cuenta sigue disponible para solicitudes propias y otros residentes desde **Usuarios → Administrar identidad y residencias para documentos**. No se concede acceso ni se determina identidad por un RUT público.

Los dos formatos incluyen **firma del sistema, código y QR con la ficha de la comunidad**. El sello utiliza un certificado autofirmado; un certificado propio autorizado puede configurarse cuando corresponda. Se identifica la tecnología utilizada sin atribuirle una firma contratada que no existe. El QR se lee sin publicar una web y contiene solo datos registrados del emisor; la integridad se comprueba en el PDF original. Configuración fuera del trámite del solicitante: [firma electrónica por comunidad](FIRMAS_ELECTRONICAS.md).

La presentación profesional incorpora una banda de cabecera, jerarquía tipográfica, un recuadro para los saldos de deuda y pie con número de página. No cambia el contenido legal, el corte, las fórmulas, la rejilla QR ni la firma criptográfica. El solicitante y el visor usan CSS/JS locales, sin ejecutar Tailwind CDN en la página que muestra datos personales.

## Qué acreditan los dos certificados

| Formato | Alcance |
| --- | --- |
| Residencia | Dónde vive el solicitante, sea propietario, arrendatario u otro residente verificado. Utiliza «reside en la unidad», no «es propietario». Requiere residencia actual además de identidad y acceso. No depende de consultar saldos financieros. |
| Situación de deuda | Saldos registrados de la unidad a la fecha de corte: pendiente total, parte vencida y parte aún no vencida. No obliga a vivir allí ni atribuye una deuda personal al arrendatario; requiere identidad verificada y acceso vigente a la unidad, además del permiso del tipo. |

Deuda reutiliza `charge_balances.balance`: los abonos asignados de pagos aprobados y no eliminados reducen el saldo. No aplica anticipos, tasas, fórmulas o redondeos nuevos. Vencido significa `due_date < as_of`; un cobro que vence hoy aún no está vencido. Solo un saldo total **verificado** de cero permite decir «no registra saldo pendiente». Un fallo de lectura no produce un certificado de deuda cero.

Los tipos disponibles respetan los [privilegios globales vigentes](ROLE_PRIVILEGES.md). La solicitud propia utiliza `portal.certificates` o lectura administrativa; Situación de deuda requiere `portal.certificates` o el privilegio financiero de certificados. Esto no concede acceso financiero general ni cambia la política de ningún rol.

## Cambios sin guardar, errores y privacidad

- La página inicial contiene RUT y selector de tipos. Seleccionar no resuelve referencias ni emite nada: **Continuar** verifica solo el tipo elegido. Una consulta fallida elimina referencias personales anteriores, no el catálogo independiente. Perder autorización limpia además el RUT y las opciones; no conserva un documento ajeno oculto.
- Durante una descarga o guardado se bloquean envíos repetidos y cambios de comunidad. Descargar es una lectura: no crea archivos persistentes, certificados publicados, filas de emisión o movimientos financieros en el servidor. Reintentar una respuesta perdida no duplica registros.
- No existe guardado automático de un borrador de esta ficha en la base: los campos editados permanecen en pantalla hasta guardar. Un RUT rechazado no guarda la ficha ni se corrige automáticamente; se comprueban formato y dígito verificador, no la existencia o titularidad civil del número.
- **Recargar ficha** consulta los datos guardados. Si hay cambios sin guardar, pide confirmación: cancelar conserva los campos sin consultar; aceptar los reemplaza solo después de una respuesta válida. Una consulta fallida conserva lo escrito y muestra el error. Durante la consulta se bloquean ediciones para evitar perder cambios nuevos.
- Una consulta ordinaria no muestra advertencias hipotéticas por tener campos editados. Solo se avisa cuando la versión guardada cambió realmente en otra sesión; el servidor sigue rechazando sobrescrituras con una versión anterior. Un resultado de guardado incierto no se anuncia como éxito ni como fallo confirmado.
- Los guardados idénticos de configuración/verificación se confirman sin repetir auditorías o fechas. Cambiar los datos tras un resultado incierto no autoriza pisar una versión nueva.
- Los PDFs se generan en memoria y se entregan como descarga privada con `no-store`. El RUT va en el cuerpo de un POST protegido por CSRF, nunca en URL, historial o almacenamiento. La descarga vuelve a comprobar permisos, identidad, domicilio y saldos actuales. Conocer otro UUID/RUT no da a un usuario común acceso a sus datos; la emisión administrativa respeta gestión del tipo y lectura de contactos en la comunidad seleccionada.
- Se incluyen fuentes Unicode Noto Sans con licencia OFL. Si un carácter no está cubierto, se bloquea el documento en vez de omitir parte de un nombre legal.
- Los datos de emisión/verificación se guardan en la base con auditoría y control exclusivo de superadministrador. No se persisten formularios o PDFs en almacenamiento del navegador.

## Documentos publicados anteriormente

Los PDFs y registros anteriores se conservan en la página administrativa separada **Documentos publicados anteriormente**, accesible con lectura de certificados. Permite consultar, filtrar, exportar metadatos o revocar sin borrar el archivo. Esa página no está en el trámite por RUT. En Mi cuenta, el listado es desplegable con emisión de su relación y vista previa/descarga de los originales dentro del alcance autorizado; no se reescriben esos PDF ni se invalidan firmas anteriores.

**Corrección del lote generado por el sistema:** a petición expresa se maquetaron los veinte **Antecedentes de unidad** básicos, de tipo Otro administrativo y sin firma, creados por la carga inicial. No son adjuntos externos: se verificó su procedencia y ausencia de firmas/formularios antes del reemplazo. Conservan el contenido registrado, fecha y referencias originales; los demás cien archivos permanecieron idénticos. No se reemiten como certificados de residencia/deuda ni se repite el reinicio de datos.

## Evidencia y respaldo

- Verificación de presentación, ficha QR, firma del sistema, selector y sus antecedentes en la [guía de pruebas](testing-strategy.md). Las cifras enfocadas no equivalen a una ejecución completa de todos los módulos.
- **40 vistas** actuales con estilos reales entre 320 y 1280 px: inicio simple, resultados propios/emisor, RUT inválido/no encontrado, configuración faltante, ocupado, error, denegación y descarga. Cero escrituras de negocio y registros aislados idénticos; pie **P.Gallardo** conservado. Las 48 vistas de la etapa anterior mantienen su alcance histórico.
- Respaldo privado previo: carpeta `condominio-before-certificates-8-20261124-dFvFlC`, fuera del repositorio y conservada en su ubicación original. Base en formato `pg_dump` cifrada con **DPAPI CurrentUser**, TOC/extracción SQL y cifrado-descifrado verificados. No se realizó una restauración completa. Requiere el perfil original de Windows; nunca restaurar automáticamente sobre la base real. No había archivos privados referenciados ni carpeta de cargas que archivar.

Vea los [formatos comunes](CERTIFICATE_TEMPLATES.md), el [contrato HTTP](api-spec.md#emisión-automática-de-certificados--esquema-8) y la [evidencia de pruebas](testing-strategy.md).
