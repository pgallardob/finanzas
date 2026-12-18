// General history is a read-only view. Management belongs to the owning module.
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
let currentPage = 1;
const itemsPerPage = 5;
let historyState = 'loading';
let historyLoaded = false;
let historyScope = null;
let historyLoadFlight = null;
let historyFiltersValid = true;
let historyPrinting = false;
let historyReturnFocus = null;
let historyLoadedAt = '';
let historyFilterSubmitting = false;

const historyTypes = {
    payment: { tab: 'payments', filter: 'income', label: 'Pago', module: 'payments', permission: 'finance.read', load: () => api.getPayments() },
    expense: { tab: 'expenses', filter: 'expense', label: 'Egreso', module: 'egresos', permission: 'finance.read', load: () => api.getExpenses() },
    owner: { tab: 'owners', filter: 'owner', label: 'Propietario', module: 'owners', permission: 'owners.read', load: () => api.getOwners() },
    property: { tab: 'properties', filter: 'property', label: 'Unidad', module: 'properties', permission: 'properties.read', load: () => api.getProperties() },
    employee: { tab: 'employees', filter: 'employee', label: 'Empleado', module: 'employees', permission: 'staff.read', load: () => api.getEmployees() },
    payslip: { tab: 'payslips', filter: 'payslip', label: 'Liquidación', module: 'payslips', permission: 'staff.read', load: () => api.getPayslips() },
    charge: { tab: 'charges', filter: 'charge', label: 'Cobro', module: 'charges', permission: 'finance.read', load: () => api.getCharges() }
};
const historyEl = id => document.getElementById(id);
const historyCollections = () => ({ payment: allPayments, expense: allExpenses, owner: allOwners, property: allProperties, employee: allEmployees, payslip: allPayslips, charge: allCharges });
const historyId = item => String(['owner', 'employee'].includes(item.recordType) ? item.rut : item.id);
const historyReady = () => historyState === 'ready' && historyLoaded && historyFiltersValid && historyScope === AppAuth.communityId;
const historyText = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-CL').trim().replace(/\s+/g, ' ');

document.addEventListener('DOMContentLoaded', () => {
    loadHistoryData();
    document.addEventListener('keydown', event => {
        if (historyEl('detailModal').classList.contains('hidden')) return;
        if (event.key === 'Escape') { event.preventDefault(); closeModal('detailModal'); }
        if (event.key === 'Tab') {
            const controls = [...historyEl('detailModal').querySelectorAll('button,a[href]')].filter(node => !node.matches(':disabled') && node.getClientRects().length);
            if (!controls.length) { event.preventDefault(); return; }
            if (document.activeElement === (event.shiftKey ? controls[0] : controls.at(-1))) { event.preventDefault(); (event.shiftKey ? controls.at(-1) : controls[0]).focus(); }
        }
    });
});

function updateHistoryControls() {
    historyEl('refreshHistoryBtn').disabled = historyState === 'loading';
    historyEl('filterHistoryBtn').disabled = historyFilterSubmitting;
    historyEl('filterHistoryBtn').textContent = historyFilterSubmitting ? 'Filtrando...' : 'Filtrar';
    historyEl('historyFilterForm').setAttribute('aria-busy', String(historyFilterSubmitting));
    historyEl('printHistoryBtn').disabled = !historyReady() || !filteredData.length || historyPrinting;
    historyEl('modalPrintBtn').disabled = !historyReady() || !currentItem || historyPrinting;
    for (const node of document.querySelectorAll('#historyTableBody button')) node.disabled = !historyReady() || historyPrinting;
    historyEl('historyDataNotice').dataset.state = historyState;
    historyEl('historyTableBody').setAttribute('aria-busy', String(historyState === 'loading'));
    AppAuth.applyPermissions();
}

