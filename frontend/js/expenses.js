// Expenses Module

let allExpenses = [];
let filteredExpenses = [];
let allProviders = [];
let allCategories = [];

document.addEventListener('DOMContentLoaded', () => {
    loadExpenses();
    loadProviders();
    loadCategories();
    loadSummary();
    document.getElementById('expenseDate').value = new Date().toISOString().split('T')[0];
});

async function loadExpenses() {
    try {
        const response = await api.getExpenses();
        allExpenses = response.data || [];
        filteredExpenses = [...allExpenses];
        renderTable();
    } catch (error) {
        showToast('Error al cargar egresos', 'error');
    }
}

async function loadProviders() {
    try {
        const response = await api.getProviders();
        allProviders = response.data || [];
        
        const expenseSelect = document.getElementById('expenseProvider');
        expenseSelect.innerHTML = '<option value="">Seleccionar...</option>' +
            allProviders.filter(p => p.active).map(p => 
                `<option value="${p.rut}">${p.name} (${p.rut})</option>`
            ).join('');
        
        renderProvidersTable();
    } catch (error) {
        console.error('Error cargando proveedores:', error);
    }
}

async function loadCategories() {
    try {
        const response = await api.request('/expenses/categories');
        allCategories = response.data || [];
        
        const expenseSelect = document.getElementById('expenseCategory');
        const filterSelect = document.getElementById('filterCategory');
        
        const options = allCategories.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
        expenseSelect.innerHTML = '<option value="">Seleccionar...</option>' + options;
        filterSelect.innerHTML = '<option value="">Todas</option>' + options;
    } catch (error) {
        console.error('Error cargando categorías:', error);
    }
}

async function loadSummary() {
    try {
        const response = await api.getExpensesSummary();
        const s = response.data;
        document.getElementById('totalExpenses').textContent = formatMoney(s.total || 0);
        document.getElementById('paidExpenses').textContent = formatMoney(s.paid || 0);
        document.getElementById('pendingExpenses').textContent = formatMoney(s.pending || 0);
        document.getElementById('toApproveExpenses').textContent = formatMoney(s.pending || 0);
    } catch (error) {
        console.error('Error cargando resumen:', error);
    }
}

