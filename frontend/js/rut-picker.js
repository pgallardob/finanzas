// Editable, community-scoped RUT choices. Selection never submits a form.
window.RutPicker = (() => {
    const controls = new WeakMap();
    const normalize = value => String(value ?? '').trim().toLocaleLowerCase('es-CL').replace(/[.\-\s]/g, '');
    const context = () => {
        const auth = window.AppAuth;
        return JSON.stringify([auth?.user?.id || '', auth?.communityId || '', auth?.user?.role || '',
            ['owners.read', 'tenants.read', 'staff.read', 'finance.read'].map(permission => auth?.can?.(permission) || false)]);
    };
    const collator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
    const resolve = input => typeof input === 'string' ? document.getElementById(input) : input;

    function set(target, records = null, options = {}) {
        const input = resolve(target);
        if (!input || input.tagName !== 'INPUT' || !['text', 'search'].includes(input.type)) return null;
        let state = controls.get(input);
        if (!state) {
            const parent = input.parentElement; const label = parent.querySelector('label:not([for])');
            if (!input.labels?.length && label && parent.querySelectorAll('input,select,textarea').length === 1) label.htmlFor = input.id;
            const wrapper = document.createElement('div'); wrapper.className = 'rut-picker';
            const focused = document.activeElement === input;
            input.before(wrapper); wrapper.append(input);
            const list = document.createElement('div'); list.id = input.id + 'Options'; list.className = 'rut-picker-options';
            list.setAttribute('role', 'listbox'); list.hidden = true; wrapper.append(list);
            state = { input, list, choices: [], index: -1, scope: context(), options, selecting: false };
            controls.set(input, state);
            input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
            input.setAttribute('aria-controls', list.id); input.setAttribute('aria-expanded', 'false'); input.autocomplete = 'off';
            if (!input.labels?.length && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', options.label || (/rut/i.test(input.placeholder) ? input.placeholder : 'RUT'));
            for (const event of ['click', 'input']) input.addEventListener(event, () => { if (!state.selecting) render(state, true, event === 'click'); });
            input.addEventListener('blur', () => render(state, false));
            input.addEventListener('keydown', event => keydown(state, event));
            input.form?.addEventListener('reset', () => queueMicrotask(() => render(state, false)));
            const observer = new MutationObserver(() => render(state, false));
            for (const node of [input, input.closest('fieldset')].filter(Boolean)) observer.observe(node, { attributes: true, attributeFilter: ['readonly', 'disabled'] });
            if (focused) input.focus();
        }
        state.options = { ...state.options, ...options };
        if (records !== null) {
            const unique = new Map();
            for (const record of Array.isArray(records) ? records : []) {
                if (record?.community_id && window.AppAuth?.isolationReady && record.community_id !== window.AppAuth.communityId) continue;
                const rut = typeof record === 'string' ? record : record?.rut;
                if (typeof rut !== 'string') continue;
                const key = normalize(rut); if (key && !unique.has(key)) unique.set(key, rut.trim());
            }
            state.choices = [...unique.values()].sort(collator.compare); state.scope = context();
            render(state, false);
        }
        return { open: () => render(state, true), close: () => render(state, false), clear: () => set(input, []) };
    }

    function render(state, open, explicit = false) {
        const { input, list } = state;
        if (state.scope !== context()) { state.choices = []; state.scope = context(); }
        const locked = input.readOnly || input.matches(':disabled');
        input.dataset.rutPickerLocked = String(locked);
        input.dataset.rutPickerAvailable = String(!locked && state.choices.length > 0);
        const query = open ? normalize(input.value) : '';
        const matches = state.choices.filter(rut => normalize(rut).includes(query));
        state.index = -1;
        list.replaceChildren(...matches.map((rut, index) => {
            const option = document.createElement('div'); option.id = input.id + '-rut-option-' + index;
            option.setAttribute('role', 'option'); option.setAttribute('aria-selected', 'false'); option.textContent = rut;
            option.addEventListener('pointerdown', event => event.preventDefault());
            option.addEventListener('click', () => choose(state, rut));
            return option;
        }));
        list.setAttribute('aria-label', state.options.label || input.labels?.[0]?.textContent?.trim() || 'RUT disponibles');
        const complete = query && matches.length === 1 && normalize(matches[0]) === query;
        list.hidden = !open || locked || !matches.length || complete && !explicit;
        input.setAttribute('aria-expanded', String(!list.hidden)); input.removeAttribute('aria-activedescendant');
    }

    function choose(state, rut) {
        const { input } = state;
        if (state.scope !== context() || input.readOnly || input.matches(':disabled') || !state.choices.includes(rut)) return;
        input.value = rut; state.selecting = true;
        try {
            input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
        } finally { state.selecting = false; input.focus(); render(state, false); }
        state.options.onSelect?.(rut);
    }

    function keydown(state, event) {
        const { input, list } = state;
        if (input.readOnly || input.matches(':disabled')) return;
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
            if (list.hidden) render(state, true, true);
            const options = [...list.children]; if (list.hidden || !options.length) return;
            event.preventDefault(); event.stopPropagation();
            state.index = event.key === 'ArrowDown' ? (state.index + 1) % options.length
                : state.index < 0 ? options.length - 1 : (state.index + options.length - 1) % options.length;
            options.forEach((option, index) => option.setAttribute('aria-selected', String(index === state.index)));
            input.setAttribute('aria-activedescendant', options[state.index].id); options[state.index].scrollIntoView({ block: 'nearest' });
        } else if (event.key === 'Enter' && !list.hidden) {
            const option = list.children[state.index];
            if (option) { event.preventDefault(); event.stopPropagation(); choose(state, option.textContent); }
            else render(state, false);
        } else if (event.key === 'Escape' && !list.hidden) {
            event.preventDefault(); event.stopPropagation(); render(state, false);
        } else if (event.key === 'Tab') render(state, false);
    }

    function references(rows) {
        const result = [];
        for (const row of rows || []) {
            if (!row) continue;
            for (const rut of [row.rut, row.owner_rut, row.tenant_rut, row.employee_rut, row.provider_rut,
                row.properties?.owner_rut, row.owners?.rut, row.tenants?.rut, row.employees?.rut, row.providers?.rut]) {
                if (typeof rut === 'string' && rut.trim()) result.push({ rut, community_id: row.community_id || row.properties?.community_id });
            }
        }
        return result;
    }

    async function sources(kinds) {
        await AppAuth.ready;
        if (!AppAuth.user || typeof api === 'undefined') return [];
        const scope = context(); const flights = new Map();
        const definitions = {
            owners: { permission: 'owners.read', endpoint: '/owners', rows: data => data },
            tenants: { permission: 'tenants.read', endpoint: '/tenants', rows: data => data },
            employees: { permission: 'staff.read', endpoint: '/employees', rows: data => data },
            providers: { permission: 'finance.read', endpoint: '/providers', rows: data => data },
            issuer: { admin: true, endpoint: '/certificate-issuance/admin', rows: data => [data.issuer?.rut] },
            responsible: { admin: true, endpoint: '/certificate-issuance/admin', rows: data => [data.issuer?.responsible_rut] },
            verified: { admin: true, endpoint: '/certificate-issuance/admin', rows: data => (data.people || []).map(row => row.person?.rut) },
            self: { permission: 'portal.certificates', endpoint: '/certificate-issuance', rows: data => [data.person?.rut] }
        };
        const responses = await Promise.allSettled([...new Set(kinds)].map(async kind => {
            const source = definitions[kind];
            if (!source || source.admin && AppAuth.user.role !== 'super_admin' || source.permission && !AppAuth.can(source.permission)) return [];
            if (!flights.has(source.endpoint)) flights.set(source.endpoint, api.request(source.endpoint));
            const rows = source.rows((await flights.get(source.endpoint)).data);
            return (Array.isArray(rows) ? rows : []).flatMap(row => {
                const rut = typeof row === 'string' ? row : row?.rut;
                return typeof rut === 'string' && rut.trim() ? [{ rut, community_id: row?.community_id, rut_source: kind }] : [];
            });
        }));
        if (scope !== context()) return [];
        return responses.flatMap(response => response.status === 'fulfilled' && Array.isArray(response.value) ? response.value : []);
    }

    const initialize = () => document.querySelectorAll('input[id*="rut" i],input[placeholder*="rut" i]').forEach(input => set(input, []));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
    else initialize();
    return { set, references, sources, scope: context,
        open: target => controls.get(resolve(target)) && render(controls.get(resolve(target)), true),
        close: target => controls.get(resolve(target)) && render(controls.get(resolve(target)), false) };
})();