function loadHistoryData() {
    if (historyLoadFlight) return historyLoadFlight;
    historyLoadFlight = (async () => {
        await AppAuth.ready;
        for (const type of Object.values(historyTypes)) {
            const tab = document.querySelector(`[data-history-tab="${type.tab}"]`); if (tab) tab.hidden = !AppAuth.can(type.permission);
        }
        for (const option of [...historyEl('filterType').options]) {
            if (option.value && !Object.values(historyTypes).some(type => type.filter === option.value && AppAuth.can(type.permission))) option.remove();
        }
        const scope = AppAuth.communityId;
        historyState = 'loading'; updateHistoryControls();
        window.RutPicker?.set('filterSearch', [], { label: 'RUT de los registros del historial' });
        historyEl('historyDataNotice').textContent = 'Consultando los registros de esta comunidad...';
        if (!historyLoaded) renderHistoryUnavailable();
        try {
            const responses = await Promise.all(Object.values(historyTypes).map(type => AppAuth.can(type.permission) ? type.load() : Promise.resolve({ data: [] })));
            if (scope !== AppAuth.communityId) throw new Error('La comunidad cambió durante la consulta');
            if (responses.some(response => !Array.isArray(response.data))) throw new Error('Respuesta de historial incompleta');
            [allPayments, allExpenses, allOwners, allProperties, allEmployees, allPayslips, allCharges] = responses.map(response => response.data);
            RutPicker.set('filterSearch', RutPicker.references(responses.flatMap(response => response.data)), { label: 'RUT de los registros del historial' });
            historyScope = scope; historyLoaded = true; historyState = 'ready';
            historyLoadedAt = new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago' });
            historyEl('historyDataNotice').textContent = `Registros autorizados consultados. Última carga: ${historyLoadedAt} (hora de Santiago). Los filtros se conservaron.`;
            applyFilters(false);
            if (currentItem && !historyEl('detailModal').classList.contains('hidden')) {
                if (findHistoryItem(currentItem.type, currentItem.id)) viewDetail(currentItem.type, currentItem.id);
                else closeModal('detailModal');
            }
            return true;
        } catch (error) {
            historyState = 'error';
            if (historyScope !== AppAuth.communityId || [401, 403].includes(error.responseStatus)) {
                allPayments = []; allExpenses = []; allOwners = []; allProperties = []; allEmployees = []; allPayslips = []; allCharges = [];
                filteredData = []; historyLoaded = false; closeModal('detailModal');
            }
            historyEl('historyDataNotice').textContent = 'No se pudo actualizar toda la información. Use Actualizar; la consulta visible puede estar desactualizada y no se puede imprimir.';
            if (!historyLoaded) renderHistoryUnavailable();
            return false;
        } finally { historyLoadFlight = null; updateHistoryControls(); }
    })();
    return historyLoadFlight;
}

function renderHistoryUnavailable() {
    const message = historyState === 'error' ? 'Información no disponible. Use Actualizar.' : 'Consultando registros...';
    historyEl('historyTableBody').innerHTML = `<tr><td colspan="7" class="px-4 py-8 text-center">${message}</td></tr>`;
    for (const id of ['totalIncome', 'totalExpenses', 'balance', 'totalCharges', 'incomeCount', 'expenseCount', 'chargesCount']) historyEl(id).textContent = '—';
    historyEl('paginationInfo').textContent = message; historyEl('paginationContainer').replaceChildren();
}

