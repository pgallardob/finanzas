# Footer fijo en todas las pantallas

Las 25 páginas de la aplicación comparten un pie fijo al borde inferior de la pantalla, incluso al desplazarse por contenido largo. No depende del perfil, de iniciar sesión ni de una consulta a la API. Incluye la solicitud simple por RUT y sus páginas administrativas separadas de datos/documentos anteriores.

## Comportamiento

- `/js/footer.js` reutiliza el footer existente o crea uno si falta; cargar el componente otra vez no lo duplica.
- `/css/footer.css` usa `position: fixed`, no un pie que solo aparece al final del documento.
- Se conserva el crédito personalizado **© 2026 Administrador Condominio. Todos los derechos reservados. Desarrollado por P.Gallardo.** En un contexto de esquema 6, se añade el nombre de la comunidad autorizada para esa pestaña.
- No hay un nombre de comunidad incrustado compartido por todas. Las pantallas públicas usan el texto genérico; el nombre contextual lo proporciona AppAuth sin una consulta adicional del footer.
- La altura real se mide con `ResizeObserver`. El espacio inferior del contenido se ajusta cuando el texto cambia de líneas, cambia el tamaño de pantalla o aumenta la fuente. No se ocultan los últimos controles.
- El registro mantiene su diseño compacto sobre el footer en las dimensiones verificadas; en pantallas demasiado bajas se permite scroll. Los controles de contraseña conservan foco visible y no se salen de sus campos.
- Los avisos inferiores se colocan sobre el footer. Los diálogos mantienen su prioridad visual y el pie no bloquea sus botones. Al imprimir se oculta el pie de pantalla; los reportes/documentos mantienen su comportamiento propio.

## Cambios futuros

El texto compartido se mantiene en `frontend/js/footer.js`. Todas las páginas deben cargar ese script con `defer` y `frontend/css/footer.css` desde el mismo origen. Los créditos personalizados conservados como respaldo en portada y Dashboard no deben eliminarse ni alterarse sin autorización.

La variable `--app-footer-height` representa la altura medida. Una pantalla con padding inferior adaptable puede definir `--app-page-bottom-space`; en otras se conserva el padding inicial. No fijar una altura única para el pie: en móvil el texto ocupa más líneas.

## Verificación

Las regresiones históricas comprueban 23 páginas y 40 combinaciones autorizadas de los cuatro perfiles anteriores. Las de aislamiento agregan el administrador de comunidad y exigen nombres distintos por pestaña. Se conservan los controles de scroll, ancho móvil, aumento de fuente, últimos botones e inicialización repetida.

La revisión visual separada usa Chrome con estilos reales y una base aislada. No modifica datos, cuentas, importes, redondeos ni credenciales de la instalación del usuario. Ver [testing-strategy.md](testing-strategy.md) y el punto de continuación en [gu?a de despliegue](../deploy/RENDER.md).

Resultado histórico del footer: **110/110**, sin omisiones. La evidencia vigente de la aplicación y sus límites están en [testing-strategy.md](testing-strategy.md).
