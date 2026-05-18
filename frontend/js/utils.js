// Utilidades compartidas para el frontend

/**
 * Muestra un mensaje toast
 * @param {string} message - Mensaje a mostrar
 * @param {string} type - Tipo: 'success', 'error', 'warning', 'info'
 * @param {number} duration - Duración en ms (default: 3000)
 */
function showToast(message, type = 'info', duration = 3000) {
    // Crear elemento toast
    const toast = document.createElement('div');
    
    // Estilos según tipo
    const colors = {
        success: 'bg-green-500',
        error: 'bg-red-500',
        warning: 'bg-yellow-500',
        info: 'bg-blue-500'
    };
    
    const icons = {
        success: 'bi-check-circle',
        error: 'bi-x-circle',
        warning: 'bi-exclamation-triangle',
        info: 'bi-info-circle'
    };
    
    toast.className = `fixed bottom-4 right-4 ${colors[type] || colors.info} text-white px-6 py-3 rounded-lg shadow-lg flex items-center gap-2 z-50 transform transition-all duration-300 translate-y-0`;
    toast.innerHTML = `
        <i class="bi ${icons[type] || icons.info}"></i>
        <span>${message}</span>
    `;
    
    // Agregar al DOM
    document.body.appendChild(toast);
    
    // Remover después de la duración
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(100%)';
        setTimeout(() => {
            if (toast.parentNode) {
                toast.parentNode.removeChild(toast);
            }
        }, 300);
    }, duration);
}

/**
 * Formatea un número como moneda chilena
 * @param {number} amount - Monto a formatear
 * @returns {string} - String formateado
 */
function formatMoney(amount) {
    if (amount === null || amount === undefined || isNaN(amount)) {
        return '$0';
    }
    return '$' + Number(amount).toLocaleString('es-CL');
}

/**
 * Formatea una fecha
 * @param {string} dateString - Fecha ISO
 * @returns {string} - Fecha formateada
 */
function formatDate(dateString) {
    if (!dateString) return '-';
    const date = new Date(dateString);
    return date.toLocaleDateString('es-CL', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
}

/**
 * Formatea un período (YYYY-MM) a texto legible
 * @param {string} period - Período en formato YYYY-MM
 * @returns {string} - Texto formateado (ej: "Enero 2024")
 */
function formatPeriod(period) {
    if (!period) return '-';
    const [year, month] = period.split('-');
    const months = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    return `${months[parseInt(month) - 1]} ${year}`;
}

/**
 * Obtiene el período actual en formato YYYY-MM
 * @returns {string} - Período actual
 */
function getCurrentPeriod() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
}

/**
 * Capitaliza la primera letra de un string
 * @param {string} str - String a capitalizar
 * @returns {string} - String capitalizado
 */
function capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

/**
 * Obtiene el estado de un cobro con badge HTML
 * @param {string} status - Estado del cobro
 * @returns {string} - HTML con badge
 */
function getStatusBadge(status) {
    const badges = {
        pending: '<span class="px-2 py-1 bg-yellow-100 text-yellow-800 rounded-full text-xs font-medium">Pendiente</span>',
        paid: '<span class="px-2 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">Pagado</span>',
        partial: '<span class="px-2 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-medium">Parcial</span>',
        overdue: '<span class="px-2 py-1 bg-red-100 text-red-800 rounded-full text-xs font-medium">Vencido</span>',
        cancelled: '<span class="px-2 py-1 bg-gray-100 text-gray-800 rounded-full text-xs font-medium">Cancelado</span>'
    };
    return badges[status] || badges.pending;
}

/**
 * Exporta datos a Excel (CSV)
 * @param {Array} data - Array de objetos a exportar
 * @param {string} filename - Nombre del archivo sin extensión
 */
function exportToExcel(data, filename = 'export') {
    if (!data || data.length === 0) {
        showToast('No hay datos para exportar', 'error');
        return;
    }
    
    // Obtener headers del primer objeto
    const headers = Object.keys(data[0]);
    
    // Crear CSV
    let csv = headers.join(';') + '\n';
    
    data.forEach(row => {
        const values = headers.map(h => {
            const val = row[h];
            // Escapar comillas y envolver en comillas si contiene punto y coma
            if (typeof val === 'string' && (val.includes(';') || val.includes('"'))) {
                return '"' + val.replace(/"/g, '""') + '"';
            }
            return val;
        });
        csv += values.join(';') + '\n';
    });
    
    // Descargar archivo
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${filename}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
}

/**
 * Imprime una tabla
 * @param {string} tableId - ID del tbody o tabla a imprimir
 * @param {string} title - Título del reporte
 */
function printTable(tableId, title = 'Reporte') {
    const tableBody = document.getElementById(tableId);
    if (!tableBody) {
        showToast('Tabla no encontrada', 'error');
        return;
    }
    
    // Obtener la tabla completa (thead + tbody)
    const table = tableBody.closest('table');
    if (!table) {
        showToast('Tabla no encontrada', 'error');
        return;
    }
    
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <html>
        <head>
            <title>${title}</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; }
                h1 { text-align: center; margin-bottom: 20px; }
                table { width: 100%; border-collapse: collapse; }
                th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
                th { background-color: #f2f2f2; font-weight: bold; }
                tr:nth-child(even) { background-color: #f9f9f9; }
                .text-right { text-align: right; }
                .text-center { text-align: center; }
                .footer { margin-top: 30px; text-align: center; font-size: 12px; color: #666; }
            </style>
        </head>
        <body>
            <h1>${title}</h1>
            ${table.outerHTML}
            <div class="footer">
                Generado el ${new Date().toLocaleDateString('es-CL')} - Sistema de Condominio
            </div>
        </body>
        </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => printWindow.print(), 250);
}

// Exportar para uso global
if (typeof window !== 'undefined') {
    window.showToast = showToast;
    window.formatMoney = formatMoney;
    window.formatDate = formatDate;
    window.formatPeriod = formatPeriod;
    window.getCurrentPeriod = getCurrentPeriod;
    window.capitalize = capitalize;
    window.getStatusBadge = getStatusBadge;
    window.exportToExcel = exportToExcel;
    window.printTable = printTable;
}
