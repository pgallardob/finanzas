// Morosidad Module
let allArrears = [];
let filteredArrears = [];
let currentPage = 1;
const itemsPerPage = 10;
let currentDetail = null;

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    console.log('🚀 Morosidad module iniciado');
    loadArrears();
});

// Load arrears from API
async function loadArrears() {
    const tableBody = document.getElementById('arrearsTableBody');
    showLoading(tableBody);
    
    try {
        console.log('📥 Cargando morosos desde API...');
        
        const minMonths = document.getElementById('filterMonths')?.value || '1';
        const sortBy = document.getElementById('sortBy')?.value || 'days';
        
        const response = await apiRequest(`/arrears?minMonths=${minMonths}&sortBy=${sortBy}`);
        
        if (response.success) {
            allArrears = response.data.arrears || [];
            updateSummaryCards(response.data);
            
            filteredArrears = [...allArrears];
            currentPage = 1;
            renderTable();
            
            console.log('✅ Morosos cargados:', allArrears.length);
        } else {
            throw new Error(response.error || 'Error al cargar morosos');
        }
    } catch (error) {
        console.error('❌ Error al cargar morosos:', error);
        showToast('Error al cargar morosos: ' + error.message, 'error');
        tableBody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-red-500">Error al cargar datos</td></tr>';
    }
}

// Update summary cards
function updateSummaryCards(data) {
    document.getElementById('totalDebtors').textContent = data.total_debtors || 0;
    document.getElementById('totalDebt').textContent = formatCurrency(data.total_debt || 0);
    document.getElementById('criticalCount').textContent = data.critical_count || 0;
    document.getElementById('warningCount').textContent = data.warning_count || 0;
}

// Render table
function renderTable() {
    const tableBody = document.getElementById('arrearsTableBody');
    const start = (currentPage - 1) * itemsPerPage;
    const end = start + itemsPerPage;
    const pageData = filteredArrears.slice(start, end);
    
    if (pageData.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="8" class="text-center py-8 text-gray-500">No hay morosos registrados</td></tr>';
        renderPagination();
        updatePaginationInfo();
        return;
    }
    
    tableBody.innerHTML = pageData.map(arrear => {
        const statusClass = arrear.days_overdue > 90 ? 'bg-red-100 text-red-800' : 
                           arrear.days_overdue >= 30 ? 'bg-yellow-100 text-yellow-800' : 
                           'bg-orange-100 text-orange-800';
        const statusText = arrear.days_overdue > 90 ? 'Crítico' : 
                          arrear.days_overdue >= 30 ? 'Advertencia' : 
                          'Pendiente';
        
        return `
        <tr class="hover:bg-gray-50 transition">
            <td class="px-4 py-3 font-semibold">${arrear.unit_number}</td>
            <td class="px-4 py-3">${arrear.owner_name}</td>
            <td class="px-4 py-3 text-sm text-gray-600">${formatRut(arrear.owner_rut)}</td>
            <td class="px-4 py-3 text-center">
                <span class="inline-flex items-center justify-center w-8 h-8 rounded-full bg-red-100 text-red-800 font-bold text-sm">
                    ${arrear.months_overdue}
                </span>
            </td>
            <td class="px-4 py-3 text-right font-semibold text-red-600">
                ${formatCurrency(arrear.total_debt)}
            </td>
            <td class="px-4 py-3 text-center">
                <span class="inline-flex items-center justify-center w-10 h-8 rounded bg-gray-100 font-semibold text-sm ${arrear.days_overdue > 90 ? 'text-red-600' : ''}">
                    ${arrear.days_overdue}
                </span>
            </td>
            <td class="px-4 py-3 text-center">
                <span class="px-2 py-1 rounded-full text-xs font-medium ${statusClass}">
                    ${statusText}
                </span>
            </td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    <button type="button" onclick='showDetail("${arrear.property_id}")' 
                            class="text-blue-500 hover:text-blue-700" title="Ver detalle">
                        <i class="bi bi-eye text-lg pointer-events-none"></i>
                    </button>
                    <button type="button" onclick='sendNotificationSingle("${arrear.property_id}")' 
                            class="text-green-500 hover:text-green-700" title="Enviar notificación">
                        <i class="bi bi-envelope text-lg pointer-events-none"></i>
                    </button>
                </div>
            </td>
        </tr>
    `}).join('');
    
    renderPagination();
    updatePaginationInfo();
}

