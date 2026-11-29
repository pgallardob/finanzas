# Registrar egresos sin duplicar operaciones

Egresos registra gastos, su revisión y el pago informado de **una comunidad autorizada**. No realiza transferencias bancarias ni reparte automáticamente sus importes entre propiedades.

## Recorrido

1. Seleccione la comunidad de trabajo y use **Actualizar**.
2. Abra **Nuevo Egreso**. Ingrese fecha, monto entero en pesos, proveedor y categoría; descripción y comprobante son opcionales.
3. Si falta el proveedor, use **Nuevo proveedor** para ingresarlo manualmente en esa comunidad. Se conserva el borrador del egreso. Un RUT existente no se duplica ni se restaura por inferencia.
4. **Guardar** lo registra pendiente. **Aprobar** permite revisarlo y **Registrar pagado** informa su pago después de la aprobación.
5. **Ver → Ver comprobante** emite un PDF profesional del registro con comunidad, proveedor/RUT, categoría, concepto, fecha, monto y estado. **Adjunto bancario original** se mantiene separado, sin reescribir sus bytes o formato. **Editar** conserva los campos no modificados, las referencias históricas y el estado vigente. El formulario muestra **Estado inicial: Pendiente** al crear y **Estado registrado** al editar, como texto informativo, no como un selector bloqueado. La aprobación y el registro de pago siguen en el listado.
6. **Eliminar** solicita una baja lógica: conserva el historial y no ejecuta un reembolso.

Los proveedores y las categorías empiezan con **Seleccione una opción**, se ordenan naturalmente en `es-CL` y conservan la selección al actualizar. Un proveedor inactivo o histórico del registro permanece disponible solo para editar esa referencia; no se ofrece como proveedor nuevo.

## Guardado y comprobantes

- Mientras se guarda, el formulario y el cierre quedan bloqueados. Aprobar, registrar pagado y dar de baja aceptan una acción en curso por registro.
- Una respuesta perdida no significa que el registro haya fallado. Reintente el mismo guardado: la clave pendiente se conserva por cuenta, comunidad y pestaña, incluso al recargar. Cambiar los datos no habilita otra factura bajo el mismo intento.
- Si el intento corresponde a otro contenido o a una baja ya procesada, revise el listado. **Dar por revisado este intento** requiere confirmación y solo cierra el intento del navegador; no modifica el egreso.
- El navegador guarda únicamente la clave UUID y su contexto hash, no importes, documentos ni credenciales. Si no puede conservarla, no envía el egreso ni su archivo.
- El comprobante admite PDF, PNG o JPEG válidos de hasta 10 MB. Reintentar la misma carga protegida reutiliza el archivo. Dejar el archivo vacío al editar conserva el comprobante guardado.
- El comprobante profesional del registro también puede emitirse desde **Certificados y documentos → Comprobante de registro de egreso**, usando el RUT del proveedor y permiso financiero. No depende de la ficha fiscal de certificados ni permite obtener facturas de otro proveedor/comunidad.
- Si el guardado se confirmó pero falla la actualización posterior, el aviso conserva ese éxito y pide **Actualizar**, sin volver a registrar el gasto o el proveedor.

Dos facturas legítimas con los mismos valores siguen siendo operaciones independientes después de confirmar la anterior. No se eliminan ni fusionan registros por semejanza de importes, fechas o descripciones.

## Consultas y reportes

Las tarjetas resumen todos los egresos vigentes de la comunidad, sin filtros locales: total registrado, pendientes, pagados y aprobados pendientes de pago. Buscar, filtrar y paginar no modifica esos importes. Actualizar conserva los filtros.

**Buscar** permite escribir libremente o abrir sus sugerencias con el botón de flecha. Las opciones salen de proveedores, RUT, categorías y descripciones presentes en los egresos de esa comunidad, no de movimientos ficticios o catálogos ajenos. Se ordenan naturalmente, no repiten el mismo texto y se buscan sin distinguir mayúsculas, acentos o espacios repetidos. Elegir una opción completa la búsqueda general y actualiza el listado conservando los demás filtros; no modifica el egreso.

Se muestran hasta veinte coincidencias y se indica cuándo conviene escribir para reducirlas. La búsqueda abarca todos los registros cargados, no solo la página visible. Flechas arriba/abajo y Enter permiten elegir con teclado; Escape cierra las opciones sin borrar el texto. Si no hay egresos o coincidencias se informa explícitamente. Durante una carga o una lectura fallida no se ofrecen sugerencias como si fueran información recién confirmada.

**Exportar CSV** e **Imprimir** incluyen todos los resultados filtrados, no solo las diez filas visibles. Los datos se escapan como texto; el CSV protege las celdas frente a fórmulas de planilla. Si el navegador bloquea la impresión, se informa sin modificar movimientos.

Una primera consulta fallida muestra información desconocida (**—**), no un total ficticio de cero. Una actualización fallida conserva el último resultado con un aviso de posible desactualización y bloquea nuevos registros y reportes hasta reintentar.

## Alcance de la revisión

La vista principal es `pages/egresos.html`; la anterior `pages/expenses.html` conserva la protección compartida de creación y su flujo compatible. Las pruebas usan esquema 6 y Chrome/PGlite aislados, sin escribir en Neon ni introducir ejemplos reales. No demuestran contención multiproceso real: PGlite serializa las transacciones. La aceptación de operaciones reales sigue a cargo del usuario.

Contrato: [API vigente](api-spec.md). Evidencia: [estrategia de pruebas](testing-strategy.md).
