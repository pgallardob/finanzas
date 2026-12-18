// Egresos module: API data stays raw; escape only when rendering HTML.
let allExpenses = [];
let filteredExpenses = [];
let allProviders = [];
let allCategories = [];
let currentPage = 1;
const itemsPerPage = 10;
let expenseSaving = false;
let expenseLoading = null;
let expenseState = 'loading';
let expenseLoaded = false;
let expenseCatalogReady = false;
let expenseRequestKey = null;
let expenseOutcomeUncertain = false;
let expenseReviewKey = null;
let expenseEditing = null;
let expenseReceiptDraft = null;
let providerSaving = false;
let expenseRestoreFocus = null;
const expenseActionsInFlight = new Set();
const expenseDialogFocus = new Map();
const expenseReportsInFlight = new Set();
let expenseSearchTerms = [];
let expenseSearchMatches = [];
let expenseSearchIndex = -1;

document.addEventListener('DOMContentLoaded', () => {
    loadExpenses();
    const search = document.getElementById('filterText');
    search.addEventListener('focus', openExpenseSearch);
    search.addEventListener('click', openExpenseSearch);
    search.addEventListener('input', () => { applyFilters(); openExpenseSearch(); });
    search.addEventListener('keydown', expenseSearchKeydown);
    document.getElementById('expenseSearchToggle').addEventListener('click', () => {
        if (search.getAttribute('aria-expanded') === 'true') closeExpenseSearch();
        else { search.focus(); openExpenseSearch(); }
    });
    for (const event of ['pointerdown', 'focusin']) document.addEventListener(event, e => {
        if (!document.getElementById('expenseSearch').contains(e.target)) closeExpenseSearch();
    });
    window.addEventListener('resize', positionExpenseSearch);
    window.addEventListener('scroll', positionExpenseSearch, { passive: true, capture: true });
    document.getElementById('expenseForm').addEventListener('submit', event => { event.preventDefault(); void saveExpense(); });
    document.getElementById('expenseProviderForm').addEventListener('submit', event => { event.preventDefault(); void saveExpenseProvider(); });
    document.getElementById('expenseReceipt').addEventListener('change', () => { expenseReceiptDraft = null; });
    window.addEventListener('beforeunload', event => { if (expenseSaving || providerSaving) { event.preventDefault(); event.returnValue = ''; } });
    for (const modal of document.querySelectorAll('.modal-overlay')) modal.addEventListener('click', event => {
        if (event.target === modal) { event.stopImmediatePropagation(); closeModal(modal.id); }
    }, true);
    document.addEventListener('keydown', event => {
        const modal = [...document.querySelectorAll('.modal-overlay.active')].at(-1); if (!modal) return;
        if (event.key === 'Escape') { event.preventDefault(); closeModal(modal.id); }
        if (event.key === 'Tab') {
            const controls = [...modal.querySelectorAll('button,input:not([type="hidden"]),select,textarea,a[href]')].filter(node => !node.matches(':disabled') && node.getClientRects().length);
            if (document.activeElement === (event.shiftKey ? controls[0] : controls.at(-1))) { event.preventDefault(); (event.shiftKey ? controls.at(-1) : controls[0])?.focus(); }
        }
    });
});

function updateExpenseControls() {
    const busy = expenseSaving || providerSaving;
    document.getElementById('expenseFields').disabled = busy;
    document.getElementById('expenseForm').setAttribute('aria-busy', String(expenseSaving));
    document.getElementById('expenseSaveBtn').disabled = busy || !expenseCatalogReady || expenseState !== 'ready';
    document.getElementById('expenseSaveBtn').textContent = expenseSaving ? 'Guardando...' : 'Guardar';
    document.getElementById('newExpenseBtn').disabled = busy || expenseState !== 'ready';
    document.getElementById('refreshExpensesBtn').disabled = busy || expenseState === 'loading';
    for (const button of document.querySelectorAll('[data-expense-close]')) button.disabled = busy;
    for (const button of document.querySelectorAll('[data-expense-report]')) button.disabled = busy || expenseState !== 'ready' || !filteredExpenses.length || expenseReportsInFlight.has(button.dataset.expenseReport);
    document.getElementById('refreshExpenseCatalogBtn').disabled = busy || expenseState === 'loading';
    document.getElementById('expenseProviderFields').disabled = providerSaving;
    document.getElementById('saveExpenseProviderBtn').disabled = providerSaving;
    document.getElementById('filterText').disabled = busy || expenseState !== 'ready';
    document.getElementById('expenseSearchToggle').disabled = busy || expenseState !== 'ready';
    if (busy || expenseState !== 'ready') closeExpenseSearch();
    for (const row of document.querySelectorAll('tr[data-expense-id]')) for (const button of row.querySelectorAll('button[data-write]')) {
        button.disabled = busy || expenseState !== 'ready' || expenseActionsInFlight.has(row.dataset.expenseId) || button.dataset.allowed === 'false';
    }
    AppAuth.applyPermissions();
    if (expenseRestoreFocus?.isConnected && !expenseRestoreFocus.matches(':disabled')) { expenseRestoreFocus.focus(); expenseRestoreFocus = null; }
}

