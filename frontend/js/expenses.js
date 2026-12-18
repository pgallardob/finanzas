// Expenses Module

let allExpenses = [];
let filteredExpenses = [];
let allProviders = [];
let allCategories = [];
let expenseSaving = false;
let providerSaving = false;
const expenseActionsInFlight = new Set();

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
        applyFilters();
        return true;
    } catch (error) {
        showToast('Error al cargar egresos', 'error');
        return false;
    }
}

async function loadProviders() {
    for (const id of ['providerRut', 'filterProvider']) window.RutPicker?.set(id, []);
    try {
        const response = await api.getProviders();
        allProviders = response.data || [];
        RutPicker.set('providerRut', allProviders);
        RutPicker.set('filterProvider', allProviders, { onSelect: applyFilters, label: 'Buscar proveedor por nombre o RUT' });
        
        const expenseSelect = document.getElementById('expenseProvider');
        const selected = expenseSelect.value;
        expenseSelect.innerHTML = '<option value="">Seleccione una opción</option>' +
            allProviders.filter(p => p.active).sort((a, b) => new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' }).compare(a.name, b.name)).map(p =>
                `<option value="${escapeHtml(p.rut)}">${escapeHtml(p.name)} (${escapeHtml(p.rut)})</option>`
            ).join('');
        expenseSelect.value = selected;
        
        renderProvidersTable();
    } catch (error) {
        console.error('Error cargando proveedores:', error);
    }
}

