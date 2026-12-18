let communityState = null;
let communitySaving = false;
let communityRegistry = [];
let communityRegistryReady = false;
let communityFormMode = 'current';
let registeredCommunityId = '';
let communityLoading = false;
let communityCurrentReady = false;
let registryIsolationReady = false;
let communityFormBaseline = '';
let communityOverrideSequence = 0;
let communityFeedbackRecord = null;
let communityRegistrySelectedId = '';
let communityRegistryMatchCount = 0;

document.addEventListener('DOMContentLoaded', () => {
    FormSelects.populate('communityType', [{ value: 'houses', label: 'Condominio de casas' }, { value: 'building', label: 'Edificio' }]);
    FormSelects.populate('communityRegistryState', [{ value: 'pending', label: 'Pendientes de preparación' }, { value: 'prepared', label: 'Preparadas para trabajar' }],
        new URLSearchParams(window.location.search).get('registry') === 'pending' ? 'pending' : '');
    document.getElementById('communityRegistrySearch').addEventListener('input', renderCommunityRegistry);
    document.getElementById('communityRegistryState').addEventListener('change', renderCommunityRegistry);
    document.getElementById('communityRegistryPicker').addEventListener('change', event => {
        communityRegistrySelectedId = event.target.value; renderCommunityRegistry();
    });
    document.getElementById('clearCommunityRegistryFilters').addEventListener('click', () => {
        document.getElementById('communityRegistrySearch').value = ''; document.getElementById('communityRegistryState').value = '';
        communityRegistrySelectedId = ''; renderCommunityRegistry(); document.getElementById('communityRegistrySearch').focus();
    });
    document.addEventListener('click', event => {
        if (!(event.target instanceof Element) || !event.target.closest('#pendingCommunitiesLink')) return;
        event.preventDefault(); if (communitySaving || communityLoading) return;
        document.getElementById('communityRegistrySearch').value = ''; document.getElementById('communityRegistryState').value = 'pending';
        communityRegistrySelectedId = ''; renderCommunityRegistry();
        const url = new URL(window.location.href); url.searchParams.set('registry', 'pending'); url.hash = 'communityRegistryTitle';
        window.history.replaceState(window.history.state, '', url.href);
        document.getElementById('communityRegistryTitle').scrollIntoView({ block: 'start' });
    });
    document.getElementById('communityType').addEventListener('change', renderCommunityFields);
    document.getElementById('communityUnitCount').addEventListener('input', renderCommunityMappings);
    document.getElementById('communityBuildingName').addEventListener('input', renderCommunityMappings);
    document.getElementById('communityFloorCount').addEventListener('input', renderFloorCounts);
    document.getElementById('communityDepartmentsPerFloor').addEventListener('input', renderCommunityMappings);
    document.getElementById('addCommunityFloorOverride').addEventListener('click', () => addCommunityFloorOverride());
    document.getElementById('communityForm').addEventListener('submit', saveCommunityForm);
    document.getElementById('reloadCommunityBtn').addEventListener('click', reloadCommunityData);
    document.getElementById('communityDetailsFields').addEventListener('input', clearCommunityFeedback);
    document.getElementById('prepareSavedCommunityBtn').addEventListener('click', () => {
        if (communityFeedbackRecord) void prepareRegisteredCommunity(communityFeedbackRecord);
    });
    document.getElementById('workSavedCommunityBtn').addEventListener('click', () => {
        if (!communitySaving && !communityLoading && communityFeedbackRecord) AppAuth.chooseCommunity(communityFeedbackRecord.id);
    });
    document.getElementById('clearCommunityBtn').addEventListener('click', () => {
        if (communitySaving || communityLoading) return;
        const baseline = communityFormBaseline;
        showCommunityForm(null, communityFormMode, registeredCommunityId);
        communityFormBaseline = baseline;
        document.getElementById('communityStatus').textContent = 'Formulario limpio. No se borraron ni modificaron datos guardados.';
        document.getElementById('communityName').focus();
    });
    for (const link of document.querySelectorAll('[data-community-back]')) link.addEventListener('click', event => {
        if (communitySaving || communityLoading || (communityFormChanged() && !confirm('Hay cambios sin guardar. ¿Descartarlos y volver?'))) event.preventDefault();
    });
    document.getElementById('newCommunityBtn').addEventListener('click', () => {
        if (communitySaving || communityLoading || !communityState?.configured || !communityRegistryReady) return;
        showCommunityForm(null, 'new'); document.getElementById('communityName').focus();
    });
    document.getElementById('cancelCommunityRegistrationBtn').addEventListener('click', () => {
        if (!communitySaving && !communityLoading) showCommunityForm(communityState.community, 'current');
    });
    void loadCommunityForm();
});

