# Progreso Sesión 20-Abr-2026

## Dashboard Gráficos (EN CURSO)
**Estado:** Diagnosticado pero no resuelto
- **Funcionan:** Gastos por Categoría, Distribución de Deuda (datos estáticos)
- **No funcionan:** Ingresos vs Egresos, Estado de Cobros (datos de backend)
- **Problema identificado:** Chart.js no renderiza canvas cuando los datos vienen asíncronos
- **Solución aplicada:** Crear gráficos vacíos primero, luego actualizar con `.update()`
- **Pendiente:** Verificar si los resize/updates funcionan

## FASE 5: Cobros Mensuales (INICIADO)
**Estado:** HTML y JS existen, no carga página
- **Archivos:** `charges.html`, `charges.js`
- **Pendiente:** Diagnóstico de error JavaScript

## Siguiente Sesión
1. Resolver carga de `charges.html` (ver F12 Console)
2. Completar FASE 5 (Cobros)
3. Luego FASE 6 (Pagos)