function historyCalendarDate(value) {
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
    const date = new Date(value); if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function historyDate(value) { const date = historyCalendarDate(value); return date ? date.split('-').reverse().join('-') : '—'; }
function historyRecord(type, item) {
    return { ...item, recordType: type, date: type === 'payment' ? item.payment_date : type === 'expense' ? item.expense_date || item.date : item.created_at };
}
function findHistoryItem(type, id) {
    if (!Object.hasOwn(historyTypes, type)) return null;
    const item = historyCollections()[type].find(row => String(['owner', 'employee'].includes(type) ? row.rut : row.id) === String(id));
    return item ? historyRecord(type, item) : null;
}
function historyOwnerName(property) {
    return property?.owners?.full_name || allOwners.find(owner => property?.owner_rut && owner.rut === property.owner_rut)?.full_name || 'Sin propietario informado';
}
function historyStatus(item) {
    const labels = { approved: 'Aprobado', pending: 'Pendiente', rejected: 'Rechazado', paid: 'Pagado', partial: 'Parcial', overdue: 'Vencido',
        activo: 'Activo', inactivo: 'Inactivo', licencia: 'Licencia', desvinculado: 'Desvinculado' };
    if (['owner', 'property'].includes(item.recordType)) return item.active === false ? 'Inactivo' : 'Activo';
    if (item.recordType === 'payslip') return historyDocumentUrl(item.pdf_url) ? 'Con PDF privado' : item.pdf_url ? 'Referencia no verificable' : 'Sin PDF';
    return labels[item.status] || item.status || 'Sin estado informado';
}
function historyDescription(item) {
    switch (item.recordType) {
        case 'payment': return historyOwnerName(item.properties);
        case 'expense': return item.description || 'Sin descripción';
        case 'owner': case 'employee': return item.full_name || item.rut;
        case 'property': return `Unidad ${item.unit_number || 'sin identificación'}`;
        case 'payslip': return item.employees?.full_name || item.employee_rut;
        case 'charge': return `Unidad ${item.properties?.unit_number || 'no disponible'}`;
        default: return 'Registro';
    }
}
function historyReference(item) {
    switch (item.recordType) {
        case 'payment': return item.properties?.unit_number || 'Unidad no disponible';
        case 'expense': return item.expense_categories?.name || item.providers?.name || '—';
        case 'owner': return item.rut;
        case 'property': return historyOwnerName(item);
        case 'employee': return item.position || '—';
        case 'payslip': case 'charge': return formatPeriod(item.period);
        default: return '—';
    }
}
function historyAmount(item) {
    if (['payment', 'expense'].includes(item.recordType)) return item.amount;
    if (item.recordType === 'employee') return item.salary;
    if (['payslip', 'charge'].includes(item.recordType)) return item.total;
    return null;
}
function historySearchValues(item) {
    return [historyDescription(item), historyReference(item), historyStatus(item), historyId(item), item.employee_rut, item.owner_rut,
        item.properties?.owner_rut, item.method, item.reference, item.rut, item.email, item.phone, item.position,
        item.providers?.name, item.provider_rut, item.expense_categories?.name, item.period];
}

async function submitHistoryFilters(event) {
    event.preventDefault();
    if (historyFilterSubmitting) return;
    historyFilterSubmitting = true; updateHistoryControls();
    try {
        if (historyState !== 'ready' || !historyLoaded || historyScope !== AppAuth.communityId) {
            historyEl('historyFilterNotice').textContent = 'Consultando los registros antes de aplicar los filtros...';
            if (!await loadHistoryData()) {
                historyEl('historyFilterNotice').textContent = '';
                historyEl('historyFilterError').textContent = 'No se pudieron aplicar los filtros porque la consulta no está disponible. Vuelva a intentarlo o use Actualizar. Los datos anteriores no se presentan como actualizados.';
                return;
            }
        }
        applyFilters();
    } finally { historyFilterSubmitting = false; updateHistoryControls(); }
}

function applyFilters(resetPage = true) {
    if (historyState !== 'ready' || !historyLoaded) { if (!historyLoaded) renderHistoryUnavailable(); updateHistoryControls(); return; }
    const from = historyEl('filterStart').value; const to = historyEl('filterEnd').value;
    historyFiltersValid = !(from && to && from > to);
    historyEl('historyFilterError').textContent = historyFiltersValid ? '' : 'La fecha Desde no puede ser posterior a Hasta. La consulta anterior se conserva; corrija el rango antes de imprimir.';
    if (!historyFiltersValid) { historyEl('historyFilterNotice').textContent = 'Los filtros no se aplicaron. Corrija el rango de fechas.'; updateHistoryControls(); return; }
    const selected = historyEl('filterType').value; const search = historyText(historyEl('filterSearch').value);
    const rows = [];
    for (const [type, collection] of Object.entries(historyCollections())) {
        const definition = historyTypes[type];
        if (currentTab !== 'all' && currentTab !== definition.tab || selected && selected !== definition.filter) continue;
        for (const item of collection) {
            const record = historyRecord(type, item); const date = historyCalendarDate(record.date);
            if ((from || to) && (!date || from && date < from || to && date > to)) continue;
            if (search && !historySearchValues(record).some(value => historyText(value).includes(search))) continue;
            rows.push(record);
        }
    }
    const collator = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' });
    rows.sort((a, b) => historyCalendarDate(b.date).localeCompare(historyCalendarDate(a.date)) || collator.compare(a.recordType + ':' + historyId(a), b.recordType + ':' + historyId(b)));
    filteredData = rows;
    currentPage = resetPage ? 1 : Math.max(1, Math.min(currentPage, Math.ceil(rows.length / itemsPerPage) || 1));
    renderTable(); updateSummary(); updatePagination(); updateHistoryControls();
    const tab = document.querySelector('[data-history-tab="' + currentTab + '"]')?.textContent || 'Todo';
    historyEl('historyFilterNotice').textContent = `Filtros aplicados: ${rows.length} resultado${rows.length === 1 ? '' : 's'} en la pestaña ${tab}.`;
}
function switchTab(tab) {
    if (tab !== 'all' && !Object.values(historyTypes).some(type => type.tab === tab)) return;
    currentTab = tab;
    for (const button of document.querySelectorAll('[data-history-tab]')) {
        const active = button.dataset.historyTab === tab;
        button.classList.toggle('history-tab-active', active); button.setAttribute('aria-pressed', String(active));
    }
    applyFilters();
}
function clearFilters() {
    for (const id of ['filterStart', 'filterEnd', 'filterType', 'filterSearch']) historyEl(id).value = '';
    applyFilters();
}
function historyModuleUrl(type) {
    if (!Object.hasOwn(historyTypes, type) || !AppAuth.can(historyTypes[type].permission)) return '';
    const url = new URL('/pages/' + historyTypes[type].module + '.html', location.origin);
    if (historyScope) url.searchParams.set('community_id', historyScope);
    return url.pathname + url.search;
}
function renderTable() {
    if (!historyLoaded) return renderHistoryUnavailable();
    const start = (currentPage - 1) * itemsPerPage;
    historyEl('historyTableBody').innerHTML = filteredData.slice(start, start + itemsPerPage).map(item => {
        const args = jsArgument(item.recordType) + ', ' + jsArgument(historyId(item)); const href = historyModuleUrl(item.recordType); const amount = historyAmount(item);
        const unit=item.recordType==='property'?item:item.properties;
        return `<tr><td>${historyDate(item.date)}</td><td>${escapeHtml(historyTypes[item.recordType].label)}</td><td>${escapeHtml(historyDescription(item))}${unit?UnitStates.badges(unit):''}</td><td>${escapeHtml(historyReference(item))}</td><td class="text-right">${amount == null ? '—' : formatMoney(amount)}</td><td>${escapeHtml(historyStatus(item))}</td><td><div class="history-row-actions"><button type="button" onclick="viewDetail(${args})" class="btn btn-primary">Ver</button><button type="button" onclick="printItem(${args})" class="btn btn-secondary">Imprimir consulta</button>${href ? `<a data-history-module href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">Abrir módulo</a>` : ''}</div></td></tr>`;
    }).join('') || '<tr><td colspan="7" class="text-center">No se encontraron registros para estos filtros.</td></tr>';
}
function updateSummary() {
    // Keep the existing filtered summary formulas; no bank balance is inferred.
    const payments = filteredData.filter(row => row.recordType === 'payment');
    const expenses = filteredData.filter(row => row.recordType === 'expense');
    const charges = filteredData.filter(row => row.recordType === 'charge');
    const income = payments.filter(row => row.status === 'approved').reduce((sum, row) => sum + (row.amount || 0), 0);
    const outgoings = expenses.filter(row => row.status === 'paid').reduce((sum, row) => sum + (row.amount || 0), 0);
    historyEl('totalIncome').textContent = formatMoney(income); historyEl('totalExpenses').textContent = formatMoney(outgoings);
    historyEl('balance').textContent = formatMoney(income - outgoings);
    historyEl('totalCharges').textContent = formatMoney(charges.reduce((sum, row) => sum + (row.total || 0), 0));
    historyEl('incomeCount').textContent = `${payments.length} registros`; historyEl('expenseCount').textContent = `${expenses.length} registros`; historyEl('chargesCount').textContent = `${charges.length} cobros`;
    const from = historyEl('filterStart').value; const to = historyEl('filterEnd').value;
    historyEl('periodLabel').textContent = from || to ? 'Filtrado' : 'Todo';
    historyEl('dateRange').textContent = [from ? 'Desde ' + historyDate(from) : '', to ? 'Hasta ' + historyDate(to) : ''].filter(Boolean).join(' — ') || 'Sin límite de fechas';
}
function updatePagination() {
    const total = filteredData.length; const pages = Math.ceil(total / itemsPerPage);
    historyEl('paginationInfo').textContent = total ? `Mostrando ${(currentPage - 1) * itemsPerPage + 1}-${Math.min(currentPage * itemsPerPage, total)} de ${total} registros` : '0 registros';
    const container = historyEl('paginationContainer'); if (pages <= 1) { container.replaceChildren(); return; }
    const targets = [...new Set([1, pages, ...Array.from({ length: 5 }, (_, index) => currentPage - 2 + index).filter(page => page >= 1 && page <= pages)])].sort((a, b) => a - b);
    const button = (page, label, disabled) => `<button type="button" onclick="changePage(${page})" ${disabled ? 'disabled' : ''} ${page === currentPage ? 'aria-current="page"' : ''} class="btn btn-secondary">${label}</button>`;
    let previous = 0;
    container.innerHTML = button(currentPage - 1, 'Anterior', currentPage <= 1) + targets.map(page => { const gap = previous && page - previous > 1 ? '<span>…</span>' : ''; previous = page; return gap + button(page, page, false); }).join('') + button(currentPage + 1, 'Siguiente', currentPage >= pages);
}
function changePage(page) {
    if (!historyReady() || !Number.isInteger(page) || page < 1 || page > Math.ceil(filteredData.length / itemsPerPage)) return;
    currentPage = page; renderTable(); updatePagination(); updateHistoryControls();
}

function historyItemFields(item) {
    const common = [['Fecha del registro', historyDate(item.date)], ['Estado', historyStatus(item)]];
    switch (item.recordType) {
        case 'payment': return [['Propietario legal', historyOwnerName(item.properties)], ['Unidad', item.properties?.unit_number || '—'], ['Monto registrado', formatMoney(item.amount)], ['Método', item.method || '—'], ['Referencia', item.reference || '—'], ...common];
        case 'expense': return [['Descripción', item.description || '—'], ['Categoría', item.expense_categories?.name || '—'], ['Proveedor', item.providers?.name || item.provider_rut || '—'], ['Monto registrado', formatMoney(item.amount)], ...common];
        case 'owner': {
            const units = allProperties.filter(property => property.owner_rut === item.rut || property.owners?.rut === item.rut).map(property => property.unit_number);
            return [['Nombre', item.full_name], ['RUT', item.rut], ['Correo', item.email || '—'], ['Teléfono', item.phone || '—'], ['Unidades asociadas', units.join(', ') || 'Sin unidades consultables asignadas'], ...common];
        }
        case 'property': return [['Unidad', item.unit_number], ['Propietario legal', historyOwnerName(item)], ['RUT del propietario', item.owner_rut || item.owners?.rut || '—'], ...common];
        case 'employee': return [['Nombre', item.full_name], ['RUT', item.rut], ['Cargo', item.position || '—'], ['Sueldo de la ficha', formatMoney(item.salary)], ['Ingreso informado', historyDate(item.start_date)], ['Desvinculación', historyDate(item.termination_date)], ...common];
        case 'payslip': return [['Empleado', item.employees?.full_name || item.employee_rut], ['RUT', item.employee_rut], ['Período', formatPeriod(item.period)], ['Sueldo base', formatMoney(item.base_salary)], ['Bonos', formatMoney(item.bonuses)], ['Descuentos', formatMoney(item.deductions)], ['Total registrado', formatMoney(item.total)], ...common];
        case 'charge': return [['Unidad', item.properties?.unit_number || '—'], ['Propietario legal', historyOwnerName(item.properties)], ['Período', formatPeriod(item.period)], ['Monto base', formatMoney(item.amount)], ['Total del cobro', formatMoney(item.total)], ['Abonado', formatMoney(item.paid_amount)], ['Saldo informado', formatMoney(item.balance)], ['Vencimiento', historyDate(item.due_date)], ...common];
        default: return common;
    }
}
function historyDocumentUrl(value) {
    if (!value) return '';
    try {
        const url = new URL(value, location.origin); const scope = url.searchParams.get('community_id');
        if (url.origin !== location.origin || !/^\/uploads\/[a-z][a-z0-9-]{0,30}\/[a-f0-9-]{36}\.(pdf|png|jpg)$/.test(url.pathname)
            || url.searchParams.getAll('community_id').length > 1 || scope && scope.toLowerCase() !== String(AppAuth.communityId).toLowerCase()) return '';
        return documentUrl(url.href);
    } catch { return ''; }
}
function viewDetail(type, id) {
    if (!historyReady()) return;
    const item = findHistoryItem(type, id); if (!item) return showToast('El registro ya no está disponible en esta consulta. Actualice el listado.', 'warning');
    currentItem = { type, id };
    const fields = historyItemFields(item); const attachment = item.recordType === 'payslip' ? item.pdf_url : item.receipt_url;
    const document = historyDocumentUrl(attachment);
    historyEl('detailContent').innerHTML = `<dl>${fields.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value ?? '—')}</dd></div>`).join('')}</dl>`
        + ((item.recordType==='property'||item.properties)?'<p>Estado actual de la unidad:</p>'+UnitStates.badges(item.recordType==='property'?item:item.properties):'')
        + (document ? `<a href="${escapeHtml(document)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Ver documento privado</a>` : attachment ? '<p>La referencia anterior no se pudo verificar como documento privado de esta comunidad.</p>' : '');
    const link = historyEl('historyManageLink'); const href = historyModuleUrl(type);
    link.hidden = !href; if (href) link.href = href; else link.removeAttribute('href');
    historyEl('historyDetailTitle').textContent = 'Consulta de ' + historyTypes[type].label.toLocaleLowerCase('es-CL');
    openModal('detailModal'); updateHistoryControls();
}
function openModal(id) {
    if (id !== 'detailModal') return;
    const modal = historyEl(id);
    if (modal.classList.contains('hidden')) historyReturnFocus = document.activeElement;
    modal.classList.remove('hidden'); document.body.style.overflow = 'hidden'; historyEl('closeHistoryDetailBtn').focus();
}
function closeModal(id) {
    if (id !== 'detailModal') return;
    historyEl(id).classList.add('hidden'); document.body.style.overflow = ''; currentItem = null;
    historyEl('detailContent').replaceChildren();
    historyEl('historyManageLink').removeAttribute('href'); historyEl('historyManageLink').hidden = true;
    if (historyReturnFocus?.isConnected && historyReturnFocus.getClientRects().length && !historyReturnFocus.matches(':disabled')) historyReturnFocus.focus();
    historyReturnFocus = null;
}
function printHistoryReport(title, headings, rows) {
    if (!historyReady() || historyPrinting || !rows.length) return;
    const report = window.open('', '_blank'); if (!report) return showToast('Permita abrir la ventana de impresión', 'warning');
    historyPrinting = true; report.opener = null; updateHistoryControls();
    try {
        const community = AppAuth.communities.find(row => row.id === historyScope)?.name || 'Comunidad seleccionada';
        report.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font:12px Arial,sans-serif}table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:6px;text-align:left;overflow-wrap:anywhere}</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(community)} — ${rows.length} resultados filtrados</p><p>Consulta cargada: ${escapeHtml(historyLoadedAt)}. No acredita una transferencia ni reemplaza un documento firmado.</p><table><thead><tr>${headings.map(heading => `<th>${escapeHtml(heading)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(value => `<td>${escapeHtml(value ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
        report.document.close(); report.print();
    } catch { showToast('No se pudo abrir el reporte de consulta', 'error'); }
    finally { setTimeout(() => { historyPrinting = false; updateHistoryControls(); }, 500); }
}
function printHistoryResults() {
    printHistoryReport('Consulta de registros', ['Fecha', 'Tipo', 'Descripción', 'Referencia', 'Monto', 'Estado'], filteredData.map(item =>
        [historyDate(item.date), historyTypes[item.recordType].label, historyDescription(item), historyReference(item), historyAmount(item) == null ? '—' : formatMoney(historyAmount(item)), historyStatus(item)]));
}
function printItem(type, id) {
    if (!historyReady()) return;
    const item = findHistoryItem(type, id); if (!item) return showToast('Actualice la consulta antes de imprimir ese registro', 'warning');
    printHistoryReport('Consulta de ' + historyTypes[type].label.toLocaleLowerCase('es-CL'), ['Dato', 'Valor'], historyItemFields(item));
}
function printCurrentItem() { if (currentItem) printItem(currentItem.type, currentItem.id); }