function expenseNotice(message, warning = false) {
    const notice = document.getElementById('expenseOperationNotice'); notice.hidden = false; notice.textContent = message;
    notice.dataset.state = warning ? 'warning' : 'success';
}

function populateProviderSelect(selected = document.getElementById('expenseProvider').value) {
    const select = document.getElementById('expenseProvider');
    const collator = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' });
    const choices = [...new Map(allProviders.map(provider => [provider.rut, { value: provider.rut, label: `${provider.name} — ${provider.rut}` }])).values()];
    if (expenseEditing?.provider_rut && !choices.some(option => option.value === expenseEditing.provider_rut)) choices.push({ value: expenseEditing.provider_rut, label: `${expenseEditing.providers?.name || expenseEditing.provider_rut} — referencia histórica` });
    select.replaceChildren(new Option('Seleccione una opción', ''));
    for (const choice of choices.sort((a, b) => collator.compare(a.label, b.label))) select.add(new Option(choice.label, choice.value));
    select.value = selected;
    document.getElementById('expenseProviderHelp').textContent = allProviders.length ? 'Seleccione un proveedor de esta comunidad o registre uno nuevo.' : 'No hay proveedores activos. Registre uno manualmente para ingresar el egreso.';
}

function populateCategorySelect(selected = document.getElementById('expenseCategory').value) {
    const select = document.getElementById('expenseCategory');
    const collator = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' });
    const choices = [...new Map(allCategories.map(category => [category.id, { value: category.id, label: category.name }])).values()];
    if (expenseEditing?.category_id && !choices.some(option => option.value === expenseEditing.category_id)) choices.push({ value: expenseEditing.category_id, label: `${expenseEditing.expense_categories?.name || expenseEditing.category_id} — referencia histórica` });
    select.replaceChildren(new Option('Seleccione una opción', ''));
    for (const choice of choices.sort((a, b) => collator.compare(a.label, b.label))) select.add(new Option(choice.label, choice.value));
    select.value = selected;
}

function loadExpenses() {
    if (expenseLoading) return expenseLoading;
    expenseLoading = refreshExpenseData().finally(() => { expenseLoading = null; }); return expenseLoading;
}

async function refreshExpenseData() {
    window.RutPicker?.set('newExpenseProviderRut', []);
    const tbody = document.getElementById('expensesTableBody');
    expenseState = 'loading'; document.getElementById('expensesStatus').textContent = 'Actualizando egresos y catálogos...';
    document.getElementById('expensesStatus').dataset.state = 'loading'; updateExpenseControls();
    if (!expenseLoaded) tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4">Cargando...</td></tr>';
    try {
        const [expenses, providers, categories] = await Promise.allSettled([apiRequest('/expenses'), apiRequest('/providers'), apiRequest('/expense-categories')]);
        expenseCatalogReady = providers.status === 'fulfilled' && categories.status === 'fulfilled';
        if (providers.status === 'fulfilled') allProviders = providers.value.data || [];
        RutPicker.set('newExpenseProviderRut', providers.status === 'fulfilled' ? providers.value.data || [] : []);
        if (categories.status === 'fulfilled') allCategories = categories.value.data || [];
        populateProviderSelect(); populateCategorySelect();
        if (expenses.status === 'rejected') throw expenses.reason;
        allExpenses = expenses.value.data || []; expenseLoaded = true;
        buildExpenseSearchTerms();
        updateSummary();
        applyFilters();
        if (!expenseCatalogReady) throw new Error('No se pudieron verificar los catálogos. Use Actualizar antes de guardar.');
        expenseState = 'ready'; document.getElementById('connectionNotice')?.remove();
        document.getElementById('expensesStatus').textContent = 'Egresos actualizados. Los filtros se conservaron.';
        return true;
    } catch (error) {
        expenseState = 'error'; document.getElementById('expensesStatus').textContent = 'No se pudo actualizar toda la información. Los datos visibles pueden estar desactualizados; use Actualizar para reintentar.';
        if (!expenseLoaded) tbody.innerHTML = '<tr><td colspan="8" class="text-center">Información no disponible; no se conoce el total. Use Actualizar.</td></tr>';
        return false;
    } finally {
        document.getElementById('expensesStatus').dataset.state = expenseState; updateExpenseControls();
    }
}