// Render pagination
function renderPagination() {
    const container = document.getElementById('paginationContainer');
    const totalPages = Math.ceil(filteredArrears.length / itemsPerPage);
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    let html = '';
    
    // Previous button
    html += `<button onclick="changePage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''} 
             class="px-3 py-1 rounded ${currentPage === 1 ? 'bg-gray-200 text-gray-400' : 'bg-blue-500 hover:bg-blue-600 text-white'}">←</button>`;
    
    // Page numbers
    for (let i = 1; i <= totalPages; i++) {
        if (i === currentPage) {
            html += `<button class="px-3 py-1 rounded bg-blue-600 text-white font-bold">${i}</button>`;
        } else {
            html += `<button onclick="changePage(${i})" class="px-3 py-1 rounded bg-gray-200 hover:bg-gray-300">${i}</button>`;
        }
    }
    
    // Next button
    html += `<button onclick="changePage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''} 
             class="px-3 py-1 rounded ${currentPage === totalPages ? 'bg-gray-200 text-gray-400' : 'bg-blue-500 hover:bg-blue-600 text-white'}">→</button>`;
    
    container.innerHTML = html;
}

// Change page
function changePage(page) {
    const totalPages = Math.ceil(filteredArrears.length / itemsPerPage);
    if (page < 1 || page > totalPages) return;
    
    currentPage = page;
    renderTable();
}

// Update pagination info
function updatePaginationInfo() {
    const start = (currentPage - 1) * itemsPerPage + 1;
    const end = Math.min(currentPage * itemsPerPage, filteredArrears.length);
    const total = filteredArrears.length;
    
    document.getElementById('paginationInfo').textContent = 
        total === 0 ? 'No hay registros' : `Mostrando ${start}-${end} de ${total} registros`;
}

// Apply filters
function applyFilters() {
    const searchText = document.getElementById('filterText').value.toLowerCase().trim();
    const minMonths = parseInt(document.getElementById('filterMonths').value) || 1;
    const sortBy = document.getElementById('sortBy').value || 'days';
    
    console.log('🔍 Aplicando filtros:', { searchText, minMonths, sortBy });
    
    // Filtrar por meses mínimos
    filteredArrears = allArrears.filter(arrear => {
        return arrear.months_overdue >= minMonths;
    });
    
    // Filtrar por texto de búsqueda
    if (searchText) {
        filteredArrears = filteredArrears.filter(arrear => {
            return arrear.unit_number.toLowerCase().includes(searchText) ||
                   arrear.owner_name.toLowerCase().includes(searchText) ||
                   arrear.owner_rut.toLowerCase().includes(searchText);
        });
    }
    
    // Ordenar
    filteredArrears.sort((a, b) => {
        if (sortBy === 'debt') return b.total_debt - a.total_debt;
        if (sortBy === 'months') return b.months_overdue - a.months_overdue;
        return b.days_overdue - a.days_overdue; // default 'days'
    });
    
    console.log('✅ Filtros aplicados:', filteredArrears.length, 'registros');
    
    currentPage = 1;
    renderTable();
}

// Clear filters - recarga desde servidor
function clearFilters() {
    document.getElementById('filterText').value = '';
    document.getElementById('filterMonths').value = '1';
    document.getElementById('sortBy').value = 'days';
    currentPage = 1;
    loadArrears(); // Recarga desde servidor con filtros limpios
}