function communityFormSnapshot() {
    return JSON.stringify([...document.querySelectorAll('#communityForm input, #communityForm select')].map(input => [input.id, input.value]));
}

function communityFormChanged() { return !!communityFormBaseline && communityFormSnapshot() !== communityFormBaseline; }

function clearCommunityFeedback() {
    communityFeedbackRecord = null; document.getElementById('communitySaveFeedback').hidden = true;
}

function showCommunityFeedback({ title, message, state = 'success', record = null, ready = false, toast = false }) {
    communityFeedbackRecord = record;
    const panel = document.getElementById('communitySaveFeedback'); panel.hidden = false; panel.dataset.state = state;
    panel.setAttribute('role', state === 'error' ? 'alert' : 'status');
    document.getElementById('communitySaveFeedbackTitle').textContent = title;
    document.getElementById('communitySaveFeedbackMessage').textContent = message;
    document.getElementById('prepareSavedCommunityBtn').hidden = !record || ready || !registryIsolationReady || state === 'error';
    document.getElementById('workSavedCommunityBtn').hidden = !record || !ready || record.id === AppAuth.communityId || !AppAuth.communities.some(row => row.id === record.id);
    updateCommunityButtons(); panel.focus({ preventScroll: true }); panel.scrollIntoView({ block: 'start' });
    if (toast && typeof showToast === 'function') {
        for (const previous of document.querySelectorAll('[data-community-toast]')) previous.remove();
        showToast(title, state === 'error' ? 'error' : 'success');
        const notices = document.querySelectorAll('.toast');
        if (notices.length) notices[notices.length - 1].dataset.communityToast = '';
    }
}

async function refreshCommunityViews(preferredId = '', options = {}) {
    let accessReady = true;
    try { await AppAuth.refreshCommunities(); } catch { accessReady = false; }
    const formReady = await loadCommunityForm(preferredId, options);
    return { complete: accessReady && formReady, accessReady, formReady };
}

async function reloadCommunityData() {
    if (communitySaving || communityLoading) return;
    if (communityFormChanged() && !confirm('Recargar descartará los cambios sin guardar y consultará los datos guardados. ¿Continuar?')) return;
    const result = await refreshCommunityViews(registeredCommunityId, { newForm: communityFormMode === 'new', announce: true });
    if (!result.accessReady) {
        document.getElementById('communityStatus').textContent = 'No se pudo actualizar el selector de comunidades. Use Recargar datos guardados para reintentar.';
        document.getElementById('communityStatus').dataset.state = 'warning';
    }
}

