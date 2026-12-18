// Unit management. Contact ownership, occupancy and account access stay separate.
let allProperties = [];
let filteredProperties = [];
let allOwners = [];
let currentPage = 1;
let propertiesLoading = false;
let propertiesLoaded = false;
let ownersAvailable = false;
let unitStatesReady = false;
let healthVerified = false;
let communityConfigured = false;
let propertyReturnFocus = null;
const itemsPerPage = 5;

document.addEventListener('DOMContentLoaded', () => {
    const administrative = [{ value: 'true', label: 'Activa' }, { value: 'false', label: 'Inactiva' }];
    FormSelects.populate('propertyStatus', administrative);
    FormSelects.populate('propertyOccupancy', UnitStates.occupancy);
    FormSelects.populate('propertyCommercial', UnitStates.commercial);
    FormSelects.populate('filterPropertyActive', administrative);
    FormSelects.populate('filterPropertyOccupancy', [...UnitStates.occupancy, { value: 'unspecified', label: 'Sin especificar' }]);
    FormSelects.populate('filterPropertyCommercial', [...UnitStates.commercial, { value: 'unspecified', label: 'Sin especificar' }]);
    document.getElementById('propertyForm').addEventListener('submit', handleFormSubmit);
    document.addEventListener('unit-state-changed',()=>{void loadProperties();});
    document.getElementById('ownerRut').addEventListener('change', updateOwnerName);
    document.getElementById('unitNumber').addEventListener('change', () => {
        const unit = allProperties.find(record => record.id === document.getElementById('unitNumber').value);
        if (unit) preparePropertyForm(unit);
        else document.getElementById('propertyId').value = '';
    });
    document.getElementById('propertyFilters').addEventListener('submit', event => {
        event.preventDefault();
        applyFilters();
    });
    const modal = document.getElementById('propertyModal');
    modal.addEventListener('click', event => {
        if (event.target !== modal) return;
        event.stopImmediatePropagation();
        closePropertyModal();
    }, true);
    document.addEventListener('keydown', event => {
        if (!modal.classList.contains('active')) return;
        if (event.key === 'Escape') { event.preventDefault(); closePropertyModal(); }
        if (event.key !== 'Tab') return;
        const controls = [...modal.querySelectorAll('button:not(:disabled),input:not([type="hidden"]):not(:disabled),select:not(:disabled)')]
            .filter(element => element.getClientRects().length);
        const next = event.shiftKey ? controls.at(-1) : controls[0];
        const edge = event.shiftKey ? controls[0] : controls.at(-1);
        if (document.activeElement === edge || !modal.contains(document.activeElement)) { event.preventDefault(); next?.focus(); }
    });
    void loadProperties();
});

function setPropertyStatus(message, state) {
    const status = document.getElementById('propertiesStatus');
    status.textContent = message;
    status.dataset.state = state;
}

async function loadProperties() {
    if (propertiesLoading) return;
    propertiesLoading = true;
    window.RutPicker?.set('filterOwnerRut', []);
    document.getElementById('propertiesContent').setAttribute('aria-busy', 'true');
    document.querySelectorAll('[data-property-action]').forEach(button => { button.disabled = true; });
    setPropertyStatus('Actualizando unidades...', 'loading');
    try {
        await AppAuth.ready;
        if (!AppAuth.can('properties.read')) {
            setPropertyStatus('No se pudo verificar el acceso. Recargue la página o vuelva a ingresar.', 'error');
            return;
        }
        const [properties, owners, health, community] = await Promise.allSettled([
            api.getProperties(true),
            AppAuth.can('owners.read') ? api.getOwners() : Promise.resolve({ data: [] }),
            api.request('/health'), api.getCommunity()
        ]);
        if (properties.status === 'rejected') throw properties.reason;
        allProperties = properties.value.data;
        ownersAvailable = owners.status === 'fulfilled' && AppAuth.can('owners.read');
        if (owners.status === 'fulfilled') allOwners = owners.value.data;
        RutPicker.set('filterOwnerRut', [...(owners.status === 'fulfilled' ? owners.value.data : []), ...RutPicker.references(allProperties)]);
        healthVerified = health.status === 'fulfilled';
        unitStatesReady = healthVerified && health.value.data.unitStatesReady === true;
        communityConfigured = community.status === 'fulfilled' && community.value.data.configured === true;
        document.getElementById('propertyCommunityNotice').hidden = communityConfigured;
        propertiesLoaded = true;
        applyFilters(false);
        if (owners.status === 'rejected' || !healthVerified) {
            setPropertyStatus('Unidades cargadas. No se pudo verificar alguna información adicional; use Actualizar antes de modificarla.', 'warning');
        } else {
            document.getElementById('connectionNotice')?.remove();
            setPropertyStatus('Unidades actualizadas. Los filtros se conservaron.', 'ready');
        }
    } catch (error) {
        setPropertyStatus('No se pudo actualizar. Los datos visibles pueden estar desactualizados; use Actualizar para reintentar.', 'error');
        showToast(error.message || 'No se pudieron cargar las unidades', 'error');
    } finally {
        propertiesLoading = false;
        document.getElementById('propertiesContent').setAttribute('aria-busy', 'false');
        document.querySelectorAll('[data-property-action]').forEach(button => { button.disabled = !propertiesLoaded && button.id !== 'refreshPropertiesBtn'; });
        document.getElementById('newPropertyBtn').disabled = !propertiesLoaded || !communityConfigured;
        AppAuth.applyPermissions();
    }
}