function updateSummary() {
    const summary = { total: 0, pending: 0, approved: 0, paid: 0 };
    for (const expense of allExpenses) {
        summary.total += expense.amount;
        summary[expense.status] += expense.amount;
    }
    for (const [id, key] of Object.entries({ totalExpenses: 'total', pendingAmount: 'pending', approvedAmount: 'approved', paidAmount: 'paid' })) {
        document.getElementById(id).textContent = fmtMoney(summary[key]);
    }
}

function renderTable() {
    currentPage = Math.max(1, Math.min(currentPage, Math.ceil(filteredExpenses.length / itemsPerPage) || 1));
    const start = (currentPage - 1) * itemsPerPage;
    const page = filteredExpenses.slice(start, start + itemsPerPage);
    document.getElementById('expensesTableBody').innerHTML = page.length ? page.map(raw => {
        const expense = escapeRecord(raw);
        const status = getStatus(expense.status);
        return `<tr data-expense-id="${expense.id}" class="hover:bg-gray-50">
            <td class="px-4 py-3">${fmtDate(expense.expense_date)}</td>
            <td class="px-4 py-3 text-gray-500 text-sm">${expense.provider_rut || '-'}</td>
            <td class="px-4 py-3">${expense.providers?.name || '-'}</td>
            <td class="px-4 py-3">${expense.expense_categories?.name || '-'}</td>
            <td class="px-4 py-3 truncate max-w-xs">${expense.description || '-'}</td>
            <td class="px-4 py-3 text-right font-semibold">${fmtMoney(expense.amount)}</td>
            <td class="px-4 py-3 text-center"><span class="px-2 py-1 rounded-full text-xs ${status.cls}">${status.lbl}</span></td>
            <td class="px-4 py-3"><div class="flex justify-center gap-2">
                <button onclick="viewDetail('${expense.id}')" class="text-blue-500" title="Ver"><i class="bi bi-eye" aria-hidden="true"></i></button>
                <button data-write data-permission="finance.write" onclick="editExpense('${expense.id}')" class="text-green-500" title="Editar"><i class="bi bi-pencil" aria-hidden="true"></i></button>
                <button data-write data-permission="finance.write" data-allowed="${expense.status === 'pending'}" onclick="approveExpense('${expense.id}')" class="text-orange-500 disabled:opacity-30" ${expense.status !== 'pending' ? 'disabled' : ''} title="Aprobar"><i class="bi bi-check-circle" aria-hidden="true"></i></button>
                <button data-write data-permission="finance.write" data-allowed="${expense.status === 'approved'}" onclick="payExpense('${expense.id}')" class="text-purple-500 disabled:opacity-30" ${expense.status !== 'approved' ? 'disabled' : ''} title="Registrar pagado"><i class="bi bi-cash" aria-hidden="true"></i></button>
                <button data-write data-permission="finance.write" onclick="deleteExpense('${expense.id}')" class="text-red-500" title="Eliminar"><i class="bi bi-trash" aria-hidden="true"></i></button>
            </div></td></tr>`;
    }).join('') : '<tr><td colspan="8" class="text-center py-8">No hay egresos</td></tr>';
    document.getElementById('paginationContainer').innerHTML = paginationMarkup(filteredExpenses.length, itemsPerPage, currentPage, 'chgPage');
    document.getElementById('paginationInfo').textContent = filteredExpenses.length
        ? `Mostrando ${start + 1}-${Math.min(start + itemsPerPage, filteredExpenses.length)} de ${filteredExpenses.length}` : 'Sin registros';
    updateExpenseControls();
}

function getStatus(status) {
    return {
        pending: { cls: 'bg-yellow-100 text-yellow-800', lbl: 'Pendiente' },
        approved: { cls: 'bg-orange-100 text-orange-800', lbl: 'Aprobado' },
        paid: { cls: 'bg-green-100 text-green-800', lbl: 'Pagado' }
    }[status] || { cls: 'bg-gray-100', lbl: escapeHtml(status) };
}