async function loadCommunityForm(preferredId = '', options = {}) {
    if (communityLoading) return false;
    communityLoading = true; communityCurrentReady = false; updateCommunityButtons();
    document.getElementById('communityStatus').textContent = 'Consultando datos guardados y listado de comunidades...';
    document.getElementById('communityStatus').dataset.state = 'loading';
    try {
        await AppAuth.ready;
        if (AppAuth.user?.role !== 'super_admin') { document.getElementById('communityStatus').textContent = 'Solo el superadmin puede configurar esta pantalla.'; return false; }
        const [current, registry] = await Promise.allSettled([api.getCommunity(), api.getCommunities()]);
        if (current.status === 'rejected') throw current.reason;
        communityState = current.value.data;
        communityCurrentReady = true;
        communityRegistryReady = registry.status === 'fulfilled' && registry.value.data.schemaReady;
        if (registry.status === 'fulfilled') registryIsolationReady = registry.value.data.isolationReady === true;
        document.getElementById('communityRegistryHelp').textContent = registryIsolationReady
            ? 'El alta registra sus datos. Preparar operación independiente crea únicamente su catálogo propio, sin copiar personas, documentos ni valores. Solo el superadmin autoriza las cuentas que pueden acceder a cada comunidad.'
            : 'Las comunidades nuevas quedan registradas con operación pendiente. No reemplazan la comunidad en uso ni crean unidades físicas, cuentas o cobros.';
        if (registry.status === 'fulfilled') {
            communityRegistry = registry.value.data.communities;
            if (preferredId) revealCommunityRegistryRecord(preferredId);
        }
        document.getElementById('communityRegistryStatus').textContent = registry.status === 'rejected'
            ? 'No se pudo actualizar el registro. Use Recargar antes de crear o corregir una comunidad.'
            : communityRegistryReady ? 'Seleccione un registro para revisar sus datos.' : 'El registro requiere la actualización del catálogo.';
        renderCommunityRegistry();
        document.getElementById('operatingCommunityInfo').textContent = communityState.community
            ? `${registryIsolationReady ? 'Comunidad de trabajo de esta pestaña' : 'Comunidad en uso'}: ${communityState.community.name}. Registrar o preparar otra no cambia esta operación.` : 'Todavía no hay una comunidad en uso configurada.';
        const selected = communityRegistry.find(row => row.id === preferredId && !row.is_current && !row.isolation_ready);
        showCommunityForm(options.newForm ? null : selected || communityState.community, options.newForm ? 'new' : selected ? 'registered' : 'current');
        document.getElementById('communityStatus').textContent = selected ? 'Registro cargado. Esta comunidad todavía no tiene operación habilitada.' : communityState.schemaReady
            ? communityState.configured ? 'Configuración actual cargada. Modifique solo los datos que correspondan.' : 'Ingrese manualmente el tipo y las cantidades de esta comunidad.'
            : 'Falta habilitar la actualización de la base de datos para esta pantalla.';
        if (options.announce) document.getElementById('communityStatus').textContent = registry.status === 'fulfilled'
            ? `Datos guardados y listado recargados a las ${new Date().toLocaleTimeString('es-CL')}. No se guardaron cambios.${options.newForm ? ' El formulario de nueva comunidad está vacío.' : ''}`
            : 'Se consultó la configuración, pero no se pudo actualizar el listado. Use Recargar datos guardados para reintentar.';
        document.getElementById('communityStatus').dataset.state = registry.status === 'fulfilled' ? 'ready' : 'warning';
        return registry.status === 'fulfilled';
    } catch (error) {
        communityRegistryReady = false; document.getElementById('communityError').textContent = error.message || 'No se pudo consultar la configuración';
        document.getElementById('communityStatus').textContent = 'No se pudieron recargar los datos. El formulario se conserva; reintente con Recargar datos guardados.';
        document.getElementById('communityStatus').dataset.state = 'error';
        updateCommunityButtons(); return false;
    } finally {
        communityLoading = false; updateCommunityButtons();
    }
}

function updateCommunityButtons() {
    const busy = communitySaving || communityLoading;
    document.getElementById('communityDetailsFields').disabled = busy;
    document.getElementById('communityRegistryControls').disabled = busy || !communityRegistryReady;
    document.getElementById('communityRegistryPicker').disabled = !communityRegistryMatchCount;
    document.getElementById('communityForm').setAttribute('aria-busy', String(busy));
    document.getElementById('saveCommunityBtn').disabled = communitySaving || communityLoading || !communityCurrentReady || !communityState?.schemaReady || (communityFormMode !== 'current' && !communityRegistryReady);
    document.getElementById('newCommunityBtn').disabled = communitySaving || communityLoading || !communityState?.configured || !communityRegistryReady || !communityCurrentReady;
    document.getElementById('reloadCommunityBtn').disabled = communitySaving || communityLoading;
    document.getElementById('reloadCommunityBtn').textContent = communityLoading ? 'Recargando...' : 'Recargar datos guardados';
    document.getElementById('clearCommunityBtn').disabled = busy;
    document.getElementById('prepareSavedCommunityBtn').disabled = busy;
    document.getElementById('workSavedCommunityBtn').disabled = busy;
    for (const link of document.querySelectorAll('[data-community-back]')) link.setAttribute('aria-disabled', String(busy));
    document.getElementById('cancelCommunityRegistrationBtn').disabled = communitySaving || communityLoading;
    for (const button of document.querySelectorAll('[data-community-record]')) button.disabled = communitySaving || communityLoading || !communityRegistryReady || button.dataset.unavailable === 'true';
}