async function loadCategories() {
    try {
        const response = await api.request('/expense-categories');
        allCategories = response.data || [];
        
        const expenseSelect = document.getElementById('expenseCategory');
        const filterSelect = document.getElementById('filterCategory');
        
        const selected = expenseSelect.value; const filtered = filterSelect.value;
        const options = [...allCategories].sort((a, b) => new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' }).compare(a.name, b.name)).map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('');
        expenseSelect.innerHTML = '<option value="">Seleccione una opción</option>' + options;
        filterSelect.innerHTML = '<option value="">Seleccione una opción</option>' + options;
        expenseSelect.value = selected; filterSelect.value = filtered;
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
        return true;
    } catch (error) {
        console.error('Error cargando resumen:', error);
        return false;
    }
}

function renderTable() {
    const tbody = document.getElementById('expensesTableBody');
    
    if (filteredExpenses.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-gray-500">No hay egresos</td></tr>';
        return;
    }
    
    tbody.innerHTML = filteredExpenses.map(e => `
        <tr data-expense-id="${e.id}">
            <td class="px-4 py-3">${formatDate(e.expense_date)}</td>
            <td class="px-4 py-3">${escapeHtml(e.providers?.name || e.provider_rut || '-')}</td>
            <td class="px-4 py-3">${escapeHtml(e.expense_categories?.name || '-')}</td>
            <td class="px-4 py-3">${escapeHtml(e.description || '-')}</td>
            <td class="px-4 py-3 text-right font-semibold">${formatMoney(e.amount)}</td>
            <td class="px-4 py-3 text-center">${renderStatus(e.status)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    ${e.status === 'pending' ? `
                        <button onclick="approveExpense('${e.id}')" class="text-green-500 hover:text-green-700" title="Aprobar">
                            <i class="bi bi-check-lg" aria-hidden="true"></i>
                        </button>
                    ` : ''}
                    ${e.status === 'approved' ? `
                        <button onclick="payExpense('${e.id}')" class="text-blue-500 hover:text-blue-700" title="Marcar pagado">
                            <i class="bi bi-cash" aria-hidden="true"></i>
                        </button>
                    ` : ''}
                    <button onclick="deleteExpense('${e.id}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash" aria-hidden="true"></i>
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
            <td class="px-3 py-2 text-sm">${escapeHtml(p.rut)}</td>
            <td class="px-3 py-2 text-sm font-medium">${escapeHtml(p.name)}</td>
            <td class="px-3 py-2 text-sm text-gray-600">${escapeHtml(p.phone || p.email || '-')}</td>
            <td class="px-3 py-2 text-center">
                <button onclick="deleteProvider(${jsArgument(p.rut)})" class="text-red-500 hover:text-red-700" title="Eliminar">
                    <i class="bi bi-trash" aria-hidden="true"></i>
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
    if (expenseSaving || providerSaving || document.getElementById('expenseModal').classList.contains('hidden') || !document.getElementById('expenseForm').reportValidity()) return;
    
    const expense = {
        provider_rut: document.getElementById('expenseProvider').value,
        category_id: document.getElementById('expenseCategory').value,
        description: document.getElementById('expenseDescription').value,
        amount: Number(document.getElementById('expenseAmount').value),
        expense_date: document.getElementById('expenseDate').value
    };
    
    if (!Number.isSafeInteger(expense.amount) || expense.amount <= 0) return showToast('Ingrese un monto entero positivo', 'error');
    expenseSaving = true; AppAuth.beginWrite(); setLegacyExpenseBusy(true);
    try {
        await api.createExpense(expense);
        document.getElementById('expenseModal').classList.add('hidden'); document.getElementById('expenseForm').reset();
        const refreshed = (await Promise.all([loadExpenses(), loadSummary()])).every(Boolean);
        showToast(refreshed ? 'Egreso registrado exitosamente' : 'Egreso registrado. No se pudo actualizar la vista; recargue sin registrarlo otra vez.', refreshed ? 'success' : 'warning');
    } catch (error) {
        showToast((error.message || 'Error al registrar egreso') + (error.outcomeUncertain ? ' Revise el listado o reintente el mismo guardado; no registre otro egreso.' : ''), 'error');
    } finally { expenseSaving = false; AppAuth.endWrite(); setLegacyExpenseBusy(false); }
}

function setLegacyExpenseBusy(busy) {
    for (const control of document.querySelectorAll('#expenseModal input,#expenseModal select,#expenseModal button,button[onclick="openExpenseModal()"]')) control.disabled = busy;
}

async function saveProvider() {
    if (providerSaving || expenseSaving) return;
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
    
    providerSaving = true;
    for (const control of document.querySelectorAll('#newProviderForm input,#newProviderForm button')) control.disabled = true;
    try {
        await api.createProvider(provider);
        showToast('Proveedor creado');
        closeNewProviderForm();
        await loadProviders();
    } catch (error) {
        showToast(error.message || 'Error al crear proveedor', 'error');
    } finally {
        providerSaving = false;
        for (const control of document.querySelectorAll('#newProviderForm input,#newProviderForm button')) control.disabled = false;
    }
}

async function approveExpense(id) {
    return legacyExpenseAction(id, 'approve', '¿Aprobar este egreso?');
}

async function payExpense(id) {
    return legacyExpenseAction(id, 'pay', '¿Registrar este egreso como pagado? No se ejecuta una transferencia bancaria.');
}

async function deleteExpense(id) {
    return legacyExpenseAction(id, '', '¿Dar de baja este egreso conservando su historial?');
}

async function legacyExpenseAction(id, action, message) {
    if (expenseSaving || expenseActionsInFlight.has(id) || !confirm(message)) return;
    expenseActionsInFlight.add(id); AppAuth.beginWrite();
    try {
        await api.request(`/expenses/${id}${action ? '/' + action : ''}`, { method: action ? 'PUT' : 'DELETE' });
        const refreshed = (await Promise.all([loadExpenses(), loadSummary()])).every(Boolean);
        showToast(refreshed ? 'Operación registrada' : 'Operación registrada. Recargue la vista sin repetirla.', refreshed ? 'success' : 'warning');
    } catch (error) { showToast(error.message || 'No se pudo confirmar la operación', 'error'); }
    finally { expenseActionsInFlight.delete(id); AppAuth.endWrite(); }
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
    if (expenseSaving || providerSaving) return;
    document.getElementById(id).classList.add('hidden');
    if (id === 'expenseModal') {
        document.getElementById('expenseForm').reset();
    }
}

function openExpenseModal() {
    if (expenseSaving || providerSaving) return;
    document.getElementById('expenseForm').reset();
    document.getElementById('expenseDate').value = new Date().toLocaleDateString('sv-SE');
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
