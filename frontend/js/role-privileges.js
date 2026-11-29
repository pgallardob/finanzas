// One global, explicitly confirmed privilege policy per fixed application role.
window.RolePrivileges = (() => {
    const el = id => document.getElementById(id);
    const collator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
    let snapshot = null;
    let baseline = null;
    let selected = '';
    let state = 'idle';
    let flight = null;
    let saving = false;
    let denied = false;
    let verified = false;
    const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const checked = () => [...el('privilegeOptions').querySelectorAll('input:checked')].map(input => input.value).sort();
    const dirty = () => !!baseline && !same(checked(), baseline.permissions);
    const latest = () => snapshot?.roles.find(role => role.code === selected);
    const stale = () => !!baseline && !!latest() && baseline.version !== latest().version;
    const allowed = () => !denied && !managedSessionInvalid && AppAuth.user?.role === 'super_admin';

    function notice(next, message) { state = next; el('privilegeStatus').dataset.state = next; el('privilegeStatus').textContent = message; syncControls(); }
    function syncControls() {
        if (!el('rolePrivilegeForm')) return;
        const busy = saving || !!managedAction;
        el('privilegeRole').disabled = busy || !snapshot || !allowed();
        el('reloadRolePrivilegesBtn').disabled = busy || denied;
        el('saveRolePrivilegesBtn').disabled = busy || !!flight || !allowed() || !verified || !baseline?.editable || !dirty() || stale();
        el('saveRolePrivilegesBtn').textContent = saving ? 'Guardando privilegios...' : 'Guardar privilegios';
        el('discardRolePrivilegesBtn').disabled = busy || !baseline || (!dirty() && !stale());
        for (const input of el('privilegeOptions').querySelectorAll('input')) {
            const permission = snapshot?.permissions.find(row => row.code === input.value);
            input.disabled = busy || !allowed() || !baseline?.editable || !permission?.allowed_roles.includes(selected);
        }
        el('rolePrivilegeForm').setAttribute('aria-busy', String(busy || !!flight));
    }
    function render(values = baseline?.permissions || []) {
        const container = el('privilegeOptions'); container.replaceChildren();
        if (!baseline || !snapshot) {
            el('privilegeImpact').textContent = 'Seleccione un rol para consultar sus privilegios. Elegir o marcar opciones no guarda cambios.';
            el('privilegeDiff').textContent = ''; syncControls(); return;
        }
        const number = value => new Intl.NumberFormat('es-CL').format(value);
        el('privilegeImpact').textContent = baseline.editable
            ? `${baseline.label}: ${number(latest().accounts)} cuentas registradas, ${number(latest().active_accounts)} activas en la última consulta. Los cambios serán globales, no solo de esta comunidad.`
            : 'Superadministrador: acceso total protegido. No se puede desactivar su administración ni modificar este rol desde el editor.';
        const groups = [...new Set(snapshot.permissions.map(row => row.group))].sort(collator.compare);
        for (const name of groups) {
            const group = document.createElement('fieldset'); const legend = document.createElement('legend'); legend.textContent = name; group.append(legend);
            for (const permission of snapshot.permissions.filter(row => row.group === name).sort((a, b) => collator.compare(a.label, b.label))) {
                const label = document.createElement('label'); label.className = 'role-permission';
                const input = document.createElement('input'); input.type = 'checkbox'; input.value = permission.code; input.checked = values.includes(permission.code);
                const copy = document.createElement('span'); copy.textContent = permission.label;
                const notes = [permission.note, !permission.allowed_roles.includes(selected) ? 'No configurable para este cargo: se mantiene su alcance protegido.' : '',
                    permission.requires.length ? 'Requiere: ' + permission.requires.map(code => snapshot.permissions.find(row => row.code === code)?.label || 'consulta requerida').join(', ') + '.' : ''].filter(Boolean);
                if (notes.length) { const help = document.createElement('small'); help.textContent = notes.join(' '); copy.append(help); }
                label.append(input, copy); group.append(label);
            }
            container.append(group);
        }
        renderDiff(); syncControls();
    }
    function renderDiff() {
        if (!baseline || !snapshot) return;
        const values = checked(); const added = values.filter(code => !baseline.permissions.includes(code)); const removed = baseline.permissions.filter(code => !values.includes(code));
        const labels = codes => codes.map(code => snapshot.permissions.find(row => row.code === code)?.label || 'Privilegio registrado').join('; ');
        el('privilegeDiff').textContent = [...(added.length ? ['Se habilitará: ' + labels(added)] : []), ...(removed.length ? ['Se quitará: ' + labels(removed)] : [])].join(' · ')
            || (baseline.editable ? 'Sin cambios pendientes. Marcar opciones solo prepara un borrador.' : 'Los demás cargos no pueden recibir administración global ni acceso fuera de sus comunidades y unidades autorizadas.');
    }
    function clearAccess() {
        denied = true; verified = false; snapshot = null; baseline = null; selected = '';
        FormSelects.populate('privilegeRole', []); render(); notice('error', 'No se pudo verificar su autorización para administrar privilegios. Vuelva a ingresar.');
    }
    async function load() {
        if (flight) return flight;
        if (saving || managedAction || denied) return false;
        verified = false;
        notice('loading', 'Consultando la configuración global de privilegios. No se guardarán cambios automáticamente.');
        const work = (async () => {
            try {
                await AppAuth.ready;
                const response = await api.request('/users/role-permissions'); const data = response.data;
                if (denied) return false;
                if (data?.scope !== 'global' || !Array.isArray(data.roles) || !data.roles.length || !Array.isArray(data.permissions) || !data.permissions.length
                    || !data.roles.some(role => role.code === 'super_admin') || new Set(data.roles.map(role => role.code)).size !== data.roles.length
                    || !data.roles.every(role => Object.hasOwn(managedRoleLabels, role.code) && typeof role.label === 'string' && Array.isArray(role.permissions)
                        && /^[a-f0-9]{64}$/.test(role.version) && typeof role.editable === 'boolean' && Number.isSafeInteger(role.accounts) && role.accounts >= 0 && Number.isSafeInteger(role.active_accounts) && role.active_accounts >= 0)
                    || !data.permissions.every(permission => typeof permission.code === 'string' && typeof permission.label === 'string' && typeof permission.group === 'string' && Array.isArray(permission.allowed_roles) && Array.isArray(permission.requires))) throw new Error('La configuración recibida está incompleta');
                const known = new Set(data.permissions.map(permission => permission.code));
                if (known.size !== data.permissions.length || data.roles.some(role => role.permissions.some(code => !known.has(code)))
                    || data.permissions.some(permission => permission.requires.some(code => !known.has(code))) || baseline && !data.roles.some(role => role.code === baseline.code)) throw new Error('Los privilegios recibidos no son verificables');
                const preserve = dirty(); const draft = preserve ? checked() : null;
                snapshot = data; FormSelects.populate('privilegeRole', data.roles.map(role => ({ value: role.code, label: role.label })), selected);
                selected = el('privilegeRole').value;
                if (!preserve) baseline = latest() || null;
                render(draft || baseline?.permissions || []);
                verified = true;
                notice(stale() ? 'warning' : 'ready', stale() ? 'La configuración guardada cambió. Se conservó su borrador sin aplicarlo; descarte esos cambios para cargar la versión actual y revisarla.'
                    : baseline ? 'Privilegios globales verificados. El borrador no se guarda hasta confirmar Guardar privilegios.' : 'Configuración global verificada. Seleccione el rol que desea consultar o configurar.');
                return true;
            } catch (error) {
                verified = false;
                if ([401, 403].includes(error.responseStatus)) { clearManagedAccess(); return false; }
                notice('error', 'No se pudo verificar la configuración global. El borrador se conserva, pero no se puede guardar hasta actualizar. ' + error.message); return false;
            }
        })();
        flight = work; syncControls();
        try { return await work; } finally { if (flight === work) flight = null; syncControls(); }
    }
    function choose() {
        if (saving || managedAction || denied) { el('privilegeRole').value = selected; return; }
        if (dirty() && !confirm('¿Descartar el borrador de privilegios sin guardarlo para consultar otro rol?')) { el('privilegeRole').value = selected; return; }
        selected = el('privilegeRole').value; baseline = latest() || null; render();
        if (!verified) { notice('error', 'Se conserva la última consulta, pero debe actualizar y verificar la configuración antes de guardar.'); return; }
        notice('ready', baseline?.editable ? 'Modifique los privilegios y pulse Guardar privilegios para confirmar el cambio global.' : baseline ? 'El acceso del superadministrador es total y está protegido.' : 'Seleccione un rol. No se modificaron privilegios.');
    }
    function discard() {
        if (saving || managedAction || !baseline || !confirm('¿Descartar únicamente el borrador de privilegios? No se cambiará la configuración guardada.')) return;
        baseline = latest(); render(); notice('ready', 'Borrador descartado. Se muestran los privilegios de la última consulta verificada.');
    }
    async function save(event) {
        event.preventDefault();
        if (saving || managedAction || flight || !allowed() || !verified || !baseline?.editable || !dirty() || stale()) return;
        const role = baseline; const values = checked();
        if (!confirm(`Se cambiarán los privilegios de ${role.label} para todas las cuentas actuales y futuras de ese rol, en todas sus comunidades autorizadas. Se cerrarán las sesiones de ese cargo para aplicar los cambios. No se concederán comunidades o unidades nuevas. ¿Guardar esta configuración global?`)) return;
        saving = true; managedBusy('privileges'); notice('loading', 'Guardando privilegios globales. Espere la confirmación; no repita con otra configuración.');
        let conflict = false;
        try {
            const response = await api.request('/users/roles/' + encodeURIComponent(role.code) + '/permissions', { method: 'PUT', body: JSON.stringify({ permissions: values, expected_version: role.version }) });
            const result = response.data;
            if (result?.scope !== 'global' || result.role?.code !== role.code || !Array.isArray(result.role.permissions)) throw new Error('No se recibió una confirmación verificable');
            if (denied || managedSessionInvalid) return;
            snapshot = { ...snapshot, roles: snapshot.roles.map(row => row.code === role.code ? result.role : row) };
            if (selected === role.code) { baseline = result.role; render(); }
            notice('success', result.changed ? `Privilegios globales de ${role.label} guardados. Sesiones cerradas: ${new Intl.NumberFormat('es-CL').format(result.revoked_sessions)}. Las comunidades, unidades y credenciales se conservaron.`
                : 'Configuración global confirmada: ya coincide con lo solicitado. No se repitieron cambios ni cierres de sesión.');
        } catch (error) {
            if ([401, 403].includes(error.responseStatus) && !['ROLE_PERMISSIONS_PROTECTED', 'ROLE_PERMISSION_RESERVED'].includes(error.code)) { clearManagedAccess(); return; }
            conflict = error.code === 'ROLE_PERMISSIONS_CHANGED';
            notice('error', conflict ? error.message : 'No se confirmó el cambio. Revise o reintente los mismos privilegios; el resultado no se aplicará otra vez si ya coincide. ' + error.message);
        } finally { saving = false; managedBusy(null); }
        if (conflict) await load();
    }
    document.addEventListener('DOMContentLoaded', () => {
        el('rolePrivilegeForm').addEventListener('submit', save);
        el('privilegeRole').addEventListener('change', choose);
        el('privilegeOptions').addEventListener('change', () => { renderDiff(); if (!flight) notice(verified ? 'ready' : 'error', !verified ? 'Actualice para verificar la configuración antes de guardar. El borrador se conserva.' : dirty() ? 'Hay cambios de privilegios sin guardar. Pulse Guardar privilegios para confirmarlos globalmente.' : 'No hay cambios pendientes.'); else syncControls(); });
        el('reloadRolePrivilegesBtn').addEventListener('click', () => { void load(); });
        el('discardRolePrivilegesBtn').addEventListener('click', discard);
        syncControls(); void load();
    });
    return { load, syncControls, clearAccess, hasDraft: dirty };
})();