function showCommunityForm(current, mode, retainedId = '') {
    clearCommunityFeedback();
    communityFormMode = mode; registeredCommunityId = mode === 'registered' ? current?.id || retainedId : '';
    document.getElementById('communityForm').reset(); document.getElementById('communityFloorRows').replaceChildren();
    document.getElementById('communityError').textContent = '';
    document.getElementById('communityFormTitle').textContent = mode === 'new' ? 'Registrar nueva comunidad' : mode === 'registered' ? 'Datos del registro · operación pendiente' : 'Configuración de la comunidad en uso';
    document.getElementById('communityRegistrationNotice').hidden = mode === 'current';
    document.getElementById('communityRegistrationNotice').textContent = registryIsolationReady
        ? 'Este formulario guarda el registro. Para operar, prepare su espacio independiente y asigne administradores desde Usuarios. No se cambia una comunidad activa global ni se transfieren datos.'
        : 'Este formulario guarda únicamente el registro administrativo. La operación entre comunidades no está habilitada: los datos financieros y administrativos deben separarse antes de cambiar de contexto.';
    document.getElementById('cancelCommunityRegistrationBtn').hidden = mode === 'current';
    document.getElementById('saveCommunityBtn').textContent = mode === 'new' ? 'Crear comunidad' : mode === 'registered' ? 'Guardar datos de comunidad' : 'Guardar configuración';
    document.getElementById('communityStatus').textContent = mode === 'new' ? 'Ingrese manualmente los datos de la nueva comunidad. La comunidad en uso no se reemplazará.'
        : mode === 'registered' ? 'Registro cargado. Esta comunidad todavía no tiene operación habilitada.' : 'Configuración de la comunidad en uso.';
    document.getElementById('communityName').value = current?.name || '';
    document.getElementById('communityType').value = current?.type || '';
    document.getElementById('communityUnitCount').value = current?.type === 'houses' ? current.unit_count : '';
    document.getElementById('communityBuildingName').value = current?.building_name || '';
    document.getElementById('communityFloorCount').value = current?.type === 'building' ? current.floor_counts.length : '';
    const savedFloors = current?.type === 'building' ? current.floor_counts : [];
    const frequencies = new Map();
    for (const count of savedFloors) frequencies.set(count, (frequencies.get(count) || 0) + 1);
    // Represent saved values compactly, without changing any floor's capacity.
    const commonCount = savedFloors.reduce((common, count) => frequencies.get(count) > frequencies.get(common) ? count : common, savedFloors[0]);
    document.getElementById('communityDepartmentsPerFloor').value = commonCount ?? '';
    renderCommunityFields();
    if (current?.type === 'building') {
        savedFloors.forEach((count, index) => { if (count !== commonCount) addCommunityFloorOverride(index + 1, count, false); });
        renderCommunityMappings();
    }
    communityFormBaseline = communityFormSnapshot();
    updateCommunityButtons();
}

function normalizeCommunitySearch(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-CL').replace(/\s+/g, ' ').trim();
}

function registryCommunityReady(row) { return registryIsolationReady ? row.isolation_ready === true : row.is_current === true; }

function matchesCommunityRegistry(row) {
    const search = normalizeCommunitySearch(document.getElementById('communityRegistrySearch').value);
    const state = document.getElementById('communityRegistryState').value;
    return normalizeCommunitySearch(row.name).includes(search) && (!state || (state === 'prepared') === registryCommunityReady(row));
}

