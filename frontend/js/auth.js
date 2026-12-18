// Session state lives in memory; the opaque authentication cookie is HttpOnly.
window.AppAuth = (() => {
    let session = null;
    let isolationReady = false;
    let communities = [];
    let pendingCommunities = [];
    let selectedCommunity = null;
    let pendingWrites = 0;
    const contextKey = 'condominio:community-id';
    const selectionKey = 'condominio:community-selection-required';
    window.addEventListener('pageshow', event => { if (event.persisted && isolationReady) window.location.reload(); });
    const can = permission => !!session && (session.user.role === 'super_admin' || session.user.permissions.includes(permission));
    const home = () => session?.user.role === 'user' ? '/pages/portal.html' : '/index.html';
    const pages = {
        '/pages/owners.html': 'owners.read', '/pages/properties.html': 'properties.read',
        '/pages/dashboard.html': 'finance.read', '/pages/charges.html': 'finance.read', '/pages/payments.html': 'finance.read',
        '/pages/expenses.html': 'finance.read', '/pages/egresos.html': 'finance.read', '/pages/history.html': 'finance.read',
        '/pages/morosidad.html': 'finance.read', '/pages/reports.html': 'finance.read',
        '/pages/employees.html': 'staff.read', '/pages/payslips.html': 'staff.read',
        '/pages/users.html': 'users.manage', '/pages/certificates.html': 'certificates.read', '/pages/portal.html': 'portal.read',
        '/pages/community.html': 'users.manage', '/pages/certificate-settings.html': 'users.manage', '/pages/certificate-archive.html': 'certificates.read'
    };
    const controls = {
        openNewOwnerModal: 'owners.write', editOwner: 'owners.write', deleteOwner: 'owners.write',
        openNewTenantModal: 'tenants.write', editTenant: 'tenants.write', deleteTenant: 'tenants.write',
        openPropertyModal: 'properties.write', editProperty: 'properties.write', deleteProperty: 'properties.write',
        editPayment: 'finance.write', deletePayment: 'finance.write', approvePayment: 'finance.write', rejectPayment: 'finance.write',
        editExpense: 'finance.write', deleteExpense: 'finance.write', approveExpense: 'finance.write', payExpense: 'finance.write',
        openEmployeeModal: 'staff.write', editEmployee: 'staff.write', deleteEmployee: 'staff.write',
        openPayslipModal: 'staff.write', editPayslip: 'staff.write', deletePayslip: 'staff.write'
    };
    function canOpenPage(pathname) {
        if (!session) return false;
        if (pathname === '/' || pathname === '/index.html') return session.user.role !== 'user';
        if (pathname === '/pages/certificates.html') return can('certificates.read') || can('portal.certificates');
        return !!pages[pathname] && can(pages[pathname]);
    }
    function applyPermissions() {
        if (!session) return;
        for (const element of document.querySelectorAll('[data-permission], a[href], button[onclick]')) {
            let permission = element.dataset.permission;
            if (!permission && element.tagName === 'A') permission = pages[new URL(element.getAttribute('href'), window.location.href).pathname];
            if (!permission && element.tagName === 'BUTTON') permission = controls[/^\s*([\w$]+)\(/.exec(element.getAttribute('onclick'))?.[1]];
            const certificates = element.tagName === 'A' && new URL(element.getAttribute('href'), window.location.href).pathname === '/pages/certificates.html';
            if (permission && !(certificates ? can('certificates.read') || can('portal.certificates') : can(permission))) { element.hidden = true; element.style.display = 'none'; }
        }
        window.DocumentStorage?.refresh();
    }
    function selectedFromStorage() {
        try { return sessionStorage.getItem(contextKey); } catch { return null; }
    }
    function storeContext(id) {
        try { sessionStorage.setItem(contextKey, id); sessionStorage.removeItem(selectionKey); } catch { /* The request header remains authoritative. */ }
    }
    function chooseCommunity(id) {
        if (!communities.some(row => row.id === id)) { renderCommunityBar(); return; }
        if (pendingWrites) { if (typeof showToast === 'function') showToast('Espere a que termine la operación antes de cambiar de comunidad', 'warning'); renderCommunityBar(); return; }
        const centralDraft = window.location.pathname === '/pages/users.html' && (typeof managedHasDraft === 'function' && managedHasDraft() || window.RolePrivileges?.hasDraft?.());
        if ((selectedCommunity && selectedCommunity.id !== id || !selectedCommunity && centralDraft) && !confirm('Se abrirá otra comunidad únicamente en esta pestaña. Los datos no guardados se descartarán; no se copiará información ni valores entre comunidades.')) { renderCommunityBar(); return; }
        storeContext(id);
        const target = new URL(window.location.pathname, window.location.origin); target.searchParams.set('community_id', id);
        if(window.location.pathname==='/pages/users.html'){
            const editing=new URLSearchParams(window.location.search).getAll('edit');
            if(editing.length===1&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(editing[0]))target.searchParams.set('edit',editing[0]);
        }
        window.ModuleNavigation?.preserveReturn(target);
        window.location.replace(target.href);
    }
    function communityOptions(select) {
        select.replaceChildren(new Option('Seleccione una opción', ''));
        const collator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
        const choices = [...communities.map(row => ({ ...row, pending: false })), ...pendingCommunities.map(row => ({ ...row, pending: true }))];
        const central = window.location.pathname === '/pages/users.html';
        const search = central ? (document.getElementById('workingCommunitySearch')?.value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim() : '';
        const matches = choices.filter(row => !search || row.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(search)).sort((a, b) => collator.compare(a.name, b.name));
        const visible = central ? matches.slice(0, 20) : matches;
        if (central && selectedCommunity && !visible.some(row => row.id === selectedCommunity.id)) visible.push({ ...selectedCommunity, pending: false });
        for (const row of visible) {
            const option = new Option(row.name + (row.pending ? ' — pendiente de preparar' : ''), row.id);
            option.disabled = row.pending;
            if (row.pending) option.title = 'Guardada. Prepare su operación independiente antes de seleccionarla.';
            select.add(option);
        }
        if (central && matches.length > 20) { const note = new Option('Hay más comunidades: refine la búsqueda', ''); note.disabled = true; select.add(note); }
        const searchGroup = document.getElementById('workingCommunitySearchGroup'); if (searchGroup) searchGroup.hidden = choices.length <= 20;
        select.value = selectedCommunity?.id || '';
    }
    function renderCommunityBar() {
        if (!isolationReady) return;
        let bar = document.getElementById('communityScopeBar');
        if (!bar) {
            bar = document.createElement('section'); bar.id = 'communityScopeBar'; bar.className = 'community-scope-bar';
            const label = document.createElement('label'); label.htmlFor = 'workingCommunity'; label.textContent = 'Comunidad de trabajo';
            const select = document.createElement('select'); select.id = 'workingCommunity'; select.className = 'form-input';
            select.addEventListener('change', () => chooseCommunity(select.value));
            const note = document.createElement('p'); note.id = 'communityScopeNotice';
            const pendingLink = document.createElement('a'); pendingLink.id = 'pendingCommunitiesLink'; pendingLink.href = '/pages/community.html?registry=pending#communityRegistryTitle'; pendingLink.textContent = 'Preparar comunidades pendientes'; pendingLink.className = 'text-blue-700 underline'; pendingLink.hidden = true;
            if (window.location.pathname === '/pages/users.html') {
                const group = document.createElement('div'); group.id = 'workingCommunitySearchGroup'; group.hidden = true;
                const searchLabel = document.createElement('label'); searchLabel.htmlFor = 'workingCommunitySearch'; searchLabel.textContent = 'Buscar comunidad de trabajo';
                const search = document.createElement('input'); search.id = 'workingCommunitySearch'; search.type = 'search'; search.maxLength = 120; search.className = 'form-input';
                const searchButton = document.createElement('button'); searchButton.type = 'button'; searchButton.textContent = 'Buscar comunidad'; searchButton.className = 'btn btn-secondary';
                const filter = () => communityOptions(select); searchButton.addEventListener('click', filter);
                search.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); filter(); } });
                group.append(searchLabel, search, searchButton); bar.append(group);
            }
            bar.append(label, select, note, pendingLink); const main = document.querySelector('main'); document.body.insertBefore(bar, main || document.body.firstChild);
            if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => document.documentElement.style.setProperty('--community-scope-height', `${Math.ceil(bar.getBoundingClientRect().height) + 8}px`)).observe(bar);
        }
        communityOptions(document.getElementById('workingCommunity'));
        document.getElementById('workingCommunity').disabled = !communities.length;
        document.getElementById('communityScopeNotice').textContent = window.location.pathname === '/pages/users.html'
            ? (selectedCommunity ? `Comunidad de trabajo para asignar unidades: ${selectedCommunity.name}. Las cuentas, los cargos y los privilegios son globales y no se limitan a esta comunidad.` : 'Las cuentas y privilegios son globales. Seleccione una comunidad solo para trabajar con sus unidades; no se combinan datos de comunidades.')
            : selectedCommunity ? `Todas las consultas y operaciones de esta pestaña pertenecen a ${selectedCommunity.name}.` : 'Seleccione una comunidad autorizada. No se combinan datos de comunidades.';
        if (pendingCommunities.length) document.getElementById('communityScopeNotice').textContent += ' Las comunidades guardadas pendientes se habilitan al preparar su operación independiente.';
        document.getElementById('pendingCommunitiesLink').hidden = !pendingCommunities.length;
    }
    function requireSelection() {
        const overlay = document.createElement('div'); overlay.id = 'communitySelectionDialog'; overlay.className = 'community-selection-overlay';
        overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-labelledby', 'communitySelectionTitle');
        const panel = document.createElement('div'); panel.className = 'community-selection-panel';
        const title = document.createElement('h2'); title.id = 'communitySelectionTitle'; title.textContent = communities.length ? 'Seleccione su comunidad de trabajo' : 'Sin comunidades asignadas';
        const note = document.createElement('p'); note.textContent = communities.length ? 'Se abrirá una sola comunidad en esta pestaña, sin copiar información de otras.' : 'Solicite al superadmin la asignación de una comunidad. No tiene acceso operativo hasta recibirla.';
        const picker = document.createElement('select'); picker.id = 'communityPicker'; picker.className = 'form-input'; communityOptions(picker); picker.disabled = !communities.length;
        picker.addEventListener('change', () => chooseCommunity(picker.value));
        const reload = document.createElement('button'); reload.type = 'button'; reload.className = 'btn btn-secondary'; reload.textContent = 'Revisar asignaciones'; reload.addEventListener('click', () => location.reload());
        const exit = document.createElement('button'); exit.type = 'button'; exit.className = 'btn btn-secondary'; exit.textContent = 'Cerrar sesión'; exit.addEventListener('click', logout);
        panel.append(title, note, picker, reload, exit); overlay.appendChild(panel); document.body.appendChild(overlay);
        overlay.addEventListener('keydown', event => {
            if (event.key !== 'Tab') return;
            const controls = [...panel.querySelectorAll('select:not(:disabled),button')];
            const edge = event.shiftKey ? controls[0] : controls.at(-1); const next = event.shiftKey ? controls.at(-1) : controls[0];
            if (document.activeElement === edge) { event.preventDefault(); next?.focus(); }
        });
        (communities.length ? picker : reload).focus();
    }
    async function refreshCommunities() {
        const response = await fetch('/api/community-access', { credentials: 'same-origin', cache: 'no-store' });
        const result = await response.json(); if (!response.ok) throw new Error(result.error || 'No se pudieron verificar las comunidades asignadas');
        isolationReady = result.data.isolationReady === true; communities = result.data.communities || [];
        pendingCommunities = session?.user.role === 'super_admin' ? result.data.pendingCommunities || [] : [];
        if (!isolationReady) return;
        const requested = new URLSearchParams(window.location.search).get('community_id') || selectedFromStorage();
        let forceSelection = false; try { forceSelection = sessionStorage.getItem(selectionKey) === '1'; } catch { /* Use the authorized list. */ }
        selectedCommunity = communities.find(row => row.id === requested) || (!forceSelection && !requested && communities.length === 1 ? communities[0] : null);
        if (selectedCommunity) {
            storeContext(selectedCommunity.id);
            const updateFooter = () => window.AppFooter?.setCommunity?.(selectedCommunity.name);
            if (window.AppFooter) updateFooter(); else document.addEventListener('DOMContentLoaded', updateFooter, { once: true });
        }
        renderCommunityBar();
    }
    function scopedUrl(value) {
        const url = new URL(value, window.location.origin);
        if (selectedCommunity && url.origin === window.location.origin && /^\/(uploads\/|api\/(certificates\/|portal\/certificates\/|payments\/|expenses\/|arrears\/|employees\/|payslips\/))/.test(url.pathname)) url.searchParams.set('community_id', selectedCommunity.id);
        return String(value).startsWith('/') && url.origin === window.location.origin ? url.pathname + url.search + url.hash : url.href;
    }
    async function logout() {
        try {
            const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': session?.csrfToken || '' } });
            if (!response.ok && response.status !== 401) throw new Error('No se pudo cerrar la sesión');
            session = null;
            try { sessionStorage.removeItem(contextKey); sessionStorage.removeItem(selectionKey); } catch { /* Logout still revokes the server session. */ }
            window.location.replace('/login.html');
        } catch (error) { if (typeof showToast === 'function') showToast(error.message, 'error'); }
    }
    const ready = (async () => {
        try {
            await import('/js/unit-states.js');
            await import('/js/document-storage.js');
            await import('/js/rut-picker.js');
            const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
            const result = await response.json();
            if (response.status === 401) { window.location.replace('/login.html'); return null; }
            if (!response.ok) throw new Error(result.error || 'No se pudo verificar la sesión');
            window.DocumentStorage.configure(result.data.capabilities);
            session = result.data;
            if (session.user.must_change_password && window.location.pathname !== '/change-password.html') {
                window.location.replace('/change-password.html'); return null;
            }
            const name = document.getElementById('userName');
            if (name) name.textContent = `${session.user.full_name} · ${session.user.role_name}`;
            document.getElementById('logoutBtn')?.addEventListener('click', logout);
            if (window.location.pathname !== '/change-password.html') {
                await refreshCommunities();
                window.ModuleNavigation?.refresh();
                const centralUsers = session.user.role === 'super_admin' && window.location.pathname === '/pages/users.html';
                if (isolationReady && !selectedCommunity && !centralUsers && !(session.user.role === 'super_admin' && !communities.length)) {
                    requireSelection(); await new Promise(() => {});
                }
                if (isolationReady && !communities.length && session.user.role === 'super_admin'
                    && !['/pages/community.html','/pages/users.html'].includes(window.location.pathname)) { window.location.replace('/pages/community.html'); await new Promise(() => {}); }
            }
            applyPermissions();
            const observer = new MutationObserver(applyPermissions);
            observer.observe(document.body, { childList: true, subtree: true });
            return session;
        } catch (error) {
            session = null;
            if (typeof showConnectionNotice === 'function') showConnectionNotice(error.message);
            return null;
        }
    })();
    return { ready, can, home, logout, get user() { return session?.user; }, get csrfToken() { return session?.csrfToken; },
        get communityId() { return selectedCommunity?.id || null; }, get isolationReady() { return isolationReady; }, get communities() { return communities; },
        get pendingCommunities() { return pendingCommunities; },
        get documentStorageAvailable() { return window.DocumentStorage?.available !== false; },
        chooseCommunity, refreshCommunities, scopedUrl,
        beginWrite() { pendingWrites++; }, endWrite() { pendingWrites = Math.max(0, pendingWrites - 1); },
        acceptSession(value) { window.DocumentStorage?.configure(value.capabilities); session = value; }, applyPermissions, canOpenPage };
})();

