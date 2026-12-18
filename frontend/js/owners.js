// Owners Module - Administrador Condominio
let allOwners = [];
let filteredOwners = [];
let allTenants = [];
let filteredTenants = [];
let allProperties = [];
let currentPage = 1;
let currentTab = 'owners';
let directoryLoading = false;
let directoryLoaded = false;
let unitStatesReady = false;
let communityConfigured = false;
let contactArchiveReady = false;
const itemsPerPage = 5;

document.addEventListener('DOMContentLoaded', () => {
    const contactStates = [{ value: 'active', label: 'Activo' }, { value: 'inactive', label: 'Inactivo' }];
    FormSelects.populate('ownerStatus', contactStates);
    FormSelects.populate('filterStatus', contactStates);
    FormSelects.populate('tenantStatus', [{ value: 'activo', label: 'Activo' }, { value: 'arrendada', label: 'Arrendada' }, { value: 'inactivo', label: 'Inactivo' }]);
    FormSelects.populate('ownerNewUnitOccupancy', UnitStates.occupancy);
    FormSelects.populate('ownerNewUnitCommercial', UnitStates.commercial);
    document.getElementById('ownerForm').addEventListener('submit', handleFormSubmit);
    document.getElementById('tenantForm').addEventListener('submit', handleTenantFormSubmit);
    document.getElementById('tenantPropertyNumber').addEventListener('change', updateTenantUnitDate);
    document.getElementById('tenantStatus').addEventListener('change', updateTenantUnitDate);
    document.getElementById('directoryFilters').addEventListener('submit', event => {
        event.preventDefault();
        applyFilters();
    });
    document.querySelectorAll('.modal-overlay').forEach(modal => modal.addEventListener('click', event => {
        if (event.target !== modal) return;
        event.stopImmediatePropagation();
        closeDirectoryModal(modal.id);
    }, true));
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        for (const id of ['ownerModal', 'tenantModal']) {
            if (document.getElementById(id).classList.contains('active')) closeDirectoryModal(id);
        }
    });
    void loadDirectory();
});

function closeDirectoryModal(id) {
    if (document.getElementById(id).querySelector('form').dataset.saving === 'true') return;
    closeModal(id);
    document.getElementById(currentTab === 'owners' ? 'btnNewOwner' : 'btnNewTenant').focus();
}

function setDirectoryStatus(message, state) {
    const status = document.getElementById('directoryStatus');
    status.textContent = message;
    status.dataset.state = state;
}

async function loadDirectory() {
    if (directoryLoading) return;
    directoryLoading = true;
    for (const id of ['filterRut', 'ownerRut', 'tenantRut']) window.RutPicker?.set(id, []);
    const controls = document.querySelectorAll('[data-directory-action]');
    controls.forEach(button => { button.disabled = true; });
    document.getElementById('directoryContent').setAttribute('aria-busy', 'true');
    setDirectoryStatus('Actualizando contactos y unidades...', 'loading');
    try {
        await AppAuth.ready;
        if (!AppAuth.can('owners.read')) {
            setDirectoryStatus('No se pudo verificar el acceso. Recargue la página o vuelva a ingresar.', 'error');
            return;
        }
        const [owners, properties, tenants, health, community] = await Promise.all([
            api.getOwners(),
            AppAuth.can('properties.read') ? api.getProperties() : Promise.resolve({ data: [] }),
            AppAuth.can('tenants.read') ? api.getTenants() : Promise.resolve({ data: [] }),
            api.request('/health'), api.getCommunity()
        ]);
        allOwners = owners.data;
        allProperties = properties.data;
        allTenants = tenants.data;
        unitStatesReady = health.data.unitStatesReady === true;
        contactArchiveReady = health.data.communitySchemaReady === true;
        communityConfigured = community.data.configured === true;
        directoryLoaded = true;
        applyFilters(false);
        document.getElementById('connectionNotice')?.remove();
        setDirectoryStatus('Contactos y unidades actualizados.', 'ready');
        RutPicker.set('ownerRut', allOwners);
        RutPicker.set('tenantRut', allTenants, { label: 'RUT del arrendatario' });
        RutPicker.set('filterRut', currentTab === 'owners' ? allOwners : allTenants);
    } catch (error) {
        setDirectoryStatus('No se pudo actualizar. Los datos pueden estar desactualizados; use Actualizar para reintentar.', 'error');
        showToast(error.message || 'No se pudieron cargar los contactos', 'error');
    } finally {
        directoryLoading = false;
        controls.forEach(button => { button.disabled = !directoryLoaded && button.id !== 'refreshDirectory'; });
        document.getElementById('directoryContent').setAttribute('aria-busy', 'false');
        AppAuth.applyPermissions();
    }
}