function renderTable() {
    const tbody = document.getElementById('expensesTableBody');
    
    if (filteredExpenses.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-gray-500">No hay egresos</td></tr>';
        return;
    }
    
    tbody.innerHTML = filteredExpenses.map(e => `
        <tr>
            <td class="px-4 py-3">${formatDate(e.expense_date)}</td>
            <td class="px-4 py-3">${e.providers?.name || e.provider_rut || '-'}</td>
            <td class="px-4 py-3">${e.expense_categories?.name || '-'}</td>
            <td class="px-4 py-3">${e.description || '-'}</td>
            <td class="px-4 py-3 text-right font-semibold">${formatMoney(e.amount)}</td>
            <td class="px-4 py-3 text-center">${renderStatus(e.status)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    ${e.status === 'pending' ? `
                        <button onclick="approveExpense('${e.id}')" class="text-green-500 hover:text-green-700" title="Aprobar">
                            <i class="bi bi-check-lg"></i>
                        </button>
                    ` : ''}
                    ${e.status === 'approved' ? `
                        <button onclick="payExpense('${e.id}')" class="text-blue-500 hover:text-blue-700" title="Marcar pagado">
                            <i class="bi bi-cash"></i>
                        </button>
                    ` : ''}
                    <button onclick="deleteExpense('${e.id}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
    
    document.getElementById('paginationInfo').textContent = `${filteredExpenses.length} registros`;
}

function renderProvidersTable() {
    const tbody = document.getElementById('providersTableBody');
    tbody.innerHTML = allProviders.map(p => `
        <tr>
            <td class="px-3 py-2 text-sm">${p.rut}</td>
            <td class="px-3 py-2 text-sm font-medium">${p.name}</td>
            <td class="px-3 py-2 text-sm text-gray-600">${p.phone || p.email || '-'}</td>
            <td class="px-3 py-2 text-center">
                <button onclick="deleteProvider('${p.rut}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                    <i class="bi bi-trash"></i>
                </button>
            </td>
        </tr>
    `).join('');
}

function renderStatus(status) {
    const colors = {
        pending: 'bg-yellow-100 text-yellow-800',
        approved: 'bg-blue-100 text-blue-800',
        paid: 'bg-green-100 text-green-800'
    };
    const labels = {
        pending: 'Pendiente',
        approved: 'Aprobado',
        paid: 'Pagado'
    };
    return `<span class="px-2 py-1 rounded-full text-xs font-semibold ${colors[status] || 'bg-gray-100'}">${labels[status] || status}</span>`;
}

function applyFilters() {
    const status = document.getElementById('filterStatus').value;
    const category = document.getElementById('filterCategory').value;
    const provider = document.getElementById('filterProvider').value.toLowerCase();
    
    filteredExpenses = allExpenses.filter(e => {
        if (status && e.status !== status) return false;
        if (category && e.category_id !== category) return false;
        if (provider && !e.providers?.name?.toLowerCase().includes(provider)) return false;
        return true;
    });
    
    renderTable();
}

function clearFilters() {
    document.getElementById('filterStatus').value = '';
    document.getElementById('filterCategory').value = '';
    document.getElementById('filterProvider').value = '';
    filteredExpenses = [...allExpenses];
    renderTable();
}

async function handleExpenseSubmit(e) {
    e.preventDefault();
    
    const expense = {
        provider_rut: document.getElementById('expenseProvider').value,
        category_id: document.getElementById('expenseCategory').value,
        description: document.getElementById('expenseDescription').value,
        amount: parseInt(document.getElementById('expenseAmount').value),
        expense_date: document.getElementById('expenseDate').value
    };
    
    try {
        await api.createExpense(expense);
        showToast('Egreso registrado exitosamente');
        closeModal('expenseModal');
        loadExpenses();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al registrar egreso', 'error');
    }
}

async function saveProvider() {
    const provider = {
        rut: document.getElementById('providerRut').value,
        name: document.getElementById('providerName').value,
        email: document.getElementById('providerEmail').value,
        phone: document.getElementById('providerPhone').value,
        address: document.getElementById('providerAddress').value
    };
    
    if (!provider.rut || !provider.name) {
        showToast('RUT y Nombre son obligatorios', 'error');
        return;
    }
    
    try {
        await api.createProvider(provider);
        showToast('Proveedor creado');
        closeNewProviderForm();
        loadProviders();
    } catch (error) {
        showToast(error.message || 'Error al crear proveedor', 'error');
    }
}

async function approveExpense(id) {
    if (!confirm('¿Aprobar este egreso?')) return;
    
    try {
        await api.approveExpense(id);
        showToast('Egreso aprobado');
        loadExpenses();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al aprobar', 'error');
    }
}

async function payExpense(id) {
    if (!confirm('¿Marcar este egreso como pagado?')) return;
    
    try {
        await api.payExpense(id);
        showToast('Egreso marcado como pagado');
        loadExpenses();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al actualizar', 'error');
    }
}

async function deleteExpense(id) {
    if (!confirm('¿Eliminar este egreso?')) return;
    
    try {
        await api.deleteExpense(id);
        showToast('Egreso eliminado');
        loadExpenses();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al eliminar', 'error');
    }
}

async function deleteProvider(rut) {
    if (!confirm('¿Eliminar este proveedor?')) return;
    
    try {
        await api.deleteProvider(rut);
        showToast('Proveedor eliminado');
        loadProviders();
    } catch (error) {
        showToast(error.message || 'Error al eliminar', 'error');
    }
}

function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    if (id === 'expenseModal') {
        document.getElementById('expenseForm').reset();
    }
}

function openExpenseModal() {
    openModal('expenseModal');
}

function openProviderModal() {
    openModal('providerModal');
    renderProvidersTable();
}

function openNewProviderForm() {
    document.getElementById('newProviderForm').classList.remove('hidden');
}

function closeNewProviderForm() {
    document.getElementById('newProviderForm').classList.add('hidden');
    document.getElementById('providerRut').value = '';
    document.getElementById('providerName').value = '';
    document.getElementById('providerEmail').value = '';
    document.getElementById('providerPhone').value = '';
    document.getElementById('providerAddress').value = '';
}
