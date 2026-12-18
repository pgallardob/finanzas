// Shared rendering, export and local navigation. Keep API data unmodified for editing.
function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}

function jsArgument(value) {
    return escapeHtml(JSON.stringify(value ?? null));
}

function escapeRecord(value) {
    if (typeof value === 'string') return escapeHtml(value);
    if (Array.isArray(value)) return value.map(escapeRecord);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, escapeRecord(entry)]));
    return value;
}

function paginationMarkup(total, pageSize, page, handler) {
    const pages = Math.ceil(total / pageSize);
    if (pages <= 1) return '';
    const button = (target, label, disabled = false) => `<button type="button" onclick="${handler}(${target})" ${disabled ? 'disabled' : ''} class="px-3 py-1 border rounded ${target === page ? 'bg-blue-600 text-white' : ''}">${label}</button>`;
    return button(page - 1, 'Anterior', page <= 1) + Array.from({ length: pages }, (_, i) => button(i + 1, i + 1)).join('') + button(page + 1, 'Siguiente', page >= pages);
}

function formatLocalDate(value, options = {}) {
    if (!value) return '-';
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString('es-CL', options);
}

function csvCell(value) {
    const text = String(value ?? '');
    // Prevent spreadsheet formulas and preserve separators, newlines and quotes.
    const safe = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
}