function chgPage(page) { currentPage = page; renderTable(); }

function normalizeExpenseSearch(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-CL').trim().replace(/\s+/g, ' ');
}

function buildExpenseSearchTerms() {
    const terms = new Map();
    const add = (value, kind) => {
        if (typeof value !== 'string' || !value.trim()) return;
        const text = value.trim();
        if (!terms.has(text)) terms.set(text, { value: text, kind, search: normalizeExpenseSearch(text) });
    };
    for (const expense of allExpenses) {
        add(expense.providers?.name, 'Proveedor'); add(expense.provider_rut, 'RUT proveedor');
        add(expense.expense_categories?.name, 'Categoría'); add(expense.description, 'Descripción');
    }
    const collator = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' });
    expenseSearchTerms = [...terms.values()].sort((a, b) => collator.compare(a.value, b.value));
}

function closeExpenseSearch() {
    document.getElementById('expenseSearchPanel').hidden = true;
    document.getElementById('filterText').setAttribute('aria-expanded', 'false');
    document.getElementById('filterText').removeAttribute('aria-activedescendant');
    document.getElementById('expenseSearchToggle').setAttribute('aria-expanded', 'false');
    expenseSearchIndex = -1;
}

function openExpenseSearch() {
    const input = document.getElementById('filterText');
    if (input.disabled || expenseState !== 'ready') return;
    const matches = expenseSearchTerms.filter(term => term.search.includes(normalizeExpenseSearch(input.value)));
    expenseSearchMatches = matches.slice(0, 20); expenseSearchIndex = -1;
    const list = document.getElementById('expenseSearchOptions'); list.replaceChildren();
    for (const [index, term] of expenseSearchMatches.entries()) {
        const option = document.createElement('div'); option.id = 'expenseSearchOption' + index;
        option.className = 'expenses-search-option'; option.setAttribute('role', 'option'); option.setAttribute('aria-selected', 'false');
        option.setAttribute('aria-label', `${term.kind}: ${term.value}`); option.dataset.value = term.value;
        const kind = document.createElement('span'); kind.className = 'expenses-search-kind'; kind.textContent = term.kind;
        const value = document.createElement('span'); value.textContent = term.value; option.append(kind, value);
        option.addEventListener('mousedown', event => event.preventDefault());
        option.addEventListener('click', () => chooseExpenseSearch(term.value)); list.append(option);
    }
    document.getElementById('expenseSearchHint').textContent = !allExpenses.length ? 'No hay egresos registrados en esta comunidad para sugerir.'
        : !matches.length ? 'No hay sugerencias para esta búsqueda. Puede escribir otro texto o limpiar los filtros.'
        : matches.length > 20 ? `Mostrando 20 de ${matches.length} sugerencias. Escriba para reducir la lista.` : `${matches.length} sugerencias de los egresos de esta comunidad.`;
    document.getElementById('expenseSearchPanel').hidden = false;
    input.setAttribute('aria-expanded', 'true'); input.removeAttribute('aria-activedescendant');
    document.getElementById('expenseSearchToggle').setAttribute('aria-expanded', 'true'); positionExpenseSearch();
}

function positionExpenseSearch() {
    const panel = document.getElementById('expenseSearchPanel'); if (panel.hidden) return;
    const box = document.getElementById('expenseSearch').getBoundingClientRect();
    const bottom = Math.min(innerHeight, document.getElementById('appFooter')?.getBoundingClientRect().top ?? innerHeight);
    if (box.bottom < 0 || box.top > bottom) { closeExpenseSearch(); return; }
    const below = bottom - box.bottom - 8; const above = box.top - 8;
    const upward = below < 160 && above > below;
    document.getElementById('expenseSearch').classList.toggle('expenses-search-above', upward);
    panel.style.maxHeight = Math.max(0, Math.min(280, upward ? above : below)) + 'px';
}

function chooseExpenseSearch(value) {
    const input = document.getElementById('filterText'); input.value = value;
    applyFilters(); input.focus(); closeExpenseSearch();
}

