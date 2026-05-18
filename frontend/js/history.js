// History Module - Registro completo de actividades del sistema

let allPayments = [];
let allExpenses = [];
let allOwners = [];
let allProperties = [];
let allEmployees = [];
let allPayslips = [];
let allCharges = [];
let currentTab = 'all';
let filteredData = [];
let currentItem = null;

// Pagination
let currentPage = 1;
const itemsPerPage = 5;

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    loadHistoryData();
    // No default dates - show all data like "Limpiar" state
    // User can set date filters manually if needed
});

function setDefaultDates() {
    const now = new Date();
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    
    document.getElementById('filterStart').value = firstDay.toISOString().split('T')[0];
    document.getElementById('filterEnd').value = now.toISOString().split('T')[0];
}

async function loadHistoryData() {
    try {
        showLoading(true);
        
        // Load all entities in parallel
        const [
            paymentsRes, expensesRes, ownersRes, propertiesRes, 
            employeesRes, payslipsRes, chargesRes
        ] = await Promise.all([
            api.getPayments(),
            api.getExpenses(),
            api.getOwners(),
            api.getProperties(),
            api.getEmployees(),
            api.getPayslips(),
            api.getCharges()
        ]);
        
        allPayments = paymentsRes.data || [];
        allExpenses = expensesRes.data || [];
        allOwners = ownersRes.data || [];
        allProperties = propertiesRes.data || [];
        allEmployees = employeesRes.data || [];
        allPayslips = payslipsRes.data || [];
        allCharges = chargesRes.data || [];
        
        console.log('✅ Payments:', allPayments.length);
        console.log('✅ Expenses:', allExpenses.length);
        console.log('✅ Owners:', allOwners.length);
        console.log('✅ Properties:', allProperties.length);
        console.log('✅ Employees:', allEmployees.length);
        console.log('✅ Payslips:', allPayslips.length);
        console.log('✅ Charges:', allCharges.length);
        
        applyFilters();
    } catch (error) {
        console.error('❌ Error loading history:', error);
        showToast('Error al cargar historial', 'error');
    } finally {
        showLoading(false);
    }
}

function showLoading(show) {
    const tbody = document.getElementById('historyTableBody');
    if (show) {
        tbody.innerHTML = '<tr><td colspan="7" class="px-4 py-8 text-center text-gray-500"><i class="bi bi-arrow-repeat spin"></i> Cargando...</td></tr>';
    }
}

function switchTab(tab) {
    currentTab = tab;
    
    // Update tab styles for all tabs
    const tabs = ['all', 'payments', 'expenses', 'owners', 'properties', 'charges', 'employees', 'payslips'];
    tabs.forEach(t => {
        const btn = document.getElementById(`tab${t.charAt(0).toUpperCase() + t.slice(1)}`);
        if (btn) {
            if (t === tab) {
                btn.classList.remove('border-transparent', 'text-gray-500');
                btn.classList.add('border-blue-500', 'text-blue-600');
            } else {
                btn.classList.remove('border-blue-500', 'text-blue-600');
                btn.classList.add('border-transparent', 'text-gray-500');
            }
        }
    });
    
    // Reset pagination when switching tabs
    currentPage = 1;
    
    // Apply filters with current tab
    applyFilters();
}

