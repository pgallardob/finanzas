// Account credentials stay in the form/request only; storage holds opaque keys.
let managedUsers = [];
let managedProperties = [];
let managedRoles = [];
let managedDataState = 'idle';
let managedDataScope = null;
let managedLoadFlight = null;
let managedAction = null;
let managedBaseline = null;
let managedAttemptKey = '';
let managedResetKey = '';
let managedResetVersion = '';
let managedResetPending = false;
let managedSessionInvalid = false;
let managedHasSnapshot = false;
let managedRouteHandled = false;
const managedEl = id => document.getElementById(id);
const managedCollator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
const managedRoleLabels = { super_admin: 'Superadministrador', community_admin: 'Administrador de comunidad', treasurer: 'Tesorero', secretary: 'Secretario', user: 'Usuario' };
const managedIds = id => managedChoiceIds(id);
const managedSameIds = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const managedUuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const managedSearchKey = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-CL').trim();
const managedAccountState = user => user.disabled_at ? 'Suspendida' : user.active ? 'Activa' : 'Inactiva';

document.addEventListener('DOMContentLoaded', () => {
    managedEl('userForm').addEventListener('submit', saveManagedUser);
    managedEl('cancelUserEdit').addEventListener('click', resetUserForm);
    managedEl('resetPasswordForm').addEventListener('submit', resetManagedPassword);
    managedEl('cancelPasswordReset').addEventListener('click', closeManagedPasswordReset);
    managedEl('resetPasswordDialog').addEventListener('cancel', event => { event.preventDefault(); closeManagedPasswordReset(); });
    managedEl('resetPasswordDialog').addEventListener('close', () => {
        managedEl('resetPasswordForm').reset(); managedEl('resetUserId').value = ''; managedResetKey = ''; managedResetVersion = ''; managedResetPending = false;
        managedEl('resetPasswordAccount').textContent = ''; managedEl('resetPasswordError').textContent = ''; managedEl('reviewPasswordAttemptBtn').hidden = true;
    });
    managedEl('managedRole').addEventListener('change', managedAccountScopeChanged);
    managedEl('managedCommunities').addEventListener('change', managedAccountScopeChanged);
    managedEl('managedProperties').addEventListener('change', updateManagedUnitSelection);
    setupManagedBrowsing();
    document.addEventListener('unit-state-changed',()=>{if(managedBrowseReady())void loadManagedUsers();});
    managedEl('openNewManagedUserBtn').addEventListener('click', () => {
        if (resetUserForm()) { managedEl('managedUserEditor').scrollIntoView({behavior:'smooth',block:'start'});managedEl('managedName').focus();if(!managedUnitReadEnabled)void loadManagedUsers(); }
    });
    const openPrivileges = () => { if (location.hash==='#rolePrivilegesPanel') managedEl('rolePrivilegesPanel').open=true; };
    document.querySelector('header a[href="#rolePrivilegesPanel"]').addEventListener('click',()=>{managedEl('rolePrivilegesPanel').open=true;});
    window.addEventListener('hashchange',openPrivileges);openPrivileges();
    managedEl('refreshManagedUsers').addEventListener('click', () => { if (!managedAction) void loadManagedUsers(true); });
    updateManagedControls(); void loadManagedUsers();
});
function managedNotice(state, message) { managedEl('userActionNotice').dataset.state = state; managedEl('userActionNotice').textContent = message; }
function managedDataNotice(state, message) { managedDataState = state; managedEl('usersDataNotice').dataset.state = state; managedEl('usersDataNotice').textContent = message; updateManagedControls();updateManagedDirectorySummary(); }
function managedDraft() {
    return { id: managedEl('managedUserId').value, full_name: managedEl('managedName').value.trim(), email: managedEl('managedEmail').value.trim().toLowerCase(),
        username: managedEl('managedUsername').value.trim().toLowerCase(),
        role: managedEl('managedRole').value, active: managedEl('managedActive').checked, community_ids: managedIds('managedCommunities'), property_ids: managedIds('managedProperties') };
}
function managedHasDraft() {
    const draft = managedDraft(); const base = managedBaseline || { full_name: '', email: '', username: '', role: '', active: true, community_ids: [], property_ids: [] };
    return ['full_name', 'email', 'username', 'role', 'active'].some(key => draft[key] !== base[key]) || !managedSameIds(draft.community_ids, base.community_ids)
        || !managedSameIds(draft.property_ids, base.property_ids) || !!managedEl('managedPassword').value;
}
function managedCanAct() { return !managedSessionInvalid && !managedAction && managedDataState === 'ready' && managedDataScope === AppAuth.communityId && AppAuth.user?.role === 'super_admin'; }
function updateManagedControls() {
    const busy = !!managedAction;
    for (const element of document.querySelectorAll('#userForm input,#userForm select,#userForm button,#resetPasswordForm input,#resetPasswordForm button')) element.disabled = busy || element.dataset.unavailable==='true'&&!element.checked;
    managedEl('managedUsernameGroup').hidden = !AppAuth.user?.username;
    managedEl('managedUsername').disabled = busy || !AppAuth.user?.username;
    managedEl('managedRole').disabled = busy || !managedRoles.length;
    managedEl('saveManagedUserBtn').disabled = !managedCanAct();
    managedEl('saveManagedUserBtn').textContent = managedAction === 'save' ? 'Guardando...' : 'Guardar cuenta';
    managedEl('saveManagedPasswordBtn').textContent = managedAction === 'reset' ? 'Restableciendo...' : 'Restablecer';
    managedEl('refreshManagedUsers').disabled = busy;
    managedEl('openNewManagedUserBtn').disabled=busy||managedSessionInvalid||!!managedAttemptKey;
    managedEl('reviewUserAttemptBtn').hidden = !managedAttemptKey; managedEl('reviewUserAttemptBtn').disabled = busy;
    managedEl('reviewPasswordAttemptBtn').hidden = !managedResetPending;
    for (const button of document.querySelectorAll('#managedUsersBody button')) button.disabled = !managedCanAct() || !!managedAttemptKey || button.dataset.unavailable === 'true';
    managedEl('userForm').setAttribute('aria-busy', String(busy)); updateManagedCommunityFields();
    updateManagedBrowseControls();
    window.RolePrivileges?.syncControls();
}
function managedBusy(action) { managedAction = action; if (action) AppAuth.beginWrite(); else AppAuth.endWrite(); updateManagedControls(); }
function updateManagedCommunityFields() {
    const global = managedEl('managedRole').value === 'super_admin';
    managedEl('managedCommunitiesGroup').hidden = !AppAuth.isolationReady;
    managedEl('managedCommunitiesGroup').disabled = !!managedAction || global || managedDataState !== 'ready';
    const granted = managedIds('managedCommunities').includes(AppAuth.communityId);
    const allowed = !AppAuth.isolationReady || !!AppAuth.communityId && (global || granted);
    managedEl('managedPropertiesGroup').disabled = !!managedAction || managedDataState !== 'ready';
    const name=AppAuth.communities.find(row=>row.id===AppAuth.communityId)?.name||'la comunidad de trabajo';
    managedEl('managedUnitScopeHelp').textContent = AppAuth.isolationReady&&!AppAuth.communityId
        ? 'Seleccione una Comunidad de trabajo en la barra superior para consultar el estado de sus unidades. Marcar una comunidad aquí no guarda ni cambia esa selección de trabajo.'
        : managedAccountQueryActive&&managedBaseline&&!allowed ? `La cuenta seleccionada no tiene autorizada ${name}. Elija una de sus comunidades en la barra de trabajo o marque esta comunidad para preparar una nueva autorización, sin guardar automáticamente.`
            : allowed ? `Unidades de ${name}. Solo se modifican las asignaciones de esta comunidad al guardar; las referencias históricas pueden conservarse o retirarse.`
            : `Está consultando ${name}. Marque esta comunidad en Comunidades autorizadas para seleccionar unidades y confirme después con Guardar cuenta.`;
    managedEl('managedRoleHelp').textContent = global ? 'Superadministrador tiene acceso global a cuentas y comunidades de esta instalación. No se requieren asignaciones de comunidad.' : 'Seleccione expresamente el cargo y sus comunidades autorizadas. Los contactos y empleados permanecen separados.';
    updateManagedUnitSelection();
}
function updateManagedUnitSelection() {
    const checked=managedIds('managedProperties');
    for(const card of managedEl('managedProperties').querySelectorAll('[data-property-id]')){
        const input=card.querySelector('input');card.classList.toggle('is-selected',input.checked);
        input.disabled=!!managedAction||!managedAccountUnitScope()||input.dataset.unavailable==='true'&&!input.checked;
        if(input.dataset.unavailable==='true')card.querySelector('.managed-unit-warning').textContent=input.checked?'La unidad ya no está disponible. Retire esta selección antes de guardar.':'No disponible para una asignación nueva.';
    }
    managedEl('managedUnitSelectionSummary').textContent=AppAuth.isolationReady&&!AppAuth.communityId?'Sin comunidad de trabajo seleccionada.':`${checked.length} unidad(es) seleccionada(s). Seleccionar no guarda cambios.`;
    renderManagedSelectedUnits();
}
function managedUnitCard(row,selected,current) {
    const label=document.createElement('label');label.className='managed-unit-card';label.dataset.propertyId=row.id;
    const input=document.createElement('input');input.type='checkbox';input.value=row.id;input.checked=selected.includes(row.id);
    const existing=!!current?.properties?.some(property=>property.id===row.id),available=row.active===true&&!row.deleted_at&&!row.historyOnly;
    input.dataset.unavailable=String(!available&&!existing);input.disabled=!available&&!existing&&!input.checked;
    const content=document.createElement('div');content.className='managed-unit-copy';const title=document.createElement('strong');title.textContent='Unidad '+row.unit_number;content.append(title);
    const detail=(heading,value)=>{const line=document.createElement('p');line.textContent=heading+': '+value;content.append(line);};
    content.insertAdjacentHTML('beforeend',UnitStates.badges(row));
    const owner=row.owners;
    detail('Propietario registrado',owner?.full_name?owner.full_name+(row.owner_rut?' · RUT '+row.owner_rut:'')+(owner.active===false||owner.deleted_at?' · contacto archivado':''):row.owner_rut?'Referencia '+row.owner_rut:'Sin propietario registrado');
    detail('Arrendatario registrado',row.current_tenant?.full_name?row.current_tenant.full_name+(row.current_tenant.rut?' · RUT '+row.current_tenant.rut:''):'Sin arrendatario registrado');
    const others=(row.other_accounts||[]).filter(user=>user.id!==current?.id);
    detail('Asignaciones de otras cuentas',others.length?others.map(user=>(user.username||user.full_name)+' ('+managedAccountState(user)+(user.community_authorized===false?'; comunidad no autorizada':'')+')').join(', ')+(row.other_account_count>others.length?` · Total: ${row.other_account_count}`:''):'Sin otras cuentas individuales enlazadas');
    if(!available){const warning=document.createElement('p');warning.className='managed-unit-warning';warning.textContent=existing?'Asignación existente: puede conservarla o retirarla. No se ofrece como asignación nueva.':'No disponible para una asignación nueva.';content.append(warning);}
    if(AppAuth.can('properties.write')&&!row.historyOnly){const edit=document.createElement('button');edit.type='button';edit.className='managed-unit-state-action';edit.textContent='Cambiar estado';edit.setAttribute('aria-label','Cambiar estado de unidad '+row.unit_number);edit.addEventListener('click',()=>UnitStates.edit(row));content.append(edit);}
    label.append(input,content);return label;
}
function renderManagedChoices(draft = managedDraft()) {
    FormSelects.populate('managedRole', managedRoles.map(role => ({ value: role.code, label: managedRoleLabels[role.code] || 'Cargo sin descripción' })), draft.role);
    managedSelections.managedCommunities = new Set(draft.community_ids);
    managedSelections.managedProperties = new Set(draft.property_ids);
    renderManagedCommunities(); renderManagedPropertyPage(); renderManagedAccountActions();
    updateManagedControls();
}
function updateManagedDirectorySummary() {
    managedEl('managedUsersSummary').textContent=!managedHasSnapshot?'Listado aún no verificado.':`${managedDataState==='ready'?'Mostrando':'Última consulta'} ${managedUsers.length} de ${managedDirectory.total} resultado(s) · ${managedDirectory.active_total} cuenta(s) activa(s) en la instalación.`;
}
function renderManagedUsers() {
    managedEl('managedUsersBody').innerHTML = managedUsers.map(user => {
        const verified = !!user.email_verified_at;
        const pending = user.registration_source === 'self' && user.role === 'user' && user.role_request_status === 'pending' && ['treasurer', 'secretary'].includes(user.requested_role);
        const button = (label, call, unavailable = false) => `<button type="button" data-unavailable="${unavailable}" ${unavailable ? 'disabled' : ''} onclick="${call}">${escapeHtml(label)}</button>`;
        return `<tr data-user-id="${escapeHtml(user.id)}"><td>${escapeHtml(user.full_name)}${user.username ? `<div class="users-help">Usuario: ${escapeHtml(user.username)}</div>` : ''}</td><td>${escapeHtml(user.email)}</td><td>${escapeHtml(managedRoleLabels[user.role] || 'Cargo sin descripción')}</td>
            <td>${managedAccountState(user)}${user.must_change_password ? ' · Cambio de contraseña requerido' : ''}
            ${user.registration_source === 'self' ? `<div>${verified ? 'Correo confirmado' : 'Correo pendiente de confirmar'}</div>` : ''}
            ${pending ? `<div>Solicita: ${escapeHtml(managedRoleLabels[user.requested_role])} · Pendiente de aprobación</div>` : user.role_request_status === 'rejected' ? '<div>Solicitud de cargo rechazada</div>' : ''}</td>
            <td>${AppAuth.isolationReady && !AppAuth.communityId ? 'Seleccione una comunidad para consultar sus unidades asignadas.' : user.properties.slice(0,3).map(property => UnitStates.reference(managedUnitCache.get(property.id)||property)).join('') || 'Sin unidades asignadas'}${user.properties.length>3?` · ${user.properties.length} unidades en total`:''}
            ${AppAuth.isolationReady&&AppAuth.communityId&&user.role!=='super_admin'&&!(user.communities||[]).some(row=>row.id===AppAuth.communityId)?'<div class="users-help">Sin autorización activa de esta comunidad; los enlaces conservados no habilitan acceso.</div>':''}
            ${AppAuth.isolationReady ? `<div>Comunidades autorizadas: ${escapeHtml((user.communities || []).slice(0,3).map(row => row.name).sort(managedCollator.compare).join(', ') || (user.role === 'super_admin' ? 'Acceso global de superadministrador' : 'Ninguna'))}${(user.communities||[]).length>3?` · ${user.communities.length} en total`:''}</div>` : ''}</td>
            <td>${button('Editar', `editManagedUser(${jsArgument(user.id)})`)}</td></tr>`;
    }).join('') || `<tr><td colspan="6">${!managedHasSnapshot?'Listado aún no verificado.':'No hay cuentas que coincidan con esta página y sus filtros.'}</td></tr>`;
    updateManagedDirectorySummary();updateManagedControls();
}
function managedEditRoute(id) {
    const target=new URL(location.href);if(id)target.searchParams.set('edit',id);else target.searchParams.delete('edit');history.replaceState(null,'',target.pathname+target.search+target.hash);
}
async function restoreManagedEditRoute() {
    if(managedRouteHandled)return;managedRouteHandled=true;const values=new URLSearchParams(location.search).getAll('edit');
    if(values.length!==1||!managedUuid(values[0]))return;
    if(managedHasDraft()||managedAttemptKey){managedNotice('warning','Hay un borrador o intento pendiente. Revíselo antes de abrir la cuenta del enlace.');return;}
    if (!managedAccount(values[0])) {
        try { const response=await api.request('/users/'+values[0]); if(response.data?.id!==values[0]||!Array.isArray(response.data.properties))throw new Error('Cuenta no verificada');managedDetachedAccount=response.data; }
        catch(error){if([401,403].includes(error.responseStatus))clearManagedAccess();managedNotice('warning','La cuenta del enlace no está disponible en la consulta verificada.');return;}
    }
    const account=managedAccount(values[0]);
    if(account)populateManagedUser(account);else managedNotice('warning','La cuenta del enlace no está disponible en el listado verificado.');
}
async function loadManagedUsers(refresh = false) {
    if (managedSessionInvalid) return false;
    if (managedLoadFlight) return managedLoadFlight;
    managedDataNotice('loading', managedUsers.length ? 'Actualizando. El borrador se conserva y las acciones esperan la verificación.' : 'Consultando cuentas y opciones autorizadas...');
    const work = (async () => {
        try {
            await AppAuth.ready;
            if (AppAuth.user && managedEl('userName')) managedEl('userName').textContent = `${AppAuth.user.full_name} · ${managedRoleLabels[AppAuth.user.role] || 'Cuenta autenticada'}`;
            if (refresh) await AppAuth.refreshCommunities();
            const scope = AppAuth.communityId;
            const followingQuery=managedAccountQueryPending;
            const filtered=followingQuery?await api.request(managedDirectoryUrl()):null;
            if(followingQuery&&!managedPageValid(filtered.data,20))throw new Error('Resultado de búsqueda incompleto');
            const selected=followingQuery&&managedAccountQueryActive&&filtered.data.total===1?filtered.data.items[0]:null;
            const editingId=managedBaseline?.id;
            const readUnits=(!followingQuery||!!selected)&&(!AppAuth.isolationReady||!!scope)&&(!managedAccountQueryActive||managedAccountUnitScope(selected));
            const results = await Promise.allSettled([filtered?Promise.resolve(filtered):api.request(managedDirectoryUrl()), api.request('/users/roles'), readUnits?api.request(managedUnitOptionsUrl(selected?.id||editingId||managedRouteAccount())):Promise.resolve({ data: {items:[],total:0,page:1,page_size:12} }),editingId?api.request('/users/'+editingId):Promise.resolve({data:null})]);
            const failure = results.find(result => result.status === 'rejected'); if (failure) throw failure.reason;
            const [users, roles, properties, editing] = results.map(result => result.value);
            if (managedSessionInvalid) { const denied = new Error('La autorización para administrar cuentas dejó de estar vigente'); denied.responseStatus = 403; throw denied; }
            if (scope !== AppAuth.communityId) throw new Error('La comunidad cambió durante la consulta');
            if (!managedPageValid(users.data,20)||!managedPageValid(properties.data,12)||!Array.isArray(roles.data)||!Number.isSafeInteger(users.data.active_total)
                ||!users.data.items.every(row => managedUuid(row.id) && Array.isArray(row.properties)&&(!AppAuth.isolationReady||Array.isArray(row.communities)))
                || !properties.data.items.every(row=>managedUuid(row.id)&&typeof row.unit_number==='string'&&typeof row.active==='boolean'&&(!AppAuth.isolationReady||row.community_id===scope))
                ||editingId&&(editing.data?.id!==editingId||!Array.isArray(editing.data.properties))) throw new Error('Datos de cuentas incompletos');
            const draft = managedDraft(); managedUsers = users.data.items; managedRoles = roles.data; managedProperties = properties.data.items;managedDirectory=users.data;managedUnitDirectory=properties.data;managedDataScope = scope;managedHasSnapshot=true;
            managedRememberUnits(managedProperties,draft.property_ids);
            managedUnitReadEnabled=!!readUnits;
            if(editingId)managedDetachedAccount=editing.data;
            renderManagedUsers(); renderManagedChoices(draft);
            if (!draft.id) {
                managedAttemptKey = api.readOperationKey(await api.operationStorageKey('/users')) || '';
                if (managedAttemptKey) managedNotice('warning', 'Hay un intento de cuenta por confirmar. Revise el listado o reintente el mismo registro; no inicie otra cuenta con ese intento.');
            }
            if(followingQuery){
                managedAccountQueryPending=false;
                if(selected)populateManagedUser(selected);
                else managedNotice('idle',managedDirectory.total?'Seleccione Editar en una cuenta de los resultados.':'No se encontraron cuentas para esta búsqueda.');
            }else await restoreManagedEditRoute();
            if(managedSessionInvalid)return false;
            managedDataNotice('ready', `Consulta verificada: ${managedDirectory.total} cuenta(s) coinciden. Se muestran hasta 20 por página; actualizar conserva el borrador.`);return true;
        } catch (error) {
            if ([401, 403].includes(error.responseStatus) || managedDataScope !== null && managedDataScope !== AppAuth.communityId) {
                clearManagedAccess();
            }
            if (!managedUsers.length) managedEl('managedUsersBody').innerHTML = '<tr><td colspan="6">Información no disponible. Actualice para verificar las cuentas.</td></tr>';
            managedDataNotice('error', 'No se pudieron verificar las cuentas u opciones. El borrador se conserva, pero no se puede guardar ni cambiar permisos hasta actualizar.'); return false;
        }
    })();
    managedLoadFlight = work;
    try { return await work; } finally { if (managedLoadFlight === work) managedLoadFlight = null; }
}
function clearManagedAccess() {
    managedSessionInvalid = true; managedUsers = []; managedRoles = []; managedProperties = []; managedBaseline = null;managedHasSnapshot=false;managedUnitCache.clear();
    managedDirectory={total:0,active_total:0,page:1,page_size:20};managedUnitDirectory={total:0,page:1,page_size:12};
    managedUserQuery={page:1,page_size:20,search:'',status:''};managedUnitQuery={page:1,page_size:12,search:'',tower:'',floor:'',state:''};managedCommunityQuery={page:1,search:''};managedEl('managedUsersFilterForm').reset();
    managedAccountQueryActive=false;managedAccountQueryPending=false;managedUnitReadEnabled=false;
    clearManagedUserForm(); managedEl('managedCommunities').replaceChildren(); managedEl('managedProperties').replaceChildren();
    managedEl('managedUsersBody').innerHTML = '<tr><td colspan="6">Información no disponible. Vuelva a ingresar para verificar sus permisos.</td></tr>';
    if (managedEl('resetPasswordDialog').open) managedEl('resetPasswordDialog').close();
    window.RolePrivileges?.clearAccess();
    managedDataNotice('error', 'La autorización de administración dejó de estar vigente. No se pueden modificar cuentas ni privilegios.');
}
function clearManagedUserForm() {
    managedSelections.managedCommunities.clear();managedSelections.managedProperties.clear();managedSelectedUnitPage=1;managedDetachedAccount=null;
    managedEl('userForm').reset(); managedEl('managedUserId').value = ''; managedEl('managedRole').value = ''; managedBaseline = null;
    for(const [id,value] of [['managedUnitSearch',managedUnitQuery.search],['managedUnitTower',managedUnitQuery.tower],['managedUnitFloor',managedUnitQuery.floor],['managedUnitState',managedUnitQuery.state],['managedCommunitySearch',managedCommunityQuery.search]])managedEl(id).value=value;
    managedEl('managedPassword').value = ''; managedEl('managedPassword').required = true; managedEl('initialPasswordGroup').hidden = false;
    managedEl('userFormTitle').textContent = 'Nueva cuenta'; managedEl('managedEditingAccount').textContent='';managedEditRoute(null);managedEl('userFormError').textContent = ''; renderManagedChoices();
    managedEl('managedUserEditor').hidden=false;
}
function resetUserForm() {
    if (managedAction||managedSessionInvalid) return false;
    if (managedAttemptKey) { managedNotice('warning', 'Revise y confirme primero el intento pendiente. Cancelar no revierte una cuenta que pudo guardarse.'); return false; }
    if (managedHasDraft() && !confirm('¿Descartar únicamente los cambios no guardados de este formulario?')) return false;
    clearManagedUserForm(); managedNotice('idle', '');return true;
}
function editManagedUser(id) {
    if (!managedCanAct() || managedAttemptKey) return false;
    const user = managedAccount(id); if (!user) return false;
    if (managedHasDraft() && !confirm('¿Descartar el borrador actual para abrir esta cuenta?')) return false;
    populateManagedUser(user);managedEl('managedUserEditor').scrollIntoView({ behavior: 'smooth',block:'start' });
    if(!managedLoadFlight)void loadManagedUsers();
    return true;
}
function populateManagedUser(user) {
    const id=user.id;
    managedBaseline = { ...user, username: user.username || '', community_ids: (user.communities || []).map(row => row.id), property_ids: user.properties.map(row => row.id) };
    managedEl('managedUserId').value = id; managedEl('managedName').value = user.full_name; managedEl('managedEmail').value = user.email;
    managedEl('managedUsername').value = user.username || '';
    managedEl('managedActive').checked = user.active; managedEl('managedPassword').value = ''; managedEl('managedPassword').required = false;
    managedEl('initialPasswordGroup').hidden = true; managedEl('userFormTitle').textContent = 'Editar cuenta'; managedEl('userFormError').textContent = '';
    const communities=user.communities||[];
    const communitySummary=user.role==='super_admin'?'Acceso global de superadministrador':(communities.slice(0,3).map(row=>row.name).join(', ')||'Ninguna')+(communities.length>3?` · ${communities.length} en total`:'');
    managedEl('managedEditingAccount').textContent='Cuenta seleccionada: '+(user.username||user.full_name)+' · '+user.full_name+' · Comunidades autorizadas: '+communitySummary;managedEditRoute(id);
    managedSelectedUnitPage=1;renderManagedChoices({ ...managedBaseline, id });managedEl('managedUserEditor').hidden=false;
}
async function acknowledgeManagedAttempt() {
    if (managedAction || !managedAttemptKey || !confirm('Confirme que revisó el listado y el resultado de este intento. Solo se descartará la clave del navegador; no se elimina, modifica ni restablece ninguna cuenta.')) return;
    if (!await api.acknowledgeOperation('/users', managedAttemptKey)) { managedNotice('error', 'No se pudo descartar el intento del navegador. No se modificaron cuentas.'); return; }
    managedAttemptKey = ''; clearManagedUserForm(); managedNotice('success', 'Intento dado por revisado. Los datos del servidor no se modificaron.');
}
async function saveManagedUser(event) {
    event?.preventDefault();
    if (!managedCanAct() || managedEl('managedUserEditor').hidden || managedEl('resetPasswordDialog').open || !managedEl('userForm').reportValidity()) return;
    const draft = managedDraft(); const data = {};
    if (draft.id && managedBaseline?.id !== draft.id) { managedNotice('error', 'Abra la cuenta desde el listado verificado antes de editarla.'); return; }
    for (const key of ['full_name', 'email', 'role', 'active']) if (!draft.id || draft[key] !== managedBaseline?.[key]) data[key] = draft[key];
    if (AppAuth.user?.username && (draft.id ? draft.username !== managedBaseline?.username : !!draft.username)) data.username = draft.username;
    const enablingAdministrator = draft.role === 'community_admin' && draft.active && (managedBaseline?.role !== 'community_admin' || !managedBaseline.active);
    if (AppAuth.isolationReady && (!draft.id || enablingAdministrator || !managedSameIds(draft.role === 'super_admin' ? [] : draft.community_ids, managedBaseline.community_ids))) data.community_ids = draft.role === 'super_admin' ? [] : draft.community_ids;
    const unitScope = !AppAuth.isolationReady || AppAuth.communityId && (draft.role === 'super_admin' || draft.community_ids.includes(AppAuth.communityId));
    if (unitScope && (!draft.id || !managedSameIds(draft.property_ids, managedBaseline.property_ids))) data.property_ids = draft.property_ids;
    if(data.property_ids?.some(id=>!managedBaseline?.property_ids?.includes(id)&&!(managedUnitCache.get(id)?.active&&!managedUnitCache.get(id)?.deleted_at))){
        managedEl('userFormError').textContent='No se puede crear una asignación para una unidad inactiva o no verificada. Actualice las opciones.';managedNotice('error','Revise las unidades seleccionadas antes de guardar.');return;
    }
    if (!draft.id) data.password = managedEl('managedPassword').value;
    if (draft.id && !Object.keys(data).length) { managedNotice('success', 'No hay cambios para guardar. La cuenta y sus permisos se conservaron.'); return; }
    if (data.role === 'super_admin' && !confirm('Este cargo concede acceso global de superadministrador. ¿Confirmar esta autorización?')) return;
    managedBusy('save'); managedEl('userFormError').textContent = ''; let submitted = false;
    try {
        if (!draft.id) managedAttemptKey = await api.getOperationKey('/users');
        submitted = true;
        await api.request(draft.id ? '/users/' + draft.id : '/users', { method: draft.id ? 'PUT' : 'POST', body: JSON.stringify(data), ...(!draft.id ? { idempotencyKey: managedAttemptKey } : {}) });
        managedAttemptKey = ''; clearManagedUserForm(); managedNotice('success', 'Cuenta guardada. No se crearon contactos ni empleados y las otras comunidades conservan sus datos.');
        if (draft.id === AppAuth.user?.id && (data.role && data.role !== AppAuth.user.role || data.email && data.email !== AppAuth.user.email || data.username && data.username !== AppAuth.user.username || data.active === false)) { location.replace('/login.html'); return; }
        const refreshed = await loadManagedUsers();
        if (!refreshed) managedNotice('success', 'Cuenta guardada. Falló la actualización del listado; use Actualizar cuentas. No repita la creación.');
    } catch (error) {
        managedEl('userFormError').textContent = error.message;
        managedNotice(submitted ? 'warning' : 'error', submitted ? 'El intento no quedó confirmado en pantalla. Revise las cuentas o reintente los mismos datos; no repita con otra cuenta ni otra clave. ' + error.message : error.message);
    } finally { managedBusy(null); }
}
function openManagedPasswordReset(id) {
    if (!managedCanAct() || managedAttemptKey || managedEl('resetPasswordDialog').open) return;
    const user = managedAccount(id); if (!user) return;
    managedEl('resetPasswordForm').reset(); managedEl('resetUserId').value = id; managedResetVersion = user.credential_version; managedResetPending = false;
    managedEl('resetPasswordAccount').textContent = `${user.full_name} — ${user.email}`; managedEl('resetPasswordError').textContent = '';
    managedEl('resetPasswordDialog').showModal(); managedEl('resetTemporaryPassword').focus();
    void api.operationStorageKey('/users/' + id + '/reset-password').then(storageKey => {
        if (managedAction || !managedEl('resetPasswordDialog').open || managedEl('resetUserId').value !== id) return;
        managedResetKey = api.readOperationKey(storageKey) || ''; managedResetPending = !!managedResetKey;
        if (managedResetPending) managedEl('resetPasswordError').textContent = 'Existe un intento sin confirmar. Reintente con la misma contraseña temporal o dé el intento por revisado después de comprobar su resultado.';
        updateManagedControls();
    });
}
function closeManagedPasswordReset() {
    if (managedAction) return;
    if (managedResetPending && !confirm('El restablecimiento pudo haberse guardado. Cerrar no lo revierte; la clave del intento se conservará para revisarlo después. ¿Cerrar y borrar la contraseña del formulario?')) return;
    managedEl('resetPasswordDialog').close();
}
async function acknowledgeManagedResetAttempt() {
    if (managedAction || !managedResetPending || !confirm('Confirme que revisó este restablecimiento. Solo se descartará su intento del navegador; no se cambiará otra vez la contraseña.')) return;
    const endpoint = '/users/' + managedEl('resetUserId').value + '/reset-password';
    if (!await api.acknowledgeOperation(endpoint, managedResetKey)) { managedEl('resetPasswordError').textContent = 'No se pudo descartar la clave del navegador.'; return; }
    managedResetKey = ''; managedResetPending = false; managedEl('resetPasswordDialog').close(); managedNotice('success', 'Intento de restablecimiento dado por revisado. No se modificaron credenciales.');
}
async function resetManagedPassword(event) {
    event?.preventDefault();
    if (!managedCanAct() || !managedEl('resetPasswordForm').reportValidity()) return;
    const id = managedEl('resetUserId').value; if (!managedAccount(id)) return;
    if (id === AppAuth.user?.id && !confirm('Restablecer su propia contraseña cerrará esta sesión. ¿Continuar?')) return;
    managedBusy('reset'); const endpoint = '/users/' + id + '/reset-password';
    try {
        managedResetKey = await api.getOperationKey(endpoint);
        await api.request(endpoint, { method: 'POST', idempotencyKey: managedResetKey, body: JSON.stringify({ password: managedEl('resetTemporaryPassword').value, expected_credential_version: managedResetVersion }) });
        managedResetPending = false; managedEl('resetPasswordDialog').close(); managedEl('resetTemporaryPassword').value = '';
        managedNotice('success', 'Contraseña restablecida; comuníquela por un canal seguro. No se envió por correo.');
        PasswordFeedback.show('Contraseña restablecida con éxito. La cuenta deberá cambiarla al ingresar.');
        if (id === AppAuth.user?.id) { clearManagedAccess(); PasswordFeedback.redirectAfterReset(); return; }
        if (!await loadManagedUsers()) managedNotice('success', 'Contraseña restablecida. Falló el refresco del listado; actualice sin repetir el restablecimiento.');
    } catch (error) {
        managedResetPending = !!managedResetKey;
        managedEl('resetPasswordError').textContent = 'No se confirmó este intento. Revise su resultado antes de usar otra contraseña o iniciar otro intento. ' + error.message;
        PasswordFeedback.show(managedEl('resetPasswordError').textContent, 'error');
    } finally { managedBusy(null); }
}
async function managedAccountAction(id, endpoint, question, message, options = { method: 'POST' }) {
    if (!managedCanAct() || managedAttemptKey || !managedAccount(id) || !confirm(question)) return;
    managedBusy('account-action');
    try {
        await api.request(endpoint, options); managedNotice('success', message);
        if (id === AppAuth.user?.id && options.method === 'PUT') { location.replace('/login.html'); return; }
        if (!await loadManagedUsers()) managedNotice('success', message + ' No se pudo actualizar el listado; actualice sin repetir la acción.');
    } catch (error) { managedNotice('error', 'No se pudo confirmar la acción. Actualice y revise la cuenta antes de reintentar. ' + error.message); }
    finally { managedBusy(null); }
}
function decideManagedRole(id, approve) {
    return managedAccountAction(id, '/users/' + id + '/' + (approve ? 'approve-role' : 'reject-role'), approve ? '¿Aprobar el cargo solicitado con sus permisos predefinidos?' : '¿Rechazar el cargo solicitado y mantener el acceso mínimo?', approve ? 'Cargo aprobado; se aplicará al volver a ingresar.' : 'Cargo rechazado.');
}
function allowManagedVerification(id) {
    return managedAccountAction(id, '/users/' + id + '/allow-verification', '¿Permitir una nueva confirmación de correo? Esto no activa la cuenta ni envía correos desde esta acción.', 'Confirmación de correo habilitada; el titular debe solicitar un enlace nuevo.');
}
function setManagedAccountActive(id, active) {
    const user = managedAccount(id);
    if (active && user?.role === 'community_admin') {
        if (!editManagedUser(id)) return;
        managedEl('managedActive').checked = true;
        managedNotice('warning', 'Activación todavía no guardada. Revise y confirme las comunidades autorizadas de este administrador y pulse Guardar cuenta.');
        updateManagedControls(); return;
    }
    return managedAccountAction(id, '/users/' + id, active ? '¿Activar esta cuenta con los permisos y comunidades que ya tiene registrados?' : '¿Suspender el acceso y cerrar las sesiones de esta cuenta? La confirmación de correo también quedará bloqueada.', active ? 'Cuenta activada con sus autorizaciones registradas.' : 'Cuenta suspendida; sus datos y relaciones se conservaron.', { method: 'PUT', body: JSON.stringify({ active }) });
}