function expenseSearchKeydown(event) {
    if (event.isComposing) return;
    const input = document.getElementById('filterText');
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        if (input.getAttribute('aria-expanded') !== 'true') openExpenseSearch();
        if (!expenseSearchMatches.length) return;
        expenseSearchIndex = expenseSearchIndex < 0 ? (event.key === 'ArrowDown' ? 0 : expenseSearchMatches.length - 1)
            : Math.max(0, Math.min(expenseSearchMatches.length - 1, expenseSearchIndex + (event.key === 'ArrowDown' ? 1 : -1)));
        const options = [...document.querySelectorAll('#expenseSearchOptions [role="option"]')];
        options.forEach((option, index) => option.setAttribute('aria-selected', String(index === expenseSearchIndex)));
        input.setAttribute('aria-activedescendant', options[expenseSearchIndex].id); options[expenseSearchIndex].scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
        event.preventDefault();
        if (expenseSearchIndex >= 0) chooseExpenseSearch(expenseSearchMatches[expenseSearchIndex].value);
        else { applyFilters(); closeExpenseSearch(); }
    } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeExpenseSearch(); }
}

function applyFilters() {
    const text = normalizeExpenseSearch(document.getElementById('filterText').value);
    const status = document.getElementById('filterStatus').value;
    const from = document.getElementById('filterDateFrom').value;
    const to = document.getElementById('filterDateTo').value;
    filteredExpenses = allExpenses.filter(expense => (!status || expense.status === status)
        && (!from || expense.expense_date >= from) && (!to || expense.expense_date <= to)
        && [expense.providers?.name, expense.provider_rut, expense.expense_categories?.name, expense.description]
            .some(value => normalizeExpenseSearch(value).includes(text)));
    currentPage = 1;
    renderTable();
}

function clearFilters() {
    for (const id of ['filterText', 'filterStatus', 'filterDateFrom', 'filterDateTo']) document.getElementById(id).value = '';
    currentPage = 1;
    applyFilters();
    closeExpenseSearch();
}

function showExpenseState(status, editing = false) {
    document.getElementById('expenseStatusLabel').textContent = editing ? 'Estado registrado:' : 'Estado inicial:';
    document.getElementById('expenseStatusText').textContent = getStatus(status).lbl;
}

function openExpenseModal() {
    if (expenseSaving || providerSaving || expenseState !== 'ready' || !AppAuth.can('finance.write')) return;
    resetExpenseForm();
    const today = new Date();
    document.getElementById('expenseDate').value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    showExpenseState('pending');
    document.getElementById('modalTitle').textContent = 'Nuevo Egreso';
    populateProviderSelect(); populateCategorySelect();
    document.getElementById('expenseProvider').required = true; document.getElementById('expenseCategory').required = true;
    openModal('expenseModal');
}

function editExpense(id) {
    if (expenseSaving || providerSaving || expenseActionsInFlight.has(id) || expenseState !== 'ready' || !AppAuth.can('finance.write')) return;
    const expense = allExpenses.find(row => row.id === id);
    if (!expense) return;
    resetExpenseForm(); expenseEditing = expense; populateProviderSelect(expense.provider_rut || ''); populateCategorySelect(expense.category_id || '');
    for (const [element, field] of Object.entries({ expenseId: 'id', expenseDate: 'expense_date', expenseAmount: 'amount',
        expenseProvider: 'provider_rut', expenseCategory: 'category_id', expenseDescription: 'description' })) {
        document.getElementById(element).value = expense[field] ?? '';
    }
    showExpenseState(expense.status, true);
    document.getElementById('expenseProvider').required = !!expense.provider_rut; document.getElementById('expenseCategory').required = !!expense.category_id;
    renderSavedExpenseReceipt();
    document.getElementById('modalTitle').textContent = 'Editar Egreso';
    openModal('expenseModal');
}