function applyFilters() {
    const startDate = document.getElementById('filterStart').value;
    const endDate = document.getElementById('filterEnd').value;
    const typeFilter = document.getElementById('filterType').value;
    const search = document.getElementById('filterSearch').value.toLowerCase();
    
    console.log('🔄 applyFilters called:', { startDate, endDate, typeFilter, search, currentTab });
    
    let data = [];
    
    // Helper function for date matching
    const matchesDate = (itemDate) => {
        if (!itemDate) return true;
        if (!startDate && !endDate) return true;
        const date = new Date(itemDate);
        const start = startDate ? new Date(startDate) : null;
        const end = endDate ? new Date(endDate + 'T23:59:59') : null;
        return (!start || date >= start) && (!end || date <= end);
    };
    
    // Helper function for search matching
    const matchesSearch = (...fields) => {
        if (!search) return true;
        return fields.some(field => (field || '').toLowerCase().includes(search));
    };
    
    // Helper function for type filtering
    const matchesTypeFilter = (recordType) => {
        if (!typeFilter) return true;
        const typeMap = {
            'income': ['payment'],
            'expense': ['expense'],
            'owner': ['owner'],
            'property': ['property'],
            'employee': ['employee'],
            'payslip': ['payslip'],
            'charge': ['charge']
        };
        return typeMap[typeFilter]?.includes(recordType) || false;
    };
    
    // PAYMENTS - always include if no type filter OR type is income
    if ((!typeFilter || typeFilter === 'income') && (currentTab === 'payments' || currentTab === 'all')) {
        console.log('📊 Processing payments:', allPayments.length);
        const filtered = allPayments.filter(p => {
            const dateOk = matchesDate(p.payment_date);
            const searchOk = matchesSearch(p.owners?.full_name, p.properties?.unit_number, p.payment_method);
            return dateOk && searchOk;
        }).map(p => ({...p, recordType: 'payment', date: p.payment_date}));
        data.push(...filtered);
    }
    
    // EXPENSES - always include if no type filter OR type is expense
    if ((!typeFilter || typeFilter === 'expense') && (currentTab === 'expenses' || currentTab === 'all')) {
        console.log('📊 Processing expenses:', allExpenses.length);
        const filtered = allExpenses.filter(e => {
            const dateOk = matchesDate(e.expense_date || e.date);
            const searchOk = matchesSearch(e.description, e.expense_categories?.name, e.providers?.name);
            return dateOk && searchOk;
        }).map(e => ({...e, recordType: 'expense', date: e.expense_date || e.date}));
        data.push(...filtered);
    }
    
    // OWNERS - include only if type filter is owner or no filter AND tab matches
    if ((!typeFilter || typeFilter === 'owner') && (currentTab === 'owners' || currentTab === 'all')) {
        console.log('📊 Processing owners:', allOwners.length);
        const filtered = allOwners.filter(o => {
            const dateOk = matchesDate(o.created_at);
            const searchOk = matchesSearch(o.full_name, o.rut, o.email, o.phone);
            return dateOk && searchOk;
        }).map(o => ({...o, recordType: 'owner', date: o.created_at}));
        data.push(...filtered);
    }
    
    // PROPERTIES
    if ((!typeFilter || typeFilter === 'property') && (currentTab === 'properties' || currentTab === 'all')) {
        console.log('📊 Processing properties:', allProperties.length);
        const filtered = allProperties.filter(p => {
            const dateOk = matchesDate(p.created_at);
            const searchOk = matchesSearch(p.unit_number, p.owners?.full_name);
            return dateOk && searchOk;
        }).map(p => ({...p, recordType: 'property', date: p.created_at}));
        data.push(...filtered);
    }
    
    // EMPLOYEES
    if ((!typeFilter || typeFilter === 'employee') && (currentTab === 'employees' || currentTab === 'all')) {
        console.log('📊 Processing employees:', allEmployees.length);
        const filtered = allEmployees.filter(e => {
            const dateOk = matchesDate(e.created_at);
            const searchOk = matchesSearch(e.full_name, e.rut, e.position);
            return dateOk && searchOk;
        }).map(e => ({...e, recordType: 'employee', date: e.created_at}));
        data.push(...filtered);
    }
    
    // PAYSLIPS
    if ((!typeFilter || typeFilter === 'payslip') && (currentTab === 'payslips' || currentTab === 'all')) {
        console.log('📊 Processing payslips:', allPayslips.length);
        const filtered = allPayslips.filter(p => {
            const dateOk = matchesDate(p.created_at);
            const searchOk = matchesSearch(p.employees?.full_name, p.employee_rut, p.period);
            return dateOk && searchOk;
        }).map(p => ({...p, recordType: 'payslip', date: p.created_at}));
        data.push(...filtered);
    }
    
    // CHARGES
    if ((!typeFilter || typeFilter === 'charge') && (currentTab === 'charges' || currentTab === 'all')) {
        console.log('📊 Processing charges:', allCharges.length);
        const filtered = allCharges.filter(c => {
            const dateOk = matchesDate(c.created_at);
            const searchOk = matchesSearch(c.properties?.unit_number, c.period);
            return dateOk && searchOk;
        }).map(c => ({...c, recordType: 'charge', date: c.created_at}));
        data.push(...filtered);
    }
    
    // Sort by date descending
    data.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    
    filteredData = data;
    currentPage = 1; // Reset to first page on filter
    renderTable();
    updateSummary();
    updatePagination();
}

function formatPeriod(period) {
    if (!period) return '-';
    const [year, month] = period.split('-');
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return `${months[parseInt(month) - 1]} ${year}`;
}

function clearFilters() {
    document.getElementById('filterStart').value = '';
    document.getElementById('filterEnd').value = '';
    document.getElementById('filterType').value = '';
    document.getElementById('filterSearch').value = '';
    
    // Reset pagination when clearing filters
    currentPage = 1;
    
    applyFilters();
}

