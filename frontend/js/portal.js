// Portal reads never grant access or turn an unverified balance into zero.
let myProperties = [];
let myCharges = [];
let portalData = null;
let portalDataVerified = false;
let portalReadFlight = null;
let portalDenied = false;
let portalPaymentSaving = false;
let portalPaymentKey = null;
let portalReceiptDraft = null;
let portalReviewKey = null;
let portalConfirmedNeedsAck = false;
const portalDocumentFlights = new Map();
const portalEl = id => document.getElementById(id);
const portalUuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const portalMethods = { cheque: 'Cheque', deposito: 'Depósito', efectivo: 'Efectivo', transferencia: 'Transferencia' };
const portalPaymentLabels = { pending: 'Pendiente de aprobación', approved: 'Aprobado', rejected: 'Rechazado' };
const portalChargeLabels = { pending: 'Pendiente', partial: 'Parcial', paid: 'Pagado', overdue: 'Vencido', cancelled: 'Cancelado' };
const portalSafeMoney = value => Number.isSafeInteger(value) && value >= 0;

document.addEventListener('DOMContentLoaded', () => {
    portalEl('portalPaymentResolve').addEventListener('click', acknowledgePortalPaymentReview);
    portalEl('refreshPortalBtn').addEventListener('click', () => { void loadPortal(); });
    portalEl('emitMyPayments').addEventListener('click',()=>previewPortalDocument('/api/portal/payments/report.pdf','Pagos que informé','mis-pagos-informados'));
    portalEl('emitMyCertificates').addEventListener('click',()=>previewPortalDocument('/api/portal/certificates/report.pdf','Documentos publicados para mis unidades','mis-documentos-publicados'));
    portalEl('myReceipt').addEventListener('change', () => { portalReceiptDraft = null; });
    portalEl('myProperty').addEventListener('change', () => renderMyChargeChoices(false));
    portalEl('portalPaymentForm').addEventListener('submit', submitPortalPayment);
    portalEl('clearPortalPaymentBtn').addEventListener('click', clearPortalPaymentDraft);
    for (const id of ['myPaymentsBody','myCertificates']) portalEl(id).addEventListener('click', event => {
        const preview=event.target.closest('button[data-portal-preview]');
        if(preview){void previewPortalDocument(preview.dataset.portalPreview,preview.dataset.previewTitle,preview.dataset.documentName);return;}
        const button = event.target.closest('button[data-portal-document]');
        if (button) void downloadPortalDocument(button.dataset.portalDocument, button.dataset.documentName, button);
    });
    FormSelects.populate('myMethod', Object.entries(portalMethods).map(([value, label]) => ({ value, label })));
    portalSetDefaultDate();
    window.addEventListener('beforeunload', event => { if (portalPaymentSaving) { event.preventDefault(); event.returnValue = ''; } });
    void loadPortal();
});
function portalSetDefaultDate() {
    if (portalEl('myPaymentDate').value) return;
    const today = new Date(); portalEl('myPaymentDate').value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
}
function portalNotice(id, state, message) { const node = portalEl(id); node.dataset.state = state; node.textContent = message; }
function updatePortalControls() {
    const hasUnits = !!portalData && myProperties.length > 0;
    portalEl('portalPaymentFields').disabled = portalPaymentSaving || portalDenied || !hasUnits || !AppAuth.can('portal.payments');
    portalEl('submitPortalPaymentBtn').disabled = portalEl('portalPaymentFields').disabled || !portalDataVerified || !!portalReadFlight || portalConfirmedNeedsAck;
    portalEl('clearPortalPaymentBtn').disabled=portalEl('portalPaymentFields').disabled||!!portalReadFlight;
    portalEl('refreshPortalBtn').disabled = portalPaymentSaving || !!portalReadFlight || portalDenied;
    portalEl('refreshPortalBtn').textContent = portalReadFlight ? 'Actualizando...' : portalDataVerified ? 'Actualizar' : 'Reintentar';
    portalEl('portalPaymentResolve').hidden = !portalReviewKey;
    portalEl('portalPaymentResolve').disabled = portalPaymentSaving || !!portalReadFlight || portalDenied || !portalDataVerified;
    portalEl('portalPaymentForm').setAttribute('aria-busy', String(portalPaymentSaving));
    for(const [id,permission] of [['emitMyPayments','portal.read'],['emitMyCertificates','portal.certificates']])portalEl(id).disabled=portalPaymentSaving||portalDenied||!portalDataVerified||!!portalReadFlight||!AppAuth.can(permission);
}
function clearPortalAccess() {
    window.PrivateDocumentPreview?.close();
    portalDenied = true; portalData = null; portalDataVerified = false; myProperties = []; myCharges = []; portalReceiptDraft = null;
    portalEl('portalPaymentForm').reset(); FormSelects.populate('myProperty', []); FormSelects.populate('myMethod', []);
    portalEl('myBalance').textContent = '—'; portalEl('myChargeChoices').replaceChildren(); portalEl('myCertificates').replaceChildren();
    portalEl('myChargesCount').textContent='—';portalEl('myPaymentsCount').textContent='—';portalEl('myCertificatesCount').textContent='—';
    portalEl('myChargesBody').innerHTML = '<tr><td colspan="7">Información no disponible.</td></tr>';
    portalEl('myPaymentsBody').innerHTML = '<tr><td colspan="6">Información no disponible.</td></tr>';
    portalEl('portalNotice').textContent = 'Su sesión o autorización cambió. Vuelva a ingresar antes de consultar o informar pagos.';
    portalEl('portalPaymentError').textContent = ''; portalEl('portalOperationNotice').textContent = ''; portalEl('portalDocumentNotice').textContent = '';
    portalNotice('portalDataNotice','error','No se pudo verificar su autorización. Se retiraron los datos personales de esta pantalla.'); updatePortalControls();
}
function verifiedPortalData(properties, charges, payments, certificates) {
    if (![properties,charges,payments,certificates].every(Array.isArray) || properties.some(row => !portalUuid(row.id) || typeof row.unit_number !== 'string') || new Set(properties.map(row => row.id)).size !== properties.length) throw new Error('El directorio de sus unidades está incompleto.');
    const units = new Set(properties.map(row => row.id));
    if (charges.some(row => !portalUuid(row.id) || !units.has(row.property_id) || typeof row.unit_number !== 'string' || !/^\d{4}-\d{2}(?:-01)?$/.test(row.period) || !portalSafeMoney(row.total) || !portalSafeMoney(row.paid_amount) || !portalSafeMoney(row.balance) || row.balance !== Math.max(row.total - row.paid_amount,0) || !Object.hasOwn(portalChargeLabels,row.status)) || new Set(charges.map(row => row.id)).size !== charges.length) throw new Error('No se pudieron verificar sus cobros y saldos.');
    if (payments.some(row => !portalUuid(row.id) || !units.has(row.property_id) || typeof row.unit_number !== 'string' || !portalSafeMoney(row.amount) || !Object.hasOwn(portalPaymentLabels,row.status) || typeof row.payment_date !== 'string')
        || certificates.some(row => !portalUuid(row.id) || !units.has(row.property_id) || typeof row.unit_number !== 'string' || typeof row.title !== 'string')) throw new Error('La respuesta de sus documentos o pagos está incompleta.');
    const balance = charges.reduce((sum, row) => sum + row.balance, 0); if (!portalSafeMoney(balance)) throw new Error('No se pudo verificar el saldo total.');
    return { properties, charges, payments, certificates, balance };
}
async function loadPortal(options = {}) {
    if (portalReadFlight) return portalReadFlight;
    if (portalDenied || (portalPaymentSaving && !options.duringPayment)) return false;
    portalDataVerified = false; portalNotice('portalDataNotice','loading','Consultando sus datos autorizados. El borrador se conserva.');
    const work = (async () => {
        try {
            await AppAuth.ready;
            if (!AppAuth.user || !AppAuth.can('portal.read')) { clearPortalAccess(); return false; }
            portalEl('portalBackBtn').hidden = AppAuth.user.role === 'user' && !window.ModuleNavigation?.returnTarget(); portalEl('portalBackBtn').href = AppAuth.home();
            window.ModuleNavigation?.refresh();
            const responses = await Promise.allSettled([api.request('/portal/properties'), api.request('/portal/charges'), api.request('/portal/payments'), AppAuth.can('portal.certificates') ? api.request('/portal/certificates') : Promise.resolve({ data: [] })]);
            const failures = responses.filter(result => result.status === 'rejected').map(result => result.reason);
            if (failures.length) throw failures.find(error => [401,403].includes(error.responseStatus)) || failures[0];
            if (portalDenied) return false;
            const data = verifiedPortalData(...responses.map(result => result.value.data));
            const selected = portalEl('myProperty').value;
            if (selected && !data.properties.some(row => row.id === selected)) {
                portalEl('portalPaymentForm').reset(); portalReceiptDraft = null;
                portalEl('portalPaymentError').textContent = 'La unidad del borrador ya no está autorizada. Se retiraron sus datos y comprobante, sin cambiar pagos.';
            }
            portalData = data; myProperties = data.properties; myCharges = data.charges; portalDataVerified = true;
            FormSelects.populate('myProperty', myProperties.map(row => ({ value: row.id, label: row.unit_number })), selected);
            UnitStates.select('myProperty',myProperties);
            FormSelects.populate('myMethod', Object.entries(portalMethods).map(([value,label]) => ({ value,label })), portalEl('myMethod').value);
            renderPortalRows(); renderMyChargeChoices(true);
            portalEl('portalNotice').textContent = myProperties.length ? 'Se muestran únicamente las unidades asignadas a su cuenta.' : 'Su cuenta todavía no tiene unidades asignadas. Las autorizaciones se administran desde Usuarios, sin asignarlas automáticamente por ser propietario o administrador.';
            const user = AppAuth.user;
            if (user.registration_source === 'self' && user.requested_role !== 'user') {
                const role = { treasurer:'tesorero', secretary:'secretario' }[user.requested_role] || 'solicitado';
                if (user.role_request_status === 'pending') portalEl('portalNotice').textContent += ` El cargo de ${role} está pendiente de aprobación; por ahora conserva el rol Usuario.`;
                if (user.role_request_status === 'rejected') portalEl('portalNotice').textContent += ' La solicitud de cargo no fue aprobada; conserva el acceso mínimo de usuario.';
            }
            portalEl('connectionNotice')?.remove();
            portalNotice('portalDataNotice','ready','Consulta verificada. Actualizar no modifica registros ni borra un borrador vigente.'); AppAuth.applyPermissions(); return true;
        } catch (error) {
            if ([401,403].includes(error.responseStatus)) clearPortalAccess();
            else {
                portalDataVerified = false;
                if (!portalData) { portalEl('myBalance').textContent = '—'; portalEl('myChargesBody').innerHTML = '<tr><td colspan="7">No se pudo consultar la información.</td></tr>'; portalEl('myPaymentsBody').innerHTML = '<tr><td colspan="6">No se pudo consultar la información.</td></tr>'; }
                portalNotice('portalDataNotice','error', (portalData ? 'La última consulta no está verificada. No informe un pago hasta actualizar. ' : 'No se pudo consultar su cuenta. El saldo permanece desconocido, no se asumió cero. ') + error.message);
            }
            return false;
        }
    })();
    portalReadFlight = work; updatePortalControls();
    try { return await work; } finally { if (portalReadFlight === work) portalReadFlight = null; updatePortalControls(); }
}
function portalBadge(status, labels) { return `<span class="portal-badge portal-badge-${escapeHtml(status)}">${escapeHtml(labels[status])}</span>`; }
function portalReceiptPath(value) {
    if (typeof value !== 'string') return '';
    try { const url = new URL(value, location.origin); return url.origin === location.origin && /^\/uploads\/receipts\/[a-f0-9-]{36}\.(pdf|png|jpg)$/.test(url.pathname) ? url.pathname : ''; } catch { return ''; }
}
function renderPortalRows() {
    portalEl('myBalance').textContent = formatMoney(portalData.balance);
    portalEl('myChargesCount').textContent=String(myCharges.length);
    portalEl('myPaymentsCount').textContent=String(portalData.payments.length);portalEl('myCertificatesCount').textContent=String(portalData.certificates.length);
    portalEl('myChargesBody').innerHTML = myCharges.length ? myCharges.map(row => `<tr><td>${UnitStates.reference(row)}</td><td>${formatPeriod(row.period)}</td><td>${escapeHtml(row.concept || 'Gasto común')}</td><td>${formatMoney(row.total)}</td><td>${formatMoney(row.paid_amount)}</td><td>${formatMoney(row.balance)}</td><td>${portalBadge(row.status,portalChargeLabels)}</td></tr>`).join('') : '<tr><td colspan="7">No hay cobros para sus unidades.</td></tr>';
    portalEl('myPaymentsBody').innerHTML = portalData.payments.length ? portalData.payments.map(row => {
        const receipt = portalReceiptPath(row.receipt_url);
        return `<tr><td>${UnitStates.reference(row)}</td><td>${escapeHtml(formatDate(row.payment_date))}</td><td>${formatMoney(row.amount)}</td><td>${portalBadge(row.status,portalPaymentLabels)}</td><td>${escapeHtml(row.rejection_reason || '—')}</td><td><div class="portal-row-actions"><button type="button" class="btn btn-secondary" data-portal-preview="/api/portal/payments/${row.id}/receipt.pdf" data-preview-title="Comprobante de registro de pago" data-document-name="comprobante-de-pago">Ver comprobante</button><button type="button" class="btn btn-secondary" data-portal-document="/api/portal/payments/${row.id}/receipt.pdf" data-document-name="comprobante-de-pago">Descargar comprobante</button>${row.status==='approved'?`<button type="button" class="btn btn-secondary" data-portal-preview="/api/portal/payments/${row.id}/confirmation.pdf" data-preview-title="Constancia de pago aprobado" data-document-name="constancia-de-pago-aprobado">Constancia de pago aprobado</button>`:''}${receipt && (AppAuth.can('portal.payments')||AppAuth.can('finance.read')) ? `<button type="button" class="btn btn-secondary" data-portal-preview="${escapeHtml(receipt)}" data-preview-title="Adjunto original del pago" data-document-name="comprobante-original">Adjunto original</button>` : row.receipt_url&&!receipt ? '<span>Adjunto no disponible</span>' : ''}</div></td></tr>`;
    }).join('') : '<tr><td colspan="6">Todavía no informó pagos.</td></tr>';
    portalEl('myCertificates').innerHTML = portalData.certificates.length ? portalData.certificates.map(row => `<div class="portal-document-row"><span>${escapeHtml(row.title)} · ${UnitStates.reference(row,'Unidad '+row.unit_number)}</span><div class="portal-row-actions"><button type="button" class="btn btn-secondary" data-portal-preview="/api/portal/certificates/${row.id}/download" data-preview-title="Vista previa del certificado" data-document-name="certificado">Vista previa</button><button type="button" class="btn btn-secondary" data-portal-document="/api/portal/certificates/${row.id}/download" data-document-name="certificado">Descargar PDF</button></div></div>`).join('') : '<p class="portal-help">No hay documentos anteriores publicados para sus unidades.</p>';
}
async function previewPortalDocument(path,title,name){
    if(portalDenied||!portalDataVerified||portalReadFlight||portalPaymentSaving)return;
    await PrivateDocumentPreview.open(path,title,name,{onDenied:clearPortalAccess});
}
function renderMyChargeChoices(preserve = false) {
    const checked = preserve ? new Set([...portalEl('myChargeChoices').querySelectorAll('input:checked')].map(input => input.value)) : new Set();
    const property = portalEl('myProperty').value;
    const available = myCharges.filter(row => row.property_id === property && row.balance > 0).sort((a,b) => a.period.localeCompare(b.period) || a.id.localeCompare(b.id));
    portalEl('myChargeChoices').innerHTML = available.length ? available.map(row => `<label><input type="checkbox" value="${row.id}" ${checked.has(row.id) ? 'checked' : ''}> ${formatPeriod(row.period)} · ${formatMoney(row.balance)}</label>`).join('') : '<p class="portal-help">Seleccione una unidad con cobros pendientes para elegir abonos.</p>';
}
function resetPortalPaymentDraft() {
    portalEl('portalPaymentForm').reset(); portalReceiptDraft = null; portalSetDefaultDate(); renderMyChargeChoices(false);
}
function clearPortalPaymentDraft(){
    if(portalPaymentSaving||portalReadFlight||portalDenied||!myProperties.length||!AppAuth.can('portal.payments'))return;
    resetPortalPaymentDraft();
    const pending=!!(portalPaymentKey||portalReviewKey||portalConfirmedNeedsAck);
    if(!pending)portalEl('portalPaymentError').textContent='';
    portalNotice('portalOperationNotice',pending?'warning':'ready',pending?'Formulario limpio. El intento anterior sigue pendiente de revisión; no se ha cancelado ni modificado ningún pago.':'Formulario limpio. No se modificaron pagos ni intentos anteriores.');
    updatePortalControls();portalEl('myProperty').focus();
}
async function submitPortalPayment(event) {
    event.preventDefault();
    if (portalPaymentSaving || portalReadFlight || portalDenied || !portalDataVerified || portalConfirmedNeedsAck || !AppAuth.can('portal.payments')) return;
    portalEl('portalPaymentError').textContent = '';
    const property = portalEl('myProperty').value; const amount = Number(portalEl('myAmount').value); const method = portalEl('myMethod').value; const date = portalEl('myPaymentDate').value;
    if (!myProperties.some(row => row.id === property) || !Number.isSafeInteger(amount) || amount <= 0 || !Object.hasOwn(portalMethods,method) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { portalEl('portalPaymentError').textContent = 'Seleccione unidad y medio de pago, e ingrese una fecha y monto entero positivo.'; return; }
    const selected = new Set([...portalEl('myChargeChoices').querySelectorAll('input:checked')].map(input => input.value));
    const charges = myCharges.filter(row => row.property_id === property && row.balance > 0 && selected.has(row.id)).sort((a,b) => a.period.localeCompare(b.period) || a.id.localeCompare(b.id));
    if (charges.length !== selected.size) { portalEl('portalPaymentError').textContent = 'Actualice los cobros autorizados antes de informar el pago.'; return; }
    let remaining = amount; const details = [];
    for (const charge of charges) { const allocated = Math.min(charge.balance,remaining); if (allocated > 0) details.push({ charge_id:charge.id, amount:allocated }); remaining -= allocated; }
    const payment = { property_id:property, amount, details, payment_date:date, method, reference:portalEl('myReference').value };
    const file = AppAuth.can('files.upload') ? portalEl('myReceipt').files[0] : null;
    portalPaymentSaving = true; AppAuth.beginWrite(); updatePortalControls(); let confirmed = false;
    try {
        if (file && (file.size > 10 * 1024 * 1024 || !['application/pdf','image/png','image/jpeg'].includes(file.type))) throw new Error('Seleccione un comprobante PDF, PNG o JPEG de hasta 10 MB.');
        if (!portalPaymentKey) portalPaymentKey = await api.getOperationKey('/portal/payments');
        if (file && (!portalReceiptDraft || portalReceiptDraft.file !== file)) {
            const key = await api.fileOperationKey('portal-payment-receipt:' + portalPaymentKey,file); const receipt = await api.uploadFile(file,'receipts',key);
            if (!portalUuid(receipt.fileId) || !portalReceiptPath(receipt.fileUrl)) throw Object.assign(new Error('No se recibió una confirmación verificable del comprobante.'), { outcomeUncertain:true });
            portalReceiptDraft = { file, receipt };
        }
        payment.receipt_url = file ? portalReceiptDraft.receipt.fileUrl : null;
        const result = await api.request('/portal/payments', { method:'POST', body:JSON.stringify(payment), idempotencyKey:portalPaymentKey, deferOperationAcknowledgement:true });
        const saved = result?.data;
        if (!portalUuid(saved?.id) || saved.property_id !== property || saved.amount !== amount || !Object.hasOwn(portalPaymentLabels,saved.status) || (saved.created_by && saved.created_by !== AppAuth.user.id)) throw Object.assign(new Error('No se recibió una confirmación completa del pago.'), { outcomeUncertain:true });
        confirmed = true;
        const acknowledged = await api.acknowledgePaymentOperation('/portal/payments',portalPaymentKey);
        portalConfirmedNeedsAck = !acknowledged; portalReviewKey = acknowledged ? null : portalPaymentKey; if (acknowledged) portalPaymentKey = null;
        resetPortalPaymentDraft(); portalEl('portalPaymentError').textContent = '';
        portalNotice('portalOperationNotice', acknowledged ? 'success' : 'warning', (result.idempotencyReplayed ? 'Este pago ya estaba informado. No se creó otro. ' : 'Pago informado correctamente. ') + 'Estado: ' + portalPaymentLabels[saved.status] + '.' + (acknowledged ? '' : ' No se pudo cerrar la clave en el navegador; revise el intento antes de otro pago.'));
        await loadPortal({ duringPayment:true });
    } catch (error) {
        portalPaymentKey = error.operationKey || portalPaymentKey;
        if ([401,403].includes(error.responseStatus)) clearPortalAccess();
        else {
            portalEl('portalPaymentError').textContent = error.message + (error.outcomeUncertain ? ' Reintente este mismo guardado para confirmar el resultado; no registre otro pago.' : '');
            if (['IDEMPOTENCY_CONFLICT','IDEMPOTENCY_ARCHIVED'].includes(error.code)) { portalReviewKey = portalPaymentKey; portalEl('portalPaymentError').textContent += ' Revise los pagos informados antes de dar por revisado este intento.'; }
        }
        if (confirmed && !portalDenied) portalNotice('portalOperationNotice','warning','El pago fue confirmado, pero no se pudo completar la actualización de pantalla. No lo registre nuevamente.');
    } finally { portalPaymentSaving = false; AppAuth.endWrite(); updatePortalControls(); }
}
async function acknowledgePortalPaymentReview() {
    if (portalPaymentSaving || portalReadFlight || portalDenied || !portalReviewKey || !portalDataVerified) return;
    if (!confirm('Confirme que revisó los pagos informados y el resultado de este intento. Solo se cierra el intento del navegador; no se elimina ni modifica ningún pago. ¿Continuar?')) return;
    portalPaymentSaving = true; AppAuth.beginWrite(); updatePortalControls();
    try {
        if (!await api.acknowledgePaymentOperation('/portal/payments',portalReviewKey)) { portalEl('portalPaymentError').textContent = 'No se pudo cerrar el intento. Habilite el almacenamiento de sesión y vuelva a intentarlo; no se modificaron pagos.'; return; }
        portalReviewKey = null; portalPaymentKey = null; portalConfirmedNeedsAck = false; resetPortalPaymentDraft(); portalEl('portalPaymentError').textContent = '';
        portalNotice('portalOperationNotice','success','Intento dado por revisado. No se modificaron pagos.'); await loadPortal({ duringPayment:true });
    } finally { portalPaymentSaving = false; AppAuth.endWrite(); updatePortalControls(); }
}
async function downloadPortalDocument(path, name, button) {
    if (portalDenied || !portalDataVerified || portalReadFlight || portalDocumentFlights.has(path)) return;
    if (!portalReceiptPath(path) && !/^\/api\/portal\/(?:certificates\/[a-f0-9-]{36}\/download|payments\/[a-f0-9-]{36}\/(?:receipt|confirmation)\.pdf)$/.test(path)) { portalNotice('portalDocumentNotice','error','La dirección del documento no es válida.'); return; }
    const work = (async () => {
        AppAuth.beginWrite(); button.disabled = true;
        try {
            const response = await authenticatedFetch(AppAuth.scopedUrl(path), { signal:AbortSignal.timeout(20000) });
            if (!response.ok) { const body = await response.json().catch(() => ({})); throw Object.assign(new Error(body.error || 'No se pudo descargar el documento.'), { responseStatus:response.status }); }
            const mime = response.headers.get('Content-Type')?.split(';')[0]; if (!['application/pdf','image/png','image/jpeg'].includes(mime)) throw new Error('El servidor no confirmó un documento válido.');
            const blob = await response.blob(); if (portalDenied) return; const prefix = new Uint8Array(await blob.slice(0,8).arrayBuffer());
            const valid = mime === 'application/pdf' ? new TextDecoder().decode(prefix.slice(0,5)) === '%PDF-' : mime === 'image/png' ? [137,80,78,71,13,10,26,10].every((value,index) => prefix[index] === value) : prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255;
            if (!valid) throw new Error('No se pudo confirmar el archivo recibido.');
            const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = (name || 'documento') + (mime === 'application/pdf' ? '.pdf' : mime === 'image/png' ? '.png' : '.jpg'); document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url),1000);
            portalNotice('portalDocumentNotice','success','Documento descargado correctamente.');
        } catch (error) { if ([401,403].includes(error.responseStatus)) clearPortalAccess(); else portalNotice('portalDocumentNotice','error',error.message + ' La consulta y los registros se conservaron.'); }
        finally { button.disabled = false; AppAuth.endWrite(); }
    })();
    portalDocumentFlights.set(path,work);
    try { await work; } finally { portalDocumentFlights.delete(path); }
}