function revealCommunityRegistryRecord(id) {
    const row = communityRegistry.find(item => item.id === id); if (!row) return;
    if (!normalizeCommunitySearch(row.name).includes(normalizeCommunitySearch(document.getElementById('communityRegistrySearch').value))) document.getElementById('communityRegistrySearch').value = '';
    const state = document.getElementById('communityRegistryState').value;
    if (state && (state === 'prepared') !== registryCommunityReady(row)) document.getElementById('communityRegistryState').value = '';
    communityRegistrySelectedId = id;
}

function renderCommunityRegistry() {
    const container = document.getElementById('communityRegistryList'); container.replaceChildren();
    const filtered = communityRegistry.filter(matchesCommunityRegistry); communityRegistryMatchCount = filtered.length;
    if (!filtered.some(row => row.id === communityRegistrySelectedId)) communityRegistrySelectedId = '';
    FormSelects.populate('communityRegistryPicker', filtered.map(row => ({ value: row.id,
        label: `${row.name} — ${registryCommunityReady(row) ? row.id === AppAuth.communityId ? 'seleccionada en esta pestaña' : 'preparada' : 'pendiente de preparar'}` })), communityRegistrySelectedId);
    document.getElementById('communityRegistryCount').textContent = `${filtered.length} de ${communityRegistry.length} comunidades.${filtered.length ? ' Seleccione un registro para ver sus acciones.' : ' No hay coincidencias; revise la búsqueda o el estado.'}`;
    const row = filtered.find(item => item.id === communityRegistrySelectedId);
    if (row) {
        const article = document.createElement('article'); article.dataset.communityId = row.id;
        const name = document.createElement('h4'); name.className = 'font-bold'; name.textContent = row.name;
        const detail = document.createElement('p'); detail.textContent = row.type === 'houses' ? `Condominio de casas · Unidades: ${row.unit_count}`
            : `Edificio ${row.building_name} · Pisos: ${row.floor_counts.length} · Departamentos: ${row.unit_count}`;
        const status = document.createElement('p'); status.textContent = registryIsolationReady && row.isolation_ready
            ? row.id === AppAuth.communityId ? 'Seleccionada en esta pestaña · datos independientes' : 'Operación independiente preparada'
            : row.is_current ? 'En uso · catálogo operativo' : 'Registrada · operación pendiente';
        const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-secondary'; button.dataset.communityRecord = row.id;
        const ready = registryIsolationReady && row.isolation_ready;
        button.textContent = ready ? row.id === AppAuth.communityId ? 'Configurar comunidad seleccionada' : 'Trabajar en esta comunidad' : row.is_current ? 'Configurar comunidad en uso' : 'Ver / editar registro';
        button.dataset.unavailable = String(!ready && !row.is_current && row.physical_units > 0);
        button.addEventListener('click', () => {
            if (communitySaving || communityLoading || !communityRegistryReady || button.dataset.unavailable === 'true') return;
            if (ready && row.id !== AppAuth.communityId) { AppAuth.chooseCommunity(row.id); return; }
            showCommunityForm(row.is_current || ready ? communityState.community : row, row.is_current || ready ? 'current' : 'registered');
            document.getElementById('communityFormTitle').scrollIntoView({ block: 'start' });
        });
        article.append(name, detail, status, button); container.appendChild(article);
        if (registryIsolationReady && !row.isolation_ready && !row.physical_units) {
            const prepare = document.createElement('button'); prepare.type = 'button'; prepare.className = 'btn btn-primary'; prepare.dataset.communityRecord = row.id;
            prepare.textContent = 'Preparar operación independiente'; prepare.addEventListener('click', () => prepareRegisteredCommunity(row)); article.appendChild(prepare);
        }
    }
    if (!row) container.textContent = !communityRegistry.length ? 'No hay comunidades registradas. Complete primero la comunidad en uso.'
        : filtered.length ? 'Elija una comunidad en el desplegable. Se mostrará únicamente su ficha; buscar o seleccionar no cambia la comunidad de trabajo.' : 'No se encontraron comunidades con esos filtros.';
    updateCommunityButtons();
}