async function saveExpense() {
    if (expenseSaving || providerSaving || !document.getElementById('expenseModal').classList.contains('active') || !expenseCatalogReady || expenseState !== 'ready') return;
    if (!document.getElementById('expenseForm').reportValidity()) return;
    const id = document.getElementById('expenseId').value;
    const data = {
        expense_date: document.getElementById('expenseDate').value,
        amount: Number(document.getElementById('expenseAmount').value),
        provider_rut: document.getElementById('expenseProvider').value || null,
        category_id: document.getElementById('expenseCategory').value || null,
        description: document.getElementById('expenseDescription').value
    };
    if (!data.expense_date || !Number.isSafeInteger(data.amount) || data.amount <= 0 || (!id && (!data.provider_rut || !data.category_id))) {
        showToast('Complete los campos obligatorios con un monto entero positivo', 'error');
        return;
    }
    expenseSaving = true; AppAuth.beginWrite(); updateExpenseControls(); document.getElementById('expenseFormError').textContent = '';
    try {
        if (!id && !expenseRequestKey) expenseRequestKey = await api.getOperationKey('/expenses');
        const changes = id ? Object.fromEntries(Object.entries(data).filter(([field, value]) => (typeof value === 'string' ? value.trim() : value) !== (expenseEditing[field] ?? (field === 'description' ? '' : null)))) : data;
        const file = document.getElementById('expenseReceipt').files[0];
        if (file) {
            if (file.size > 10 * 1024 * 1024) throw new Error('El comprobante supera 10 MB');
            if (!expenseReceiptDraft) {
                const contentHash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(byte => byte.toString(16).padStart(2, '0')).join('');
                const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([expenseRequestKey || id, contentHash, file.name, file.type])))).slice(0, 16);
                bytes[6] = (bytes[6] & 15) | 128; bytes[8] = (bytes[8] & 63) | 128;
                const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
                const key = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
                expenseReceiptDraft = { url: (await api.uploadFile(file, 'expenses', key)).fileUrl };
            }
            changes.receipt_url = expenseReceiptDraft.url;
        }
        const result = id && !Object.keys(changes).length ? null : await api.request(id ? `/expenses/${id}` : '/expenses', { method: id ? 'PUT' : 'POST', body: JSON.stringify(changes), ...(!id ? { idempotencyKey: expenseRequestKey } : {}) });
        expenseOutcomeUncertain = false; expenseRequestKey = null; expenseReviewKey = null; document.getElementById('expenseResolveBtn').hidden = true;
        const message = !result ? 'No había cambios para guardar' : result.idempotencyReplayed ? 'Este egreso ya estaba registrado. No se creó otro.' : id ? 'Egreso actualizado' : 'Egreso registrado pendiente de aprobación';
        expenseNotice(message); showToast(message, 'success'); hideExpenseDialog('expenseModal'); resetExpenseForm();
        if (!await loadExpenses()) expenseNotice(message + '. No se pudo refrescar la vista; use Actualizar sin registrar otra vez el egreso.', true);
    } catch (error) {
        expenseRequestKey = error.operationKey || expenseRequestKey; expenseOutcomeUncertain ||= error.outcomeUncertain === true;
        const message = (error.message || 'No se pudo confirmar el egreso') + (expenseOutcomeUncertain ? ' El resultado está pendiente de confirmar. Reintente el mismo guardado; no registre otro egreso.' : '');
        document.getElementById('expenseFormError').textContent = message; showToast(message, 'error');
        if (['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_ARCHIVED'].includes(error.code)) {
            expenseReviewKey = expenseRequestKey; document.getElementById('expenseResolveBtn').hidden = false;
            expenseNotice(error.message + ' Revise el listado antes de dar por revisado este intento. No se modificó el registro anterior.', true);
        }
    } finally { expenseSaving = false; AppAuth.endWrite(); updateExpenseControls(); }
}

async function expenseAction(id, action, message) {
    if (expenseSaving || providerSaving || expenseState !== 'ready' || expenseActionsInFlight.has(id) || !AppAuth.can('finance.write')) return;
    if (!confirm(message)) return;
    expenseActionsInFlight.add(id); AppAuth.beginWrite(); updateExpenseControls();
    try {
        await apiRequest(`/expenses/${id}${action ? '/' + action : ''}`, { method: action ? 'PUT' : 'DELETE' });
        expenseNotice('Operación registrada. No se ejecutó una transferencia bancaria.'); showToast('Operación realizada', 'success');
        if (!await loadExpenses()) expenseNotice('La operación se registró, pero no se pudo refrescar la vista. Use Actualizar sin repetirla.', true);
    } catch (error) {
        const message = error.message + (error.outcomeUncertain ? ' No se pudo confirmar el resultado. Actualice el listado antes de repetir la acción.' : '');
        expenseNotice(message, true); showToast(message, 'error');
    } finally { expenseActionsInFlight.delete(id); AppAuth.endWrite(); updateExpenseControls(); }
}
function approveExpense(id) { return expenseAction(id, 'approve', '¿Aprobar este egreso?'); }
function payExpense(id) { return expenseAction(id, 'pay', '¿Marcar este egreso como pagado?'); }
function deleteExpense(id) { return expenseAction(id, '', '¿Dar de baja este egreso? Se conserva su historial; esta acción no ejecuta un reembolso bancario.'); }

