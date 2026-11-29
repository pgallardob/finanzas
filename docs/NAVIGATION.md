# Volver al módulo de origen

Los enlaces entre módulos conservan su origen. **Volver** regresa al módulo desde el que se abrió el destino, no siempre al panel principal. Incluye los accesos **Abrir pagos/egresos/morosidad/reportes**, **Consultar morosidad**, los enlaces de Historial y los demás módulos registrados.

## Recorrido

1. Seleccionar la comunidad y abrir un módulo.
2. Utilizar un enlace hacia otro módulo, en la misma pestaña o en una nueva.
3. Pulsar **Volver** en el destino para regresar al origen con su comunidad y parámetros de consulta admitidos. El Dashboard conserva el último año consultado correctamente.

Si se abren varios módulos consecutivos, cada regreso retrocede un nivel. Al abrir directamente una dirección o un marcador, sin un origen válido, se conserva el regreso habitual de esa pantalla: inicio o página de referencia, según el módulo y el cargo.

El regreso se realiza en la pestaña actual. No cierra, recarga ni controla la pestaña original; los enlaces de nueva pestaña conservan `noopener` y `noreferrer`. No guarda ni restaura formularios sin enviar. Las confirmaciones de cambios sin guardar y los bloqueos existentes siguen vigentes.

## Alertas de cobros

El listado del Dashboard comienza plegado. Su título, cantidad de alertas y enlace **Consultar morosidad** permanecen visibles. El control **Ver u ocultar alertas de cobros** funciona con ratón y teclado. Actualizar el resumen conserva si el listado estaba abierto o cerrado; plegarlo no modifica cobros ni evita consultar la cantidad real.

## Límites y seguridad

- El origen se transmite como metadato `return_to` en el enlace, sin depender del historial del navegador, del referente o de `window.opener`.
- Solo se admiten módulos conocidos de esta instalación. Se descartan destinos externos, páginas de credenciales, rutas desconocidas y orígenes no permitidos para el cargo o la comunidad actual.
- El contexto admite comunidad, año, registro pendiente, empleado y referencia de edición cuando corresponden. No copia contraseñas, tokens ni campos privados del formulario al almacenamiento.
- El historial de módulos es acotado y evita ciclos repetidos. La API continúa verificando sesión, permisos y comunidad; una dirección de regreso nunca concede acceso.
- Al agregar un módulo, registrar su ruta en el helper común y en la autorización de páginas; sus enlaces de regreso deben llevar `data-module-back`.

## Comprobación

Pruebas aisladas verifican los marcadores de los 19 enlaces y recorren los 18 módulos, cadenas de navegación, pestañas sin referente/opener, cambios de comunidad, confirmaciones de borrador y destinos inválidos, además del desplegable de alertas. Se comprueba cero escrituras de navegación y registros intactos. Resultados y alcance en [estrategia de pruebas](testing-strategy.md).