async function prepareRegisteredCommunity(row) {
    if (communitySaving || communityLoading || !registryIsolationReady) return;
    if (!confirm(`¿Preparar ${row.name} con ${row.unit_count} unidades propias? ${communityFormChanged() ? 'Se descartarán los cambios sin guardar. ' : ''}No se copiarán personas, documentos ni valores de otra comunidad y no cambiarán las demás pestañas.`)) return;
    communitySaving = true; updateCommunityButtons();
    let prepared = false;
    try {
        await api.prepareCommunity(row.id); prepared = true;
        const refreshed = await refreshCommunityViews();
        const message = refreshed.complete ? `«${row.name}» ya aparece habilitada en Comunidad de trabajo. Selecciónela para entrar; no se transfirieron datos.`
            : 'La preparación quedó guardada, pero no se pudo actualizar toda la vista. Use Recargar datos guardados; no vuelva a crear la comunidad.';
        document.getElementById('communityStatus').textContent = 'Operación independiente preparada. ' + message;
        showCommunityFeedback({ title: 'Comunidad preparada para trabajar', message, state: refreshed.complete ? 'success' : 'warning', record: row, ready: true, toast: true });
    } catch (error) {
        const message = prepared ? 'La preparación quedó guardada, pero no se pudo actualizar la vista. Recargue los datos.' : (error.message || 'No se pudo confirmar la preparación') + '. El registro se conserva; recargue su estado antes de reintentar.';
        document.getElementById('communityError').textContent = message;
        showCommunityFeedback({ title: prepared ? 'Preparación guardada; vista pendiente de actualizar' : 'No se pudo confirmar la preparación', message, state: prepared ? 'warning' : 'error', record: row, ready: prepared, toast: true });
    }
    finally { communitySaving = false; updateCommunityButtons(); }
}

function renderCommunityFields() {
    const type = document.getElementById('communityType').value;
    document.getElementById('houseCountFields').hidden = type !== 'houses';
    document.getElementById('communityUnitCount').required = type === 'houses';
    document.getElementById('communityUnitCount').disabled = type !== 'houses';
    document.getElementById('buildingNameFields').hidden = type !== 'building';
    document.getElementById('floorCountFields').hidden = type !== 'building';
    document.getElementById('departmentCountFields').hidden = type !== 'building';
    document.getElementById('communityFloorOverrides').hidden = type !== 'building';
    document.getElementById('communityFloorOverrides').disabled = type !== 'building';
    document.getElementById('communityBuildingName').required = type === 'building';
    document.getElementById('communityFloorCount').required = type === 'building';
    document.getElementById('communityDepartmentsPerFloor').required = type === 'building';
    for (const id of ['communityBuildingName', 'communityFloorCount', 'communityDepartmentsPerFloor']) document.getElementById(id).disabled = type !== 'building';
    renderFloorCounts();
}

function floorChoices(selected = '') {
    const count = Number(document.getElementById('communityFloorCount').value);
    const choices = Number.isInteger(count) && count >= 1 && count <= 200
        ? Array.from({ length: count }, (_, index) => ({ value: index + 1, label: `Piso ${index + 1}` })) : [];
    if (selected && !choices.some(choice => String(choice.value) === selected)) choices.push({ value: selected, label: `Piso ${selected} (fuera del rango actual)` });
    return choices;
}

function addCommunityFloorOverride(floor = '', departments = '', refresh = true) {
    const count = Number(document.getElementById('communityFloorCount').value);
    if (!Number.isInteger(count) || count < 1 || count > 200) return;
    if (refresh) clearCommunityFeedback();
    const row = document.createElement('div'); row.className = 'community-floor community-floor-override';
    const key = ++communityOverrideSequence;
    const choice = document.createElement('div'); const label = document.createElement('label'); label.htmlFor = `overrideFloor${key}`; label.textContent = 'Piso *';
    const select = document.createElement('select'); select.id = label.htmlFor; select.className = 'form-input'; select.dataset.floorOverride = ''; select.required = true;
    FormSelects.populate(select, floorChoices(String(floor)), floor); choice.append(label, select);
    const quantity = document.createElement('div'); const quantityLabel = document.createElement('label'); quantityLabel.htmlFor = `overrideDepartments${key}`; quantityLabel.textContent = 'Departamentos en ese piso *';
    const input = document.createElement('input'); input.id = quantityLabel.htmlFor; input.className = 'form-input'; input.type = 'number'; input.min = '1'; input.max = '10000'; input.step = '1'; input.required = true;
    input.dataset.floorDepartments = ''; input.placeholder = 'Ingrese la cantidad'; input.value = departments; quantity.append(quantityLabel, input);
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-secondary'; remove.textContent = 'Quitar ajuste';
    remove.addEventListener('click', () => { clearCommunityFeedback(); row.remove(); renderCommunityMappings(); document.getElementById('addCommunityFloorOverride').focus(); });
    select.addEventListener('change', renderCommunityMappings); input.addEventListener('input', renderCommunityMappings);
    row.append(choice, quantity, remove); document.getElementById('communityFloorRows').appendChild(row);
    if (refresh) { renderCommunityMappings(); select.focus(); }
}