function documentUrl(value) {
    try {
        const url = new URL(value, window.location.origin);
        if (typeof AppAuth !== 'undefined' && url.origin === window.location.origin) return AppAuth.scopedUrl(url.href);
        return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
}

function documentHref(value) { return escapeHtml(documentUrl(value)); }
function openDocument(value) {
    if (window.DocumentStorage?.isArchivedUrl(value) && !window.DocumentStorage.available) {
        showToast('Los adjuntos no están disponibles en esta instalación. Use los documentos generados para descargar.', 'warning'); return;
    }
    const url = documentUrl(value);
    if (url) window.open(url, '_blank', 'noopener');
    else showToast('El documento no tiene una dirección válida', 'error');
}

// Return context is routing metadata only. It never grants access, stores form
// values, reads window.opener or relies on an arbitrary browser-history entry.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    window.ModuleNavigation = (() => {
        const parameter = 'return_to';
        const modules = new Set(['/index.html', ...['dashboard', 'payments', 'egresos', 'morosidad', 'reports', 'properties',
            'owners', 'charges', 'expenses', 'employees', 'payslips', 'history', 'users', 'community', 'certificates',
            'certificate-archive', 'certificate-settings', 'portal'].map(name => '/pages/' + name + '.html')]);
        const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
        const queryRules = {
            community_id: value => uuid.test(value), edit: value => uuid.test(value),
            property_id: value => uuid.test(value), owner_rut: value => value.length > 0 && value.length <= 128 && !/[\x00-\x1f]/.test(value),
            register: value => value === 'payment',
            year: value => /^\d{4}$/.test(value) && Number(value) >= 1900 && Number(value) <= 9998,
            registry: value => value === 'pending', employee_rut: value => value.length > 0 && value.length <= 128 && !/[\x00-\x1f]/.test(value)
        };
        const backLinks = new WeakMap();
        const relative = url => url.pathname + url.search + url.hash;
        function localModule(value, depth = 0, seen = new Set()) {
            if (typeof value !== 'string' || !value || value.length > 32768 || /[\\\x00-\x1f]/.test(value)) return null;
            let input; try { input = new URL(value, window.location.origin); } catch { return null; }
            const pathname = input.pathname === '/' ? '/index.html' : input.pathname;
            if (input.origin !== window.location.origin || input.username || input.password || !modules.has(pathname) || seen.has(pathname)) return null;
            const result = new URL(pathname, window.location.origin); const visited = new Set([...seen, pathname]);
            for (const [key, valid] of Object.entries(queryRules)) {
                const values = input.searchParams.getAll(key);
                if (values.length === 1 && valid(values[0])) result.searchParams.set(key, values[0]);
            }
            if (depth < 4 && value.length <= 4096 && input.searchParams.getAll(parameter).length === 1) {
                const previous = localModule(input.searchParams.get(parameter), depth + 1, visited);
                if (previous) result.searchParams.set(parameter, relative(previous));
            }
            if (/^#[A-Za-z][A-Za-z0-9_-]{0,99}$/.test(input.hash)) result.hash = input.hash;
            if (relative(result).length > 4096) result.searchParams.delete(parameter);
            return result;
        }
        function permitted(url) {
            if (!window.AppAuth?.user) return true;
            if (!window.AppAuth.canOpenPage(url.pathname)) return false;
            const scope = url.searchParams.get('community_id');
            return !scope || !window.AppAuth.isolationReady || window.AppAuth.communities.some(row => row.id.toLowerCase() === scope.toLowerCase());
        }
        function returnTarget() {
            const parameters = new URLSearchParams(window.location.search);
            if (parameters.getAll(parameter).length !== 1) return null;
            const target = localModule(parameters.get(parameter));
            const current = window.location.pathname === '/' ? '/index.html' : window.location.pathname;
            return target && target.pathname !== current && permitted(target) ? relative(target) : null;
        }
        function href(value) {
            if (typeof value !== 'string' || value.startsWith('#')) return value;
            const target = localModule(value); const current = localModule(window.location.href);
            if (!target || !current) return value;
            const scope = window.AppAuth?.communityId || current.searchParams.get('community_id');
            if (scope && uuid.test(scope)) {
                if (!target.searchParams.has('community_id')) target.searchParams.set('community_id', scope);
                if (!current.searchParams.has('community_id')) current.searchParams.set('community_id', scope);
            }
            if (target.pathname !== current.pathname) {
                // Do not reintroduce the destination deeper in its own trail.
                const source = localModule(relative(current), 0, new Set([target.pathname]));
                if (source) {
                    target.searchParams.set(parameter, relative(source));
                    if (relative(target).length > 4096) {
                        source.searchParams.delete(parameter); target.searchParams.set(parameter, relative(source));
                    }
                }
            } else if (!target.searchParams.has(parameter) && current.searchParams.has(parameter)) {
                target.searchParams.set(parameter, current.searchParams.get(parameter));
            }
            return relative(target);
        }
        function refreshLink(link) {
            const current = link.getAttribute('href'); let state = backLinks.get(link);
            if (!state) {
                state = { fallback: current, applied: null }; backLinks.set(link, state);
                new MutationObserver(() => refreshLink(link)).observe(link, { attributes: true, attributeFilter: ['href'] });
            } else if (state.applied !== null && current !== state.applied) state.fallback = current;
            const previous = returnTarget();
            const fallback = localModule(state.fallback);
            const next = previous || (fallback && permitted(fallback) ? state.fallback : window.AppAuth?.home() || '/index.html');
            state.applied = next;
            if (current !== next) link.setAttribute('href', next);
        }
        function refresh() { for (const link of document.querySelectorAll('a[data-module-back]')) refreshLink(link); }
        function preserveReturn(target) {
            const previous = returnTarget(); if (previous) target.searchParams.set(parameter, previous);
            return target;
        }
        function prepare(event) {
            const link = event.target?.closest?.('a[href]'); if (!link || link.hasAttribute('download')) return;
            if (link.hasAttribute('data-module-back')) { refreshLink(link); return; }
            const current = link.getAttribute('href'); const next = href(current);
            if (next !== current) link.setAttribute('href', next);
        }
        for (const name of ['pointerdown', 'click', 'auxclick', 'contextmenu', 'focusin']) document.addEventListener(name, prepare, true);
        document.addEventListener('DOMContentLoaded', refresh);
        return { href, returnTarget, refresh, preserveReturn };
    })();
}
