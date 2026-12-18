// Publish and export one verified, scoped report snapshot at a time.
let reportSnapshot = null;
let reportState = 'idle';
let reportGeneration = 0;
const reportSourceFlights = new Map();
const reportActions = new Set();
const reportEl = id => document.getElementById(id);
let reportCatalogFlight = null;
let reportCatalogReady = false;
let configuredReportType = null;
let reportDefinitions = Object.create(null);
let reportRutFlight = null;
let reportRutContext = '';
let reportRutSnapshotScope = '';
const reportCollator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
const financialReportDefinitions = {
    income: { title: 'Reporte de Ingresos', note: 'Solo pagos aprobados dentro de las fechas informadas.' },
    payments: { title: 'Reporte de Pagos aprobados', note: 'Conserva la consulta de pagos aprobados; no incluye pendientes ni rechazados.' },
    expenses: { title: 'Reporte de Egresos registrados', note: 'Incluye todos los estados registrados. El Balance usa únicamente egresos pagados.' },
    charges: { title: 'Reporte de Cobros', note: 'El rango se aplica al período del cobro. Los totales son los informados por la API.' },
    debt: { title: 'Reporte de Morosidad', note: 'Solo saldos positivos cuyo vencimiento es anterior a la fecha verificada de la base de datos. El rango filtra vencimientos.' },
    balance: { title: 'Balance General — movimientos informados', note: 'Pagos aprobados menos egresos pagados. La búsqueda filtra movimientos antes de resumir. No es un saldo bancario ni un balance contable certificado.' }
};

document.addEventListener('DOMContentLoaded', () => {
    reportEl('reportType').value = '';
    reportEl('reportFilters').addEventListener('input', markReportDraft);
    reportEl('reportFilters').addEventListener('change', markReportDraft);
    reportEl('reportSearch').addEventListener('focus', () => { void loadReportRutChoices(); });
    renderReportUnavailable('Seleccione un tipo y sus filtros; luego pulse Generar.');
    setReportState('idle', 'Cargando el catálogo. Todavía no se consultaron registros de reportes.');
    void loadReportCatalog();
});