function renderFloorCounts() {
    for (const select of document.querySelectorAll('[data-floor-override]')) FormSelects.populate(select, floorChoices(select.value), select.value);
    renderCommunityMappings();
}

function communityFloorCounts() {
    const count = Number(document.getElementById('communityFloorCount').value);
    const quantity = Number(document.getElementById('communityDepartmentsPerFloor').value);
    const valid = Number.isSafeInteger(count) && count >= 1 && count <= 200 && Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 10000;
    const floors = valid ? Array(count).fill(quantity) : [];
    const seen = new Set(); let invalid = !valid;
    for (const row of document.querySelectorAll('.community-floor-override')) {
        const select = row.querySelector('[data-floor-override]'); const input = row.querySelector('[data-floor-departments]');
        const floor = Number(select.value); const departments = Number(input.value);
        const floorError = !Number.isInteger(floor) || floor < 1 || floor > count || count > 200 ? 'Seleccione un piso dentro del rango actual.' : seen.has(floor) ? 'Ese piso ya tiene un ajuste. Edite el existente o quite el duplicado.' : '';
        select.setCustomValidity(floorError);
        const quantityError = !Number.isSafeInteger(departments) || departments < 1 || departments > 10000 ? 'Ingrese una cantidad entera positiva de departamentos.' : '';
        input.setCustomValidity(quantityError); seen.add(floor);
        if (floorError || quantityError) invalid = true;
        else if (valid) floors[floor - 1] = departments;
    }
    return invalid || floors.reduce((sum, value) => sum + value, 0) > 10000 ? [] : floors;
}

function communityPreviewUnits() {
    const type = document.getElementById('communityType').value;
    const units = [];
    if (type === 'houses') {
        const count = Number(document.getElementById('communityUnitCount').value);
        if (!Number.isInteger(count) || count < 1 || count > 10000) return [];
        for (let number = 1; number <= count; number++) units.push({ value: `house:${number}`, label: String(number) });
    } else if (type === 'building') {
        const building = document.getElementById('communityBuildingName').value.trim();
        const floors = communityFloorCounts();
        if (!building || !floors.length) return [];
        floors.forEach((count, index) => {
            for (let number = 1; number <= count; number++) units.push({ value: `floor:${index + 1}:department:${number}`, label: `Edificio ${building} · Piso ${index + 1} · Departamento ${number}` });
        });
    }
    return units;
}

function renderCommunityMappings() {
    const floors = Number(document.getElementById('communityFloorCount').value);
    document.getElementById('addCommunityFloorOverride').disabled = !Number.isInteger(floors) || floors < 1 || floors > 200 || document.querySelectorAll('.community-floor-override').length >= floors;
    const previous = new Map([...document.querySelectorAll('[data-property-mapping]')].map(select => [select.dataset.propertyMapping, select.value]));
    const units = communityPreviewUnits();
    document.getElementById('communityPreview').textContent = units.length ? communityFormMode === 'current'
        ? `${units.length} unidades en el catálogo propuesto. No se crearán personas ni cobros.`
        : `${units.length} posiciones previstas. Este registro no crea inventario físico, personas ni cobros.` : 'Complete las cantidades para preparar las opciones del catálogo.';
    const container = document.getElementById('communityMappingRows'); container.replaceChildren();
    const legacy = communityFormMode === 'current' ? communityState?.legacy_units || [] : [];
    document.getElementById('communityMappings').hidden = !legacy.length;
    for (const unit of legacy) {
        const row = document.createElement('div'); row.className = 'community-mapping';
        const label = document.createElement('label'); label.innerHTML = UnitStates.reference(unit)+escapeHtml(`${unit.is_test?' [PRUEBA]':''}${unit.owner_name?' — '+unit.owner_name:''}`);
        const select = document.createElement('select'); select.className = 'form-input'; select.dataset.propertyMapping = unit.id; select.required = true;
        select.id = `mapping-${unit.id}`; label.htmlFor = select.id;
        FormSelects.populate(select, units, previous.get(unit.id)); row.append(label, select); container.appendChild(row);
    }
}