function renderTable() {
    const tbody = document.getElementById('historyTableBody');
    
    if (filteredData.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="px-4 py-8 text-center text-gray-500">
                    <i class="bi bi-inbox text-4xl mb-2 block"></i>
                    No se encontraron registros
                </td>
            </tr>
        `;
        document.getElementById('paginationInfo').textContent = '0 registros';
        return;
    }
    
    // Calculate pagination
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    const pageData = filteredData.slice(startIndex, endIndex);
    
    tbody.innerHTML = pageData.map(item => {
        switch(item.recordType) {
            case 'payment': return renderPaymentRow(item);
            case 'expense': return renderExpenseRow(item);
            case 'owner': return renderOwnerRow(item);
            case 'property': return renderPropertyRow(item);
            case 'employee': return renderEmployeeRow(item);
            case 'payslip': return renderPayslipRow(item);
            case 'charge': return renderChargeRow(item);
            default: return '';
        }
    }).join('');
}

function updatePagination() {
    const totalPages = Math.ceil(filteredData.length / itemsPerPage);
    const startIndex = (currentPage - 1) * itemsPerPage + 1;
    const endIndex = Math.min(currentPage * itemsPerPage, filteredData.length);
    
    // Update info text
    document.getElementById('paginationInfo').textContent = 
        filteredData.length > 0 
            ? `Mostrando ${startIndex}-${endIndex} de ${filteredData.length} registros`
            : '0 registros';
    
    // Render pagination controls like properties.html
    renderPaginationControls(totalPages);
}

function renderPaginationControls(totalPages) {
    const container = document.getElementById('paginationContainer');
    
    if (!container) {
        // Fallback if container doesn't exist - use original button method
        document.getElementById('pageInfo').textContent = `Página ${currentPage} de ${totalPages || 1}`;
        document.getElementById('btnPrev').disabled = currentPage <= 1;
        document.getElementById('btnNext').disabled = currentPage >= totalPages || totalPages === 0;
        return;
    }
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    let html = '<div class="flex justify-center gap-1">';
    
    // Previous button with icon
    html += `<button onclick="changePage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''} 
             class="px-3 py-1 rounded ${currentPage === 1 ? 'bg-gray-300 cursor-not-allowed' : 'bg-blue-500 hover:bg-blue-600 text-white'}">
             <i class="bi bi-chevron-left"></i>
             </button>`;
    
    // Page numbers
    const maxVisible = 5;
    let startPage = Math.max(1, currentPage - Math.floor(maxVisible / 2));
    let endPage = Math.min(totalPages, startPage + maxVisible - 1);
    
    if (endPage - startPage < maxVisible - 1) {
        startPage = Math.max(1, endPage - maxVisible + 1);
    }
    
    // First page + ellipsis
    if (startPage > 1) {
        html += `<button onclick="changePage(1)" class="px-3 py-1 rounded bg-gray-200 hover:bg-gray-300">1</button>`;
        if (startPage > 2) html += '<span class="px-2 py-1">...</span>';
    }
    
    // Page numbers
    for (let i = startPage; i <= endPage; i++) {
        if (i === currentPage) {
            html += `<button class="px-3 py-1 rounded bg-blue-600 text-white font-bold">${i}</button>`;
        } else {
            html += `<button onclick="changePage(${i})" class="px-3 py-1 rounded bg-gray-200 hover:bg-gray-300">${i}</button>`;
        }
    }
    
    // Last page + ellipsis
    if (endPage < totalPages) {
        if (endPage < totalPages - 1) html += '<span class="px-2 py-1">...</span>';
        html += `<button onclick="changePage(${totalPages})" class="px-3 py-1 rounded bg-gray-200 hover:bg-gray-300">${totalPages}</button>`;
    }
    
    // Next button with icon
    html += `<button onclick="changePage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''} 
             class="px-3 py-1 rounded ${currentPage === totalPages ? 'bg-gray-300 cursor-not-allowed' : 'bg-blue-500 hover:bg-blue-600 text-white'}">
             <i class="bi bi-chevron-right"></i>
             </button>`;
    
    html += '</div>';
    container.innerHTML = html;
}

function changePage(page) {
    const totalPages = Math.ceil(filteredData.length / itemsPerPage);
    
    // Validar límites
    if (page < 1 || page > totalPages) return;
    
    currentPage = page;
    renderTable();
    updatePagination();
    
    // Scroll to top of table
    document.querySelector('table')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Render row for each entity type with action buttons
function renderActions(type, id, item) {
    // Escapar el ID para evitar problemas con comillas
    const safeId = String(id).replace(/'/g, "\\'");
    return `
        <div class="flex justify-center gap-2">
            <button onclick="viewDetail('${type}', '${safeId}')" class="text-blue-500 hover:text-blue-700" title="Ver">
                <i class="bi bi-eye"></i>
            </button>
            <button onclick="editItem('${type}', '${safeId}')" class="text-yellow-500 hover:text-yellow-700" title="Editar">
                <i class="bi bi-pencil"></i>
            </button>
            <button onclick="printItem('${type}', '${safeId}')" class="text-purple-500 hover:text-purple-700" title="Imprimir">
                <i class="bi bi-printer"></i>
            </button>
            <button onclick="deleteItem('${type}', '${safeId}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                <i class="bi bi-trash"></i>
            </button>
        </div>
    `;
}

function renderPaymentRow(p) {
    const date = new Date(p.payment_date);
    const dateStr = date.toLocaleDateString('es-CL');
    const amount = p.amount || 0;
    const status = p.status || 'pending';
    
    const statusBadge = {
        'approved': '<span class="px-2 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">Aprobado</span>',
        'pending': '<span class="px-2 py-1 bg-yellow-100 text-yellow-800 rounded-full text-xs font-medium">Pendiente</span>',
        'rejected': '<span class="px-2 py-1 bg-red-100 text-red-800 rounded-full text-xs font-medium">Rechazado</span>'
    }[status] || status;
    
    return `
        <tr class="hover:bg-gray-50">
            <td class="px-4 py-3">${dateStr}</td>
            <td class="px-4 py-3">
                <span class="inline-flex items-center gap-1 px-2 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">
                    <i class="bi bi-arrow-down-left"></i> Ingreso
                </span>
            </td>
            <td class="px-4 py-3 font-medium">${p.properties?.owners?.full_name || 'N/A'}</td>
            <td class="px-4 py-3">${p.properties?.unit_number || '-'}</td>
            <td class="px-4 py-3 text-right text-green-600 font-medium">+${formatMoney(amount)}</td>
            <td class="px-4 py-3 text-center">${statusBadge}</td>
            <td class="px-4 py-3 text-center">${renderActions('payment', p.id, p)}</td>
        </tr>
    `;
}

function renderExpenseRow(e) {
    const date = new Date(e.expense_date || e.date);
    const dateStr = date.toLocaleDateString('es-CL');
    const amount = e.amount || 0;
    
    return `
        <tr class="hover:bg-gray-50">
            <td class="px-4 py-3">${dateStr}</td>
            <td class="px-4 py-3">
                <span class="inline-flex items-center gap-1 px-2 py-1 bg-red-100 text-red-800 rounded-full text-xs font-medium">
                    <i class="bi bi-arrow-up-right"></i> Egreso
                </span>
            </td>
            <td class="px-4 py-3 font-medium">${e.description || 'Sin descripción'}</td>
            <td class="px-4 py-3">${e.expense_categories?.name || e.category || '-'}</td>
            <td class="px-4 py-3 text-right text-red-600 font-medium">-${formatMoney(amount)}</td>
            <td class="px-4 py-3 text-center">
                <span class="px-2 py-1 bg-gray-100 text-gray-800 rounded-full text-xs font-medium">Registrado</span>
            </td>
            <td class="px-4 py-3 text-center">${renderActions('expense', e.id, e)}</td>
        </tr>
    `;
}

function renderOwnerRow(o) {
    const date = new Date(o.created_at);
    const dateStr = date.toLocaleDateString('es-CL');
    
    return `
        <tr class="hover:bg-gray-50">
            <td class="px-4 py-3">${dateStr}</td>
            <td class="px-4 py-3">
                <span class="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-medium">
                    <i class="bi bi-person"></i> Propietario
                </span>
            </td>
            <td class="px-4 py-3 font-medium">${o.full_name || 'N/A'}</td>
            <td class="px-4 py-3">${o.rut || '-'}</td>
            <td class="px-4 py-3 text-center">-</td>
            <td class="px-4 py-3 text-center">
                <span class="px-2 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">Activo</span>
            </td>
            <td class="px-4 py-3 text-center">${renderActions('owner', o.rut, o)}</td>
        </tr>
    `;
}

function renderPropertyRow(p) {
    const date = new Date(p.created_at);
    const dateStr = date.toLocaleDateString('es-CL');
    
    return `
        <tr class="hover:bg-gray-50">
            <td class="px-4 py-3">${dateStr}</td>
            <td class="px-4 py-3">
                <span class="inline-flex items-center gap-1 px-2 py-1 bg-purple-100 text-purple-800 rounded-full text-xs font-medium">
                    <i class="bi bi-house"></i> Propiedad
                </span>
            </td>
            <td class="px-4 py-3 font-medium">Casa ${p.unit_number || 'N/A'}</td>
            <td class="px-4 py-3">${p.owners?.full_name || 'Sin propietario'}</td>
            <td class="px-4 py-3 text-center">-</td>
            <td class="px-4 py-3 text-center">
                <span class="px-2 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">Activa</span>
            </td>
            <td class="px-4 py-3 text-center">${renderActions('property', p.id, p)}</td>
        </tr>
    `;
}

function renderEmployeeRow(e) {
    const date = new Date(e.created_at);
    const dateStr = date.toLocaleDateString('es-CL');
    
    const statusColors = {
        'activo': 'bg-green-100 text-green-800',
        'desvinculado': 'bg-red-100 text-red-800'
    };
    const statusLabel = e.status === 'desvinculado' ? 'Desvinculado' : (e.status || 'Activo');
    
    return `
        <tr class="hover:bg-gray-50">
            <td class="px-4 py-3">${dateStr}</td>
            <td class="px-4 py-3">
                <span class="inline-flex items-center gap-1 px-2 py-1 bg-cyan-100 text-cyan-800 rounded-full text-xs font-medium">
                    <i class="bi bi-person-workspace"></i> Empleado
                </span>
            </td>
            <td class="px-4 py-3 font-medium">${e.full_name || 'N/A'}</td>
            <td class="px-4 py-3">${e.position || '-'}</td>
            <td class="px-4 py-3 text-right">${formatMoney(e.salary)}</td>
            <td class="px-4 py-3 text-center">
                <span class="px-2 py-1 ${statusColors[e.status] || 'bg-gray-100 text-gray-800'} rounded-full text-xs font-medium">
                    ${statusLabel}
                </span>
            </td>
            <td class="px-4 py-3 text-center">${renderActions('employee', e.rut || e.id, e)}</td>
        </tr>
    `;
}

function renderPayslipRow(p) {
    const date = new Date(p.created_at);
    const dateStr = date.toLocaleDateString('es-CL');
    
    return `
        <tr class="hover:bg-gray-50">
            <td class="px-4 py-3">${dateStr}</td>
            <td class="px-4 py-3">
                <span class="inline-flex items-center gap-1 px-2 py-1 bg-indigo-100 text-indigo-800 rounded-full text-xs font-medium">
                    <i class="bi bi-file-earmark-text"></i> Liquidación
                </span>
            </td>
            <td class="px-4 py-3 font-medium">${p.employees?.full_name || p.employee_rut || 'N/A'}</td>
            <td class="px-4 py-3">${formatPeriod(p.period)}</td>
            <td class="px-4 py-3 text-right font-medium">${formatMoney(p.total)}</td>
            <td class="px-4 py-3 text-center">
                <span class="px-2 py-1 ${p.pdf_url ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'} rounded-full text-xs font-medium">
                    ${p.pdf_url ? 'Con PDF' : 'Sin PDF'}
                </span>
            </td>
            <td class="px-4 py-3 text-center">${renderActions('payslip', p.id, p)}</td>
        </tr>
    `;
}

function renderChargeRow(c) {
    const date = new Date(c.created_at);
    const dateStr = date.toLocaleDateString('es-CL');
    
    const statusColors = {
        'paid': 'bg-green-100 text-green-800',
        'pending': 'bg-yellow-100 text-yellow-800',
        'partial': 'bg-orange-100 text-orange-800',
        'overdue': 'bg-red-100 text-red-800'
    };
    
    return `
        <tr class="hover:bg-gray-50">
            <td class="px-4 py-3">${dateStr}</td>
            <td class="px-4 py-3">
                <span class="inline-flex items-center gap-1 px-2 py-1 bg-orange-100 text-orange-800 rounded-full text-xs font-medium">
                    <i class="bi bi-receipt"></i> Cobro
                </span>
            </td>
            <td class="px-4 py-3 font-medium">${c.properties?.unit_number || 'N/A'}</td>
            <td class="px-4 py-3">${formatPeriod(c.period)}</td>
            <td class="px-4 py-3 text-right font-medium">${formatMoney(c.amount)}</td>
            <td class="px-4 py-3 text-center">
                <span class="px-2 py-1 ${statusColors[c.status] || 'bg-gray-100 text-gray-800'} rounded-full text-xs font-medium">
                    ${c.status || 'Pendiente'}
                </span>
            </td>
            <td class="px-4 py-3 text-center">${renderActions('charge', c.id, c)}</td>
        </tr>
    `;
}

function updateSummary() {
    // Income from approved payments
    const incomeTotal = filteredData
        .filter(i => i.recordType === 'payment' && i.status === 'approved')
        .reduce((sum, p) => sum + (p.amount || 0), 0);
    
    // Expenses
    const expenseTotal = filteredData
        .filter(i => i.recordType === 'expense')
        .reduce((sum, e) => sum + (e.amount || 0), 0);
    
    // Charges (Cobros) - sum of all charges
    const chargesTotal = filteredData
        .filter(i => i.recordType === 'charge')
        .reduce((sum, c) => sum + (c.amount || 0), 0);
    
    // Counts
    const incomeCount = filteredData.filter(i => i.recordType === 'payment').length;
    const expenseCount = filteredData.filter(i => i.recordType === 'expense').length;
    const chargesCount = filteredData.filter(i => i.recordType === 'charge').length;
    
    // Update cards
    document.getElementById('totalIncome').textContent = formatMoney(incomeTotal);
    document.getElementById('totalExpenses').textContent = formatMoney(expenseTotal);
    document.getElementById('balance').textContent = formatMoney(incomeTotal - expenseTotal);
    document.getElementById('totalCharges').textContent = formatMoney(chargesTotal);
    document.getElementById('incomeCount').textContent = `${incomeCount} transacciones`;
    document.getElementById('expenseCount').textContent = `${expenseCount} transacciones`;
    document.getElementById('chargesCount').textContent = `${chargesCount} cobros`;
    
    // Update period label
    const start = document.getElementById('filterStart').value;
    const end = document.getElementById('filterEnd').value;
    if (start && end) {
        document.getElementById('periodLabel').textContent = 'Filtrado';
        document.getElementById('dateRange').textContent = `${new Date(start).toLocaleDateString('es-CL')} - ${new Date(end).toLocaleDateString('es-CL')}`;
    } else {
        document.getElementById('periodLabel').textContent = 'Todo';
        document.getElementById('dateRange').textContent = 'Todo el historial';
    }
}

async function viewDetail(type, id) {
    try {
        // Store current item for modal actions
        currentItem = { type, id };
        
        let content = '';
        
        switch(type) {
            case 'payment': {
                const item = allPayments.find(p => String(p.id) === String(id));
                if (!item) throw new Error('Pago no encontrado');
                
                // El propietario está anidado en properties.owners
                const ownerName = item.properties?.owners?.full_name || 
                                 item.properties?.owner_rut || 'N/A';
                const unitNumber = item.properties?.unit_number || '-';
                
                content = `
                    <div class="grid grid-cols-2 gap-4">
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">Propietario</label>
                            <p class="font-medium">${ownerName}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Propiedad</label>
                            <p class="font-medium">${unitNumber}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Monto</label>
                            <p class="font-medium text-green-600">${formatMoney(item.amount)}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Fecha</label>
                            <p class="font-medium">${item.payment_date ? new Date(item.payment_date).toLocaleDateString('es-CL') : '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Método</label>
                            <p class="font-medium">${item.payment_method || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Estado</label>
                            <p class="font-medium">${item.status || 'Pendiente'}</p>
                        </div>
                        ${item.notes ? `
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">Notas</label>
                            <p class="font-medium">${item.notes}</p>
                        </div>
                        ` : ''}
                    </div>
                `;
                break;
            }
            case 'expense': {
                const item = allExpenses.find(e => String(e.id) === String(id));
                if (!item) throw new Error('Egreso no encontrado');
                
                content = `
                    <div class="grid grid-cols-2 gap-4">
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">Descripción</label>
                            <p class="font-medium">${item.description || 'Sin descripción'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Categoría</label>
                            <p class="font-medium">${item.expense_categories?.name || item.category || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Monto</label>
                            <p class="font-medium text-red-600">${formatMoney(item.amount)}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Fecha</label>
                            <p class="font-medium">${item.expense_date || item.date ? new Date(item.expense_date || item.date).toLocaleDateString('es-CL') : '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Proveedor</label>
                            <p class="font-medium">${item.providers?.name || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Documento</label>
                            <p class="font-medium">${item.document_number || '-'}</p>
                        </div>
                    </div>
                `;
                break;
            }
            case 'owner': {
                // Los propietarios usan RUT como clave primaria (no tienen id)
                const item = allOwners.find(o => o.rut === id || String(o.id) === String(id));
                if (!item) throw new Error('Propietario no encontrado');
                
                // Buscar propiedades asociadas a este propietario
                // Las propiedades vienen con objeto 'owners' anidado desde el backend
                const ownerRut = item.rut?.toString().trim().toLowerCase();
                const ownerId = String(item.id);
                
                const ownerProperties = allProperties.filter(p => {
                    // Verificar en objeto owners anidado (como viene del backend)
                    const nestedOwner = p.owners || p.owner;
                    if (nestedOwner) {
                        const nestedId = nestedOwner.id ? String(nestedOwner.id) : null;
                        const nestedRut = nestedOwner.rut?.toString().trim().toLowerCase();
                        if (nestedId === ownerId || nestedRut === ownerRut) {
                            return true;
                        }
                    }
                    
                    // Verificar campos directos (fallback)
                    const directId = p.owner_id ? String(p.owner_id) : null;
                    const directRut = p.owner_rut?.toString().trim().toLowerCase();
                    if (directId === ownerId || directRut === ownerRut) {
                        return true;
                    }
                    
                    return false;
                });
                
                const propertyNumbers = ownerProperties.map(p => p.unit_number).filter(Boolean).join(', ') || 'Sin propiedades asignadas';
                
                content = `
                    <div class="grid grid-cols-2 gap-4">
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">Nombre</label>
                            <p class="font-medium text-lg">${item.full_name || 'N/A'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">RUT</label>
                            <p class="font-medium">${item.rut || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Email</label>
                            <p class="font-medium">${item.email || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Teléfono</label>
                            <p class="font-medium">${item.phone || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Estado</label>
                            <p class="font-medium">${item.active !== false ? 'Activo' : 'Inactivo'}</p>
                        </div>
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">N° de Casa/Propiedades</label>
                            <p class="font-medium text-blue-600">${propertyNumbers || 'Sin propiedades asignadas'}</p>
                        </div>
                    </div>
                `;
                break;
            }
            case 'property': {
                const item = allProperties.find(p => String(p.id) === String(id));
                if (!item) throw new Error('Propiedad no encontrada');
                
                // Buscar propietario manualmente
                const owner = item.owner_rut ? allOwners.find(o => o.rut === item.owner_rut || String(o.id) === String(item.owner_id)) :
                              item.owner_id ? allOwners.find(o => String(o.id) === String(item.owner_id)) : null;
                const ownerName = owner?.full_name || 'Sin propietario';
                
                content = `
                    <div class="grid grid-cols-2 gap-4">
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">Propietario</label>
                            <p class="font-medium text-lg">${ownerName}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">N° de Casa/Unidad</label>
                            <p class="font-medium text-blue-600">${item.unit_number || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Estado</label>
                            <p class="font-medium">${item.active !== false ? 'Activa' : 'Inactiva'}</p>
                        </div>
                    </div>
                `;
                break;
            }
            case 'employee': {
                const item = allEmployees.find(e => String(e.rut) === String(id) || String(e.id) === String(id));
                if (!item) throw new Error('Empleado no encontrado');
                
                content = `
                    <div class="grid grid-cols-2 gap-4">
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">Nombre</label>
                            <p class="font-medium">${item.full_name || 'N/A'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">RUT</label>
                            <p class="font-medium">${item.rut || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Cargo</label>
                            <p class="font-medium">${item.position || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Salario</label>
                            <p class="font-medium">${formatMoney(item.salary)}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Estado</label>
                            <p class="font-medium">${item.status || 'Activo'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Fecha Ingreso</label>
                            <p class="font-medium">${item.start_date ? new Date(item.start_date).toLocaleDateString('es-CL') : '-'}</p>
                        </div>
                    </div>
                `;
                break;
            }
            case 'payslip': {
                const item = allPayslips.find(p => String(p.id) === String(id));
                if (!item) throw new Error('Liquidación no encontrada');
                
                // Buscar empleado manualmente
                const employee = item.employee_rut ? allEmployees.find(e => e.rut === item.employee_rut || String(e.id) === String(item.employee_rut)) : null;
                const employeeName = employee?.full_name || item.employees?.full_name || item.employee_name || 'N/A';
                
                content = `
                    <div class="grid grid-cols-2 gap-4">
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">Empleado</label>
                            <p class="font-medium text-lg">${employeeName}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Período</label>
                            <p class="font-medium">${item.period || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Sueldo Base</label>
                            <p class="font-medium">${formatMoney(item.base_salary || 0)}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Bonos</label>
                            <p class="font-medium text-green-600">+${formatMoney(item.bonuses || 0)}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Descuentos</label>
                            <p class="font-medium text-red-600">-${formatMoney(item.deductions || 0)}</p>
                        </div>
                        <div class="col-span-2 bg-blue-50 p-3 rounded-lg">
                            <label class="text-sm text-gray-500">Total a Pagar</label>
                            <p class="font-bold text-xl text-blue-600">${formatMoney(item.total || ((item.base_salary || 0) + (item.bonuses || 0) - (item.deductions || 0)))}</p>
                        </div>
                    </div>
                `;
                break;
            }
            case 'charge': {
                const item = allCharges.find(c => String(c.id) === String(id));
                if (!item) throw new Error('Cobro no encontrado');
                
                // Buscar propietario y propiedad manualmente
                const owner = item.owner_id ? allOwners.find(o => String(o.id) === String(item.owner_id) || o.rut === item.owner_rut) : 
                              item.owner_rut ? allOwners.find(o => o.rut === item.owner_rut) : null;
                const property = item.property_id ? allProperties.find(p => String(p.id) === String(item.property_id)) :
                                 item.property_unit ? allProperties.find(p => p.unit_number === item.property_unit) : null;
                
                const ownerName = owner?.full_name || item.owner_name || 'N/A';
                const unitNumber = property?.unit_number || item.property_unit || '-';
                
                content = `
                    <div class="grid grid-cols-2 gap-4">
                        <div class="col-span-2">
                            <label class="text-sm text-gray-500">Propietario</label>
                            <p class="font-medium text-lg">${ownerName}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">N° de Casa/Propiedad</label>
                            <p class="font-medium text-blue-600">${unitNumber}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Monto</label>
                            <p class="font-medium text-orange-600">${formatMoney(item.amount)}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Período</label>
                            <p class="font-medium">${item.period || '-'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Estado</label>
                            <p class="font-medium">${item.status === 'paid' ? 'Pagado' : item.status === 'partial' ? 'Parcial' : 'Pendiente'}</p>
                        </div>
                        <div>
                            <label class="text-sm text-gray-500">Fecha Vencimiento</label>
                            <p class="font-medium">${item.due_date ? new Date(item.due_date).toLocaleDateString('es-CL') : '-'}</p>
                        </div>
                    </div>
                `;
                break;
            }
            default:
                throw new Error('Tipo de registro no soportado');
        }
        
        document.getElementById('detailContent').innerHTML = content;
        openModal('detailModal');
    } catch (error) {
        console.error('Error in viewDetail:', error);
        showToast('Error al cargar detalle: ' + error.message, 'error');
    }
}

// Utility functions
function formatMoney(amount) {
    return '$' + (amount || 0).toLocaleString('es-CL');
}

function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
    document.getElementById(id).classList.add('flex');
}

function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    document.getElementById(id).classList.remove('flex');
}

// Action functions for table buttons
function editItem(type, id) {
    // Open inline edit modal instead of redirecting
    openEditModal(type, id);
}

let currentEditItem = null;

async function openEditModal(type, id) {
    try {
        // Find the item to edit - use flexible comparison (string vs number)
        let item = null;
        switch(type) {
            case 'payment': item = allPayments.find(p => String(p.id) === String(id)); break;
            case 'expense': item = allExpenses.find(e => String(e.id) === String(id)); break;
            case 'owner': item = allOwners.find(o => o.rut === id || String(o.id) === String(id)); break;
            case 'property': item = allProperties.find(p => String(p.id) === String(id)); break;
            case 'employee': item = allEmployees.find(e => String(e.rut) === String(id) || String(e.id) === String(id)); break;
            case 'payslip': item = allPayslips.find(p => String(p.id) === String(id)); break;
            case 'charge': item = allCharges.find(c => String(c.id) === String(id)); break;
        }
        
        if (!item) {
            console.error('Item not found:', { type, id, availableIds: 
                type === 'owner' ? allOwners.map(o => o.rut || o.id) :
                type === 'property' ? allProperties.map(p => p.id) :
                type === 'employee' ? allEmployees.map(e => e.id || e.rut) : 'N/A'
            });
            showToast('Registro no encontrado', 'error');
            return;
        }
        
        currentEditItem = { type, id: item.id || item.rut || id, item };
        
        // Build edit form based on type
        const formContent = buildEditForm(type, item);
        document.getElementById('editFormContent').innerHTML = formContent;
        document.getElementById('editModalTitle').textContent = `Editar ${getTypeLabel(type)}`;
        
        openModal('editModal');
    } catch (error) {
        console.error('Error opening edit modal:', error);
        showToast('Error al abrir edición', 'error');
    }
}

function getTypeLabel(type) {
    const labels = {
        'payment': 'Pago',
        'expense': 'Egreso',
        'owner': 'Propietario',
        'property': 'Propiedad',
        'employee': 'Empleado',
        'payslip': 'Liquidación',
        'charge': 'Cobro'
    };
    return labels[type] || type;
}

function buildEditForm(type, item) {
    switch(type) {
        case 'payment':
            // El propietario está anidado en properties.owners (según schema del backend)
            const paymentOwner = item.properties?.owners?.full_name || 
                                item.properties?.owner_rut || 'N/A';
            const paymentUnit = item.properties?.unit_number || '-';
            return `
                <div class="space-y-4">
                    <!-- Información de referencia (solo lectura) -->
                    <div class="bg-blue-50 p-3 rounded-lg border border-blue-200">
                        <h4 class="text-sm font-semibold text-blue-800 mb-2">Información del Pago</h4>
                        <div class="grid grid-cols-2 gap-2 text-sm">
                            <div>
                                <span class="text-gray-500">Propietario:</span>
                                <span class="font-medium text-gray-800">${paymentOwner}</span>
                            </div>
                            <div>
                                <span class="text-gray-500">Casa/Propiedad:</span>
                                <span class="font-medium text-blue-600">${paymentUnit}</span>
                            </div>
                        </div>
                    </div>
                    
                    <!-- Campos editables -->
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Monto <span class="text-red-500">*</span></label>
                        <input type="number" id="editAmount" value="${item.amount || 0}" class="w-full border rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Fecha de Pago <span class="text-red-500">*</span></label>
                        <input type="date" id="editDate" value="${item.payment_date?.split('T')[0] || ''}" class="w-full border rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500">
                    </div>
                </div>
            `;
        case 'expense':
            return `
                <div class="space-y-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Descripción</label>
                        <input type="text" id="editDescription" value="${item.description || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Monto</label>
                        <input type="number" id="editAmount" value="${item.amount || 0}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Fecha</label>
                        <input type="date" id="editDate" value="${(item.expense_date || item.date || '').split('T')[0]}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                </div>
            `;
        case 'owner':
            return `
                <div class="space-y-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Nombre Completo</label>
                        <input type="text" id="editFullName" value="${item.full_name || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">RUT</label>
                        <input type="text" id="editRut" value="${item.rut || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Email</label>
                        <input type="email" id="editEmail" value="${item.email || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Teléfono</label>
                        <input type="text" id="editPhone" value="${item.phone || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                </div>
            `;
        case 'employee':
            return `
                <div class="space-y-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Nombre Completo</label>
                        <input type="text" id="editFullName" value="${item.full_name || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Cargo</label>
                        <input type="text" id="editPosition" value="${item.position || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Salario</label>
                        <input type="number" id="editSalary" value="${item.salary || 0}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Estado</label>
                        <select id="editStatus" class="w-full border rounded-lg px-3 py-2">
                            <option value="activo" ${item.status === 'activo' ? 'selected' : ''}>Activo</option>
                            <option value="desvinculado" ${item.status === 'desvinculado' ? 'selected' : ''}>Desvinculado</option>
                        </select>
                    </div>
                </div>
            `;
        case 'payslip':
            return `
                <div class="space-y-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Sueldo Base</label>
                        <input type="number" id="editBase" value="${item.base_salary || 0}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Bonos</label>
                        <input type="number" id="editBonuses" value="${item.bonuses || 0}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Descuentos</label>
                        <input type="number" id="editDeductions" value="${item.deductions || 0}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Total</label>
                        <input type="number" id="editTotal" value="${item.total || 0}" readonly class="w-full border rounded-lg px-3 py-2 bg-gray-100">
                    </div>
                </div>
            `;
        case 'charge':
            return `
                <div class="space-y-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Monto</label>
                        <input type="number" id="editAmount" value="${item.amount || 0}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Período</label>
                        <input type="month" id="editPeriod" value="${item.period || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Estado</label>
                        <select id="editStatus" class="w-full border rounded-lg px-3 py-2">
                            <option value="pending" ${item.status === 'pending' ? 'selected' : ''}>Pendiente</option>
                            <option value="paid" ${item.status === 'paid' ? 'selected' : ''}>Pagado</option>
                            <option value="partial" ${item.status === 'partial' ? 'selected' : ''}>Parcial</option>
                        </select>
                    </div>
                </div>
            `;
        case 'property':
            return `
                <div class="space-y-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">N° de Casa/Unidad</label>
                        <input type="text" id="editUnitNumber" value="${item.unit_number || ''}" class="w-full border rounded-lg px-3 py-2">
                    </div>
                </div>
            `;
        default:
            return '<p>Edición no disponible para este tipo</p>';
    }
}

async function saveEdit() {
    try {
        if (!currentEditItem) return;
        
        const { type, id } = currentEditItem;
        let updateData = {};
        
        // Collect data based on type
        switch(type) {
            case 'payment':
                updateData = {
                    amount: parseFloat(document.getElementById('editAmount').value),
                    payment_date: document.getElementById('editDate').value
                    // payment_method y notes eliminados - no existen en schema de payments
                };
                await api.updatePayment(id, updateData);
                break;
            case 'expense':
                updateData = {
                    description: document.getElementById('editDescription').value,
                    amount: parseFloat(document.getElementById('editAmount').value),
                    expense_date: document.getElementById('editDate').value
                };
                await api.updateExpense(id, updateData);
                break;
            case 'owner':
                updateData = {
                    full_name: document.getElementById('editFullName').value,
                    rut: document.getElementById('editRut').value,
                    email: document.getElementById('editEmail').value,
                    phone: document.getElementById('editPhone').value
                };
                await api.updateOwner(id, updateData);
                break;
            case 'employee':
                updateData = {
                    full_name: document.getElementById('editFullName').value,
                    position: document.getElementById('editPosition').value,
                    salary: parseFloat(document.getElementById('editSalary').value),
                    status: document.getElementById('editStatus').value
                };
                await api.updateEmployee(id, updateData);
                break;
            case 'payslip':
                updateData = {
                    base_salary: parseFloat(document.getElementById('editBase').value),
                    bonuses: parseFloat(document.getElementById('editBonuses').value),
                    deductions: parseFloat(document.getElementById('editDeductions').value)
                    // El total se calcula en el backend
                };
                await api.updatePayslip(id, updateData);
                break;
            case 'charge':
                const periodValue = document.getElementById('editPeriod').value; // formato: 2026-04
                // Convertir YYYY-MM a fecha válida (primer día del mes)
                const periodDate = periodValue ? `${periodValue}-01` : null;
                updateData = {
                    amount: parseFloat(document.getElementById('editAmount').value),
                    period: periodDate, // Ahora es fecha válida: 2026-04-01
                    status: document.getElementById('editStatus').value
                };
                await api.updateCharge(id, updateData);
                break;
            case 'property':
                updateData = {
                    unit_number: document.getElementById('editUnitNumber').value
                };
                await api.updateProperty(id, updateData);
                break;
        }
        
        showToast('Registro actualizado correctamente');
        closeModal('editModal');
        loadHistoryData(); // Reload to reflect changes
    } catch (error) {
        console.error('Error saving edit:', error);
        showToast('Error al guardar: ' + (error.message || 'Error desconocido'), 'error');
    }
}

function printItem(type, id) {
    // Find item and print
    let item = null;
    let printUrl = null;
    
    switch(type) {
        case 'payment':
            item = allPayments.find(p => p.id === id);
            if (item) {
                window.print();
            }
            break;
        case 'expense':
            item = allExpenses.find(e => e.id === id);
            if (item) {
                window.print();
            }
            break;
        case 'payslip':
            item = allPayslips.find(p => p.id === id);
            if (item && item.pdf_url) {
                window.open(item.pdf_url, '_blank');
            } else {
                showToast('No hay PDF disponible', 'error');
            }
            break;
        default:
            showToast('Impresión no disponible', 'warning');
    }
}

async function deleteItem(type, id) {
    if (!confirm('¿Está seguro de eliminar este registro?')) return;
    
    try {
        switch(type) {
            case 'payment':
                await api.deletePayment(id);
                break;
            case 'expense':
                await api.deleteExpense(id);
                break;
            case 'owner':
                await api.deleteOwner(id);
                break;
            case 'property':
                await api.deleteProperty(id);
                break;
            case 'employee':
                await api.deleteEmployee(id);
                break;
            case 'payslip':
                await api.deletePayslip(id);
                break;
            case 'charge':
                await api.deleteCharge(id);
                break;
            default:
                throw new Error('Tipo no soportado');
        }
        
        showToast('Registro eliminado correctamente');
        loadHistoryData(); // Reload data
    } catch (error) {
        showToast('Error al eliminar: ' + (error.message || 'Error desconocido'), 'error');
    }
}

// Modal action functions
function editCurrentItem() {
    if (currentItem) {
        editItem(currentItem.type, currentItem.id);
    }
}

function printCurrentItem() {
    if (currentItem) {
        printItem(currentItem.type, currentItem.id);
    }
}

function deleteCurrentItem() {
    if (currentItem) {
        closeModal('detailModal');
        deleteItem(currentItem.type, currentItem.id);
    }
}

// Logout function
function logout() {
    if (confirm('¿Está seguro de cerrar sesión?')) {
        // Clear any stored session data
        localStorage.clear();
        sessionStorage.clear();
        // Redirect to login or home
        window.location.href = '/index.html';
    }
}

// Expose functions globally
window.switchTab = switchTab;
window.applyFilters = applyFilters;
window.clearFilters = clearFilters;
window.viewDetail = viewDetail;
window.openModal = openModal;
window.closeModal = closeModal;
window.changePage = changePage;
window.updatePagination = updatePagination;
window.renderPaginationControls = renderPaginationControls;
window.editItem = editItem;
window.openEditModal = openEditModal;
window.saveEdit = saveEdit;
window.getTypeLabel = getTypeLabel;
window.buildEditForm = buildEditForm;
window.printItem = printItem;
window.deleteItem = deleteItem;
window.editCurrentItem = editCurrentItem;
window.printCurrentItem = printCurrentItem;
window.deleteCurrentItem = deleteCurrentItem;
window.logout = logout;