function normalized(value) {
    return String(value ?? '').trim().toLocaleLowerCase('es-CL').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function propertyOwner(unit) {
    return unit.owners || allOwners.find(owner => owner.rut === unit.owner_rut) || null;
}

function applyFilters(resetPage = true) {
    const unit = normalized(document.getElementById('filterUnit').value);
    const rut = normalized(document.getElementById('filterOwnerRut').value).replace(/[.\-\s]/g, '');
    const name = normalized(document.getElementById('filterOwnerName').value);
    const occupancy = document.getElementById('filterPropertyOccupancy').value;
    const commercial = document.getElementById('filterPropertyCommercial').value;
    const active = document.getElementById('filterPropertyActive').value;
    const matchesState = (value, filter) => !filter || (filter === 'unspecified' ? !value : value === filter);
    filteredProperties = allProperties.filter(record => normalized(record.unit_number).includes(unit)
        && normalized(record.owner_rut).replace(/[.\-\s]/g, '').includes(rut)
        && normalized(propertyOwner(record)?.full_name).includes(name)
        && matchesState(record.occupancy_status, occupancy) && matchesState(record.commercial_status, commercial)
        && (!active || record.active === (active === 'true')));
    if (resetPage) currentPage = 1;
    renderTable();
}

function clearFilters() {
    document.getElementById('propertyFilters').reset();
    applyFilters();
}

function renderTable() {
    currentPage = Math.min(currentPage, Math.max(1, Math.ceil(filteredProperties.length / itemsPerPage)));
    const start = (currentPage - 1) * itemsPerPage;
    document.getElementById('propertiesTableBody').innerHTML = filteredProperties.slice(start, start + itemsPerPage).map(unit => `<tr data-id="${escapeHtml(unit.id)}">
        <td class="font-semibold">${escapeHtml(unit.unit_number)}${unit.is_test ? '<small class="units-help"> [PRUEBA]</small>' : ''}</td>
        <td>${escapeHtml(unit.owner_rut ? formatRut(unit.owner_rut) : '-')}</td>
        <td>${escapeHtml(propertyOwner(unit)?.full_name || 'Sin propietario')}</td>
        <td>${escapeHtml(UnitStates.occupantLabel(unit))}</td>
        <td>${UnitStates.badges(unit,'occupancy')}</td>
        <td>${UnitStates.badges(unit,'commercial')}</td>
        <td>${UnitStates.badges(unit,'administrative')}</td>
        <td><div class="units-row-actions">
            <button onclick="editProperty(${jsArgument(unit.id)})" title="Editar" aria-label="Editar unidad ${escapeHtml(unit.unit_number)}"><i class="bi bi-pencil-square" aria-hidden="true"></i></button>
            <button onclick="deleteProperty(${jsArgument(unit.id)},${jsArgument(unit.unit_number)})" title="Eliminar" aria-label="Eliminar unidad ${escapeHtml(unit.unit_number)}"><i class="bi bi-trash" aria-hidden="true"></i></button>
        </div></td></tr>`).join('') || '<tr><td colspan="8">No hay unidades que coincidan con los filtros.</td></tr>';
    document.getElementById('totalRecords').textContent = `${filteredProperties.length} registros`;
    document.getElementById('paginationInfo').textContent = filteredProperties.length
        ? `Mostrando ${start + 1}-${Math.min(start + itemsPerPage, filteredProperties.length)} de ${filteredProperties.length} registros` : 'Sin registros';
    const container = document.getElementById('paginationContainer');
    container.replaceChildren();
    if (filteredProperties.length > itemsPerPage) {
        const pagination = createPagination(filteredProperties.length, itemsPerPage, currentPage, changePage);
        const buttons = pagination.querySelectorAll('button');
        buttons[0].setAttribute('aria-label', 'Página anterior');
        buttons[buttons.length - 1].setAttribute('aria-label', 'Página siguiente');
        pagination.querySelector('.active')?.setAttribute('aria-current', 'page');
        container.appendChild(pagination);
    }
    AppAuth.applyPermissions();
}

function changePage(page) {
    currentPage = page;
    renderTable();
}

function preparePropertyForm(unit = null) {
    document.getElementById('propertyForm').reset();
    document.getElementById('propertyActionError').textContent = '';
    document.getElementById('propertyFormError').textContent = '';
    document.getElementById('propertyId').value = unit?.id || '';
    FormSelects.populate('unitNumber', allProperties.map(record => ({ value: record.id, label: record.unit_number })), unit?.id || '');
    UnitStates.select('unitNumber',allProperties);
    document.getElementById('propertyStatus').value = unit ? String(unit.active) : '';
    document.getElementById('propertyOccupancy').value = unit?.occupancy_status || '';
    document.getElementById('propertyCommercial').value = unit?.commercial_status || '';
    for (const id of ['propertyOccupancy', 'propertyCommercial']) document.getElementById(id).disabled = !unitStatesReady;
    const choices = allOwners.map(owner => ({ value: owner.rut, label: `${owner.full_name} — ${owner.rut}${owner.active ? '' : ' (inactivo)'}` }));
    if (unit?.owner_rut && !choices.some(choice => choice.value === unit.owner_rut)) {
        choices.push({ value: unit.owner_rut, label: `${unit.owners?.full_name || unit.owner_rut} (registro no disponible)` });
    }
    FormSelects.populate('ownerRut', choices, unit?.owner_rut || '');
    document.getElementById('ownerRut').disabled = !ownersAvailable;
    document.getElementById('propertyOwnerHelp').textContent = ownersAvailable
        ? 'Puede dejar la unidad sin propietario. Cambiar esta relación no modifica cuentas ni permisos de acceso.'
        : 'No se pudo consultar la lista de propietarios; se conservará la relación actual al guardar.';
    updateOwnerName();
    const notice = document.getElementById('propertySchemaNotice');
    notice.hidden = unitStatesReady;
    notice.textContent = healthVerified
        ? 'Los estados requieren habilitar la actualización de la base de datos. No se modificarán mientras no esté disponible.'
        : 'No se pudo verificar la disponibilidad de los estados. Recargue la página o use Actualizar antes de modificarlos.';
    document.getElementById('modalTitle').textContent = unit ? 'Editar unidad' : 'Seleccionar unidad del catálogo';
}

function updateOwnerName() {
    const rut = document.getElementById('ownerRut').value;
    document.getElementById('ownerName').value = allOwners.find(owner => owner.rut === rut)?.full_name
        || allProperties.find(unit => unit.id === document.getElementById('propertyId').value && unit.owner_rut === rut)?.owners?.full_name || '';
}

function openPropertyModal() {
    if (!propertiesLoaded || !communityConfigured || !AppAuth.can('properties.write')) return;
    propertyReturnFocus = document.activeElement;
    preparePropertyForm();
    openModal('propertyModal');
    focusPropertyForm();
}

function editProperty(id) {
    if (!AppAuth.can('properties.write')) return;
    const unit = allProperties.find(record => record.id === id);
    if (!unit) return;
    propertyReturnFocus = document.activeElement;
    preparePropertyForm(unit);
    openModal('propertyModal');
    focusPropertyForm();
}

function focusPropertyForm() {
    requestAnimationFrame(() => {
        if (document.getElementById('propertyModal').classList.contains('active')) document.getElementById('unitNumber').focus();
    });
}

function closePropertyModal(saved = false) {
    if (!saved && document.getElementById('propertyForm').dataset.saving === 'true') return;
    closeModal('propertyModal');
    const target = saved ? document.getElementById('newPropertyBtn') : propertyReturnFocus;
    if (target?.isConnected) target.focus();
}

async function handleFormSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (form.dataset.saving === 'true' || !AppAuth.can('properties.write')) return;
    const id = document.getElementById('propertyId').value;
    const original = allProperties.find(unit => unit.id === id);
    if (!original) { document.getElementById('propertyFormError').textContent = 'Seleccione una unidad del catálogo'; return; }
    const data = { active: document.getElementById('propertyStatus').value === 'true' };
    if (ownersAvailable) data.owner_rut = document.getElementById('ownerRut').value || null;
    if (unitStatesReady) {
        data.occupancy_status = document.getElementById('propertyOccupancy').value;
        data.commercial_status = document.getElementById('propertyCommercial').value;
    }
    form.dataset.saving = 'true';
    form.setAttribute('aria-busy', 'true');
    document.getElementById('savePropertyBtn').disabled = true;
    document.getElementById('propertyFormError').textContent = '';
    try {
        await api.updateProperty(id, data);
        UnitStates.changed();
        closePropertyModal(true);
        showToast(id ? 'Unidad actualizada' : 'Unidad registrada');
        await loadProperties();
    } catch (error) {
        document.getElementById('propertyFormError').textContent = error.message || 'No se pudo guardar la unidad';
    } finally {
        form.dataset.saving = 'false'; form.setAttribute('aria-busy', 'false');
        document.getElementById('savePropertyBtn').disabled = false;
    }
}

