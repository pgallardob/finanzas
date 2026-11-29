# Empleados: fichas, historial laboral y reemplazos

El módulo mantiene fichas e historial de la comunidad seleccionada. No crea cuentas de acceso ni emite liquidaciones automáticamente. **La ampliación laboral 7 ya está activada con autorización en la instalación real**, con respaldo cifrado y datos anteriores preservados. Ver [activación y respaldo](EMPLOYEE_LABOR_SETUP.md).

## Recorrido

1. Seleccione la comunidad autorizada y use **Actualizar**.
2. En **Nuevo Empleado**, ingrese manualmente RUT, nombre, cargo, sueldo entero en pesos, estado y fecha de ingreso. El sueldo cero es un valor válido, no un dato vacío.
3. Si selecciona **Desvinculado**, informe su fecha de desvinculación. No se inventan fechas ni importes.
4. Guarde una vez y espere la confirmación. El formulario y su cierre permanecen bloqueados hasta terminar el guardado y la actualización del listado.
5. **Editar** restaura los datos guardados y envía únicamente lo que se modifica. Corregir un teléfono no vuelve a enviar otro sueldo o estado desde un borrador anterior ni reemplaza el UUID de un contrato.

Los selectores revisados parten con **Seleccione una opción**, en orden natural. Sin un criterio de búsqueda específico, el texto busca por nombre, RUT o cargo. Actualizar conserva los filtros; las tarjetas resumen la comunidad completa, no solo las coincidencias.

## Confirmaciones y errores

- Un primer fallo de lectura muestra **—** e información no disponible, no una plantilla de empleados o un total inventado de cero.
- Si falla una actualización, se conserva la vista anterior con un aviso y se solicita **Actualizar** antes de otro registro o edición.
- Si el guardado se confirmó pero falla el refresco, se informa **guardado**. Actualice el listado sin volver a crear la ficha.
- El RUT es la clave natural de la ficha dentro de esa comunidad. Un conflicto no se resuelve cambiándolo para crear otra persona: revise primero el registro existente. No se fusionan personas por nombres parecidos.
- El formulario conserva el borrador ante un error; Escape no cancela un guardado ya en curso. En reposo puede cerrar con Escape y volver al control de origen.
- No se imprimen RUT, sueldos, respuestas de liquidaciones ni direcciones de documentos en logs de depuración del navegador.

## Historial del empleado

Las consultas tardías de otra ficha no reemplazan el empleado seleccionado. Durante un guardado se bloquean los campos, el cambio de pestaña y el cierre; cambiar de comunidad tampoco transporta la operación. Un error conserva el intento y distingue falta de confirmación de un fallo posterior al refresco. Repetir una creación confirmada con la misma clave devuelve el mismo registro, no otro documento o período.

### Liquidaciones

El historial solo consulta las liquidaciones ya registradas y sus documentos. **Gestionar en Liquidaciones** abre ese módulo conservando comunidad y trabajador como filtro, incluso para una referencia histórica inactiva. Se retiraron el formulario de emisión y las acciones de crear/editar/eliminar/cargar PDF desde el historial; no se duplican fórmulas ni movimientos allí. La revisión independiente del módulo Liquidaciones sigue siendo otro paso.

### Contratos creados desde una plantilla

**Crear borrador de contrato** permite seleccionar indefinido, plazo fijo u honorarios independientes. Ingrese explícitamente empleador y representante con sus RUT/domicilios, datos del trabajador, lugar/fechas, funciones, monto bruto, condiciones de pago y demás acuerdos. Nombre y RUT del trabajador proceden de la ficha seleccionada; no se deduce el empleador de una cuenta de acceso o propietario ni se inventan domicilios.

- Los contratos laborales piden jornada ordinaria o parcial, horas pactadas y distribución/colación. Los límites generales de este modelo siguen la gradualidad vigente; una jornada parcial no supera 30 horas. No se prellenan horas por el máximo legal ni se certifican regímenes excepcionales.
- El plazo fijo exige término y el modelo general limita su duración a un año. Los supuestos especiales requieren revisión laboral, no una prórroga automática del sistema.
- Honorarios exige confirmar independencia real y no incorpora una cláusula de jornada laboral ni calcula retenciones o derechos de feriado. La denominación no sustituye la realidad de la prestación.
- **Guardar borrador** conserva una instantánea y versión de plantilla. No termina un contrato vigente, cambia el sueldo, firma, registra ante la DT ni emite una liquidación.
- **Ver / imprimir / guardar como PDF** abre un documento privado HTML imprimible. Use la impresión del navegador para guardar PDF. El documento mantiene la advertencia **BORRADOR SIN FIRMA**; no se fabrica un original firmado ni se sube un contrato desde este formulario.

Los documentos anteriores permanecen consultables, sin reemplazarlos por la nueva plantilla. Los borradores requieren revisión de condiciones reales y firma antes de utilizarse como contrato celebrado.

### Licencias ya emitidas