// Show detail modal
async function showDetail(propertyId) {
    try {
        console.log('👁️ Mostrando detalle de:', propertyId);
        
        const arrear = allArrears.find(a => a.property_id === propertyId);
        if (!arrear) {
            showToast('No se encontró información', 'error');
            return;
        }
        
        currentDetail = arrear;
        
        const content = document.getElementById('detailContent');
        content.innerHTML = `
            <div class="space-y-4">
                <div class="grid grid-cols-2 gap-4">
                    <div class="bg-gray-50 p-3 rounded">
                        <p class="text-sm text-gray-500">Propiedad</p>
                        <p class="font-semibold">Casa ${arrear.unit_number}</p>
                    </div>
                    <div class="bg-gray-50 p-3 rounded">
                        <p class="text-sm text-gray-500">Propietario</p>
                        <p class="font-semibold">${arrear.owner_name}</p>
                    </div>
                    <div class="bg-gray-50 p-3 rounded">
                        <p class="text-sm text-gray-500">RUT</p>
                        <p class="font-semibold">${formatRut(arrear.owner_rut)}</p>
                    </div>
                    <div class="bg-gray-50 p-3 rounded">
                        <p class="text-sm text-gray-500">Teléfono</p>
                        <p class="font-semibold">${arrear.owner_phone || 'No registrado'}</p>
                    </div>
                </div>
                
                <div class="border-t pt-4">
                    <h4 class="font-semibold mb-3">Resumen de Deuda</h4>
                    <div class="grid grid-cols-3 gap-4">
                        <div class="text-center bg-red-50 p-3 rounded">
                            <p class="text-2xl font-bold text-red-600">${arrear.months_overdue}</p>
                            <p class="text-sm text-gray-600">Meses adeudados</p>
                        </div>
                        <div class="text-center bg-orange-50 p-3 rounded">
                            <p class="text-2xl font-bold text-orange-600">${arrear.days_overdue}</p>
                            <p class="text-sm text-gray-600">Días de atraso</p>
                        </div>
                        <div class="text-center bg-yellow-50 p-3 rounded">
                            <p class="text-2xl font-bold text-yellow-600">${formatCurrency(arrear.total_debt)}</p>
                            <p class="text-sm text-gray-600">Deuda total</p>
                        </div>
                    </div>
                </div>
                
                <div class="border-t pt-4">
                    <h4 class="font-semibold mb-2">Contacto</h4>
                    <p class="text-sm"><i class="bi bi-envelope mr-2"></i> ${arrear.owner_email || 'No registrado'}</p>
                    <p class="text-sm"><i class="bi bi-phone mr-2"></i> ${arrear.owner_phone || 'No registrado'}</p>
                </div>
                
                <div class="bg-gray-50 p-3 rounded text-sm">
                    <p><strong>Primer vencimiento:</strong> ${formatDate(arrear.oldest_due_date)}</p>
                    <p><strong>Último vencimiento:</strong> ${formatDate(arrear.last_due_date)}</p>
                </div>
            </div>
        `;
        
        openModal('detailModal');
    } catch (error) {
        console.error('❌ Error al mostrar detalle:', error);
        showToast('Error al cargar detalle', 'error');
    }
}

// Send notification to all
async function sendNotification() {
    if (!currentDetail) {
        showToast('No hay información de contacto', 'error');
        return;
    }
    
    // Simulación de envío de notificación
    showToast(`Notificación enviada a ${currentDetail.owner_name}`, 'success');
    closeModal('detailModal');
}

// Send notification to single arrear
async function sendNotificationSingle(propertyId) {
    const arrear = allArrears.find(a => a.property_id === propertyId);
    if (!arrear) {
        showToast('No se encontró información', 'error');
        return;
    }
    
    // Simulación de envío
    showToast(`Notificación enviada a ${arrear.owner_name}`, 'success');
}

// Export data
function exportData() {
    if (filteredArrears.length === 0) {
        showToast('No hay datos para exportar', 'error');
        return;
    }
    
    const data = filteredArrears.map(arrear => ({
        'N° Casa': arrear.unit_number,
        'Propietario': arrear.owner_name,
        'RUT': arrear.owner_rut,
        'Teléfono': arrear.owner_phone || '',
        'Email': arrear.owner_email || '',
        'Meses Adeudados': arrear.months_overdue,
        'Deuda Total': arrear.total_debt,
        'Días Atraso': arrear.days_overdue,
        'Estado': arrear.days_overdue > 90 ? 'Crítico' : arrear.days_overdue >= 30 ? 'Advertencia' : 'Pendiente',
        'Primer Vencimiento': arrear.oldest_due_date,
        'Último Vencimiento': arrear.last_due_date
    }));
    
    exportToExcel(data, 'morosidad');
    showToast('Datos exportados correctamente', 'success');
}

// Print data
function printData() {
    printTable('arrearsTable', 'Reporte de Morosidad');
}

// Utility functions
function formatCurrency(amount) {
    return new Intl.NumberFormat('es-CL', {
        style: 'currency',
        currency: 'CLP',
        minimumFractionDigits: 0
    }).format(amount);
}

function formatRut(rut) {
    if (!rut) return '-';
    return rut;
}

function formatDate(dateStr) {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    return date.toLocaleDateString('es-CL', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
}

// API request helper
async function apiRequest(endpoint, options = {}) {
    const url = `http://localhost:3001/api${endpoint}`;
    const response = await fetch(url, {
        headers: {
            'Content-Type': 'application/json'
        },
        ...options
    });
    
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    return response.json();
}

// Expose functions globally
window.loadArrears = loadArrears;
window.applyFilters = applyFilters;
window.clearFilters = clearFilters;
window.changePage = changePage;
window.showDetail = showDetail;
window.sendNotification = sendNotification;
window.sendNotificationSingle = sendNotificationSingle;
window.exportData = exportData;
window.printData = printData;
window.closeModal = closeModal;

console.log('✅ Morosidad module cargado');