async function saveCommunityForm(event) {
    event.preventDefault(); if (communitySaving || communityLoading || !communityCurrentReady) return;
    const units = communityPreviewUnits();
    if (!units.length) { document.getElementById('communityError').textContent = 'Revise las cantidades y el tipo de comunidad'; return; }
    const type = document.getElementById('communityType').value;
    const data = { name: document.getElementById('communityName').value.trim(), type };
    if (communityFormMode === 'current') data.assignments = [...document.querySelectorAll('[data-property-mapping]')].map(select => ({ property_id: select.dataset.propertyMapping, unit_key: select.value }));
    if (type === 'houses') data.unit_count = Number(document.getElementById('communityUnitCount').value);
    else { data.building_name = document.getElementById('communityBuildingName').value.trim(); data.floor_counts = communityFloorCounts(); }
    const mode = communityFormMode;
    communitySaving = true; updateCommunityButtons(); document.getElementById('communityError').textContent = '';
    clearCommunityFeedback(); let savedRecord = null;
    try {
        const response = mode === 'current' ? await api.saveCommunity(data) : mode === 'new' ? await api.createCommunity(data) : await api.updateCommunityRegistration(registeredCommunityId, data);
        savedRecord = response.data.community;
        const ready = mode === 'current' || savedRecord.isolation_ready === true;
        const title = mode === 'current' ? 'Configuración guardada correctamente' : 'Comunidad guardada correctamente';
        showCommunityFeedback({ title, message: 'Los datos quedaron guardados. Actualizando el listado y el selector de comunidades...', record: savedRecord, ready, toast: true });
        const refreshed = await refreshCommunityViews(mode === 'current' ? '' : savedRecord.id);
        document.getElementById('communityStatus').textContent = !refreshed.complete ? 'Cambios guardados; no se pudo actualizar toda la vista. Use Recargar datos guardados.' : mode === 'current'
            ? 'Configuración guardada. El catálogo y sus límites están habilitados.' : 'Comunidad registrada. Su operación está pendiente; la comunidad en uso no cambió.';
        const message = !refreshed.complete ? `La comunidad «${savedRecord.name}» quedó guardada. No se pudo actualizar toda la vista o el selector; use Recargar datos guardados, sin volver a crear el registro.`
            : ready ? `La configuración de «${savedRecord.name}» quedó guardada.`
                : AppAuth.isolationReady ? `«${savedRecord.name}» quedó guardada. Figura como pendiente de preparar; use Preparar para trabajar para habilitarla sin copiar datos ni generar cobros o cuentas.`
                    : `«${savedRecord.name}» quedó guardada con operación pendiente. La instalación requiere la actualización de aislamiento para habilitarla.`;
        showCommunityFeedback({ title, message, state: refreshed.complete ? 'success' : 'warning', record: savedRecord, ready });
    } catch (error) {
        const message = savedRecord ? 'Los datos quedaron guardados, pero no se pudo actualizar la vista. Recargue el listado antes de volver a guardar.' : error.message || 'No se pudo confirmar el guardado; recargue el listado antes de reintentar.';
        document.getElementById('communityError').textContent = message;
        showCommunityFeedback({ title: savedRecord ? 'Guardado confirmado; vista pendiente de actualizar' : 'No se pudo confirmar el guardado', message, state: savedRecord ? 'warning' : 'error', record: savedRecord, toast: !savedRecord });
    }
    finally { communitySaving = false; updateCommunityButtons(); }
}