async function authenticatedFetch(url, options = {}) {
    await AppAuth.ready;
    if (!AppAuth.user) throw new Error('Debe iniciar sesión');
    if (window.DocumentStorage?.isArchivedUrl(url)) window.DocumentStorage.requireAvailable();
    const headers = new Headers(options.headers);
    if (AppAuth.communityId) headers.set('X-Community-ID', AppAuth.communityId);
    if (!['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase())) headers.set('X-CSRF-Token', AppAuth.csrfToken);
    const write = !['GET','HEAD','OPTIONS'].includes((options.method || 'GET').toUpperCase()); if (write) AppAuth.beginWrite();
    try {
        const response = await fetch(url, { ...options, headers, credentials: 'same-origin' });
        if (response.status === 401 && !String(url).includes('/auth/change-password')) window.location.replace('/login.html');
        if ([403,409].includes(response.status)) {
            const error = await response.clone().json().catch(() => ({}));
            if (['COMMUNITY_ACCESS_DENIED','COMMUNITY_SELECTION_REQUIRED'].includes(error.code)) {
                try { sessionStorage.removeItem('condominio:community-id'); sessionStorage.setItem('condominio:community-selection-required', '1'); } catch { /* Reload remains fail-closed. */ }
                const target = new URL(AppAuth.home(), location.origin); window.location.replace(target.href);
            }
        }
        return response;
    } finally { if (write) AppAuth.endWrite(); }
}
