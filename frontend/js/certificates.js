// Certificate documents are authentic uploads, never generated legal statements.
let publishedCertificates = [];
let certificateProperties = [];
let certificateState = 'idle';
let certificateUnitsReady = false;
let certificateLoaded = false;
let certificateLoadFlight = null;
let certificateAction = null;
let certificateDenied = false;
let certificateScope = null;
let certificateAttemptKey = '';
let certificatePage = 1;
let certificateAppliedFilters = { search: '', unit: '', type: '', status: '' };
let certificateFiltered = [];
const certificateDownloads = new Set();
const certificateEl = id => document.getElementById(id);
const certificateTypes = { residency: 'Residencia', debt_status: 'Situación de deuda', other: 'Otro administrativo' };
const certificateStatuses = { issued: 'Publicado', revoked: 'Revocado' };
const certificatePageSize = 5;
const certificateUuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const certificateCanManage = type => AppAuth.can(type === 'debt_status' ? 'certificates.financial' : 'certificates.manage');
const certificateCanPublish = () => !certificateDenied && AppAuth.can('files.upload') && AppAuth.can('properties.read')
    && (AppAuth.can('certificates.manage') || AppAuth.can('certificates.financial'));
const certificateReady = () => !certificateDenied && certificateState === 'ready' && certificateScope === AppAuth.communityId;
const certificateFilters = () => ({ search: certificateEl('certificateFilterSearch').value.trim(), unit: certificateEl('certificateFilterUnit').value,
    type: certificateEl('certificateFilterType').value, status: certificateEl('certificateFilterStatus').value });
const certificateFiltersDirty = () => JSON.stringify(certificateFilters()) !== JSON.stringify(certificateAppliedFilters);

document.addEventListener('DOMContentLoaded', () => {
    certificateEl('certificateForm').addEventListener('submit', publishCertificate);
    certificateEl('refreshCertificatesBtn').addEventListener('click', () => { if (!certificateAction) void loadCertificates(); });
    certificateEl('reviewCertificateAttemptBtn').addEventListener('click', reviewCertificateAttempt);
    certificateEl('clearCertificateDraftBtn').addEventListener('click', () => {
        if (certificateAction || !confirm('¿Limpiar el borrador sin modificar documentos registrados? La clave de un intento pendiente se conserva.')) return;
        certificateEl('certificateForm').reset(); certificateEl('certificateError').textContent = ''; updateCertificateControls();
    });
    certificateEl('certificateFilterForm').addEventListener('submit', async event => {
        event.preventDefault(); if (certificateAction) return;
        if (!certificateReady() && !await loadCertificates()) return;
        certificateAppliedFilters = certificateFilters(); certificatePage = 1; renderCertificateList();
    });
    certificateEl('certificateFilterForm').addEventListener('input', updateCertificateControls);
    certificateEl('certificateFilterForm').addEventListener('change', updateCertificateControls);
    certificateEl('clearCertificateFiltersBtn').addEventListener('click', () => {
        if (certificateAction) return;
        certificateEl('certificateFilterForm').reset(); certificateAppliedFilters = certificateFilters(); certificatePage = 1; renderCertificateList();
    });
    certificateEl('exportCertificatesBtn').addEventListener('click', exportCertificateList);
    certificateEl('printCertificatesBtn').addEventListener('click', printCertificateList);
    certificateEl('certificatesBody').addEventListener('click', event => {
        const link = event.target.closest('a[data-certificate]');
        if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
            event.preventDefault(); void downloadPublishedCertificate(link.dataset.certificate);
        }
        const button = event.target.closest('button[data-revoke]'); if (button) void revokePublishedCertificate(button.dataset.revoke);
    });
    window.addEventListener('beforeunload', event => { if (certificateAction) { event.preventDefault(); event.returnValue = ''; } });
    updateCertificateControls();
    void (async () => { await AppAuth.ready; certificateEl('legacyCertificates').hidden = !AppAuth.can('certificates.read'); if (AppAuth.can('certificates.read')) await loadCertificates(); })();
    void (async () => {
        await AppAuth.ready;
        const stored = api.readOperationKey(await api.operationStorageKey('/certificates'));
        if (stored && !certificateDenied) {
            certificateAttemptKey = stored;
            certificateNotice('warning', 'Hay un intento de publicación pendiente de revisar. Consulte el listado y vuelva a elegir sus datos y el mismo PDF para confirmarlo sin duplicar documentos.');
        }
    })();
});