function reportOptions(id, choices) {
    const select = reportEl(id); const selected = select.value;
    select.replaceChildren(new Option('Seleccione una opción', ''));
    for (const choice of [...choices].sort((a, b) => reportCollator.compare(a.label, b.label))) select.add(new Option(choice.label, choice.value));
    select.value = choices.some(choice => choice.value === selected) ? selected : '';
}
async function loadReportCatalog() {
    if (reportCatalogFlight) return reportCatalogFlight;
    const work = (async () => {
        try {
            await AppAuth.ready;
            const scope = AppAuth.communityId; const response = await reportSource('/reports/catalog');
            if (scope !== AppAuth.communityId) throw new Error('La comunidad cambió durante la consulta');
            const types = response.data?.types;
            if (!Array.isArray(types) || !types.length) throw new Error('Catálogo no disponible');
            const definitions = Object.create(null);
            for (const type of types) {
                if (!/^[a-z][a-z_]*$/.test(type.key) || Object.hasOwn(definitions, type.key) || typeof type.label !== 'string'
                    || !['records', 'financial'].includes(type.mode) || !Array.isArray(type.states)
                    || type.mode === 'financial' && !Object.hasOwn(financialReportDefinitions, type.key)) throw new Error('Catálogo no verificable');
                definitions[type.key] = { ...type, ...(financialReportDefinitions[type.key] || {}) };
            }
            reportDefinitions = definitions; reportCatalogReady = true;
            reportOptions('reportType', types.map(type => ({ value: type.key, label: type.label })));
            configuredReportType = null; syncReportFilters(); reportEl('retryReportCatalogBtn').hidden = true;
            if (!reportSnapshot) setReportState(reportEl('reportType').value ? 'draft' : 'idle', 'Catálogo disponible. Configure los filtros y pulse Generar; todavía no se consultaron registros.');
            return true;
        } catch (error) {
            reportCatalogReady = false; reportEl('retryReportCatalogBtn').hidden = false;
            if ([401, 403].includes(error.responseStatus)) { reportSnapshot = null; renderReportUnavailable('Información no disponible. Verifique su acceso.'); }
            reportEl('reportCriteriaHelp').textContent = 'No se pudo verificar el catálogo de reportes permitidos. Reintente sin cambiar sus datos.';
            setReportState('error', 'No se pudo cargar el catálogo. Use Reintentar catálogo; no se generó ningún reporte.'); return false;
        }
    })();
    reportCatalogFlight = work;
    try { return await work; } finally { if (reportCatalogFlight === work) reportCatalogFlight = null; }
}
function syncReportFilters() {
    const type = reportEl('reportType').value;
    if (configuredReportType === type) return;
    configuredReportType = type; const definition = reportDefinitions[type];
    window.RutPicker?.set('reportSearch', [], { label: 'RUT de los registros del reporte' });
    const states = definition?.states || [];
    reportOptions('reportStatusFilter', states); reportEl('reportStatusFilter').disabled = !states.length;
    for (const [field, property] of [['reportOccupancy', 'occupancyStates'], ['reportCommercial', 'commercialStates']]) {
        reportOptions(field, definition?.[property] || []);
        reportEl(field).disabled = !definition?.unitStates; reportEl(field + 'Field').hidden = !definition?.unitStates;
    }
    for (const id of ['dateFrom', 'dateTo']) {
        reportEl(id).required = definition?.dateRequired === true;
        reportEl(id).disabled = definition?.dateMode === 'none';
    }
    reportEl('reportCriteriaHelp').textContent = definition ? `${definition.group} — ${definition.note}` : 'Seleccione un tipo de reporte y configure los filtros antes de Generar.';
    reportEl('reportDateHelp').textContent = definition?.dateMode === 'none' ? 'Consulta del estado actual: este tipo no admite un corte histórico. Las fechas elegidas se conservan para otros tipos.'
        : `${definition?.dateLabel || 'Fecha del reporte'}. ${definition?.dateRequired ? 'Desde y Hasta son obligatorias.' : 'Fechas opcionales; deje ambas vacías para incluir todos los registros.'}`;
}
function reportCriteria() {
    const value = id => reportEl(id).disabled ? '' : reportEl(id).value;
    return { type: value('reportType'), from: value('dateFrom'), to: value('dateTo'), scope: AppAuth.communityId,
        status: value('reportStatusFilter'), search: value('reportSearch').trim(), occupancy: value('reportOccupancy'), commercial: value('reportCommercial') };
}
function reportCriteriaKey(criteria) { return JSON.stringify([criteria.type, criteria.from, criteria.to, criteria.scope, criteria.status, criteria.search, criteria.occupancy, criteria.commercial]); }
function reportIsCurrent() {
    return reportState === 'ready' && !!reportSnapshot && reportCriteriaKey(reportSnapshot) === reportCriteriaKey(reportCriteria());
}
function updateReportControls() {
    reportEl('generateReportBtn').disabled = reportState === 'loading';
    reportEl('generateReportBtn').textContent = reportState === 'loading' ? 'Generando...' : 'Generar';
    reportEl('exportReportBtn').disabled = !reportIsCurrent() || reportActions.has('export');
    reportEl('printReportBtn').disabled = !reportIsCurrent() || reportActions.has('print');
    reportEl('reportFilters').setAttribute('aria-busy', String(reportState === 'loading'));
    reportEl('reportStatus').dataset.state = reportState;
}
function setReportState(state, message) { reportState = state; reportEl('reportStatus').textContent = message; updateReportControls(); }
function markReportDraft() {
    ++reportGeneration; syncReportFilters();
    setReportState(reportEl('reportType').value ? 'draft' : 'idle', 'Los criterios cambiaron. Pulse Generar para consultar; todavía no se generó un nuevo reporte.');
}
function reportValidDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function reportDateKey(value) {
    if (reportValidDate(value)) return value;
    const parsed = value ? new Date(value) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) throw new Error('Fecha de reporte no verificable');
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(parsed);
}
function reportDate(value) { return reportDateKey(value).split('-').reverse().join('-'); }
function reportInRange(value, criteria) { const date = reportDateKey(value); return date >= criteria.from && date <= criteria.to; }
function reportAmount(value) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error('Importe no verificable');
    return value;
}
function reportSum(rows, field) {
    return rows.reduce((sum, row) => { const total = sum + reportAmount(row[field]); if (!Number.isSafeInteger(total)) throw new Error('Total fuera de rango'); return total; }, 0);
}
function reportSource(endpoint) {
    const key = JSON.stringify([AppAuth.communityId, endpoint]);
    if (reportSourceFlights.has(key)) return reportSourceFlights.get(key);
    const work = api.request(endpoint).finally(() => { if (reportSourceFlights.get(key) === work) reportSourceFlights.delete(key); });
    reportSourceFlights.set(key, work); return work;
}
function reportSnapshotRuts() {
    if (!reportSnapshot || reportRutSnapshotScope !== RutPicker.scope() || reportSnapshot.type !== reportEl('reportType').value) return [];
    const columns = reportSnapshot.headers.flatMap((label, index) => /\brut\b/i.test(label) ? [index] : []);
    return reportSnapshot.rows.flatMap(row => columns.map(index => row[index]).filter(value => typeof value === 'string'));
}
async function loadReportRutChoices() {
    await AppAuth.ready;
    const type = reportEl('reportType').value; const scope = RutPicker.scope(); const key = JSON.stringify([scope, type]);
    if (reportRutFlight && reportRutContext === key) return reportRutFlight;
    RutPicker.set('reportSearch', reportSnapshotRuts(), { label: 'RUT de los registros del reporte' });
    if (!type) return;
    const kinds = /provider|expense/.test(type) ? ['providers'] : /employee|contract|license|vacation|payslip|payroll/.test(type) ? ['employees']
        : /tenant|rental/.test(type) ? ['tenants'] : /owner|unit|propert|charge|debt|payment|income|balance/.test(type) ? ['owners']
            : /certificate|residen/.test(type) ? ['owners', 'tenants', 'verified'] : [];
    const work = (async () => {
        const records = await RutPicker.sources(kinds);
        if (scope !== RutPicker.scope() || type !== reportEl('reportType').value) return;
        RutPicker.set('reportSearch', [...records, ...reportSnapshotRuts()], { label: 'RUT de los registros del reporte' });
        if (document.activeElement === reportEl('reportSearch')) RutPicker.open('reportSearch');
    })();
    reportRutFlight = work; reportRutContext = key;
    try { return await work; } finally { if (reportRutFlight === work) reportRutFlight = null; }
}
function reportArray(response) { if (!Array.isArray(response.data)) throw new Error('Datos de reporte incompletos'); return response.data; }
function reportRowStatus(value) { return ({ approved: 'Aprobado', pending: 'Pendiente', rejected: 'Rechazado', paid: 'Pagado', overdue: 'Vencido', partial: 'Parcial' })[value] || value || 'Sin estado informado'; }
function reportSearchKey(value) { return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' '); }
function reportText(value) { return String(value ?? '').replace(/([a-f0-9]{4})[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{8}([a-f0-9]{4})/gi, '$1…$2'); }
function reportSearchMatches(row, criteria) { return !criteria.search || reportSearchKey(reportText(row.join(' '))).includes(reportSearchKey(reportText(criteria.search))); }
function financialReportModel(headers, sourceRows, criteria, identifiers = []) {
    const rows = sourceRows.filter((row, index) => reportSearchMatches([...row, ...(identifiers[index] || [])], criteria));
    const total = rows.reduce((sum, row) => reportAmount(sum + reportAmount(row.at(-1))), 0);
    return { headers, rows, total, totalKind: 'money' };
}
function paymentReportRow(row) { return [reportDate(row.payment_date), row.properties?.unit_number || '—', row.properties?.owners?.full_name || 'Sin propietario informado', reportAmount(row.amount)]; }
function expenseReportRow(row) { return [reportDate(row.expense_date), row.providers?.name || row.provider_rut || '—', row.expense_categories?.name || '—', reportRowStatus(row.status), reportAmount(row.amount)]; }
async function loadRecordReport(criteria) {
    const query = new URLSearchParams();
    for (const key of ['from', 'to', 'status', 'search', 'occupancy', 'commercial']) if (criteria[key]) query.set(key, criteria[key]);
    const response = await reportSource('/reports/records/' + criteria.type + (query.size ? '?' + query : ''));
    const model = response.data; const allowed = ['text', 'money', 'number', 'date', 'datetime', 'period'];
    if (response.community_id && response.community_id !== criteria.scope || model?.type !== criteria.type || model.totalKind !== 'count'
        || !Array.isArray(model.columns) || model.columns.length < 2 || !Array.isArray(model.rows) || model.count !== model.rows.length
        || model.total !== model.count || model.rows.length > 10000
        || !model.columns.every(column => typeof column.label === 'string' && allowed.includes(column.format))) throw new Error('Datos de reporte incompletos');
    const formats = model.columns.map(column => column.format);
    const rows = model.rows.map(row => {
        if (!Array.isArray(row) || row.length !== formats.length) throw new Error('Fila de reporte incompleta');
        return row.map((value, index) => {
            if (value == null) return null;
            if (['money', 'number'].includes(formats[index])) return reportAmount(value);
            if (typeof value !== 'string') throw new Error('Valor de reporte no verificable');
            if (['date', 'period'].includes(formats[index])) reportDateKey(value);
            if (formats[index] === 'datetime' && Number.isNaN(Date.parse(value))) throw new Error('Fecha de registro no verificable');
            return value;
        });
    });
    return { headers: model.columns.map(column => column.label), formats, rows, total: model.count, totalKind: 'count' };
}

async function loadReportModel(criteria) {
    if (reportDefinitions[criteria.type].mode === 'records') return loadRecordReport(criteria);
    switch (criteria.type) {
        case 'income': case 'payments': {
            const data = reportArray(await reportSource('/payments')).filter(row => reportInRange(row.payment_date, criteria) && row.status === 'approved');
            return financialReportModel(['Fecha', 'Unidad', 'Propietario', 'Monto'], data.map(paymentReportRow), criteria, data.map(row => [row.properties?.owner_rut]));
        }
        case 'expenses': {
            const data = reportArray(await reportSource('/expenses')).filter(row => reportInRange(row.expense_date, criteria) && (!criteria.status || row.status === criteria.status));
            return financialReportModel(['Fecha', 'Proveedor', 'Categoría', 'Estado', 'Monto'], data.map(expenseReportRow), criteria, data.map(row => [row.provider_rut]));
        }
        case 'charges': {
            const data = reportArray(await reportSource('/charges')).filter(row => reportInRange(row.period, criteria) && (!criteria.status || row.status === criteria.status));
            return financialReportModel(['Período', 'Unidad', 'Concepto', 'Monto'], data.map(row => [formatPeriod(row.period), row.properties?.unit_number || '—', row.concept || 'Gasto común', reportAmount(row.total)]), criteria, data.map(row => [row.properties?.owner_rut]));
        }
        case 'debt': {
            const [charges, arrears] = await Promise.all([reportSource('/charges'), reportSource('/arrears?minMonths=1&sortBy=days')]);
            const asOf = arrears.data?.as_of;
            if (!reportValidDate(asOf) || !Array.isArray(arrears.data?.arrears)) throw new Error('Falta la fecha verificada de morosidad');
            // Reuse the canonical arrears condition and stored balances, not a
            // browser-clock cutoff or an independent debt/interest calculation.
            const data = reportArray(charges).filter(row => reportAmount(row.balance) > 0 && reportDateKey(row.due_date) < asOf && reportInRange(row.due_date, criteria));
            return { ...financialReportModel(['Unidad', 'Propietario', 'Vencimiento', 'Saldo vencido'], data.map(row => [row.properties?.unit_number || '—', row.properties?.owners?.full_name || 'Sin propietario informado', reportDate(row.due_date), reportAmount(row.balance)]), criteria, data.map(row => [row.properties?.owner_rut])), asOf };
        }
        case 'balance': {
            const [payments, expenses] = await Promise.all([reportSource('/payments'), reportSource('/expenses')]);
            const incomeRows = reportArray(payments).filter(row => reportInRange(row.payment_date, criteria) && row.status === 'approved' && reportSearchMatches([...paymentReportRow(row), row.properties?.owner_rut], criteria));
            const expenseRows = reportArray(expenses).filter(row => reportInRange(row.expense_date, criteria) && row.status === 'paid' && reportSearchMatches([...expenseReportRow(row), row.provider_rut], criteria));
            const income = reportSum(incomeRows, 'amount'); const outgoings = reportSum(expenseRows, 'amount'); const total = reportAmount(income - outgoings);
            return { headers: ['Concepto', 'Monto'], rows: [['Ingresos (pagos aprobados)', income], ['Egresos pagados', outgoings], ['Diferencia registrada', total]], total, totalKind: 'money' };
        }
        default: throw new Error('Tipo de reporte no válido');
    }
}

async function generateReport(event) {
    event?.preventDefault();
    const generation = ++reportGeneration;
    await AppAuth.ready;
    if (!reportCatalogReady && !await loadReportCatalog()) return false;
    if (generation !== reportGeneration) return false;
    syncReportFilters();
    const criteria = reportCriteria();
    if (reportSnapshot && reportSnapshot.scope !== criteria.scope) { reportSnapshot = null; renderReportUnavailable('Seleccione una consulta de esta comunidad.'); }
    if (!Object.hasOwn(reportDefinitions, criteria.type)) {
        setReportState('idle', 'Seleccione un tipo de reporte. No se consultaron importes.'); return false;
    }
    const definition = reportDefinitions[criteria.type];
    if (definition.dateRequired && (!criteria.from || !criteria.to) || criteria.from && !reportValidDate(criteria.from)
        || criteria.to && !reportValidDate(criteria.to) || criteria.from && criteria.to && criteria.from > criteria.to) {
        setReportState('invalid', 'Seleccione fechas válidas: Desde no puede ser posterior a Hasta. El reporte anterior no se puede exportar con estos criterios.'); return false;
    }
    setReportState('loading', reportSnapshot ? 'Generando. Se conserva el último reporte verificado, sin exportación ni impresión mientras se consulta.' : 'Consultando los datos del reporte...');
    try {
        const model = await loadReportModel(criteria);
        if (generation !== reportGeneration) return false;
        if (criteria.scope !== AppAuth.communityId) throw new Error('La comunidad cambió durante la consulta');
        if (reportCriteriaKey(criteria) !== reportCriteriaKey(reportCriteria())) { setReportState('draft', 'Los criterios cambiaron. Genere nuevamente la consulta.'); return false; }
        const snapshot = Object.freeze({ ...criteria, ...model, title: definition.title, note: definition.note, label: definition.label,
            dateMode: definition.dateMode, dateLabel: definition.dateLabel, filterSummary: reportFilterSummary(criteria, definition),
            rows: Object.freeze(model.rows.map(row => Object.freeze(row.map(value => typeof value === 'string' ? reportText(value) : value)))), headers: Object.freeze([...model.headers]),
            formats: Object.freeze(model.formats || model.headers.map((_, index) => index === model.headers.length - 1 ? 'money' : 'text')),
            loadedAt: new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago' }) });
        reportSnapshot = snapshot; renderReportSnapshot(snapshot);
        reportRutSnapshotScope = RutPicker.scope();
        RutPicker.set('reportSearch', reportSnapshotRuts(), { label: 'RUT de los registros del reporte' });
        const noun = criteria.type === 'balance' ? snapshot.rows.length === 1 ? 'concepto' : 'conceptos' : snapshot.rows.length === 1 ? 'registro' : 'registros';
        setReportState('ready', `Reporte verificado: ${snapshot.rows.length} ${noun}. Puede exportar o imprimir esta consulta.`);
        return true;
    } catch (error) {
        if (generation !== reportGeneration) return false;
        if (criteria.scope !== AppAuth.communityId || [401, 403].includes(error.responseStatus)) reportSnapshot = null;
        if (!reportSnapshot) renderReportUnavailable('Información no disponible. Genere nuevamente la consulta.');
        const detail = [400, 413, 503].includes(error.responseStatus) ? ` ${error.message}` : '';
        setReportState('error', 'No se pudo verificar el reporte solicitado.' + detail + ' El resultado anterior, si existe, conserva sus criterios pero no se puede exportar ni imprimir. Reintente Generar.');
        return false;
    }
}

function reportFilterSummary(criteria, definition) {
    const label = (choices, value) => choices?.find(choice => choice.value === value)?.label || 'Todas las opciones';
    return [`Estado: ${label(definition.states, criteria.status)}`, `Búsqueda: ${criteria.search ? reportText(criteria.search) : 'Sin filtro'}`,
        ...(definition.unitStates ? [`Ocupación: ${label(definition.occupancyStates, criteria.occupancy)}`, `Situación comercial: ${label(definition.commercialStates, criteria.commercial)}`] : [])].join(' · ');
}
function reportPeriodLabel(snapshot) {
    if (snapshot.dateMode === 'none') return 'Estado actual (sin rango de fechas)';
    if (!snapshot.from && !snapshot.to) return 'Sin límite de fechas';
    return (snapshot.from ? reportDate(snapshot.from) : 'Sin límite inicial') + ' — ' + (snapshot.to ? reportDate(snapshot.to) : 'Sin límite final');
}
function reportCell(value, format = 'text') {
    if (value == null) return '—';
    if (format === 'money') return formatMoney(value);
    if (format === 'number') return new Intl.NumberFormat('es-CL').format(value);
    if (format === 'date') return reportDate(value);
    if (format === 'period') return formatPeriod(value);
    if (format === 'datetime') return new Date(value).toLocaleString('es-CL', { timeZone: 'America/Santiago' });
    return String(value);
}
function reportTotalText(snapshot) { return snapshot.totalKind === 'count' ? new Intl.NumberFormat('es-CL').format(snapshot.total) : formatMoney(snapshot.total); }
function reportCellClass(format) {
    if (['money', 'number'].includes(format)) return 'text-right reports-number-cell';
    return ['date', 'datetime', 'period'].includes(format) ? 'reports-date-cell' : '';
}
function setHeaders(headers) { reportEl('reportHeaders').innerHTML = headers.map(header => `<th>${escapeHtml(header)}</th>`).join(''); }
function renderReportUnavailable(message) {
    setHeaders(['Información', 'Monto']); reportEl('reportBody').innerHTML = `<tr><td colspan="2">${escapeHtml(message)}</td></tr>`;
    reportEl('reportTitle').textContent = 'Reporte no disponible'; reportEl('reportPeriod').textContent = '—';
    reportEl('reportTotal').textContent = '—'; reportEl('reportTotalLabel').colSpan = 1; reportEl('reportTotalLabel').textContent = 'Total';
    reportEl('reportNote').textContent = ''; reportEl('reportAppliedFilters').textContent = ''; reportEl('reportAsOf').textContent = '';
}
function renderReportSnapshot(snapshot) {
    setHeaders(snapshot.headers);
    reportEl('reportTitle').textContent = snapshot.title;
    reportEl('reportPeriod').textContent = reportPeriodLabel(snapshot);
    reportEl('reportNote').textContent = snapshot.note;
    reportEl('reportAppliedFilters').textContent = snapshot.filterSummary;
    reportEl('reportAsOf').textContent = snapshot.asOf ? 'Corte de morosidad (fecha de la base de datos): ' + reportDate(snapshot.asOf) : 'Consulta cargada: ' + snapshot.loadedAt + ' (hora de Santiago).';
    reportEl('reportBody').innerHTML = snapshot.rows.map(row => `<tr>${row.map((value, index) => `<td class="${reportCellClass(snapshot.formats[index])}">${snapshot.headers[index]==='Unidad'?UnitStates.reference(String(value??'')):snapshot.type==='units'&&['Estado','Ocupación','Situación comercial'].includes(snapshot.headers[index])?UnitStates.textBadge(reportCell(value,snapshot.formats[index])):escapeHtml(reportCell(value, snapshot.formats[index]))}</td>`).join('')}</tr>`).join('')
        || `<tr><td colspan="${snapshot.headers.length}">No hay registros para los filtros verificados. Esta consulta no certifica una ausencia global de deuda u obligaciones.</td></tr>`;
    reportEl('reportTotalLabel').colSpan = snapshot.headers.length - 1;
    reportEl('reportTotalLabel').textContent = snapshot.totalKind === 'count' ? 'Registros' : 'Total';
    reportEl('reportTotal').textContent = reportTotalText(snapshot);
}

function exportReport() {
    if (!reportIsCurrent() || reportActions.has('export')) { updateReportControls(); return; }
    const snapshot = reportSnapshot; reportActions.add('export'); updateReportControls();
    try {
        const community = reportText(AppAuth.communities.find(row => row.id === snapshot.scope)?.name || 'Comunidad seleccionada');
        const records = [[snapshot.title], ['Comunidad', community], ['Desde', snapshot.from, 'Hasta', snapshot.to],
            ['Rango', reportPeriodLabel(snapshot)], ['Fecha aplicada a', snapshot.dateLabel || 'Fecha del movimiento'], ['Filtros', snapshot.filterSummary],
            ...(snapshot.asOf ? [['Corte de morosidad', snapshot.asOf]] : []), [snapshot.note], [], [...snapshot.headers], ...snapshot.rows.map(row => [...row]), [], [snapshot.totalKind === 'count' ? 'Registros' : 'Total', snapshot.total]];
        const csv = records.map(row => row.map(csvCell).join(';')).join('\r\n');
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' }); const link = document.createElement('a'); const url = URL.createObjectURL(blob);
        const name = reportSearchKey(snapshot.label).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'consulta';
        try { link.href = url; link.download = `reporte_${name}_${snapshot.from || 'sin_inicio'}_${snapshot.to || 'sin_fin'}.csv`; link.click(); }
        finally { URL.revokeObjectURL(url); }
    } finally { setTimeout(() => { reportActions.delete('export'); updateReportControls(); }, 500); }
}
function printReport() {
    if (!reportIsCurrent() || reportActions.has('print')) { updateReportControls(); return; }
    const popup = window.open('', '_blank'); if (!popup) return showToast('Permita abrir la ventana de impresión', 'warning');
    const snapshot = reportSnapshot; popup.opener = null; reportActions.add('print'); updateReportControls();
    try {
        const community = reportText(AppAuth.communities.find(row => row.id === snapshot.scope)?.name || 'Comunidad seleccionada');
        popup.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(snapshot.title)}</title><style>body{font:12px Arial,sans-serif}table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:6px;text-align:left;overflow-wrap:anywhere}.text-right{text-align:right}</style></head><body><h1>${escapeHtml(snapshot.title)}</h1><p>${escapeHtml(community)}</p><p>${escapeHtml(reportPeriodLabel(snapshot))}</p><p>${escapeHtml(snapshot.dateLabel || 'Fecha del movimiento')}</p><p>${escapeHtml(snapshot.filterSummary)}</p>${snapshot.asOf ? `<p>Corte de morosidad: ${reportDate(snapshot.asOf)}</p>` : ''}<p>${escapeHtml(snapshot.note)}</p><table><thead><tr>${snapshot.headers.map(header => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${snapshot.rows.map(row => `<tr>${row.map((value, index) => `<td>${escapeHtml(reportCell(value, snapshot.formats[index]))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${snapshot.headers.length}">Sin registros en esta consulta verificada.</td></tr>`}</tbody></table><p>${snapshot.totalKind === 'count' ? 'Registros' : 'Total'}: ${reportTotalText(snapshot)}</p><p>Consulta informativa. No acredita una transferencia ni reemplaza documentación firmada.</p></body></html>`);
        popup.document.close(); popup.print();
    } catch { showToast('No se pudo imprimir la consulta', 'error'); }
    finally { setTimeout(() => { reportActions.delete('print'); updateReportControls(); }, 500); }
}