function viewDetail(id) {
    const original = allExpenses.find(row => row.id === id);
    const expense = escapeRecord(original);
    if (!expense) return;
    const status = getStatus(expense.status);
    document.getElementById('detailContent').innerHTML = `<div class="space-y-4">
        <p><strong>Fecha:</strong> ${fmtDate(expense.expense_date)}</p>
        <p><strong>Monto:</strong> ${fmtMoney(expense.amount)}</p>
        <p><strong>Proveedor:</strong> ${expense.providers?.name || '-'}</p>
        <p><strong>Categoría:</strong> ${expense.expense_categories?.name || '-'}</p>
        <p><strong>Descripción:</strong> ${expense.description || '-'}</p>
        <span class="px-3 py-1 rounded-full text-sm ${status.cls}">${status.lbl}</span>
        <p class="expenses-help">El estado registra la revisión y el pago informado; no realiza una transferencia bancaria.</p>
        <p><button id="expenseDetailsReceipt" type="button" class="btn btn-primary">Ver comprobante</button></p>
        ${original.receipt_url && documentUrl(original.receipt_url) ? `<p><a class="text-blue-700 underline" href="${documentHref(original.receipt_url)}" target="_blank" rel="noopener noreferrer">Adjunto bancario original</a></p>` : '<p>Sin adjunto bancario original</p>'}</div>`;
    document.getElementById('expenseDetailsReceipt').addEventListener('click', () => PrivateDocumentPreview.open(`/api/expenses/${id}/receipt.pdf`,'Comprobante de registro de egreso','comprobante-de-egreso'));
    openModal('detailModal');
}

