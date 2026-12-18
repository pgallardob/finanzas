// Monetary totals and balances remain server-owned. Values have no global defaults.
let allCharges = [];
let filteredCharges = [];
let allProperties = [];
let currentPage = 1;
let chargesLoaded = false;
let chargesLoading = false;
let chargeSaving = false;
let chargeCommunity = null;
let chargeUnitsReady = false;
let chargeReturnFocus = null;
let chargeUnitChoices = [];
let chargeBuildingMode = false;
const itemsPerPage = 5;
const chargeStates = [{ value: 'paid', label: 'Pagado' }, { value: 'partial', label: 'Parcial' },
    { value: 'pending', label: 'Pendiente' }, { value: 'overdue', label: 'Vencido' }];
const chargeLabels = Object.fromEntries(chargeStates.map(state => [state.value, state.label]));
const canEditCharges = () => AppAuth.user?.role === 'super_admin' && !!chargeCommunity && chargeUnitsReady && chargesLoaded;

document.addEventListener('DOMContentLoaded', () => {
    FormSelects.populate('filterStatus', chargeStates);
    document.getElementById('chargeFilters').addEventListener('submit', event => { event.preventDefault(); applyFilters(); });
    document.getElementById('chargeForm').addEventListener('submit', handleChargeSubmit);
    document.getElementById('chargeBuilding').addEventListener('change', () => populateChargeFloors());
    document.getElementById('chargeFloor').addEventListener('change', () => populateChargeDepartments());
    document.getElementById('generateChargeForm').addEventListener('submit', generateCharges);
    document.getElementById('interestForm').addEventListener('submit', submitInterest);
    document.getElementById('genAmount').addEventListener('input', updateGenerationPreview);
    document.getElementById('generationUnitChoices').addEventListener('change', updateGenerationPreview);
    for (const modal of document.querySelectorAll('.charges-modal')) modal.addEventListener('click', event => { if (event.target === modal) closeModal(modal.id); });
    document.addEventListener('keydown', manageChargeKeyboard);
    void loadCharges();
});

function setChargesStatus(message, state) {
    const status = document.getElementById('chargesStatus'); status.textContent = message; status.dataset.state = state;
}

async function loadCharges() {
    if (chargesLoading) return;
    chargesLoading = true; updateChargeControls();
    populateChargeOwnerRutOptions([]);
    document.getElementById('chargesContent').setAttribute('aria-busy', 'true'); setChargesStatus('Actualizando gastos comunes...', 'loading');
    try {
        await AppAuth.ready;
        if (!AppAuth.can('finance.read')) throw new Error('No se pudo verificar el acceso. Vuelva a ingresar.');
        const mayReadUnits = AppAuth.can('properties.read');
        const mayReadOwners = AppAuth.can('owners.read');
        const visibleCommunity = AppAuth.communities.find(row => row.id === AppAuth.communityId) || { name: 'Comunidad autorizada' };
        const [charges, properties, community, summary, owners] = await Promise.allSettled([api.getCharges(), mayReadUnits ? api.getProperties(true) : Promise.resolve({ data: [] }),
            mayReadUnits ? api.getCommunity() : Promise.resolve({ data: { community: visibleCommunity } }), api.getChargesSummary(),
            mayReadOwners ? api.getOwners() : Promise.resolve({ data: [] })]);
        chargeUnitsReady = mayReadUnits && properties.status === 'fulfilled';
        chargeCommunity = community.status === 'fulfilled' ? community.value.data.community : null;
        if (properties.status === 'fulfilled') allProperties = uniqueChargeUnits(properties.value.data);
        document.getElementById('chargeCommunityName').textContent = chargeCommunity?.name || 'Comunidad pendiente de configuración';
        document.getElementById('chargeCommunityNotice').hidden = !!chargeCommunity;
        for (const id of ['totalCharges', 'paidCharges', 'pendingCharges', 'overdueCharges']) document.getElementById(id).textContent = '—';
        if (summary.status === 'fulfilled') {
            const s = summary.value.data;
            document.getElementById('totalCharges').textContent = formatMoney(s.total);
            document.getElementById('paidCharges').textContent = formatMoney(s.paid);
            document.getElementById('pendingCharges').textContent = formatMoney(s.pending + s.partial);
            document.getElementById('overdueCharges').textContent = formatMoney(s.overdue);
        }
        if (charges.status === 'rejected') throw charges.reason;
        allCharges = charges.value.data;
        if (!mayReadUnits) allProperties = uniqueChargeUnits(allCharges.map(row => row.properties).filter(Boolean));
        populateChargeOwnerRutOptions([
            ...(owners.status === 'fulfilled' ? owners.value.data : []),
            ...(properties.status === 'fulfilled' ? properties.value.data : []).map(unit => ({ rut: unit.owner_rut, community_id: unit.community_id })),
            ...allCharges.map(charge => ({ rut: charge.properties?.owner_rut, community_id: charge.properties?.community_id }))
        ]);
        chargesLoaded = true; applyFilters(false);
        const incomplete = [properties, community, summary, owners].some(result => result.status === 'rejected');
        setChargesStatus(incomplete ? 'Listado cargado. Alguna información adicional no pudo actualizarse; use Actualizar antes de modificar.'
            : 'Gastos comunes actualizados. Los filtros se conservaron.', incomplete ? 'warning' : 'ready');
    } catch (error) {
        chargeUnitsReady = false;
        setChargesStatus('No se pudo actualizar. Los datos visibles pueden estar desactualizados; use Actualizar para reintentar.', 'error');
        showToast(error.message || 'No se pudieron consultar los gastos comunes', 'error');
    } finally {
        chargesLoading = false; document.getElementById('chargesContent').setAttribute('aria-busy', 'false'); updateChargeControls();
    }
}

