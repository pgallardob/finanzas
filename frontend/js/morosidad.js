// Morosidad Module
let allArrears = [];
let filteredArrears = [];
let currentPage = 1;
const itemsPerPage = 10;
let currentDetail = null;
let arrearsLoaded = false;
let arrearsLoad = null;
let arrearsState = 'loading';
let arrearsLoadedAt = null;
let arrearsReportBusy = false;
let arrearsReturnFocus = null;
let arrearsBodyOverflow = '';
let arrearsOwners = [];
let arrearsOwnersReady = false;
let arrearsRutChoices = new Map();
let arrearsAsOf = null;

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    const modal = document.getElementById('detailModal');
    modal.addEventListener('click', event => { if (event.target === modal) closeArrearsDetail(); });
    document.addEventListener('keydown', event => {
        if (!modal.classList.contains('active')) return;
        if (document.querySelector('#arrearsNoticeDialog[open],#privateDocumentPreview[open]')) return;
        if (event.key === 'Escape') { event.preventDefault(); closeArrearsDetail(); }
        if (event.key === 'Tab') {
            const controls = [...modal.querySelectorAll('button:not(:disabled),a[href]')];
            if (document.activeElement === (event.shiftKey ? controls[0] : controls.at(-1))) {
                event.preventDefault(); (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
            }
        }
    });
    loadArrears();
});

function setArrearsStatus(message, state) {
    arrearsState = state;
    const status = document.getElementById('arrearsStatus');
    status.textContent = message; status.dataset.state = state;
    document.getElementById('arrearsContent').setAttribute('aria-busy', String(state === 'loading'));
    document.getElementById('retryArrearsBtn').hidden = state !== 'error';
    updateArrearsActions();
    updateRutResult();
}

function updateArrearsActions() {
    for (const id of ['refreshArrearsBtn', 'retryArrearsBtn']) document.getElementById(id).disabled = arrearsState === 'loading';
    for (const id of ['exportArrearsBtn', 'printArrearsBtn']) document.getElementById(id).disabled = arrearsState !== 'ready' || !filteredArrears.length || arrearsReportBusy || !rutSelectionVerified();
    document.getElementById('filterRut').disabled = arrearsState === 'loading' || !arrearsOwnersReady;
    document.getElementById('rutDirectoryStatus').hidden = arrearsState === 'loading' || arrearsOwnersReady;
}

function rutSelectionVerified() {
    const rut = document.getElementById('filterRut').value;
    return !rut || (arrearsOwnersReady && !!arrearsAsOfLabel() && arrearsRutChoices.has(rut));
}

function arrearsAsOfLabel() {
    return typeof arrearsAsOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(arrearsAsOf) ? arrearsAsOf.split('-').reverse().join('-') : null;
}

function populateRutChoices() {
    const select = document.getElementById('filterRut'); const selected = select.value;
    const choices = new Map(arrearsOwners.filter(owner => owner.rut).map(owner => [String(owner.rut), owner.full_name || '']));
    // Archived contacts can still have a legal ownership/debt reference.
    for (const row of allArrears) if (row.owner_rut && !choices.has(row.owner_rut)) choices.set(row.owner_rut, row.owner_name || '');
    arrearsRutChoices = choices;
    const collator = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' });
    select.replaceChildren(new Option('Seleccione una opción', ''));
    for (const [rut, name] of [...choices].sort(([a], [b]) => collator.compare(a, b))) select.add(new Option(name ? `${rut} — ${name}` : rut, rut));
    if (selected && !choices.has(selected)) {
        const option = new Option(`${selected} — no disponible en el listado actual`, selected); option.disabled = true; select.add(option);
    }
    select.value = selected;
}