**Subir licencia emitida** registra el documento preparado, su tipo/referencia y período. Admite PDF, PNG o JPEG de hasta 10 MB, con comprobación de formato y almacenamiento privado propio. No genera una licencia médica ni autentica al emisor. No ingrese diagnósticos en observaciones innecesarias.

Si un registro histórico no tiene archivo, **Adjuntar documento emitido sin crear otra licencia** conserva su UUID. Repetir la misma carga protegida reutiliza el archivo; repetir el PUT idéntico no agrega otra actualización. Los días del registro se calculan en la base, no desde un número editable.

### Vacaciones y reemplazos

1. Seleccione **Desde / Hasta**, ambos incluidos, y use **Verificar disponibilidad**.
2. Elija otro empleado activo registrado de esa comunidad. **Puede tener cualquier cargo**: por ejemplo, conserje y jardinero pueden reemplazarse en períodos diferentes. Un part-time se registra en Empleados y es elegible como los demás; no se deduce del sueldo ni del nombre de un contrato.
3. **Programar vacaciones** vuelve a validar altas/bajas, licencias, vacaciones y reemplazos ya asignados antes de guardar. No admite autorreemplazo, personas ajenas ni dos coberturas simultáneas. La disponibilidad es la conocida por los registros, no una certificación de turnos o aptitudes.
4. **Cancelar programación** conserva el período y su auditoría; no elimina físicamente ni modifica remuneraciones.

La planificación por fechas no calcula saldo legal de feriado, autoriza horas extraordinarias ni paga reemplazos automáticamente. Si después se registra una licencia que afecta al trabajador o su reemplazante, se conserva el documento médico y se señala que la planificación requiere revisión: no se cancela ni descuenta un derecho automáticamente.

### Reintentos y alcance

Las claves pendientes son UUID por cuenta/comunidad/trabajador/recurso; no guardan datos personales, importes o archivos en el almacenamiento de sesión. Si el navegador no puede conservar el intento, no envía la creación. Ante conflicto o cancelación ya procesada, **Dar por revisado este intento** requiere confirmación y solo cierra la clave del navegador, sin cambiar registros.

La validación aislada y el PDF ficticio de revisión no equivalen a aplicar la estructura en Neon ni a aceptar casos laborales reales. El 17 de noviembre el usuario autorizó continuar con [Liquidaciones](LIQUIDACIONES.md) al no haber pendientes técnicos conocidos en Empleados. Ese avance no convierte los borradores en contratos firmados ni sustituye la revisión de datos reales.

### Referencias chilenas verificadas el 16 de noviembre de 2026

La base documental será referencial y requiere revisión de las condiciones reales y firma de las partes. No corresponde elegir honorarios solo para un reemplazo temporal si en los hechos hay subordinación, horario e instrucciones del empleador. La jornada parcial describe horas pactadas, no sustituye el tipo de duración del contrato: puede coexistir con un vínculo laboral indefinido o a plazo fijo.

| Fuente oficial | Consecuencia para el diseño |
| --- | --- |
| [Modelos de contratos de la DT](https://www.dt.gob.cl/portal/1626/w3-article-97403.html) y [advertencia del modelo a plazo fijo](https://www.dt.gob.cl/portal/1626/w3-article-62779.html) | Son referencias; no garantizan por sí solas que un caso particular cumpla la ley. No copiar cláusulas desactualizadas de jornada. |
| [Cláusulas esenciales del contrato](https://www.dt.gob.cl/portal/1628/w3-article-60800.html) | Identificación y domicilios de las partes, funciones/lugar, remuneración y pago, duración y distribución de jornada, fechas y demás pactos. No inferir empleador o representante desde una cuenta de acceso o propietario. |
| [Subordinación y dependencia](https://www.dt.gob.cl/portal/1628/w3-article-128658.html) y [honorarios](https://www.dt.gob.cl/portal/1628/w3-article-60764.html) | Distinguir relación laboral de servicios independientes por la realidad del trabajo, no solo por el título elegido. No aplicar automáticamente feriado laboral a honorarios. |
| [Reducción gradual de jornada](https://www.dt.gob.cl/portal/1628/w3-article-125909.html) | El límite ordinario general se reduce a 42 horas desde el 26/04/2026 y a 40 desde el 26/04/2028; no prellenar una jornada real por esos máximos ni tratar todos los regímenes como idénticos. |
| [Jornada parcial](https://www.dt.gob.cl/portal/1628/w3-article-60089.html) | La DT la identifica como jornada pactada de hasta 30 horas semanales; debe registrarse explícitamente, no deducirse del sueldo. |
| [Cómputo del feriado anual](https://www.dt.gob.cl/portal/1628/w3-article-60177.html) | El feriado hábil no es igual a contar días calendario. Existen particularidades regionales y de antigüedad; no inventar saldos ni convertir un período seleccionado en aprobación automática de derechos. |

Las pruebas y capturas usan únicamente Chrome/PGlite aislados. No autorizan crear ejemplos, cambiar salarios, desvincular personal, adjuntar documentos ni emitir liquidaciones reales.

Contrato: [API vigente](api-spec.md). Evidencia: [estrategia de pruebas](testing-strategy.md).