function updateChargeControls() {
    for (const button of document.querySelectorAll('[data-charge-write]')) { button.hidden = AppAuth.user?.role !== 'super_admin'; button.disabled = !canEditCharges() || chargesLoading || chargeSaving; }
    document.getElementById('refreshChargesBtn').disabled = chargesLoading || chargeSaving;
    for (const id of ['exportChargesBtn', 'printChargesBtn']) document.getElementById(id).disabled = !chargesLoaded;
}

function normalizedChargeText(value) { return String(value ?? '').trim().toLocaleLowerCase('es-CL').normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function populateChargeOwnerRutOptions(owners) {
    window.RutPicker?.set('filterOwnerRut', owners);
}
function applyFilters(reset = true) {
    const period = document.getElementById('filterPeriod').value;
    const status = document.getElementById('filterStatus').value;
    const unit = normalizedChargeText(document.getElementById('filterProperty').value);
    const rut = normalizedChargeText(document.getElementById('filterOwnerRut').value).replace(/[.\-\s]/g, '');
    const name = normalizedChargeText(document.getElementById('filterOwnerName').value);
    filteredCharges = allCharges.filter(charge => (!period || charge.period.startsWith(period)) && (!status || charge.status === status)
        && normalizedChargeText(charge.properties?.unit_number).includes(unit)
        && normalizedChargeText(charge.properties?.owner_rut).replace(/[.\-\s]/g, '').includes(rut)
        && normalizedChargeText(charge.properties?.owners?.full_name).includes(name));
    if (reset) currentPage = 1;
    renderTable();
}
function clearFilters() { document.getElementById('chargeFilters').reset(); window.RutPicker?.close('filterOwnerRut'); applyFilters(); }
function changePage(page) { currentPage = page; renderTable(); }

function renderTable() {
    currentPage = Math.min(currentPage, Math.max(1, Math.ceil(filteredCharges.length / itemsPerPage)));
    const start = (currentPage - 1) * itemsPerPage;
    document.getElementById('chargesTableBody').innerHTML = filteredCharges.slice(start, start + itemsPerPage).map(charge => `<tr data-id="${escapeHtml(charge.id)}">
        <td>${UnitStates.reference(charge.properties||{id:charge.property_id,unit_number:'—'})}</td><td>${escapeHtml(charge.properties?.owners?.full_name || 'Sin propietario')}</td>
        <td>${escapeHtml(formatPeriod(charge.period))}</td><td>${escapeHtml(charge.concept || 'Gasto común')}</td>
        ${['amount', 'interest', 'late_fee', 'total', 'paid_amount', 'balance'].map(field => `<td>${escapeHtml(formatMoney(charge[field]))}</td>`).join('')}
        <td>${escapeHtml(chargeLabels[charge.status] || charge.status)}</td><td>${escapeHtml(formatDate(charge.due_date))}</td>
        <td>${AppAuth.user?.role === 'super_admin' ? `<div class="charges-toolbar">
            <button data-charge-write onclick="editCharge(${jsArgument(charge.id)})" aria-label="Editar cobro de unidad ${escapeHtml(charge.properties?.unit_number || '')}">Editar</button>
            <button data-charge-write onclick="applyInterest(${jsArgument(charge.id)})" aria-label="Interés de cobro ${escapeHtml(charge.id)}">Interés</button>
            <button data-charge-write onclick="deleteCharge(${jsArgument(charge.id)})" aria-label="Eliminar cobro ${escapeHtml(charge.id)}">Eliminar</button></div>` : 'Solo consulta'}</td></tr>`).join('')
        || '<tr><td colspan="13">No hay cobros que coincidan con los filtros.</td></tr>';
    document.getElementById('totalChargeRecords').textContent = `${filteredCharges.length} registros`;
    document.getElementById('paginationInfo').textContent = filteredCharges.length ? `Mostrando ${start + 1}-${Math.min(start + itemsPerPage, filteredCharges.length)} de ${filteredCharges.length}` : 'Sin registros';
    document.getElementById('paginationControls').innerHTML = paginationMarkup(filteredCharges.length, itemsPerPage, currentPage, 'changePage');
    updateChargeControls();
}

function openModal(id) {
    if (!canEditCharges() || chargeSaving || chargesLoading) return;
    chargeReturnFocus = document.activeElement;
    const modal = document.getElementById(id); modal.hidden = false; document.body.style.overflow = 'hidden';
    modal.querySelector('input:not([type="hidden"]):not(:disabled),select:not(:disabled),button')?.focus();
}
function closeModal(id) {
    if (chargeSaving) return;
    document.getElementById(id).hidden = true; document.body.style.overflow = '';
    chargeReturnFocus?.focus();
}
function manageChargeKeyboard(event) {
    const modal = [...document.querySelectorAll('.charges-modal')].find(element => !element.hidden);
    if (!modal) return;
    if (event.key === 'Escape') { event.preventDefault(); closeModal(modal.id); }
    if (event.key !== 'Tab') return;
    const controls = [...modal.querySelectorAll('button:not(:disabled),input:not([type="hidden"]):not(:disabled),select:not(:disabled)')].filter(element => element.getClientRects().length);
    const edge = event.shiftKey ? controls[0] : controls.at(-1); const next = event.shiftKey ? controls.at(-1) : controls[0];
    if (document.activeElement === edge || !modal.contains(document.activeElement)) { event.preventDefault(); next?.focus(); }
}

function uniqueChargeUnits(units) {
    const unique = new Map();
    for (const unit of units) if (unit?.id && !unique.has(unit.id)) unique.set(unit.id, unit);
    return [...unique.values()];
}

function chargeUnitLocation(unit) {
    const parts = /^floor:([1-9][0-9]*):department:([1-9][0-9]*)$/.exec(unit?.unit_key || '');
    const building = String(unit?.tower || chargeCommunity?.building_name || '').trim();
    if (!parts || !building || !Number.isSafeInteger(Number(parts[1])) || !Number.isSafeInteger(Number(parts[2]))) return null;
    return { building, floor: parts[1], department: parts[2] };
}

function configureChargeUnitSelectors(charge) {
    const selected = charge?.property_id || '';
    chargeUnitChoices = uniqueChargeUnits(allProperties.filter(unit => (unit.active || unit.id === selected)
        && (!unit.community_id || unit.community_id === chargeCommunity.id)));
    if (charge && !chargeUnitChoices.some(unit => unit.id === selected)) {
        chargeUnitChoices.push({ ...charge.properties, id: selected, unit_number: charge.properties?.unit_number || 'Unidad histórica' });
    }
    const location = chargeUnitLocation(chargeUnitChoices.find(unit => unit.id === selected));
    chargeBuildingMode = chargeCommunity.type === 'building' && (!charge || !!location);
    document.getElementById('chargeBuildingField').hidden = !chargeBuildingMode;
    document.getElementById('chargeFloorField').hidden = !chargeBuildingMode;
    document.getElementById('chargeBuilding').required = chargeBuildingMode;
    document.getElementById('chargeFloor').required = chargeBuildingMode;
    document.getElementById('chargePropertyLabel').textContent = chargeBuildingMode ? 'Departamento *' : 'Unidad del catálogo *';
    const help = document.getElementById('chargeLocationHelp'); help.hidden = !charge && !chargeBuildingMode;
    help.textContent = charge ? 'La ubicación de un cobro guardado no se modifica: se conserva la unidad y su historial.'
        : 'Seleccione el edificio o torre, después el piso y el departamento. Solo se ofrecen unidades activas de esta comunidad.';
    if (chargeBuildingMode) {
        const buildings = [...new Set(chargeUnitChoices.map(chargeUnitLocation).filter(Boolean).map(item => item.building))];
        FormSelects.populate('chargeBuilding', buildings.map(building => ({ value: building, label: building })), location?.building || '');
        document.getElementById('chargeBuilding').disabled = !!charge || !buildings.length;
        populateChargeFloors(location?.floor || '', selected);
        if (!buildings.length) help.textContent = 'No hay departamentos activos con ubicación disponible. Revise el catálogo de esta comunidad antes de crear el cobro.';
    } else {
        FormSelects.populate('chargeBuilding', []); FormSelects.populate('chargeFloor', []);
        document.getElementById('chargeBuilding').disabled = true; document.getElementById('chargeFloor').disabled = true;
        FormSelects.populate('chargePropertyId', chargeUnitChoices.map(unit => ({ value: unit.id, label: unit.unit_number })), selected);
        UnitStates.select('chargePropertyId',chargeUnitChoices);
        document.getElementById('chargePropertyId').disabled = !!charge;
    }
}

function populateChargeFloors(floor = '', propertyId = '') {
    if (!chargeBuildingMode) return;
    const building = document.getElementById('chargeBuilding').value;
    const floors = [...new Set(chargeUnitChoices.map(chargeUnitLocation).filter(item => item?.building === building).map(item => item.floor))];
    FormSelects.populate('chargeFloor', floors.map(value => ({ value, label: value })), floor);
    document.getElementById('chargeFloor').disabled = !!document.getElementById('chargeId').value || !building || !floors.length;
    populateChargeDepartments(propertyId);
}

function populateChargeDepartments(propertyId = '') {
    if (!chargeBuildingMode) return;
    const building = document.getElementById('chargeBuilding').value; const floor = document.getElementById('chargeFloor').value;
    const units = chargeUnitChoices.filter(unit => {
        const location = chargeUnitLocation(unit); return location?.building === building && location.floor === floor;
    });
    FormSelects.populate('chargePropertyId', units.map(unit => ({ value: unit.id, label: chargeUnitLocation(unit).department })), propertyId);
    document.getElementById('chargePropertyId').disabled = !!document.getElementById('chargeId').value || !building || !floor || !units.length;
}

function openChargeModal(charge = null) {
    if (!canEditCharges()) return;
    document.getElementById('chargeForm').reset(); document.getElementById('chargeFormError').textContent = '';
    document.getElementById('chargeId').value = charge?.id || '';
    configureChargeUnitSelectors(charge);
    document.getElementById('chargeModalTitle').textContent = charge ? 'Editar cobro' : 'Nuevo cobro';
    for (const [id, value] of Object.entries({ chargePeriod: charge?.period?.slice(0, 7) || '', chargeConcept: charge?.concept || '', chargeAmount: charge?.amount ?? '',
        chargeInterest: charge?.interest ?? '', chargeLateFee: charge?.late_fee ?? '', chargeDueDate: charge?.due_date || '' })) document.getElementById(id).value = value;
    openModal('chargeModal');
}
function editCharge(id) { const charge = allCharges.find(record => record.id === id); if (charge) openChargeModal(charge); }
async function handleChargeSubmit(event) {
    event.preventDefault(); if (!canEditCharges() || chargeSaving) return;
    const id = document.getElementById('chargeId').value;
    const propertyId = document.getElementById('chargePropertyId').value;
    const unit = chargeUnitChoices.find(item => item.id === propertyId); const location = chargeUnitLocation(unit);
    const saved = id ? allCharges.find(charge => charge.id === id) : null;
    if (!unit || (!id && !unit.active) || (id && saved?.property_id !== propertyId)
        || (chargeBuildingMode && (!location || location.building !== document.getElementById('chargeBuilding').value || location.floor !== document.getElementById('chargeFloor').value))) {
        document.getElementById('chargeFormError').textContent = 'Seleccione una unidad válida de esta comunidad. En edificios debe elegir edificio o torre, piso y departamento.';
        return;
    }
    const data = { property_id: propertyId, period: document.getElementById('chargePeriod').value,
        concept: document.getElementById('chargeConcept').value, amount: Number(document.getElementById('chargeAmount').value),
        interest: Number(document.getElementById('chargeInterest').value), late_fee: Number(document.getElementById('chargeLateFee').value), due_date: document.getElementById('chargeDueDate').value };
    await saveChargeAction('chargeModal', 'chargeFormError', () => id ? api.updateCharge(id, data) : api.createCharge(data), 'Cobro guardado');
}

function openGenerateModal() {
    if (!canEditCharges()) return;
    document.getElementById('generateChargeForm').reset(); document.getElementById('generateChargeError').textContent = '';
    const container = document.getElementById('generationUnitChoices'); container.replaceChildren();
    const collator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
    const units = allProperties.filter(record => record.active).map(record => ({ value: record.id, label: `${record.unit_number}${record.is_test ? ' [PRUEBA]' : ''}` }))
        .sort((a, b) => collator.compare(a.label, b.label));
    for (const unit of units) {
        const label = document.createElement('label'); const input = document.createElement('input'); input.type = 'checkbox'; input.value = unit.value;
        label.append(input, document.createTextNode(unit.label)); container.appendChild(label);
    }
    updateGenerationPreview(); openModal('generateModal');
}
function selectGenerationUnits(selected) { for (const input of document.querySelectorAll('#generationUnitChoices input')) input.checked = selected; updateGenerationPreview(); }
function generationIds() { return [...document.querySelectorAll('#generationUnitChoices input:checked')].map(input => input.value); }
function updateGenerationPreview() {
    const count = generationIds().length; const amount = Number(document.getElementById('genAmount').value); const total = count * amount;
    document.getElementById('generationPreview').textContent = `${count} unidades seleccionadas.${count && Number.isSafeInteger(amount) && amount > 0 && Number.isSafeInteger(total) ? ` Monto máximo del lote: ${formatMoney(total)}. Los existentes se omiten.` : ' Ingrese un monto y seleccione las unidades a cobrar.'}`;
}
async function generateCharges(event) {
    event.preventDefault(); if (!canEditCharges() || chargeSaving) return;
    const ids = generationIds();
    if (!ids.length) { document.getElementById('generateChargeError').textContent = 'Seleccione expresamente al menos una unidad'; return; }
    const data = { period: document.getElementById('genPeriod').value, amount: Number(document.getElementById('genAmount').value), dueDate: document.getElementById('genDueDate').value, property_ids: ids };
    if (!confirm(`¿Generar gastos comunes para ${ids.length} unidades seleccionadas de ${chargeCommunity.name}, con monto base ${formatMoney(data.amount)} por unidad y vencimiento ${formatDate(data.dueDate)}? Los existentes no se modifican.`)) return;
    await saveChargeAction('generateModal', 'generateChargeError', async () => {
        const response = await api.generateCharges(data); showToast(`${response.data.count} cobros generados; los existentes se conservaron`);
    });
}
function applyInterest(id) {
    if (!canEditCharges()) return;
    const charge = allCharges.find(record => record.id === id); if (!charge) return;
    document.getElementById('interestForm').reset(); document.getElementById('interestFormError').textContent = '';
    document.getElementById('interestChargeId').value = id;
    document.getElementById('interestChargeDescription').textContent = `Unidad ${charge.properties?.unit_number || '-'} · ${formatPeriod(charge.period)} · Monto base ${formatMoney(charge.amount)}`;
    openModal('interestModal');
}
async function submitInterest(event) {
    event.preventDefault(); if (!canEditCharges() || chargeSaving) return;
    const rate = Number(document.getElementById('interestRate').value) / 100;
    await saveChargeAction('interestModal', 'interestFormError', () => api.applyInterest(document.getElementById('interestChargeId').value, { interestRate: rate }), 'Interés actualizado con la tasa ingresada');
}
async function deleteCharge(id) {
    if (!canEditCharges() || chargeSaving || !confirm('¿Dar de baja este cobro? Si tiene pagos asociados se conservará y la operación será rechazada.')) return;
    chargeSaving = true; updateChargeControls();
    try { await api.deleteCharge(id); showToast('Cobro dado de baja'); await loadCharges(); }
    catch (error) { setChargesStatus(error.message || 'No se pudo dar de baja el cobro', 'error'); }
    finally { chargeSaving = false; updateChargeControls(); }
}
async function saveChargeAction(modal, errorId, write, message) {
    chargeSaving = true; document.getElementById(errorId).textContent = ''; updateChargeControls();
    for (const button of document.querySelectorAll(`#${modal} button[type="submit"]`)) button.disabled = true;
    try {
        await write(); chargeSaving = false; closeModal(modal); if (message) showToast(message); await loadCharges();
    } catch (error) { document.getElementById(errorId).textContent = error.message || 'No se guardaron los cambios'; }
    finally { chargeSaving = false; for (const button of document.querySelectorAll(`#${modal} button[type="submit"]`)) button.disabled = false; updateChargeControls(); }
}

function chargeReportRows() {
    return filteredCharges.map(charge => ({ Unidad: charge.properties?.unit_number || '-', Propietario: charge.properties?.owners?.full_name || 'Sin propietario',
        Periodo: charge.period.slice(0, 7), Concepto: charge.concept || 'Gasto común', Monto: charge.amount, Interes: charge.interest, Recargo: charge.late_fee,
        Total: charge.total, Abonos: charge.paid_amount, Saldo: charge.balance, Estado: chargeLabels[charge.status] || charge.status, Vencimiento: charge.due_date }));
}
function exportCharges() { if (chargesLoaded) exportToExcel(chargeReportRows(), 'gastos-comunes'); }
function printCharges() {
    if (!chargesLoaded) return;
    const rows = chargeReportRows(); const report = window.open('', '_blank'); if (!report) return showToast('Permita abrir la ventana de impresión', 'warning');
    const headings = ['Unidad', 'Propietario', 'Periodo', 'Concepto', 'Monto', 'Interes', 'Recargo', 'Total', 'Abonos', 'Saldo', 'Estado', 'Vencimiento'];
    report.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Gastos Comunes</title><style>body{font-family:Arial,sans-serif}table{border-collapse:collapse;font-size:12px}td,th{border:1px solid #bbb;padding:6px}</style></head><body><h1>Gastos Comunes</h1><p>${escapeHtml(chargeCommunity?.name || '')} · ${rows.length} registros filtrados</p><table><thead><tr>${headings.map(label => `<th>${label}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${headings.map(key => `<td>${escapeHtml(row[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
    report.document.close(); report.print();
}
