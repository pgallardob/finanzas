# Gastos Comunes con valores manuales

Los importes se ingresan por el superadmin para las unidades de la comunidad actual. Se guardan en cada cobro y período: no hay un monto global, una tarifa fija compartida ni un prorrateo nuevo por coeficientes.

## Contrato de esta entrega

- Tesorero: consulta Gastos Comunes y sigue gestionando pagos, egresos, reportes y remuneraciones según sus permisos. No crea, modifica ni elimina importes de Gastos Comunes. Secretario: sin acceso financiero. Solo superadmin escribe en `/api/charges`, incluso si se llama a la API directamente.
- Crear o editar un cobro requiere monto base, período y vencimiento manuales; intereses y recargos son explícitos. El estado sigue calculándose según deuda y pagos aprobados. Las fórmulas y redondeos existentes no cambian.
- Con comunidad configurada, las escrituras verifican que la unidad pertenezca a ella. El identificador se elige por UUID del catálogo; no se crean unidades desde esta pantalla.
- `POST /api/charges/generate` recibe `{ period, amount, dueDate, property_ids }`. La selección de unidades es explícita y no vacía; un mismo monto manual se aplica únicamente a las seleccionadas. Para montos diferentes se registran cobros individuales, sin inferir reglas de reparto.
- La generación conserva su transacción y omite cobros ya existentes por unidad/período; repetirla no cambia sus importes. Un fallo revierte el lote completo. La pantalla pide confirmar la selección antes de escribir.
- `POST /api/charges/:id/interest` requiere `interestRate` explícito, entre 0 y 1. La pantalla solicita el porcentaje sin valor predeterminado; desaparece la tasa fija de 2 %. Se conserva la acción plana y el redondeo anterior, no se inventa interés diario ni calendario automático.
- La comprobación de saldo/vencimiento, el cálculo y la escritura de intereses se realizan bajo el bloqueo de la unidad y en una sola transacción. Si la aprobación completa terminó antes, responde conflicto sin reabrir el cobro; si el interés terminó antes, la aprobación descuenta del total actualizado. Se conserva la protección que impide reducir el total por debajo de pagos aprobados y no se cambian fechas o tasas por esta corrección.
- Se conserva el puente de API de instalaciones heredadas sin comunidad configurada. La pantalla nueva exige configuración previa y nunca genera para todas las unidades por inferencia.

## Elegir un departamento para un cobro individual

En comunidades de edificio, **Nuevo cobro** separa **Edificio / torre → Piso → Departamento**. Todos comienzan en **Seleccione una opción**; piso se habilita al elegir edificio/torre y departamento al elegir piso. Cambiar un nivel limpia los siguientes. Los departamentos se muestran con su número, sin repetir toda la descripción del edificio en cada opción.

Las opciones salen únicamente de las unidades activas del catálogo de la comunidad de trabajo, usando `unit_key` para la ubicación y el UUID para guardar. La API sigue recibiendo `property_id`, no un texto de dirección ni nuevas unidades. Cada departamento 1 pertenece a su propio piso; no se fusionan unidades por tener el mismo número o nombre visible. Si una respuesta repite un UUID, se muestra una sola vez, sin borrar ni modificar registros.

Para casas se conserva el selector de unidad. Al editar un cobro guardado, su ubicación aparece restaurada y bloqueada: no se traslada la deuda a otra unidad. También se conserva el UUID de una unidad inactiva o histórica, aunque ya no figure entre las opciones para cobros nuevos. No se configura otra comunidad o un nuevo modelo de torres desde este formulario.

## Estado del cobro: resultado, no entrada manual

**Nuevo cobro** y **Editar cobro** no contienen un selector de estado. El desplegable deshabilitado anterior era confuso y se retiró; en su lugar se conserva una explicación de texto. El estado sigue visible en el listado y el filtro de estado continúa disponible.

La vista de saldos mantiene sus reglas anteriores, en este orden: **Pagado** si los pagos aprobados cubren el total; **Parcial** si hay algún abono aprobado menor que el total, incluso con vencimiento pasado; **Vencido** si no hay abonos aprobados y pasó el vencimiento; en otro caso, **Pendiente**. Pagos pendientes, rechazados o eliminados no reducen la deuda. El navegador no envía un estado manual y la API no lo utiliza para fijar el resultado contable.

## Revisión

Probar filtros combinados, actualización/reintento, cinco filas por página, CSV e impresión de todos los resultados filtrados. Verificar monto, intereses, recargos, total, abonos y saldo sin confundir monto original con deuda pendiente. Un error de guardado conserva el formulario; cancelar o Escape no guarda.

Las comprobaciones se ejecutan en bases aisladas. No se generarán cobros reales ni se asignarán importes de prueba a la comunidad del usuario. El [aislamiento de comunidades](COMMUNITY_ISOLATION.md) ya está aplicado en esquema 6; esta revisión puntual no prueba todos sus escenarios reales, cierre mensual, prorrateo ni aceptación integral del módulo.

La corrección del selector pasó **5/5** comprobaciones de estado/permisos/generación y **3/3** de frontend, además de cuatro vistas con estilos reales entre 320 y 1280 px. El nuevo caso canónico de esquema 6 comprueba el formulario sin estado editable, el filtro activo y las transiciones por aprobación/rechazo de pagos, sin cambiar servicios, SQL, importes o redondeos.

La selección jerárquica pasó **7/7** casos de selección/estado/API y **4/4** comprobaciones de frontend, incluidas las 23 páginas. Las pruebas nuevas cubren respuestas con UUID repetido, orden natural, limpieza de selecciones dependientes, edición de unidades inactivas/históricas y comunidades independientes con nombres de torre y números iguales. Se revisaron ocho vistas vacía/seleccionada entre 320 y 1280 px sin generar cobros.

Verificación histórica de la entrega inicial: suite completa **108/108**, sin fallos ni omisiones, compilación correcta y recorrido visual entre 320 y 1280 px. Esa cobertura comprueba permisos, selección explícita, valores conservados, interés con redondeo previo, rollback, reportes, doble envío y reintento. No es una nueva ejecución completa posterior a las mejoras actuales; la revisión de negocio sigue pendiente.