function exportData() {
    if (expenseState !== 'ready' || expenseSaving || providerSaving || expenseReportsInFlight.has('export')) return;
    if (!filteredExpenses.length) return showToast('No hay datos', 'error');
    expenseReportsInFlight.add('export'); updateExpenseControls();
    try {
        exportToExcel(filteredExpenses.map(expense => ({ Fecha: expense.expense_date, 'RUT proveedor': expense.provider_rut || '-', Proveedor: expense.providers?.name || '-',
            Categoría: expense.expense_categories?.name || '-', Descripción: expense.description || '-', Monto: expense.amount,
            Estado: getStatus(expense.status).lbl })), 'egresos');
    } finally { setTimeout(() => { expenseReportsInFlight.delete('export'); updateExpenseControls(); }, 500); }
}
function printData() {
    if (expenseState !== 'ready' || !filteredExpenses.length || expenseSaving || providerSaving || expenseReportsInFlight.has('print')) return;
    const report = window.open('', '_blank'); if (!report) return showToast('Permita abrir la ventana de impresión', 'warning');
    expenseReportsInFlight.add('print'); updateExpenseControls(); report.opener = null;
    const headings = ['Fecha', 'RUT proveedor', 'Proveedor', 'Categoría', 'Descripción', 'Monto', 'Estado'];
    try {
        const community = AppAuth.communities.find(row => row.id === AppAuth.communityId)?.name || 'Comunidad seleccionada';
        report.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Egresos</title><style>body{font:12px Arial,sans-serif}table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:6px;text-align:left}</style></head><body><h1>Egresos</h1><p>${escapeHtml(community)} — ${filteredExpenses.length} resultados filtrados</p><table><thead><tr>${headings.map(label => `<th>${label}</th>`).join('')}</tr></thead><tbody>${filteredExpenses.map(expense => `<tr>${[fmtDate(expense.expense_date),expense.provider_rut||'-',expense.providers?.name||'-',expense.expense_categories?.name||'-',expense.description||'-',fmtMoney(expense.amount),getStatus(expense.status).lbl].map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
        report.document.close(); report.print();
    } finally { setTimeout(() => { expenseReportsInFlight.delete('print'); updateExpenseControls(); }, 500); }
}
function fmtMoney(amount) { return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(amount || 0); }
function fmtDate(date) { return formatLocalDate(date); }
function openModal(id) {
    closeExpenseSearch();
    const modal = document.getElementById(id);
    expenseDialogFocus.set(id, document.activeElement);
    modal.classList.add('active');
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
    modal.style.zIndex = '1000';
    document.body.style.overflow = 'hidden';
    modal.setAttribute('aria-hidden', 'false'); modal.querySelector('button:not(:disabled),input:not([type="hidden"]):not(:disabled),select:not(:disabled)')?.focus();
}
function closeModal(id) {
    if (expenseSaving || providerSaving) return;
    if (id === 'expenseModal' && expenseOutcomeUncertain && !confirm('El guardado todavía no está confirmado. Cerrar no lo cancela: revise el listado antes de registrar otro egreso. ¿Cerrar?')) return;
    if (id === 'expenseModal') resetExpenseForm();
    hideExpenseDialog(id);
}

function hideExpenseDialog(id) {
    const modal = document.getElementById(id);
    modal.classList.remove('active');
    modal.classList.add('hidden');
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = document.querySelector('.modal-overlay.active') ? 'hidden' : '';
    const returnFocus = expenseDialogFocus.get(id); expenseDialogFocus.delete(id);
    if (returnFocus?.isConnected) {
        if (returnFocus.matches(':disabled')) expenseRestoreFocus = returnFocus;
        else returnFocus.focus();
    }
}

function resetExpenseForm() {
    document.getElementById('expenseForm').reset(); document.getElementById('expenseId').value = ''; document.getElementById('expenseFormError').textContent = '';
    expenseEditing = null; expenseRequestKey = null; expenseOutcomeUncertain = false; expenseReceiptDraft = null;
    showExpenseState('pending');
    populateProviderSelect(''); populateCategorySelect(''); document.getElementById('expenseSavedReceipt').replaceChildren();
}

function renderSavedExpenseReceipt() {
    const node = document.getElementById('expenseSavedReceipt'); const url = expenseEditing?.receipt_url;
    node.innerHTML = url && documentUrl(url) ? `<a class="text-blue-700 underline" href="${documentHref(url)}" target="_blank" rel="noopener noreferrer">Ver comprobante guardado</a><p>Dejar el archivo vacío conserva este comprobante.</p>` : 'Sin comprobante guardado';
}

async function acknowledgeExpenseReview() {
    if (expenseSaving || providerSaving || !expenseReviewKey) return;
    if (!confirm('Confirme que revisó el resultado de este intento en el listado. Solo se cierra el intento del navegador: no se modifica ni elimina el egreso. ¿Continuar?')) return;
    if (!await api.acknowledgeOperation('/expenses', expenseReviewKey)) { expenseNotice('No se pudo cerrar el intento. Habilite el almacenamiento de sesión y reintente.', true); return; }
    expenseReviewKey = null; hideExpenseDialog('expenseModal'); resetExpenseForm(); document.getElementById('expenseResolveBtn').hidden = true;
    expenseNotice('Intento dado por revisado. No se modificaron egresos.');
}

function openExpenseProviderModal() {
    if (expenseSaving || providerSaving || !AppAuth.can('finance.write')) return;
    document.getElementById('expenseProviderForm').reset(); document.getElementById('expenseProviderError').textContent = '';
    openModal('expenseProviderModal');
}

async function saveExpenseProvider() {
    if (expenseSaving || providerSaving || !document.getElementById('expenseProviderModal').classList.contains('active') || !document.getElementById('expenseProviderForm').reportValidity()) return;
    const data = Object.fromEntries(['Rut','Name','Email','Phone','Address'].map(field => [field.toLowerCase(), document.getElementById('newExpenseProvider' + field).value.trim()]));
    providerSaving = true; AppAuth.beginWrite(); updateExpenseControls(); document.getElementById('expenseProviderError').textContent = '';
    try {
        const result = await api.createProvider(data);
        allProviders = [...allProviders.filter(provider => provider.rut !== result.data.rut), result.data];
        hideExpenseDialog('expenseProviderModal');
        let message = 'Proveedor registrado en esta comunidad. El borrador del egreso se conservó.';
        try { allProviders = (await apiRequest('/providers')).data || []; }
        catch { message += ' No se pudo refrescar el catálogo completo. El proveedor confirmado permanece disponible; puede actualizar sin registrarlo otra vez.'; }
        populateProviderSelect(result.data.rut); expenseNotice(message); showToast(message, 'success');
    } catch (error) {
        document.getElementById('expenseProviderError').textContent = error.responseStatus === 409 ? 'El RUT ya está registrado. Cierre este diálogo, actualice los proveedores y seleccione el existente, sin crear otro.'
            : (error.message || 'No se pudo confirmar el proveedor') + (error.outcomeUncertain ? ' Cierre este diálogo y actualice los proveedores antes de reintentar; no cambie el RUT para crear otro.' : '');
    } finally { providerSaving = false; AppAuth.endWrite(); updateExpenseControls(); }
}