function certificateNotice(state, message) {
    certificateEl('certificateOperationNotice').dataset.state = state; certificateEl('certificateOperationNotice').textContent = message; updateCertificateControls();
}
function updateCertificateControls() {
    const busy = !!certificateAction;
    certificateEl('certificateFields').disabled = busy || !certificateCanPublish();
    certificateEl('publishCertificateBtn').disabled = busy || !certificateReady() || !certificateUnitsReady || !certificateCanPublish();
    certificateEl('certificatePublishSection').hidden = !!AppAuth.user && !certificateCanPublish();
    certificateEl('publishCertificateBtn').textContent = certificateAction === 'publish' ? 'Publicando certificado...' : 'Publicar certificado';
    certificateEl('refreshCertificatesBtn').disabled = busy || !!certificateLoadFlight || certificateDenied;
    certificateEl('reviewCertificateAttemptBtn').hidden = !certificateAttemptKey || certificateDenied;
    certificateEl('reviewCertificateAttemptBtn').disabled = busy;
    for (const node of certificateEl('certificateFilterForm').querySelectorAll('input,select,button')) node.disabled = busy || certificateDenied;
    for (const node of certificateEl('certificatesBody').querySelectorAll('button')) node.disabled = busy || !certificateReady();
    for (const link of certificateEl('certificatesBody').querySelectorAll('a[data-certificate]')) {
        const enabled = !busy && certificateReady() && !certificateDownloads.has(link.dataset.certificate);
        link.setAttribute('aria-disabled', String(!enabled)); link.tabIndex = enabled ? 0 : -1;
        if (enabled) link.href = AppAuth.scopedUrl('/api/certificates/' + link.dataset.certificate + '/download'); else link.removeAttribute('href');
    }
    for (const button of certificateEl('certificatePagination').querySelectorAll('button')) {
        button.dataset.initialDisabled ??= String(button.disabled); button.disabled = busy || !certificateReady() || button.dataset.initialDisabled === 'true';
    }
    for (const id of ['exportCertificatesBtn', 'printCertificatesBtn']) certificateEl(id).disabled = busy || !certificateReady() || !certificateFiltered.length || certificateFiltersDirty();
    certificateEl('certificateForm').setAttribute('aria-busy', String(busy));
    certificateEl('certificateFilterNotice').textContent = certificateFiltersDirty() ? 'Hay filtros sin aplicar. Pulse Filtrar antes de exportar o imprimir.' : 'Se muestran los filtros aplicados. CSV e impresión incluyen todos sus resultados, no solo esta página.';
}
function certificateBusy(action) {
    if (action && certificateAction) return false;
    if (action) AppAuth.beginWrite(); else if (certificateAction) AppAuth.endWrite();
    certificateAction = action; updateCertificateControls(); return true;
}
function clearCertificateAccess() {
    certificateDenied = true; certificateState = 'error'; certificateUnitsReady = false; publishedCertificates = []; certificateProperties = []; certificateFiltered = [];
    certificateEl('certificateForm').reset();
    for (const id of ['certificateProperty', 'certificateType', 'certificateFilterUnit', 'certificateFilterType']) FormSelects.populate(id, []);
    certificateEl('certificatesBody').innerHTML = '<tr><td colspan="6">Información no disponible. Vuelva a ingresar para verificar sus permisos.</td></tr>';
    certificateEl('certificatePagination').replaceChildren(); certificateEl('certificatePaginationInfo').textContent = 'Información no disponible';
    certificateEl('certificateDataNotice').dataset.state = 'error'; certificateEl('certificateDataNotice').textContent = 'La autorización para consultar certificados dejó de estar vigente.';
    updateCertificateControls();
}
async function loadCertificates() {
    if (certificateLoadFlight) return certificateLoadFlight;
    if (certificateDenied || certificateAction) return false;
    certificateState = 'loading'; updateCertificateControls();
    certificateEl('certificateDataNotice').dataset.state = 'loading'; certificateEl('certificateDataNotice').textContent = 'Consultando certificados y opciones autorizadas. Se conserva el borrador.';
    const work = (async () => {
        try {
            await AppAuth.ready;
            if (!AppAuth.can('certificates.read')) throw Object.assign(new Error('No se pudo verificar el permiso de consulta'), { responseStatus: 403 });
            const scope = AppAuth.communityId;
            const [documents, units] = await Promise.allSettled([api.request('/certificates'), AppAuth.can('properties.read') ? api.getProperties() : Promise.resolve({ data: [] })]);
            for (const result of [documents, units]) if (result.status === 'rejected' && [401, 403].includes(result.reason.responseStatus)) throw result.reason;
            if (certificateDenied) return false;
            if (scope !== AppAuth.communityId) throw new Error('La comunidad cambió durante la consulta');
            if (documents.status === 'rejected') throw documents.reason;
            const rows = documents.value.data;
            if (!Array.isArray(rows) || rows.some(row => !certificateUuid(row.id) || !certificateUuid(row.property_id) || !certificateUuid(row.file_id)
                || typeof row.title !== 'string' || typeof row.unit_number !== 'string' || !Object.hasOwn(certificateTypes, row.certificate_type)
                || !Object.hasOwn(certificateStatuses, row.status))) throw new Error('La respuesta de certificados está incompleta');
            publishedCertificates = rows; certificateLoaded = true; certificateScope = scope;
            certificateUnitsReady = units.status === 'fulfilled' && Array.isArray(units.value.data)
                && units.value.data.every(unit => certificateUuid(unit.id) && typeof unit.unit_number === 'string');
            if (certificateUnitsReady) certificateProperties = units.value.data.filter(unit => unit.active !== false && !unit.deleted_at);
            updateCertificateSelectors(); certificateState = 'ready'; renderCertificateList();
            certificateEl('certificateDataNotice').dataset.state = certificateUnitsReady ? 'ready' : 'warning';
            certificateEl('certificateDataNotice').textContent = certificateUnitsReady ? 'Certificados autorizados actualizados. Se conservaron los filtros y el borrador.' : 'Certificados consultados. No se pudieron verificar las unidades para publicar; use Actualizar antes de registrar un documento.';
            return true;
        } catch (error) {
            if ([401, 403].includes(error.responseStatus)) { clearCertificateAccess(); return false; }
            certificateState = 'error'; certificateUnitsReady = false;
            certificateEl('certificateDataNotice').dataset.state = 'error'; certificateEl('certificateDataNotice').textContent = 'No se pudo actualizar la consulta. La información no está verificada; el borrador se conserva. ' + error.message;
            if (!certificateLoaded) {
                certificateEl('certificatesBody').innerHTML = '<tr><td colspan="6">Información no disponible. Use Actualizar.</td></tr>';
                certificateEl('certificatePaginationInfo').textContent = 'Información no disponible';
            }
            return false;
        }
    })();
    certificateLoadFlight = work; updateCertificateControls();
    try { return await work; } finally { if (certificateLoadFlight === work) certificateLoadFlight = null; updateCertificateControls(); }
}
function updateCertificateSelectors() {
    const types = Object.entries(certificateTypes).map(([value, label]) => ({ value, label }));
    FormSelects.populate('certificateProperty', certificateProperties.map(unit => ({ value: unit.id, label: unit.unit_number })), certificateEl('certificateProperty').value);
    UnitStates.select('certificateProperty',certificateProperties);
    FormSelects.populate('certificateType', types.filter(type => certificateCanManage(type.value)), certificateEl('certificateType').value);
    const units = new Map(publishedCertificates.map(row => [row.property_id, row.unit_number]));
    FormSelects.populate('certificateFilterUnit', [...units].map(([value, label]) => ({ value, label })), certificateEl('certificateFilterUnit').value);
    FormSelects.populate('certificateFilterType', types.filter(type => publishedCertificates.some(row => row.certificate_type === type.value)), certificateEl('certificateFilterType').value);
    FormSelects.populate('certificateFilterStatus', Object.entries(certificateStatuses).map(([value, label]) => ({ value, label })), certificateEl('certificateFilterStatus').value);
}
function renderCertificateList() {
    if (certificateDenied) return;
    const query = certificateAppliedFilters.search.toLocaleLowerCase('es-CL');
    certificateFiltered = publishedCertificates.filter(row => (!query || [row.title, row.unit_number].some(value => value.toLocaleLowerCase('es-CL').includes(query)))
        && (!certificateAppliedFilters.unit || row.property_id === certificateAppliedFilters.unit)
        && (!certificateAppliedFilters.type || row.certificate_type === certificateAppliedFilters.type)
        && (!certificateAppliedFilters.status || row.status === certificateAppliedFilters.status));
    const pages = Math.max(1, Math.ceil(certificateFiltered.length / certificatePageSize)); certificatePage = Math.min(Math.max(1, certificatePage), pages);
    const offset = (certificatePage - 1) * certificatePageSize;
    certificateEl('certificatesBody').innerHTML = certificateFiltered.slice(offset, offset + certificatePageSize).map(row => `<tr>
        <td>${UnitStates.reference(row)}</td><td>${escapeHtml(row.title)}</td><td>${certificateTypes[row.certificate_type]}</td><td>${certificateStatuses[row.status]}</td><td>${formatLocalDate(row.created_at)}</td>
        <td><a class="certificate-download" data-certificate="${escapeHtml(row.id)}" href="${escapeHtml(AppAuth.scopedUrl('/api/certificates/' + row.id + '/download'))}">Descargar PDF</a>
        ${row.status === 'issued' && certificateCanManage(row.certificate_type) ? `<button type="button" class="certificate-revoke" data-revoke="${escapeHtml(row.id)}">Revocar</button>` : ''}</td></tr>`).join('')
        || `<tr><td colspan="6">${publishedCertificates.length ? 'No hay certificados que coincidan con los filtros aplicados.' : 'Todavía no hay certificados registrados.'}</td></tr>`;
    certificateEl('certificatePaginationInfo').textContent = certificateFiltered.length ? `Mostrando ${offset + 1} a ${Math.min(offset + certificatePageSize, certificateFiltered.length)} de ${certificateFiltered.length} certificados.` : 'Sin resultados en la consulta verificada.';
    certificateEl('certificatePagination').innerHTML = paginationMarkup(certificateFiltered.length, certificatePageSize, certificatePage, 'changeCertificatePage'); updateCertificateControls();
}
function changeCertificatePage(page) {
    if (!certificateReady() || certificateAction || !Number.isInteger(page)) return;
    certificatePage = page; renderCertificateList();
}
async function publishCertificate(event) {
    event.preventDefault();
    if (certificateAction || !certificateReady() || !certificateUnitsReady || !certificateCanPublish()) return;
    const model = { property_id: certificateEl('certificateProperty').value, certificate_type: certificateEl('certificateType').value, title: certificateEl('certificateTitle').value.trim() };
    const file = certificateEl('certificateFile').files[0];
    certificateEl('certificateError').textContent = '';
    if (!certificateProperties.some(unit => unit.id === model.property_id) || !Object.hasOwn(certificateTypes, model.certificate_type) || !certificateCanManage(model.certificate_type) || !model.title || model.title.length > 200) {
        certificateEl('certificateError').textContent = 'Seleccione una unidad y tipo permitidos, e indique un título de hasta 200 caracteres.'; return;
    }
    if (!file || file.type !== 'application/pdf' || file.size > 10 * 1024 * 1024) { certificateEl('certificateError').textContent = 'Seleccione un PDF válido de hasta 10 MB.'; return; }
    certificateBusy('publish'); let confirmed = false;
    try {
        if (await file.slice(0, 5).text() !== '%PDF-') throw new Error('El archivo no contiene una firma PDF válida.');
        certificateAttemptKey = await api.getOperationKey('/certificates'); updateCertificateControls();
        certificateNotice('loading', 'Cargando y publicando el documento. Espere la confirmación del mismo intento.');
        const uploaded = await api.uploadFile(file, 'certificates', certificateAttemptKey);
        if (!certificateUuid(uploaded.fileId)) throw new Error('No se recibió una confirmación válida del archivo.');
        const response = await api.request('/certificates', { method: 'POST', idempotencyKey: certificateAttemptKey, deferOperationAcknowledgement: true,
            body: JSON.stringify({ ...model, file_id: uploaded.fileId }) });
        const saved = response.data;
        if (!certificateUuid(saved?.id) || saved.file_id !== uploaded.fileId || saved.property_id !== model.property_id || saved.title !== model.title
            || saved.certificate_type !== model.certificate_type || saved.status !== 'issued') throw new Error('No se recibió una confirmación verificable de la publicación.');
        if (certificateDenied) return;
        const cleared = await api.acknowledgeOperation('/certificates', certificateAttemptKey);
        if (cleared) certificateAttemptKey = '';
        certificateEl('certificateForm').reset(); certificatePage = 1; confirmed = true;
        certificateNotice('success', 'Certificado publicado y confirmado en esta comunidad.' + (response.idempotencyReplayed ? ' Se confirmó el registro original, sin duplicar el documento.' : '')
            + (cleared ? '' : ' La clave del intento sigue pendiente de revisión en este navegador.'));
    } catch (error) {
        if ([401, 403].includes(error.responseStatus)) clearCertificateAccess();
        certificateEl('certificateError').textContent = error.message;
        certificateNotice(certificateAttemptKey ? 'warning' : 'error', certificateAttemptKey ? 'No se confirmó la publicación. Revise el listado o reintente los mismos datos y PDF; se conserva la clave para no duplicar documentos. ' + error.message : error.message);
    } finally { certificateBusy(null); }
    if (confirmed) await loadCertificates();
}
async function reviewCertificateAttempt() {
    if (certificateAction || !certificateAttemptKey || certificateDenied) return;
    if (!confirm('Revise primero si el certificado ya está registrado. Dar este intento por revisado solo quita su clave del navegador: no cancela, revoca ni borra documentos. Una publicación posterior será un intento nuevo. ¿Continuar?')) return;
    certificateBusy('review');
    try {
        if (!await api.acknowledgeOperation('/certificates', certificateAttemptKey)) throw new Error('No se pudo limpiar la referencia de este intento.');
        certificateAttemptKey = ''; certificateNotice('ready', 'Intento dado por revisado en este navegador. No se modificó ningún documento.');
    } catch (error) { certificateNotice('error', error.message); }
    finally { certificateBusy(null); }
}
async function revokePublishedCertificate(id) {
    if (certificateAction || !certificateReady()) return;
    const row = publishedCertificates.find(item => item.id === id);
    if (!row || row.status !== 'issued' || !certificateCanManage(row.certificate_type)) return;
    if (!confirm('¿Revocar este certificado? Sus residentes dejarán de poder descargarlo. El PDF y la consulta administrativa se conservarán.')) return;
    certificateBusy('revoke'); let confirmed = false;
    try {
        const response = await api.request('/certificates/' + encodeURIComponent(id) + '/revoke', { method: 'POST' });
        if (response.data !== true) throw new Error('No se recibió una confirmación verificable de la revocación.');
        confirmed = true;
        certificateNotice('success', 'Certificado revocado. El documento se conserva para su consulta administrativa.');
    } catch (error) {
        if ([401, 403].includes(error.responseStatus)) clearCertificateAccess();
        certificateNotice('warning', 'No se confirmó la revocación. Actualice o repita la consulta; una revocación ya aplicada no volverá a modificar su historial. ' + error.message);
    } finally { certificateBusy(null); }
    if (confirmed) await loadCertificates();
}
async function downloadPublishedCertificate(id) {
    if (!certificateReady() || certificateDownloads.has(id)) return;
    const row = publishedCertificates.find(item => item.id === id); if (!row) return;
    certificateDownloads.add(id); updateCertificateControls();
    try {
        const response = await authenticatedFetch(AppAuth.scopedUrl('/api/certificates/' + encodeURIComponent(id) + '/download'), { signal: AbortSignal.timeout(20000) });
        if (!response.ok) {
            const body = await response.json().catch(() => ({})); throw Object.assign(new Error(body.error || 'No se pudo descargar el documento.'), { responseStatus: response.status });
        }
        if (!response.headers.get('Content-Type')?.includes('application/pdf')) throw new Error('El servidor no confirmó un PDF válido.');
        const blob = await response.blob(); if (certificateDenied) return;
        saveCertificateBlob(blob, row.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 140) + '.pdf');
    } catch (error) {
        if ([401, 403].includes(error.responseStatus)) clearCertificateAccess();
        certificateNotice('error', 'No se descargó el documento. ' + error.message);
    } finally { certificateDownloads.delete(id); updateCertificateControls(); }
}
function saveCertificateBlob(blob, filename) {
    const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function certificateReportRows() {
    return certificateFiltered.map(row => [row.unit_number, row.title, certificateTypes[row.certificate_type], certificateStatuses[row.status], formatLocalDate(row.created_at)]);
}
function exportCertificateList() {
    if (!certificateReady() || certificateAction || certificateFiltersDirty() || !certificateFiltered.length) return;
    const rows = [['Unidad', 'Título', 'Tipo', 'Estado', 'Fecha de registro'], ...certificateReportRows()];
    saveCertificateBlob(new Blob(['\uFEFF' + rows.map(row => row.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8;' }), 'certificados.csv');
}
function printCertificateList() {
    if (!certificateReady() || certificateAction || certificateFiltersDirty() || !certificateFiltered.length) return;
    const popup = window.open('', '_blank', 'width=1000,height=700');
    if (!popup) { certificateNotice('error', 'No se pudo abrir la impresión. Habilite las ventanas emergentes y vuelva a intentarlo.'); return; }
    popup.opener = null;
    const community = AppAuth.communities.find(row => row.id === AppAuth.communityId)?.name || 'Comunidad de trabajo';
    const filterLabels = [certificateAppliedFilters.search, ...['Unit', 'Type', 'Status'].map(name => {
        const input = certificateEl('certificateFilter' + name); return input.value ? input.selectedOptions[0].textContent : '';
    })].filter(Boolean).join(' · ') || 'Sin filtros';
    popup.document.write(`<!doctype html><html lang="es"><head><meta charset="UTF-8"><title>Listado de certificados</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#172554}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;overflow-wrap:anywhere}footer{margin-top:24px}thead{display:table-header-group}</style></head><body>
        <h1>Listado de certificados</h1><p>${escapeHtml(community)}</p><p>${escapeHtml(filterLabels)}</p><p>Listado administrativo de ${certificateFiltered.length} documentos. No es un certificado legal.</p>
        <table><thead><tr>${['Unidad', 'Título', 'Tipo', 'Estado', 'Fecha de registro'].map(label => '<th>' + label + '</th>').join('')}</tr></thead><tbody>
        ${certificateReportRows().map(row => '<tr>' + row.map(value => '<td>' + escapeHtml(value) + '</td>').join('') + '</tr>').join('')}</tbody></table><footer>${escapeHtml(certificateEl('appFooter')?.textContent || '')}</footer></body></html>`);
    popup.document.close(); popup.focus(); popup.print();
}