function updateRutResult() {
    const status = document.getElementById('rutQueryStatus'); const rut = document.getElementById('filterRut').value;
    status.hidden = !rut; if (!rut) return;
    const date = arrearsAsOfLabel();
    if (arrearsState !== 'ready' || !arrearsLoaded || !arrearsOwnersReady || !date || !arrearsRutChoices.has(rut)) {
        status.dataset.state = 'unavailable';
        status.textContent = 'No se puede confirmar el estado del RUT seleccionado con información completa y actualizada. Use Actualizar o seleccione un RUT disponible.';
        return;
    }
    const matches = allArrears.filter(row => row.owner_rut === rut);
    status.dataset.state = matches.length ? 'overdue' : 'clear';
    status.textContent = matches.length
        ? `El RUT ${rut} registra morosidad en ${matches.length} unidad(es) a la fecha ${date} en esta comunidad.`
        : `El RUT ${rut} no registra morosidades a la fecha ${date} en esta comunidad.`;
    if (matches.length > filteredArrears.length) status.textContent += ' Algunos resultados no se muestran por los otros filtros.';
}

// One scoped snapshot supports every local filter, including widening a minimum.
function loadArrears() {
    if (arrearsLoad) return arrearsLoad;
    arrearsLoad = fetchArrears().finally(() => { arrearsLoad = null; });
    return arrearsLoad;
}