function switchTab(tab) {
    if (tab === 'tenants' && !AppAuth.can('tenants.read')) return;
    currentTab = tab === 'tenants' ? 'tenants' : 'owners';
    const owners = currentTab === 'owners';
    for (const [id, selected] of [['tabOwners', owners], ['tabTenants', !owners]]) {
        document.getElementById(id).setAttribute('aria-selected', String(selected));
    }
    document.getElementById('btnNewOwner').hidden = !owners;
    document.getElementById('btnNewTenant').hidden = owners;
    document.getElementById('pageTitle').textContent = owners ? 'Propietarios' : 'Arrendatarios';
    document.getElementById('listTitle').textContent = owners ? 'Lista de Propietarios' : 'Lista de Arrendatarios';
    document.getElementById('pageSubtitle').textContent = owners
        ? 'Contactos y sus unidades en la comunidad actual'
        : 'Contactos de arrendatarios registrados en la comunidad actual';
    clearFilters();
    RutPicker.set('filterRut', document.getElementById('directoryStatus').dataset.state === 'ready' ? (owners ? allOwners : allTenants) : []);
    AppAuth.applyPermissions();
}

function normalized(value) {
    return String(value ?? '').trim().toLocaleLowerCase('es-CL').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeRut(value) {
    return normalized(value).replace(/[.\-\s]/g, '');
}

function getOwnerProperty(owner) {
    return (owner.properties || []).map(unit => `${unit.unit_number}${unit.active ? '' : ' (inactiva)'}`).join(', ');
}

function recordActive(record) {
    return record.active !== false && (currentTab === 'owners' || record.status !== 'inactivo');
}

function recordStatus(record) {
    if (!recordActive(record)) return 'Inactivo';
    return currentTab === 'tenants' && record.status === 'arrendada' ? 'Arrendada' : 'Activo';
}

function filteredRecords() {
    return currentTab === 'owners' ? filteredOwners : filteredTenants;
}

function applyFilters(resetPage = true) {
    const rut = normalizeRut(document.getElementById('filterRut').value);
    const name = normalized(document.getElementById('filterName').value);
    const unit = normalized(document.getElementById('filterProperty').value);
    const state = document.getElementById('filterStatus').value;
    const rows = (currentTab === 'owners' ? allOwners : allTenants).filter(record => {
        const units = currentTab === 'owners' ? getOwnerProperty(record) : record.property_number;
        return normalizeRut(record.rut).includes(rut) && normalized(record.full_name).includes(name)
            && normalized(units).includes(unit) && (!state || recordActive(record) === (state === 'active'));
    });
    if (currentTab === 'owners') filteredOwners = rows; else filteredTenants = rows;
    if (resetPage) currentPage = 1;
    renderTable();
}

function clearFilters() {
    document.getElementById('directoryFilters').reset();
    applyFilters();
}

function renderTable() {
    const data = filteredRecords();
    currentPage = Math.min(currentPage, Math.max(1, Math.ceil(data.length / itemsPerPage)));
    const start = (currentPage - 1) * itemsPerPage;
    const ownerTab = currentTab === 'owners';
    document.getElementById('ownersTableBody').innerHTML = data.slice(start, start + itemsPerPage).map(record => {
        const active = recordActive(record);
        const units = ownerTab ? getOwnerProperty(record) : record.property_number;
        const edit = ownerTab ? 'editOwner' : 'editTenant';
        const remove = ownerTab ? 'deleteOwner' : 'deleteTenant';
        const linked = ownerTab && record.properties.length > 0 && !contactArchiveReady;
        return `<tr>
            <td class="font-mono">${escapeHtml(formatRut(record.rut))}</td>
            <td class="font-semibold">${escapeHtml(record.full_name)}</td>
            <td>${escapeHtml(record.email || '-')}</td><td>${escapeHtml(record.phone || '-')}</td>
            <td>${escapeHtml(units||'Sin unidad')}${ownerTab ? record.properties.map(unit => `<div class="directory-unit-state">${UnitStates.reference(unit)} · ${escapeHtml(UnitStates.occupantLabel(unit, record))}</div>`).join('') : UnitStates.badges({id:record.property_id,unit_number:record.property_number})}</td>
            <td><span class="badge ${active ? 'badge-success' : 'badge-danger'}">${recordStatus(record)}</span></td>
            <td><div class="directory-row-actions">
                <button onclick="${edit}(${jsArgument(record.rut)})" class="text-blue-500" title="Editar" aria-label="Editar ${escapeHtml(record.full_name)}"><i class="bi bi-pencil-square" aria-hidden="true"></i></button>
                <button onclick="${remove}(${jsArgument(record.rut)}, ${jsArgument(record.full_name)})" class="text-red-500" ${linked ? 'disabled' : ''}
                    title="${linked ? 'Desasigne las unidades antes de eliminar' : 'Eliminar'}" aria-label="Eliminar ${escapeHtml(record.full_name)}"><i class="bi bi-trash" aria-hidden="true"></i></button>
            </div></td></tr>`;
    }).join('') || '<tr><td colspan="7" class="text-center py-4 text-gray-500">No hay registros que coincidan</td></tr>';
    document.getElementById('totalRecords').textContent = `${data.length} registros`;
    document.getElementById('paginationInfo').textContent = data.length
        ? `Mostrando ${start + 1}-${Math.min(start + itemsPerPage, data.length)} de ${data.length} registros` : 'Sin registros';
    renderPagination();
    AppAuth.applyPermissions();
}

function renderPagination() {
    const container = document.getElementById('paginationContainer');
    container.replaceChildren();
    if (filteredRecords().length <= itemsPerPage) return;
    const pagination = createPagination(filteredRecords().length, itemsPerPage, currentPage, page => {
        currentPage = page;
        renderTable();
    });
    const buttons = pagination.querySelectorAll('button');
    buttons[0].setAttribute('aria-label', 'Página anterior');
    buttons[buttons.length - 1].setAttribute('aria-label', 'Página siguiente');
    pagination.querySelector('.active')?.setAttribute('aria-current', 'page');
    container.appendChild(pagination);
}

function exportRows() {
    return filteredRecords().map(record => ({
        RUT: record.rut, Nombre: record.full_name, Email: record.email || '', Telefono: record.phone || '',
        Unidades: (currentTab === 'owners' ? getOwnerProperty(record) : record.property_number) || '',
        Estado: recordStatus(record),
        Estados_unidades: currentTab === 'owners' ? record.properties.map(unit => `${unit.unit_number}: ${UnitStates.summary(unit)}`).join('; ') : ''
    }));
}

function exportData() {
    const rows = exportRows();
    if (!rows.length) return showToast('No hay resultados para exportar', 'warning');
    exportToExcel(rows, currentTab === 'owners' ? 'propietarios' : 'arrendatarios');
    showToast('Resultados filtrados exportados en CSV');
}

function printTableData() {
    const rows = exportRows();
    if (!rows.length) return showToast('No hay resultados para imprimir', 'warning');
    document.getElementById('directoryPrintFrame')?.remove();
    const frame = document.createElement('iframe');
    frame.id = 'directoryPrintFrame';
    frame.title = 'Impresión de contactos';
    frame.className = 'directory-print-frame';
    const title = currentTab === 'owners' ? 'Lista de Propietarios' : 'Lista de Arrendatarios';
    frame.onload = () => {
        frame.contentWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
        frame.contentWindow.focus();
        frame.contentWindow.print();
    };
    frame.srcdoc = `<!doctype html><html lang="es"><head><meta charset="UTF-8"><title>${title}</title>
        <style>body{font-family:Arial,sans-serif;margin:20px}table{width:100%;border-collapse:collapse}th,td{padding:8px;border:1px solid #ccc;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}</style></head>
        <body><h1>${title} - Administrador Condominio</h1><p>${rows.length} registros — ${new Date().toLocaleDateString('es-CL')}</p>
        <table><thead><tr>${['RUT', 'Nombre', 'Email', 'Teléfono', 'Unidades', 'Estado del contacto', 'Estados de unidades'].map(label => `<th>${label}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row => `<tr>${Object.values(row).map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
    document.body.appendChild(frame);
}

function populateOwnerUnits(owner) {
    const canAssign = AppAuth.can('properties.read') && AppAuth.can('properties.write');
    document.getElementById('ownerUnitsFieldset').disabled = !canAssign;
    const selected = new Set((owner?.properties || []).map(unit => unit.id));
    const available = allProperties.filter(unit => !unit.owner_rut || unit.owner_rut === owner?.rut);
    const availableIds = new Set(available.map(unit => unit.id));
    FormSelects.populate('ownerNewUnitNumber', allProperties.map(unit => ({ value: unit.id,
        label: unit.unit_number + (availableIds.has(unit.id) ? '' : ' — ya asignada a otro propietario') })));
    UnitStates.select('ownerNewUnitNumber',allProperties);
    for (const option of document.getElementById('ownerNewUnitNumber').options) {
        if (option.value) option.disabled = !availableIds.has(option.value);
    }
    document.getElementById('ownerUnitAvailabilityNotice').textContent = !canAssign
        ? 'No tiene permiso para modificar las asignaciones.'
        : !communityConfigured ? 'Primero se debe configurar el catálogo de la comunidad.'
            : !allProperties.length ? 'No hay unidades activas en el catálogo. Revise su estado administrativo en Propiedades.'
                : !available.length ? 'Todas las unidades activas ya tienen propietario. Se muestran como referencia, pero no se pueden seleccionar ni reasignar desde este formulario. Puede guardar el contacto sin vincular una unidad.'
                    : 'Seleccione una unidad disponible. Las unidades ya asignadas a otro propietario se muestran solo como referencia y están deshabilitadas.';
    document.getElementById('ownerUnitChoices').innerHTML = available.map(unit => `<label class="directory-unit-choice">
        <input type="checkbox" name="property_ids" value="${escapeHtml(unit.id)}" ${selected.has(unit.id) ? 'checked' : ''}>
        <span>${UnitStates.reference(unit,'Unidad '+unit.unit_number)}</span></label>`).join('')
        || `<p>${!canAssign ? 'No puede modificar las asignaciones desde esta cuenta.' : !communityConfigured
            ? 'El catálogo de la comunidad aún no está configurado. El superadmin debe ingresar su tipo y cantidades.'
            : allProperties.length ? 'Todas las unidades activas ya tienen otro propietario. Revise las vinculaciones; no se puede ampliar el catálogo desde este formulario.'
                : 'No hay unidades activas disponibles. Revise su estado administrativo en Propiedades.'}</p>`;
    const inactive = (owner?.properties || []).filter(unit => !unit.active).map(unit => unit.unit_number);
    document.getElementById('ownerUnitsHelp').textContent = canAssign
        ? `Seleccione unidades sin otro propietario asignado. Su ocupación no restringe esta selección. Desmarcar desasigna.${inactive.length ? ` Se conservan las unidades inactivas: ${inactive.join(', ')}.` : ''}`
        : 'No tiene permiso para modificar las asignaciones; se conservarán las unidades actuales.';
    document.getElementById('showOwnerUnitRegistration').hidden = !canAssign;
    document.getElementById('showOwnerUnitRegistration').disabled = !communityConfigured;
    document.getElementById('ownerCommunityNotice').hidden = communityConfigured;
}

function clearOwnerUnitRegistration() {
    if (document.getElementById('ownerForm').dataset.saving === 'true') return;
    document.getElementById('ownerNewUnitNumber').value = '';
    document.getElementById('ownerNewUnitOccupancy').value = '';
    document.getElementById('ownerNewUnitCommercial').value = '';
    document.getElementById('ownerUnitRegistration').hidden = true;
}

function toggleOwnerUnitRegistration() {
    const panel = document.getElementById('ownerUnitRegistration');
    panel.hidden = !panel.hidden;
    document.getElementById('ownerNewUnitFields').disabled = !unitStatesReady || !communityConfigured;
    const available = [...document.getElementById('ownerNewUnitNumber').options].some(option => option.value && !option.disabled);
    document.getElementById('registerOwnerUnitBtn').disabled = !unitStatesReady || !communityConfigured || !available;
    document.getElementById('ownerNewUnitOccupancy').disabled = !available;
    document.getElementById('ownerNewUnitCommercial').disabled = !available;
    document.getElementById('ownerUnitSchemaNotice').hidden = unitStatesReady && communityConfigured;
    if (!panel.hidden && unitStatesReady && communityConfigured) document.getElementById('ownerNewUnitNumber').focus();
}

async function registerOwnerUnit() {
    const form = document.getElementById('ownerForm');
    if (form.dataset.saving === 'true' || !unitStatesReady || !communityConfigured || !AppAuth.can('properties.write')) return;
    const id = document.getElementById('ownerNewUnitNumber').value;
    const data = {
        occupancy_status: document.getElementById('ownerNewUnitOccupancy').value,
        commercial_status: document.getElementById('ownerNewUnitCommercial').value };
    const error = document.getElementById('ownerFormError');
    const unit = allProperties.find(unit => unit.id === id);
    if (!unit || unit.owner_rut && unit.owner_rut !== document.getElementById('ownerRutOriginal').value || !data.occupancy_status || !data.commercial_status) {
        error.textContent = 'Seleccione la unidad del catálogo, su ocupación y su situación comercial.';
        return;
    }
    const selected = new Set([...form.querySelectorAll('[name="property_ids"]:checked')].map(input => input.value));
    error.textContent = '';
    setFormSaving(form, true);
    document.getElementById('registerOwnerUnitBtn').disabled = true;
    let registered = false;
    try {
        const response = await api.updateProperty(id, data);
        UnitStates.changed();
        const unit = response.data[0];
        allProperties = allProperties.map(current => current.id === unit.id ? unit : current);
        allProperties.sort((a, b) => a.unit_number.localeCompare(b.unit_number, 'es-CL', { numeric: true }));
        selected.add(unit.id);
        populateOwnerUnits(allOwners.find(owner => owner.rut === document.getElementById('ownerRutOriginal').value));
        form.querySelectorAll('[name="property_ids"]').forEach(input => { input.checked = selected.has(input.value); });
        document.getElementById('ownerUnitRegistrationStatus').textContent = `Unidad ${unit.unit_number} seleccionada del catálogo. Falta Guardar al propietario para vincularla. La unidad física no se elimina al cancelar.`;
        registered = true;
    } catch (failure) { error.textContent = failure.message || 'No se pudo registrar la unidad'; }
    finally {
        setFormSaving(form, false);
        document.getElementById('registerOwnerUnitBtn').disabled = !unitStatesReady || !communityConfigured
            || ![...document.getElementById('ownerNewUnitNumber').options].some(option => option.value && !option.disabled);
        if (registered) clearOwnerUnitRegistration();
    }
}

function openNewOwnerModal() {
    if (!AppAuth.can('owners.write') || !directoryLoaded) return;
    document.getElementById('ownerForm').reset();
    clearOwnerUnitRegistration();
    document.getElementById('ownerUnitRegistrationStatus').textContent = '';
    document.getElementById('ownerRutOriginal').value = '';
    document.getElementById('ownerFormError').textContent = '';
    document.getElementById('modalTitle').textContent = 'Nuevo Propietario';
    populateOwnerUnits(null);
    openModal('ownerModal');
    document.getElementById('ownerRut').focus();
}

function editOwner(rut) {
    if (!AppAuth.can('owners.write')) return;
    const owner = allOwners.find(record => record.rut === rut);
    if (!owner) return;
    clearOwnerUnitRegistration();
    document.getElementById('ownerUnitRegistrationStatus').textContent = '';
    document.getElementById('ownerRutOriginal').value = owner.rut;
    for (const [id, value] of Object.entries({ ownerRut: owner.rut, ownerName: owner.full_name,
        ownerEmail: owner.email || '', ownerPhone: owner.phone || '', ownerAddress: owner.address || '',
        ownerStatus: owner.active ? 'active' : 'inactive' })) document.getElementById(id).value = value;
    document.getElementById('ownerFormError').textContent = '';
    document.getElementById('modalTitle').textContent = 'Editar Propietario';
    populateOwnerUnits(owner);
    openModal('ownerModal');
    document.getElementById('ownerName').focus();
}

async function handleFormSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (form.dataset.saving === 'true' || !AppAuth.can('owners.write')) return;
    if (['ownerNewUnitNumber', 'ownerNewUnitOccupancy', 'ownerNewUnitCommercial'].some(id => document.getElementById(id).value)) {
        document.getElementById('ownerFormError').textContent = 'Registre la unidad pendiente o cancele su registro antes de guardar el propietario.';
        return;
    }
    const data = { rut: document.getElementById('ownerRut').value.trim(), full_name: document.getElementById('ownerName').value.trim(),
        email: document.getElementById('ownerEmail').value.trim(), phone: document.getElementById('ownerPhone').value.trim(),
        address: document.getElementById('ownerAddress').value.trim(), active: document.getElementById('ownerStatus').value === 'active' };
    if (!document.getElementById('ownerUnitsFieldset').disabled) {
        data.property_ids = [...form.querySelectorAll('[name="property_ids"]:checked')].map(input => input.value);
    }
    const original = document.getElementById('ownerRutOriginal').value;
    document.getElementById('ownerFormError').textContent = '';
    setFormSaving(form, true);
    try {
        if (original) await api.updateOwner(original, data); else await api.createOwner(data);
        UnitStates.changed();
        closeModal('ownerModal');
        showToast(original ? 'Propietario y unidades actualizados' : 'Propietario y unidades guardados');
        await loadDirectory();
    } catch (error) {
        document.getElementById('ownerFormError').textContent = error.message || 'No se pudo guardar el propietario';
    } finally { setFormSaving(form, false); }
}

function setFormSaving(form, saving) {
    form.dataset.saving = String(saving);
    form.setAttribute('aria-busy', String(saving));
    form.querySelector('button[type="submit"]').disabled = saving;
}

async function deleteOwner(rut, name) {
    if (!AppAuth.can('owners.write')) return;
    if (!contactArchiveReady) return showToast('Falta habilitar la actualización de bajas con historial.', 'warning');
    if (!confirm(`¿Dar de baja al propietario ${name}? Se archivará su historial y se cerrará su uso de unidades. No se eliminarán unidades, arrendatarios, movimientos ni cuentas de acceso.`)) return;
    try {
        await api.deleteOwner(rut);
        UnitStates.changed();
        showToast('Propietario dado de baja; su identidad legal e historial se conservaron');
        await loadDirectory();
    } catch (error) { showToast(error.message || 'No se pudo eliminar el propietario', 'error'); }
}

function openNewTenantModal() {
    if (!AppAuth.can('tenants.write') || !directoryLoaded) return;
    document.getElementById('tenantForm').reset();
    document.getElementById('tenantRutOriginal').value = '';
    FormSelects.populate('tenantPropertyNumber', allProperties.filter(unit => !unit.current_tenant).map(unit => ({ value: unit.id, label: unit.unit_number })));
    UnitStates.select('tenantPropertyNumber',allProperties);
    document.getElementById('tenantPropertyNumber').disabled = !communityConfigured;
    document.getElementById('tenantPropertyNumber').required = communityConfigured;
    updateTenantUnitDate();
    document.getElementById('tenantModalTitle').textContent = 'Nuevo Arrendatario';
    openModal('tenantModal');
}

function editTenant(rut) {
    if (!AppAuth.can('tenants.write')) return;
    const tenant = allTenants.find(record => record.rut === rut);
    if (!tenant) return;
    document.getElementById('tenantRutOriginal').value = tenant.rut;
    for (const [id, value] of Object.entries({ tenantRut: tenant.rut, tenantName: tenant.full_name,
        tenantEmail: tenant.email || '', tenantPhone: tenant.phone || '', tenantFamilyGroup: tenant.family_group || 1,
        tenantStatus: tenant.active === false ? 'inactivo' : tenant.status || 'activo' })) document.getElementById(id).value = value;
    const choices = allProperties.filter(unit => !unit.current_tenant || unit.current_tenant.rut === tenant.rut)
        .map(unit => ({ value: unit.id, label: unit.unit_number }));
    if (tenant.property_id && !choices.some(choice => choice.value === tenant.property_id)) choices.push({ value: tenant.property_id, label: tenant.property_number });
    FormSelects.populate('tenantPropertyNumber', choices, tenant.property_id || allProperties.find(unit => unit.unit_number === tenant.property_number)?.id || '');
    UnitStates.select('tenantPropertyNumber',allProperties);
    document.getElementById('tenantPropertyNumber').disabled = !communityConfigured;
    document.getElementById('tenantPropertyNumber').required = communityConfigured;
    updateTenantUnitDate();
    document.getElementById('tenantModalTitle').textContent = 'Editar Arrendatario';
    openModal('tenantModal');
}

async function handleTenantFormSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (form.dataset.saving === 'true' || !AppAuth.can('tenants.write')) return;
    const data = { rut: document.getElementById('tenantRut').value, full_name: document.getElementById('tenantName').value,
        email: document.getElementById('tenantEmail').value, phone: document.getElementById('tenantPhone').value,
        family_group: Number(document.getElementById('tenantFamilyGroup').value) || 1,
        status: document.getElementById('tenantStatus').value, active: document.getElementById('tenantStatus').value !== 'inactivo' };
    if (communityConfigured) data.property_id = document.getElementById('tenantPropertyNumber').value || null;
    const start = document.getElementById('tenantOccupancyStart');
    if (!start.disabled && start.value) data.start_date = start.value;
    const original = document.getElementById('tenantRutOriginal').value;
    setFormSaving(form, true);
    try {
        if (original) await api.updateTenant(original, data); else await api.createTenant(data);
        UnitStates.changed();
        closeModal('tenantModal');
        showToast('Arrendatario guardado');
        await loadDirectory();
    } catch (error) { showToast(error.message || 'No se pudo guardar el arrendatario', 'error'); }
    finally { setFormSaving(form, false); }
}

function updateTenantUnitDate() {
    const tenant = allTenants.find(record => record.rut === document.getElementById('tenantRutOriginal').value);
    const same = tenant?.property_id && tenant.property_id === document.getElementById('tenantPropertyNumber').value;
    const start = document.getElementById('tenantOccupancyStart');
    const inactive = document.getElementById('tenantStatus').value === 'inactivo';
    document.getElementById('tenantPropertyNumber').required = communityConfigured && !inactive;
    start.disabled = !communityConfigured || !!same || inactive;
    start.required = communityConfigured && !same && !inactive;
    start.value = same ? tenant.start_date || '' : '';
}

async function deleteTenant(rut, name) {
    if (!contactArchiveReady) return showToast('Falta habilitar la actualización de bajas con historial.', 'warning');
    if (!AppAuth.can('tenants.write') || !confirm(`¿Dar de baja al arrendatario ${name}? Se archivará su historial y finalizarán sus ocupaciones. El propietario legal y la unidad se conservan.`)) return;
    try {
        await api.deleteTenant(rut);
        UnitStates.changed();
        showToast('Arrendatario dado de baja e historial conservado');
        await loadDirectory();
    } catch (error) { showToast(error.message || 'No se pudo eliminar el arrendatario', 'error'); }
}

async function loadContactArchives() {
    const section = document.getElementById('contactArchivesSection'); section.hidden = false;
    const container = document.getElementById('contactArchivesList'); container.textContent = 'Consultando historial...';
    try {
        const [owners, tenants] = await Promise.all([api.getOwnerArchives(), AppAuth.can('tenants.read') ? api.getTenantArchives() : Promise.resolve({ data: [] })]);
        const rows = [...owners.data, ...tenants.data].sort((a, b) => b.archived_at.localeCompare(a.archived_at));
        container.innerHTML = rows.map(row => {
            const person = row.snapshot.person;
            const units = row.snapshot.units || [];
            return `<article class="directory-units"><h4><strong>${escapeHtml(person.full_name)}</strong> — ${row.person_type === 'owner' ? 'Propietario' : 'Arrendatario'}</h4>
                <p>RUT: ${escapeHtml(row.person_key)} · Baja: ${escapeHtml(formatLocalDate(row.archived_at))}</p>
                <p>Motivo: ${escapeHtml(row.reason || 'Sin motivo informado')}</p>
                <p>Unidades: ${escapeHtml(units.map(unit => `${unit.unit_number}${unit.owner_name ? ` — propietario legal: ${unit.owner_name}` : ''}`).join('; ') || 'Sin unidades vinculadas')}</p>
                <p>Contactos: ${escapeHtml([person.email, person.phone].filter(Boolean).join(' · ') || 'Sin datos de contacto')}</p></article>`;
        }).join('') || '<p>No hay bajas archivadas.</p>';
    } catch (error) { container.textContent = error.message || 'No se pudo consultar el historial'; }
}
