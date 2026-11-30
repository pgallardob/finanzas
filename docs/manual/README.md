# Manual de uso descargable

El [PDF distribuible](../../frontend/manual/condominio-manual-de-uso.pdf) explica las pantallas, campos, botones, acciones de filas y diálogos, permisos y casos de uso con diagramas. Utiliza ejemplos ficticios, sin datos privados de la instalación. La edición gratuita y las funciones exclusivas del modo completo están diferenciadas.

## Consultar

La página de ingreso, el panel principal y Mi cuenta incluyen **Manual de uso (PDF)**. La ruta pública exacta es `/manual/condominio-manual-de-uso.pdf`; no sirve un directorio de documentos ni habilita adjuntos archivados.

## Mantener

1. Edite el contenido en `user-manual-content.mjs` cuando cambie una función o etiqueta. Cada pantalla tiene explicación propia; las acciones compartidas se mantienen en un lugar.
2. Desde `backend`, ejecute `pnpm manual:build`.
3. Ejecute `node --import tsx --test tests/user-manual.test.ts tests/client-package.test.ts` en un entorno de pruebas aislado, y la suite completa correspondiente antes de publicar.
4. Revise visualmente el PDF y compruebe su descarga en el candidato. Incluya fuente, PDF y pruebas en la misma unidad de entrega.

El constructor compara las 25 pantallas HTML con las explicaciones: falla si una pantalla, campo o control estático queda sin documentar. Las acciones generadas dinámicamente requieren además revisar su controlador y conservar sus explicaciones en cada capítulo. Los comentarios HTML y funciones no disponibles no se presentan como controles operativos.

La tipografía Noto Sans ya incluida conserva su licencia OFL. Los esquemas son gráficos vectoriales propios; no se capturan sesiones, formularios o datos reales. No se añaden dependencias, servicios, discos o recursos de pago para construir o descargar el manual.