async function fetchArrears() {
    const tableBody = document.getElementById('arrearsTableBody');
    if (document.getElementById('detailModal').classList.contains('active')) closeArrearsDetail();
    setArrearsStatus(arrearsLoaded ? 'Actualizando. Los datos anteriores se conservan mientras se consulta.' : 'Consultando morosidad...', 'loading');
    if (!arrearsLoaded) showLoading(tableBody);
    
    try {
        await AppAuth.ready;
        const mayReadOwners = AppAuth.can('owners.read');
        const [arrears, owners] = await Promise.allSettled([apiRequest('/arrears?minMonths=1&sortBy=days'), mayReadOwners ? api.getOwners() : Promise.resolve({ data: [] })]);
        arrearsOwnersReady = mayReadOwners && owners.status === 'fulfilled' && Array.isArray(owners.value.data);
        if (!mayReadOwners) arrearsOwners = [];
        if (arrearsOwnersReady) arrearsOwners = owners.value.data.map(owner => ({ rut: owner.rut, full_name: owner.full_name }));
        if (arrears.status === 'rejected') { populateRutChoices(); throw arrears.reason; }
        const response = arrears.value;
        if (!response.success || !Array.isArray(response.data?.arrears)) throw new Error(response.error || 'Respuesta de morosidad no válida');
        allArrears = response.data.arrears; arrearsLoaded = true;
        arrearsAsOf = response.data.as_of || null; populateRutChoices();
        updateSummaryCards(response.data); arrearsLoadedAt = new Date().toLocaleString('es-CL');
        document.getElementById('connectionNotice')?.remove();
        setArrearsStatus(`Datos actualizados: ${arrearsLoadedAt}. Los filtros se conservaron.`, 'ready');
        applyFilters();
        return true;
    } catch (error) {
        setArrearsStatus(arrearsLoaded ? `No se pudo actualizar. Se conservan los datos de ${arrearsLoadedAt}; reintente antes de generar un reporte.`
            : 'No se pudo consultar la morosidad. No se conoce el saldo; use Reintentar.', 'error');
        if (!arrearsLoaded) tableBody.innerHTML = '<tr><td colspan="8" class="text-center py-4">Información no disponible. Reintente la consulta.</td></tr>';
        return false;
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
    currentPage = Math.max(1, Math.min(currentPage, Math.ceil(filteredArrears.length / itemsPerPage) || 1));
    const start = (currentPage - 1) * itemsPerPage;
    const end = start + itemsPerPage;
    const pageData = filteredArrears.slice(start, end);
    
    if (pageData.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="8" class="text-center py-8 text-gray-500">${allArrears.length ? 'No hay unidades que coincidan con los filtros.' : 'No hay unidades con saldo vencido.'}</td></tr>`;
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
        <tr data-property-id="${escapeHtml(arrear.property_id)}" class="hover:bg-gray-50 transition">
            <td class="px-4 py-3 font-semibold">${UnitStates.reference(arrear)}</td>
            <td class="px-4 py-3">${escapeHtml(arrear.owner_name)}</td>
            <td class="px-4 py-3 text-sm text-gray-600">${escapeHtml(formatRut(arrear.owner_rut))}</td>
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
                        <i class="bi bi-eye text-lg pointer-events-none" aria-hidden="true"></i>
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
    if (!arrearsLoaded) { updateRutResult(); return; }
    const normalize = value => String(value ?? '').trim().toLocaleLowerCase('es-CL').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const searchText = normalize(document.getElementById('filterText').value);
    const minMonths = parseInt(document.getElementById('filterMonths').value) || 1;
    const sortBy = document.getElementById('sortBy').value || 'days';
    const rut = document.getElementById('filterRut').value;
    
    // Filtrar por meses mínimos
    filteredArrears = allArrears.filter(arrear => {
        return arrear.months_overdue >= minMonths && (!rut || arrear.owner_rut === rut);
    });
    
    // Filtrar por texto de búsqueda
    if (searchText) {
        filteredArrears = filteredArrears.filter(arrear => {
            return [arrear.unit_number, arrear.owner_name, arrear.owner_rut].some(value => normalize(value).includes(searchText));
        });
    }
    
    // Ordenar
    const sortKey = { debt: 'total_debt', months: 'months_overdue', days: 'days_overdue' }[sortBy];
    const collator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
    filteredArrears.sort((a, b) => b[sortKey] - a[sortKey] || collator.compare(a.unit_number, b.unit_number));
    
    currentPage = 1;
    renderTable();
    updateArrearsActions();
    updateRutResult();
}

// Clearing a local view never writes data or starts a duplicate request.
function clearFilters() {
    document.getElementById('filterText').value = '';
    document.getElementById('filterRut').value = '';
    document.getElementById('filterMonths').value = '';
    document.getElementById('sortBy').value = '';
    currentPage = 1;
    if (arrearsLoaded) applyFilters();
}

// Show detail modal
async function showDetail(propertyId) {
    try {
        const arrear = allArrears.find(a => a.property_id === propertyId);
        if (!arrear) {
            showToast('No se encontró información', 'error');
            return;
        }
        
        currentDetail = arrear;
        const register = document.getElementById('arrearsRegisterPayment');
        register.hidden = !AppAuth.can('finance.write') || arrear.can_register_payment === false || arrearsState !== 'ready';
        register.href = '/pages/payments.html?' + new URLSearchParams({ community_id: AppAuth.communityId, property_id: propertyId,
            owner_rut: arrear.owner_rut || '', register: 'payment' });
        const modal = document.getElementById('detailModal');
        if (!modal.classList.contains('active')) { arrearsReturnFocus = document.activeElement; arrearsBodyOverflow = document.body.style.overflow; }
        const view = escapeRecord(arrear);
        
        const content = document.getElementById('detailContent');
        content.innerHTML = `
            <div class="space-y-4">
                <p class="arrears-help">Datos de ${escapeHtml(arrearsLoadedAt)}.${arrearsState === 'ready' ? '' : ' No se pudo actualizar; se muestra la última consulta confirmada.'}</p>
                <div class="arrears-contact-grid">
                    <div class="bg-gray-50 p-3 rounded">
                        <p class="text-sm text-gray-500">Unidad</p>
                        <p class="font-semibold">${UnitStates.reference(view)}</p>
                    </div>
                    <div class="bg-gray-50 p-3 rounded">
                        <p class="text-sm text-gray-500">Propietario legal</p>
                        <p class="font-semibold">${view.owner_name}</p>
                    </div>
                    <div class="bg-gray-50 p-3 rounded">
                        <p class="text-sm text-gray-500">RUT</p>
                        <p class="font-semibold">${formatRut(view.owner_rut)}</p>
                    </div>
                    <div class="bg-gray-50 p-3 rounded">
                        <p class="text-sm text-gray-500">Teléfono</p>
                        <p class="font-semibold">${view.owner_phone || 'No registrado'}</p>
                    </div>
                </div>
                
                <div class="border-t pt-4">
                    <h4 class="font-semibold mb-3">Resumen de Deuda</h4>
                    <div class="arrears-debt-grid">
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
                    <p class="text-sm"><i class="bi bi-envelope mr-2" aria-hidden="true"></i> ${view.owner_email || 'No registrado'}</p>
                    <p class="text-sm"><i class="bi bi-phone mr-2" aria-hidden="true"></i> ${view.owner_phone || 'No registrado'}</p>
                </div>
                
                <div class="bg-gray-50 p-3 rounded text-sm">
                    <p><strong>Primer vencimiento:</strong> ${formatDate(arrear.oldest_due_date)}</p>
                    <p><strong>Último vencimiento:</strong> ${formatDate(arrear.last_due_date)}</p>
                </div>
            </div>
        `;
        
        openModal('detailModal');
        modal.setAttribute('aria-hidden', 'false'); document.getElementById('closeArrearsDetailBtn').focus();
    } catch (error) {
        showToast('Error al cargar detalle', 'error');
    }
}

function closeArrearsDetail() {
    closeModal('detailModal'); document.getElementById('detailModal').setAttribute('aria-hidden', 'true');
    document.body.style.overflow = arrearsBodyOverflow; currentDetail = null;
    document.getElementById('detailContent').replaceChildren();
    if (arrearsReturnFocus?.isConnected) arrearsReturnFocus.focus();
}

// Send notification to all
async function sendNotification() {
    if (!currentDetail) {
        showToast('No hay información de contacto', 'error');
        return;
    }
    
    return ArrearsNotice.open(currentDetail.property_id);
}

// Send notification to single arrear
async function sendNotificationSingle(propertyId) {
    const arrear = allArrears.find(a => a.property_id === propertyId);
    if (!arrear) {
        showToast('No se encontró información', 'error');
        return;
    }
    
    return ArrearsNotice.open(propertyId);
}

function arrearsReportRows() {
    return filteredArrears.map(arrear => ({
        'Unidad': arrear.unit_number,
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
}

function finishArrearsReport() { arrearsReportBusy = false; updateArrearsActions(); }

function exportData() {
    if (arrearsState !== 'ready' || !filteredArrears.length || arrearsReportBusy || !rutSelectionVerified()) return;
    arrearsReportBusy = true; updateArrearsActions();
    let url;
    try {
        const rows = arrearsReportRows();
        const csv = [Object.keys(rows[0]).map(csvCell).join(';'), ...rows.map(row => Object.values(row).map(csvCell).join(';'))].join('\r\n');
        url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
        const link = document.createElement('a'); link.href = url; link.download = 'morosidad.csv';
        document.body.appendChild(link); link.click(); link.remove(); showToast('Resultados filtrados exportados a CSV');
    } catch (error) { showToast('No se pudo generar el archivo CSV', 'error'); }
    finally { setTimeout(() => { if (url) URL.revokeObjectURL(url); finishArrearsReport(); }, 250); }
}

// Print data
function printData() {
    if (arrearsState !== 'ready' || !filteredArrears.length || arrearsReportBusy || !rutSelectionVerified()) return;
    arrearsReportBusy = true; updateArrearsActions();
    const report = window.open('', '_blank');
    if (!report) { finishArrearsReport(); showToast('Permita abrir la ventana de impresión', 'warning'); return; }
    try {
        const rows = arrearsReportRows(); const headings = Object.keys(rows[0]);
        const community = AppAuth.communities.find(item => item.id === AppAuth.communityId)?.name || 'Comunidad de trabajo';
        report.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Reporte de morosidad</title><style>body{font:12px Arial,sans-serif}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:6px;text-align:left;overflow-wrap:anywhere}footer{margin-top:20px}</style></head><body><h1>Reporte de morosidad</h1><p>${escapeHtml(community)} · ${rows.length} resultados filtrados · Datos de ${escapeHtml(arrearsLoadedAt)}</p><table><thead><tr>${headings.map(label => `<th>${escapeHtml(label)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${headings.map(key => `<td>${escapeHtml(key === 'Deuda Total' ? formatCurrency(row[key]) : row[key])}</td>`).join('')}</tr>`).join('')}</tbody></table><footer>Administrador Condominio · P.Gallardo</footer></body></html>`);
        report.document.close();
        setTimeout(() => { try { if (!report.closed) { report.focus(); report.print(); } } catch { showToast('No se pudo abrir la impresión', 'error'); } finally { finishArrearsReport(); } }, 0);
    } catch (error) { finishArrearsReport(); showToast('No se pudo generar el reporte', 'error'); }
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
    return formatLocalDate(dateStr, {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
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
window.closeArrearsDetail = closeArrearsDetail;