async function deleteProperty(id, number) {
    if (!AppAuth.can('properties.write')) return;
    if (!confirm(`¿Eliminar la unidad ${number} del listado? Si tiene historial o asignaciones, no se permitirá eliminarla.`)) return;
    document.getElementById('propertyActionError').textContent = '';
    try {
        await api.deleteProperty(id);
        showToast('Unidad eliminada del listado');
        await loadProperties();
    } catch (error) {
        document.getElementById('propertyActionError').textContent = error.message || 'No se pudo eliminar la unidad';
    }
}

function propertyExportRows() {
    return filteredProperties.map(unit => ({ Unidad: unit.unit_number, RUT: unit.owner_rut || '',
        Propietario: propertyOwner(unit)?.full_name || 'Sin propietario', Ocupante: UnitStates.occupantLabel(unit), Ocupacion: UnitStates.occupancyLabel(unit.occupancy_status),
        Situacion_comercial: UnitStates.commercialLabel(unit.commercial_status), Estado_administrativo: unit.active ? 'Activa' : 'Inactiva' }));
}

function exportData() {
    const rows = propertyExportRows();
    if (!rows.length) return showToast('No hay resultados para exportar', 'warning');
    const csv = '\ufeff' + [Object.keys(rows[0]), ...rows.map(row => Object.values(row))]
        .map(values => values.map(csvCell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'unidades.csv'; link.click();
    URL.revokeObjectURL(url);
    showToast('Resultados filtrados exportados en CSV');
}

function printData() {
    const rows = propertyExportRows();
    if (!rows.length) return showToast('No hay resultados para imprimir', 'warning');
    document.getElementById('propertyPrintFrame')?.remove();
    const frame = document.createElement('iframe');
    frame.id = 'propertyPrintFrame'; frame.title = 'Impresión de unidades'; frame.className = 'units-print-frame';
    frame.onload = () => {
        frame.contentWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
        frame.contentWindow.focus(); frame.contentWindow.print();
    };
    frame.srcdoc = `<!doctype html><html lang="es"><head><meta charset="UTF-8"><title>Unidades - Administrador Condominio</title>
        <style>body{font-family:Arial,sans-serif;margin:20px}table{width:100%;border-collapse:collapse}th,td{padding:8px;border:1px solid #ccc;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}</style></head>
        <body><h1>Unidades - Administrador Condominio</h1><p>${rows.length} registros — ${new Date().toLocaleDateString('es-CL')}</p>
        <table><thead><tr>${['Unidad', 'RUT', 'Propietario legal', 'Ocupante actual', 'Ocupación', 'Situación comercial', 'Estado administrativo'].map(label => `<th>${label}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row => `<tr>${Object.values(row).map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
    document.body.appendChild(frame);
}
