// Common utility functions for Condominio Manager

function showLoading(element) {
    if (element) {
        element.innerHTML = '<div class="text-center py-4"><i class="bi bi-arrow-repeat spin text-2xl text-blue-600"></i><p class="text-gray-500 mt-2">Cargando...</p></div>';
    }
}

function hideLoading() {
    // Function for compatibility, actual loading removal handled by render functions
}

function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    const colors = {
        success: 'bg-green-500',
        error: 'bg-red-500',
        warning: 'bg-yellow-500',
        info: 'bg-blue-500'
    };
    
    toast.className = `fixed top-4 right-4 ${colors[type] || colors.success} text-white px-6 py-3 rounded-lg shadow-lg z-50 animate-fade-in`;
    toast.innerHTML = `<div class="flex items-center gap-2"><i class="bi ${type === 'success' ? 'bi-check-circle' : type === 'error' ? 'bi-x-circle' : 'bi-info-circle'}"></i><span>${message}</span></div>`;
    
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

function formatRut(rut) {
    if (!rut) return '';
    // Remove dots and hyphen, then format
    const clean = rut.replace(/[.-]/g, '');
    if (clean.length < 2) return rut;
    
    const body = clean.slice(0, -1);
    const dv = clean.slice(-1);
    
    // Add thousand separators
    const formatted = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    
    return `${formatted}-${dv}`;
}

function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login.html';
}

// Setup auth guard - TEMPORALMENTE DESHABILITADO
function setupAuthGuard() {
    // const token = localStorage.getItem('token');
    // if (!token && !window.location.href.includes('login')) {
    //     window.location.href = '/login.html';
    // }
}

// Print table function
function printTable(tableId, title) {
    const printWindow = window.open('', '_blank');
    const table = document.getElementById(tableId);
    
    if (!table) {
        showToast('Tabla no encontrada', 'error');
        return;
    }
    
    printWindow.document.write(`
        <html>
        <head>
            <title>${title}</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; }
                table { width: 100%; border-collapse: collapse; }
                th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
                th { background-color: #f2f2f2; }
                h1 { text-align: center; margin-bottom: 20px; }
            </style>
        </head>
        <body>
            <h1>${title}</h1>
            ${table.outerHTML}
        </body>
        </html>
    `);
    
    printWindow.document.close();
    printWindow.print();
}

// Export table to Excel
function exportTableToExcel(tableId, filename) {
    const table = document.getElementById(tableId);
    if (!table) {
        showToast('Tabla no encontrada', 'error');
        return;
    }
    
    let html = table.outerHTML;
    
    // Create a download link
    const url = 'data:application/vnd.ms-excel,' + encodeURIComponent(html);
    const downloadLink = document.createElement('a');
    downloadLink.href = url;
    downloadLink.download = filename + '.xls';
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
    
    showToast('Datos exportados exitosamente');
}

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => {
    setupAuthGuard();
});
