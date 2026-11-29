// Browsing state is tab-local. Selections outlive a page, never the account form.
let managedDirectory = { total: 0, active_total: 0, page: 1, page_size: 20 };
let managedUnitDirectory = { total: 0, page: 1, page_size: 12 };
let managedUserQuery = { page: 1, page_size: 20, search: '', status: '' };
let managedUnitQuery = { page: 1, page_size: 12, search: '', tower: '', floor: '', state: '' };
let managedCommunityQuery = { page: 1, search: '' };
let managedCommunityCount = 0;
let managedSelectedUnitPage = 1;
const managedSelections = { managedCommunities: new Set(), managedProperties: new Set() };
const managedUnitCache = new Map();
let managedDetachedAccount = null;
let managedAccountQueryPending = false;
let managedAccountQueryActive = false;
let managedUnitReadEnabled = false;
const managedAccount = id => (managedDetachedAccount?.id === id ? managedDetachedAccount : null) || managedUsers.find(row => row.id === id) || (managedBaseline?.id === id ? managedBaseline : null);

function managedChoiceIds(id) {
    const selected = managedSelections[id];
    for (const input of document.querySelectorAll('#' + id + ' input')) input.checked ? selected.add(input.value) : selected.delete(input.value);
    return [...selected];
}
function managedPageValid(page, size) {
    return page && Array.isArray(page.items) && Number.isSafeInteger(page.total) && page.total >= page.items.length
        && Number.isSafeInteger(page.page) && page.page >= 1 && page.page_size === size && page.items.length <= size;
}
function managedRouteAccount() {
    const values = new URLSearchParams(location.search).getAll('edit');
    return values.length === 1 && managedUuid(values[0]) ? values[0] : '';
}
function managedDirectoryUrl() { return '/users/directory?' + new URLSearchParams(managedUserQuery); }
function managedUnitOptionsUrl(account = managedBaseline?.id || managedRouteAccount()) {
    const query = new URLSearchParams(managedUnitQuery);
    if (account) query.set('profile_id', account);
    return '/users/assignment-options?' + query;
}
function managedRememberUnits(rows, selected) {
    const retain = new Set([...selected, ...rows.map(row => row.id)]);
    for (const id of managedUnitCache.keys()) if (!retain.has(id)) managedUnitCache.delete(id);
    for (const row of rows) managedUnitCache.set(row.id, row);
}
function managedBrowseReady() { return !managedAction && managedDataState !== 'loading' && !managedSessionInvalid; }
function managedAccountUnitScope(account) {
    if (!AppAuth.isolationReady) return true;
    if (!AppAuth.communityId) return false;
    const role = account ? account.role : managedEl('managedRole').value;
    const communities = account ? (account.communities || []).map(row => row.id) : managedIds('managedCommunities');
    return role === 'super_admin' || communities.includes(AppAuth.communityId);
}
function managedAccountScopeChanged() {
    updateManagedCommunityFields();
    if (managedAccountQueryActive && managedBrowseReady() && managedAccountUnitScope() !== managedUnitReadEnabled) void loadManagedUsers();
}
function applyManagedAccountQuery(query) {
    if (!managedBrowseReady()) return;
    if (managedAttemptKey || managedResetPending || managedEl('resetPasswordDialog').open) {
        managedNotice('warning', 'Revise el intento pendiente o cierre el diálogo de contraseña antes de cambiar la búsqueda.'); return;
    }
    if (managedHasDraft() && !confirm('Cambiar la búsqueda cerrará la ficha actual y descartará sus cambios no guardados. ¿Continuar?')) {
        managedEl('managedUsersSearch').value = managedUserQuery.search; managedEl('managedUsersStatus').value = managedUserQuery.status; return;
    }
    managedUserQuery = query; managedAccountQueryActive = !!(query.search || query.status); managedAccountQueryPending = true; managedRouteHandled = true;
    managedUnitQuery = { page: 1, page_size: 12, search: '', tower: '', floor: '', state: '' }; managedCommunityQuery = { page: 1, search: '' };
    managedUsers = []; managedProperties = []; managedUnitCache.clear(); managedHasSnapshot = false; managedUnitReadEnabled = false;
    managedDirectory = { total: 0, active_total: 0, page: query.page, page_size: 20 }; managedUnitDirectory = { total: 0, page: 1, page_size: 12 };
    clearManagedUserForm(); managedEl('managedUserEditor').hidden = true; managedNotice('idle', ''); renderManagedUsers();
    void loadManagedUsers();
}
function setupManagedBrowsing() {
    const populateStates=()=>FormSelects.populate('managedUnitState',[...UnitStates.occupancy,...UnitStates.commercial,{value:'active',label:'Habilitada'},{value:'inactive',label:'Inhabilitada'},{value:'unassigned_owner',label:'Sin propietario registrado (primera asignación)'}],managedUnitQuery.state);
    void AppAuth.ready.then(populateStates);
    managedEl('managedUsersFilterForm').addEventListener('submit', event => {
        event.preventDefault();
        applyManagedAccountQuery({ ...managedUserQuery, page: 1, search: managedEl('managedUsersSearch').value.trim(), status: managedEl('managedUsersStatus').value });
    });
    managedEl('managedUsersClear').addEventListener('click', () => {
        applyManagedAccountQuery({ page: 1, page_size: 20, search: '', status: '' });
        managedEl('managedUsersSearch').value = managedUserQuery.search; managedEl('managedUsersStatus').value = managedUserQuery.status;
    });
    for (const [id, delta] of [['managedUsersPrev', -1], ['managedUsersNext', 1]]) managedEl(id).addEventListener('click', () => {
        applyManagedAccountQuery({ ...managedUserQuery, page: Math.max(1, managedDirectory.page + delta) });
    });
    const filterUnits = () => {
        if (!managedBrowseReady()) return;
        if (!managedEl('managedUnitFloor').reportValidity()) return;
        managedUnitQuery = { ...managedUnitQuery, page: 1, search: managedEl('managedUnitSearch').value.trim(), tower: managedEl('managedUnitTower').value.trim(), floor: managedEl('managedUnitFloor').value.trim(), state: managedEl('managedUnitState').value };
        void loadManagedUsers();
    };
    managedEl('managedUnitsFilter').addEventListener('click', filterUnits);
    for (const id of ['managedUnitSearch', 'managedUnitTower', 'managedUnitFloor']) managedEl(id).addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); filterUnits(); }
    });
    managedEl('managedUnitsClear').addEventListener('click', () => {
        if (!managedBrowseReady()) return;
        for (const id of ['managedUnitSearch', 'managedUnitTower', 'managedUnitFloor','managedUnitState']) managedEl(id).value = '';
        managedUnitQuery = { page: 1, page_size: 12, search: '', tower: '', floor: '', state: '' }; void loadManagedUsers();
    });
    for (const [id, delta] of [['managedUnitsPrev', -1], ['managedUnitsNext', 1]]) managedEl(id).addEventListener('click', () => {
        if (!managedBrowseReady()) return; managedUnitQuery.page = Math.max(1, managedUnitDirectory.page + delta); void loadManagedUsers();
    });
    const filterCommunities = () => {
        managedChoiceIds('managedCommunities'); managedCommunityQuery = { page: 1, search: managedSearchKey(managedEl('managedCommunitySearch').value) };
        renderManagedCommunities(); updateManagedCommunityFields();
    };
    managedEl('managedCommunitiesFilter').addEventListener('click', filterCommunities);
    managedEl('managedCommunitySearch').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); filterCommunities(); } });
    for (const [id, delta] of [['managedCommunitiesPrev', -1], ['managedCommunitiesNext', 1]]) managedEl(id).addEventListener('click', () => {
        managedChoiceIds('managedCommunities'); managedCommunityQuery.page = Math.max(1, managedCommunityQuery.page + delta); renderManagedCommunities(); updateManagedCommunityFields();
    });
    for (const [id, delta] of [['managedSelectedUnitsPrev', -1], ['managedSelectedUnitsNext', 1]]) managedEl(id).addEventListener('click', () => {
        managedSelectedUnitPage = Math.max(1, managedSelectedUnitPage + delta); renderManagedSelectedUnits();
    });
}
function managedPageControls(prefix, page, available = true) {
    const pages = Math.max(1, Math.ceil(page.total / page.page_size));
    managedEl(prefix + 'Page').textContent = `Página ${page.page} de ${pages} · ${page.total} resultado(s)`;
    managedEl(prefix + 'Prev').disabled = !available || page.page <= 1;
    managedEl(prefix + 'Next').disabled = !available || page.page * page.page_size >= page.total;
}
function updateManagedBrowseControls() {
    const available = managedDataState === 'ready' && !managedAction && !managedSessionInvalid;
    managedPageControls('managedUsers', managedDirectory, available);
    managedPageControls('managedUnits', managedUnitDirectory, available && (!AppAuth.isolationReady || !!AppAuth.communityId));
    managedPageControls('managedCommunities', { page: managedCommunityQuery.page, page_size: 10, total: managedCommunityCount }, available);
    for (const input of managedEl('managedUsersFilterForm').elements) input.disabled = !managedBrowseReady();
    for (const button of managedEl('managedAccountActions').querySelectorAll('button')) button.disabled = !managedCanAct() || !!managedAttemptKey || button.dataset.unavailable === 'true';
}
function renderManagedCommunities() {
    const communities = new Map(AppAuth.communities.map(row => [row.id, { ...row, label: row.name }]));
    for (const row of managedBaseline?.communities || []) if (!communities.has(row.id)) communities.set(row.id, { ...row, label: row.name + ' — asignación actual no disponible' });
    const rows = [...communities.values()].filter(row => managedSearchKey(row.label).includes(managedCommunityQuery.search)).sort((a, b) => managedCollator.compare(a.label, b.label));
    managedCommunityCount = rows.length;
    managedCommunityQuery.page = Math.min(managedCommunityQuery.page, Math.max(1, Math.ceil(rows.length / 10)));
    const container = managedEl('managedCommunities'); container.replaceChildren();
    for (const row of rows.slice((managedCommunityQuery.page - 1) * 10, managedCommunityQuery.page * 10)) {
        const label = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.value = row.id;
        input.checked = managedSelections.managedCommunities.has(row.id); label.append(input, document.createTextNode(row.label)); container.append(label);
    }
    if (!rows.length) container.textContent = communities.size ? 'No hay comunidades que coincidan con la búsqueda.' : 'No hay comunidades preparadas. Configure o prepare una desde Administrar comunidades.';
    managedPageControls('managedCommunities', { page: managedCommunityQuery.page, page_size: 10, total: rows.length }, !managedAction);
}
function renderManagedPropertyPage() {
    const container = managedEl('managedProperties'); container.replaceChildren();
    for (const row of managedProperties) container.append(managedUnitCard(row, [...managedSelections.managedProperties], managedBaseline));
    if (!managedProperties.length) container.textContent = AppAuth.isolationReady && !AppAuth.communityId ? 'Seleccione una comunidad de trabajo para consultar sus unidades.'
        : managedAccountQueryActive && !managedAccountUnitScope() ? 'Esta cuenta no tiene autorizada la comunidad de trabajo. Seleccione una comunidad autorizada o prepare explícitamente una nueva autorización.' : 'No hay unidades que coincidan con los filtros.';
}
function renderManagedSelectedUnits() {
    const selected = [...managedSelections.managedProperties].map(id => managedUnitCache.get(id) || managedBaseline?.properties.find(row => row.id === id) || { id, unit_number: 'Referencia no disponible' })
        .sort((a, b) => managedCollator.compare(a.unit_number, b.unit_number));
    managedSelectedUnitPage = Math.min(managedSelectedUnitPage, Math.max(1, Math.ceil(selected.length / 10)));
    const container = managedEl('managedSelectedUnits'); container.replaceChildren();
    for (const row of selected.slice((managedSelectedUnitPage - 1) * 10, managedSelectedUnitPage * 10)) {
        const item = document.createElement('li'), text = document.createElement('span'), remove = document.createElement('button');
        text.innerHTML = UnitStates.reference(row,'Unidad '+row.unit_number); remove.type = 'button'; remove.textContent = 'Retirar selección';
        remove.disabled=!!managedAction||!managedAccountUnitScope();
        remove.addEventListener('click', () => {
            if (managedAction) return;
            managedSelections.managedProperties.delete(row.id);
            const input = [...managedEl('managedProperties').querySelectorAll('input')].find(input => input.value === row.id); if (input) input.checked = false;
            updateManagedUnitSelection();
        });
        item.append(text, remove); container.append(item);
    }
    if (!selected.length) { const item = document.createElement('li'); item.textContent = 'Sin unidades seleccionadas.'; container.append(item); }
    managedPageControls('managedSelectedUnits', { page: managedSelectedUnitPage, page_size: 10, total: selected.length }, !managedAction);
}
function renderManagedAccountActions() {
    const panel = managedEl('managedAccountActions'), container = managedEl('managedAccountActionButtons'); container.replaceChildren();
    const user = managedBaseline ? managedAccount(managedBaseline.id) : null; panel.hidden = !user;
    if (!user) return;
    const button = (label, action, unavailable = false) => {
        const control = document.createElement('button'); control.type = 'button'; control.textContent = label; control.dataset.unavailable = String(unavailable);
        control.addEventListener('click', action); container.append(control);
    };
    button('Restablecer contraseña', () => openManagedPasswordReset(user.id));
    if (user.active) button('Desactivar cuenta', () => setManagedAccountActive(user.id, false));
    else if (user.registration_source !== 'self' || user.email_verified_at) button('Activar cuenta', () => setManagedAccountActive(user.id, true));
    else if (!user.disabled_at) button('Suspender confirmación', () => setManagedAccountActive(user.id, false));
    if (user.registration_source === 'self' && !user.email_verified_at && user.disabled_at) button('Permitir confirmación de correo', () => allowManagedVerification(user.id));
    if (user.registration_source === 'self' && user.role === 'user' && user.role_request_status === 'pending' && ['treasurer', 'secretary'].includes(user.requested_role)) {
        button('Aprobar ' + managedRoleLabels[user.requested_role], () => decideManagedRole(user.id, true), !user.email_verified_at || !user.active || !!user.disabled_at);
        button('Rechazar cargo', () => decideManagedRole(user.id, false));
    }
}
