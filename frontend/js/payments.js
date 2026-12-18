// Payments Module

let allPayments = [];
let filteredPayments = [];
let currentPage = 1;
const itemsPerPage = 5;
let allProperties = [];
let selectedCharges = [];
let paymentSaving = false;
let paymentRequestKey = null;
let paymentOutcomeUncertain = false;
let paymentReviewKey = null;
let paymentAllocationsDirty = false;
let paymentEditDetails = [];
let paymentEditApproved = false;
let paymentEditingProperty = null;
let paymentChargesLoading = false;
let paymentChargesFailed = false;
let paymentChargesRequest = 0;
let paymentDetailsRequest = 0;
let paymentDetailsTrigger = null;
let paymentEditorLoading = false;
let paymentEditorFailed = false;
let paymentEditorRequest = 0;
let paymentPropertiesFlight = null;
const paymentActionsInFlight = new Set();

document.addEventListener('DOMContentLoaded', () => {
    void Promise.all([loadPayments(), loadProperties(), loadSummary()]).then(preparePaymentRoute);
    document.getElementById('paymentDate').value = new Date().toISOString().split('T')[0];
    window.addEventListener('beforeunload', event => { if (paymentSaving) { event.preventDefault(); event.returnValue = ''; } });
    document.addEventListener('keydown', event => {
        const modal = document.getElementById('paymentDetailsModal');
        if (modal.classList.contains('hidden')) return;
        if (document.querySelector('#privateDocumentPreview[open]')) return;
        if (event.key === 'Escape') { event.preventDefault(); closeModal('paymentDetailsModal'); }
        if (event.key === 'Tab') {
            const controls = [...modal.querySelectorAll('button:not(:disabled),a[href]')];
            const edge = event.shiftKey ? controls[0] : controls.at(-1);
            if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? controls.at(-1) : controls[0])?.focus(); }
        }
    });
});

function setPaymentSaving(saving) {
    paymentSaving = saving; document.getElementById('paymentFields').disabled = saving || paymentEditorLoading || paymentEditorFailed;
    document.getElementById('paymentForm').setAttribute('aria-busy', String(saving));
    for (const id of ['paymentCancelBtn', 'paymentCloseBtn', 'newPaymentBtn']) document.getElementById(id).disabled = saving;
    updatePaymentSaveButton();
    document.getElementById('paymentSaveBtn').textContent = saving ? 'Guardando...' : 'Guardar';
}

function updatePaymentSaveButton() {
    document.getElementById('paymentSaveBtn').disabled = paymentSaving || paymentEditorLoading || paymentEditorFailed || paymentChargesLoading || paymentChargesFailed;
}

function setPaymentEditorLoading(loading) {
    paymentEditorLoading = loading; document.getElementById('paymentFields').disabled = loading || paymentSaving || paymentEditorFailed;
    document.getElementById('newPaymentBtn').disabled = loading || paymentSaving;
    document.getElementById('paymentForm').setAttribute('aria-busy', String(loading || paymentSaving)); updatePaymentSaveButton();
}

function restorePaymentProperty(property) {
    const select = document.getElementById('paymentPropertyId');
    if (![...select.options].some(option => option.value === property.id)) {
        const option = new Option(`${property.unit_number || property.id} — referencia histórica`, property.id);
        option.dataset.paymentHistorical = 'true'; select.add(option);
    }
    select.value = property.id;
    UnitStates.select(select,[...allProperties,property]);
}

function paymentNotice(message, warning = false) {
    const notice = document.getElementById('paymentOperationNotice'); notice.hidden = false; notice.textContent = message;
    notice.dataset.state = warning ? 'warning' : 'success'; notice.style.backgroundColor = warning ? '#fefce8' : '#f0fdf4';
    notice.style.color = warning ? '#713f12' : '#14532d';
}

async function loadPayments() {
    window.RutPicker?.set('filterRut', []);
    try {
        await AppAuth.ready;
        const [payments, owners] = await Promise.allSettled([api.getPayments(), AppAuth.can('owners.read') ? api.getOwners() : Promise.resolve({ data: [] })]);
        if (payments.status === 'rejected') throw payments.reason;
        allPayments = payments.value.data || [];
        RutPicker.set('filterRut', [...(owners.status === 'fulfilled' ? owners.value.data : []), ...RutPicker.references(allPayments)]);
        applyFilters();
        return true;
    } catch (error) {
        showToast('Error al cargar pagos', 'error');
        return false;
    }
}

async function loadProperties() {
    if (paymentPropertiesFlight) return paymentPropertiesFlight;
    paymentPropertiesFlight = fetchPaymentProperties().finally(() => { paymentPropertiesFlight = null; });
    return paymentPropertiesFlight;
}
async function fetchPaymentProperties() {
    try {
        await AppAuth.ready;
        if (!AppAuth.can('properties.read')) { allProperties = []; return; }
        const response = await api.getProperties();
        const collator = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true });
        allProperties = [...new Map((response.data || []).map(p => [p.id, p])).values()].sort((a, b) => collator.compare(a.unit_number, b.unit_number));
        const select = document.getElementById('paymentPropertyId');
        select.innerHTML = '<option value="">Seleccione una opción</option>' +
            allProperties.map(p => `<option value="${p.id}">${escapeHtml(p.unit_number)} - ${escapeHtml(p.owners?.full_name || 'Sin propietario')} ${escapeHtml(p.owner_rut || '')}</option>`).join('');
        if (paymentEditingProperty) restorePaymentProperty(paymentEditingProperty);
        else UnitStates.select(select,allProperties);
        return true;
    } catch (error) {
        console.error('Error cargando propiedades:', error);
        return false;
    }
}

async function loadPendingCharges(associatedCharges = [], approved = false, prefetched = null) {
    const request = ++paymentChargesRequest;
    const editing = !!document.getElementById('paymentForm').dataset.editId;
    if (!editing || paymentAllocationsDirty) selectedCharges = [];
    const propertyId = document.getElementById('paymentPropertyId').value;
    paymentChargesFailed = false; paymentChargesLoading = !!propertyId; updatePaymentSaveButton();
    if (!propertyId) {
        document.getElementById('pendingChargesSection').classList.add('hidden');
        document.getElementById('pendingChargesList').innerHTML = '';
        document.getElementById('paymentAmount').readOnly = false;
        return;
    }
    const container = document.getElementById('pendingChargesList');
    container.textContent = 'Cargando cobros...'; document.getElementById('pendingChargesSection').classList.remove('hidden');
    
    try {
        const response = Array.isArray(prefetched) ? { data: prefetched } : await api.getChargesByProperty(propertyId);
        if (request !== paymentChargesRequest || document.getElementById('paymentPropertyId').value !== propertyId) return;
        const pendingCharges = (response.data || []).filter(c => c.balance > 0 || associatedCharges.some(detail => detail.charge_id === c.id));
        
        // Combinar cobros pendientes con los asociados al pago (para edición)
        const associatedIds = associatedCharges.map(ac => ac.charge_id || ac.charges?.id);
        const allCharges = [...pendingCharges].sort((a, b) => a.period.localeCompare(b.period));
        
        // Agregar cobros asociados que no estén ya en la lista
        associatedCharges.forEach(ac => {
            const chargeId = ac.charge_id || ac.charges?.id;
            if (!allCharges.find(c => c.id === chargeId)) {
                allCharges.push({
                    id: chargeId,
                    period: ac.charges?.period || ac.period,
                    concept: ac.charges?.concept || ac.concept || 'Gasto común',
                    balance: 0
                });
            }
        });
        
        if (allCharges.length === 0) {
            container.innerHTML = '<div class="text-orange-500 text-center p-2 bg-orange-50 rounded">No hay cobros pendientes. Puede registrar un pago anticipado ingresando el monto manualmente.</div>';
        } else {
            container.innerHTML = allCharges.map(c => {
                const isAssociated = associatedIds.includes(c.id);
                const associated = associatedCharges.find(detail => (detail.charge_id || detail.charges?.id) === c.id);
                const available = c.balance + (approved ? associated?.amount || 0 : 0);
                return `
                <div class="flex items-center gap-2 p-2 border rounded hover:bg-gray-50 ${isAssociated ? 'bg-blue-50 border-blue-200' : ''}">
                    <input type="checkbox" id="charge_${c.id}" value="${c.id}" data-amount="${available}" data-overdue="${!!c.as_of && c.due_date < c.as_of && c.balance > 0}"
                        onchange="updateSelectedCharges()" class="rounded" ${isAssociated ? 'checked' : ''}>
                    <label for="charge_${c.id}" class="flex-1 text-sm cursor-pointer">
                        <div class="font-medium">${formatPeriod(c.period)} - ${escapeHtml(c.concept || 'Gasto común')} ${isAssociated ? '<span class="text-blue-600 text-xs">(asociado)</span>' : ''}</div>
                        <div class="text-gray-600">${formatMoney(available)}</div>
                    </label>
                </div>
            `}).join('');
            
        }
        if (editing && !paymentAllocationsDirty) selectedCharges = associatedCharges.map(detail => ({ charge_id: detail.charge_id, amount: detail.amount }));
        else allocateSelectedCharges();
        
        document.getElementById('pendingChargesSection').classList.remove('hidden');
        // Habilitar input de monto para pago anticipado cuando no hay cobros
        document.getElementById('paymentAmount').readOnly = false;
    } catch (error) {
        if (request !== paymentChargesRequest) return;
        paymentChargesFailed = true;
        container.innerHTML = '<p>No se pudieron cargar los cobros. No se guardará una asignación incompleta.</p><button type="button" class="btn btn-secondary mt-2" onclick="retryPaymentCharges()">Reintentar cobros</button>';
        console.error('Error cargando cobros:', error);
    }
    finally { if (request === paymentChargesRequest) { paymentChargesLoading = false; updatePaymentSaveButton(); } }
}

function retryPaymentCharges() { return loadPendingCharges(paymentEditDetails, paymentEditApproved); }

function updateSelectedCharges() {
    let total = 0;
    document.querySelectorAll('#pendingChargesList input[type="checkbox"]:checked').forEach(cb => {
        total += parseInt(cb.dataset.amount);
    });
    document.getElementById('paymentAmount').value = total;
    allocateSelectedCharges(true);
}

function allocateSelectedCharges(touched = false) {
    if (touched) paymentAllocationsDirty = true;
    let remaining = Number(document.getElementById('paymentAmount').value) || 0;
    selectedCharges = [];
    document.querySelectorAll('#pendingChargesList input[type="checkbox"]:checked').forEach(cb => {
        const amount = Math.min(Number(cb.dataset.amount), remaining);
        if (amount > 0) selectedCharges.push({ charge_id: cb.value, amount });
        remaining -= amount;
    });
}

async function loadSummary() {
    try {
        const response = await api.getPaymentsSummary();
        const s = response.data;
        document.getElementById('totalPayments').textContent = formatMoney(s.total || 0);
        document.getElementById('approvedPayments').textContent = formatMoney(s.approved || 0);
        document.getElementById('pendingPayments').textContent = formatMoney(s.pending || 0);
        document.getElementById('rejectedPayments').textContent = formatMoney(s.rejected || 0);
        return true;
    } catch (error) {
        console.error('Error cargando resumen:', error);
        return false;
    }
}

function renderTable() {
    const tbody = document.getElementById('paymentsTableBody');
    currentPage = Math.max(1, Math.min(currentPage, Math.ceil(filteredPayments.length / itemsPerPage) || 1));
    const start = (currentPage - 1) * itemsPerPage;
    const pageData = filteredPayments.slice(start, start + itemsPerPage);
    
    if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-gray-500">No hay pagos</td></tr>';
        document.getElementById('paginationInfo').textContent = 'Sin registros';
        document.getElementById('paginationControls').replaceChildren();
        return;
    }
    
    tbody.innerHTML = pageData.map(p => `
        <tr data-payment-id="${escapeHtml(p.id)}">
            <td class="px-4 py-3">${formatDate(p.payment_date)}</td>
            <td class="px-4 py-3 font-medium">${UnitStates.reference(p.properties||{id:p.property_id,unit_number:'—'})}</td>
            <td class="px-4 py-3">${escapeHtml(p.properties?.owners?.full_name || '-')}</td>
            <td class="px-4 py-3 text-right font-semibold">${formatMoney(p.amount)}</td>
            <td class="px-4 py-3 text-center capitalize">${escapeHtml(p.method || '-')}</td>
            <td class="px-4 py-3 text-center">${escapeHtml(p.reference || '-')}</td>
            <td class="px-4 py-3 text-center">${renderStatus(p.status)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    ${p.status === 'pending' ? `
                        <button onclick="approvePayment('${p.id}')" class="text-green-500 hover:text-green-700" title="Aprobar">
                            <i class="bi bi-check-lg" aria-hidden="true"></i>
                        </button>
                        <button onclick="rejectPayment('${p.id}')" class="text-red-500 hover:text-red-700" title="Rechazar">
                            <i class="bi bi-x-lg" aria-hidden="true"></i>
                        </button>
                    ` : ''}
                    <button onclick="viewPayment('${p.id}')" class="text-blue-500 hover:text-blue-700" title="Ver">
                        <i class="bi bi-eye" aria-hidden="true"></i>
                    </button>
                    <button onclick="editPayment('${p.id}')" class="text-orange-500 hover:text-orange-700" title="Editar">
                        <i class="bi bi-pencil" aria-hidden="true"></i>
                    </button>
                    <button onclick="deletePayment('${p.id}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash" aria-hidden="true"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
    for (const id of paymentActionsInFlight) for (const button of document.querySelectorAll(`tr[data-payment-id="${id}"] button`)) button.disabled = true;
    
    document.getElementById('paginationInfo').textContent = 
        `Mostrando ${start + 1}-${Math.min(start + itemsPerPage, filteredPayments.length)} de ${filteredPayments.length}`;
    
    renderPaginationControls();
}

function renderPaginationControls() {
    const totalPages = Math.ceil(filteredPayments.length / itemsPerPage);
    const container = document.getElementById('paginationControls');
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    let html = `
        <button onclick="changePage(${currentPage - 1})" aria-label="Página anterior" ${currentPage === 1 ? 'disabled' : ''}
            class="px-3 py-1 rounded border ${currentPage === 1 ? 'bg-gray-100 text-gray-400' : 'bg-white hover:bg-gray-50'}">
            <i class="bi bi-chevron-left" aria-hidden="true"></i>
        </button>
    `;
    
    for (let i = 1; i <= totalPages; i++) {
        if (i === 1 || i === totalPages || (i >= currentPage - 1 && i <= currentPage + 1)) {
            html += `
                <button onclick="changePage(${i})" 
                    class="px-3 py-1 rounded border ${i === currentPage ? 'bg-blue-500 text-white' : 'bg-white hover:bg-gray-50'}">
                    ${i}
                </button>
            `;
        } else if (i === currentPage - 2 || i === currentPage + 2) {
            html += `<span class="px-2">...</span>`;
        }
    }
    
    html += `
        <button onclick="changePage(${currentPage + 1})" aria-label="Página siguiente" ${currentPage === totalPages ? 'disabled' : ''}
            class="px-3 py-1 rounded border ${currentPage === totalPages ? 'bg-gray-100 text-gray-400' : 'bg-white hover:bg-gray-50'}">
            <i class="bi bi-chevron-right" aria-hidden="true"></i>
        </button>
    `;
    
    container.innerHTML = html;
}

function changePage(page) {
    const totalPages = Math.ceil(filteredPayments.length / itemsPerPage);
    if (page < 1 || page > totalPages) return;
    
    currentPage = page;
    renderTable();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderStatus(status) {
    const colors = {
        pending: 'bg-yellow-100 text-yellow-800',
        approved: 'bg-green-100 text-green-800',
        rejected: 'bg-red-100 text-red-800'
    };
    const labels = {
        pending: 'Pendiente',
        approved: 'Aprobado',
        rejected: 'Rechazado'
    };
    return `<span class="px-2 py-1 rounded-full text-xs font-semibold ${colors[status] || 'bg-gray-100'}">${labels[status] || status}</span>`;
}

function applyFilters() {
    const status = document.getElementById('filterStatus').value;
    const property = document.getElementById('filterProperty').value.trim().toLocaleLowerCase('es-CL');
    const rut = paymentRutKey(document.getElementById('filterRut').value);
    const debt = document.getElementById('filterDebt').value;
    const from = document.getElementById('filterFrom').value;
    const to = document.getElementById('filterTo').value;
    
    filteredPayments = allPayments.filter(p => {
        if (status && p.status !== status) return false;
        if (property && ![p.properties?.unit_number,p.properties?.owners?.full_name].some(value => String(value || '').toLocaleLowerCase('es-CL').includes(property))) return false;
        if (rut && !paymentRutKey(p.properties?.owner_rut || p.properties?.owners?.rut).includes(rut)) return false;
        if (debt && p.has_overdue_debt !== (debt === 'overdue')) return false;
        if (from && p.payment_date < from) return false;
        if (to && p.payment_date > to) return false;
        return true;
    });
    
    currentPage = 1;
    renderTable();
}

function clearFilters() {
    document.getElementById('filterStatus').value = '';
    document.getElementById('filterProperty').value = '';
    document.getElementById('filterRut').value = ''; document.getElementById('filterDebt').value = '';
    document.getElementById('filterFrom').value = '';
    document.getElementById('filterTo').value = '';
    filteredPayments = [...allPayments];
    currentPage = 1;
    renderTable();
}

async function handlePaymentSubmit(e) {
    e.preventDefault();
    if (paymentSaving || paymentEditorLoading || paymentEditorFailed || document.getElementById('paymentModal').classList.contains('hidden')) return;
    if (paymentChargesLoading || paymentChargesFailed) { showToast('Espere la carga de cobros o reintente antes de guardar', 'error'); return; }
    const editId = document.getElementById('paymentForm').dataset.editId;
    if (!editId || paymentAllocationsDirty) allocateSelectedCharges();
    
    const amount = Number(document.getElementById('paymentAmount').value);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        showToast('Ingrese un monto válido mayor a 0', 'error');
        return;
    }
    
    const payment = {
        property_id: document.getElementById('paymentPropertyId').value,
        amount: amount,
        payment_date: document.getElementById('paymentDate').value,
        method: document.getElementById('paymentMethod').value || null,
        reference: document.getElementById('paymentReference').value
    };
    // An incidental edit must not recreate allocation UUIDs or redistribute money.
    if (!editId || paymentAllocationsDirty) payment.details = selectedCharges;
    
    // Si está en modo edición, incluir el estado
    if (editId) {
        payment.status = document.getElementById('paymentStatus').value;
        if (payment.status === 'rejected') payment.rejection_reason = document.getElementById('paymentRejectionReason').value;
    }
    setPaymentSaving(true); document.getElementById('paymentFormError').textContent = '';
    
    try {
        let result;
        if (editId) {
            // Actualizar pago existente
            result = await api.updatePayment(editId, payment);
            delete document.getElementById('paymentForm').dataset.editId;
        } else {
            // Crear nuevo pago
            if (!paymentRequestKey) paymentRequestKey = await api.getOperationKey('/payments');
            result = await api.createPayment(payment, paymentRequestKey);
        }
        paymentOutcomeUncertain = false; paymentRequestKey = null; paymentReviewKey = null;
        document.getElementById('paymentResolveBtn').hidden = true;
        const message = result.idempotencyReplayed ? 'Este pago ya estaba registrado. No se creó otro pago.' : editId ? 'Pago actualizado exitosamente' : 'Pago registrado exitosamente';
        paymentNotice(message); showToast(message);
        resetPaymentModal();
        const refreshed = await Promise.all([loadPayments(), loadSummary()]);
        if (refreshed.some(ok => !ok)) paymentNotice(message + ' No se pudo actualizar toda la vista; recargue el listado sin registrar nuevamente el pago.', true);
    } catch (error) {
        paymentRequestKey = error.operationKey || paymentRequestKey; paymentOutcomeUncertain = error.outcomeUncertain === true;
        const message = (error.message || 'No se pudo confirmar el pago') + (paymentOutcomeUncertain ? ' El resultado está pendiente de confirmar. Reintente este mismo guardado; no registre otro pago.' : '');
        document.getElementById('paymentFormError').textContent = message; showToast(message, 'error');
        if (['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_ARCHIVED'].includes(error.code)) {
            paymentReviewKey = paymentRequestKey; document.getElementById('paymentResolveBtn').hidden = false;
            paymentNotice(error.message + ' Cierre el formulario y revise el listado antes de dar por revisado este intento. Esto no elimina ni modifica pagos.', true);
        }
    }
    finally { setPaymentSaving(false); }
}

async function runPaymentAction(id, work, message) {
    if (paymentSaving || paymentActionsInFlight.has(id)) return;
    paymentActionsInFlight.add(id);
    for (const button of document.querySelectorAll(`tr[data-payment-id="${id}"] button`)) button.disabled = true;
    try { await work(); paymentNotice(message); showToast(message); await Promise.all([loadPayments(), loadSummary()]); }
    catch (error) { showToast(error.message || 'No se pudo confirmar la operación', 'error'); }
    finally {
        paymentActionsInFlight.delete(id);
        for (const button of document.querySelectorAll(`tr[data-payment-id="${id}"] button`)) button.disabled = false;
    }
}

async function approvePayment(id) {
    if (paymentSaving || paymentActionsInFlight.has(id)) return;
    if (!confirm('¿Aprobar este pago?')) return;
    
    await runPaymentAction(id, () => api.approvePayment(id), 'Pago aprobado');
}

async function rejectPayment(id) {
    if (paymentSaving || paymentActionsInFlight.has(id)) return;
    const reason = prompt('Motivo del rechazo:');
    if (reason === null) return;
    if (!reason.trim()) {
        showToast('Debe ingresar un motivo para rechazar', 'error');
        return;
    }
    
    await runPaymentAction(id, () => api.rejectPayment(id, reason.trim()), 'Pago rechazado');
}

async function viewPayment(id) {
    const request = ++paymentDetailsRequest; paymentDetailsTrigger = document.activeElement;
    document.getElementById('paymentDetailsContent').textContent = 'Cargando los datos verificados del pago...';
    openModal('paymentDetailsModal'); document.getElementById('paymentDetailsCloseBtn').focus();
    try {
        const response = await api.getPayment(id);
        if (request !== paymentDetailsRequest) return;
        const p = response.data;
        const statusLabels = { pending: 'Pendiente', approved: 'Aprobado', rejected: 'Rechazado' };
        const details = p.payment_details || [];
        const allocated = details.reduce((sum, detail) => sum + detail.amount, 0);
        const fields = [ ['Unidad', p.properties?.unit_number || p.property_id], ['Fecha', formatDate(p.payment_date)],
            ['Monto', formatMoney(p.amount)], ['Método', p.method || 'Sin especificar'], ['Estado', statusLabels[p.status] || p.status], ['Referencia', p.reference || 'Sin referencia'] ];
        document.getElementById('paymentDetailsContent').innerHTML = `
            <dl class="grid grid-cols-1 sm:grid-cols-2 gap-3">${fields.map(([label, value]) => `<div class="min-w-0"><dt class="text-sm text-gray-500">${label}</dt><dd class="break-words font-medium">${escapeHtml(value)}</dd></div>`).join('')}</dl>
            ${UnitStates.badges(p.properties||{id:p.property_id})}
            <p class="text-sm text-gray-600 mt-4">Solo los pagos aprobados rebajan la deuda. El monto sin asignar no paga otros períodos automáticamente.</p>
            ${p.rejection_reason ? `<p class="mt-3 break-words"><strong>Motivo del rechazo:</strong> ${escapeHtml(p.rejection_reason)}</p>` : ''}
            <h4 class="font-semibold mt-4">Cobros asociados</h4>
            <div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr><th class="text-left">Período / concepto</th><th class="text-right">Asignación</th></tr></thead><tbody>
                ${details.length ? details.map(detail => `<tr><td class="py-2">${escapeHtml(formatPeriod(detail.charges?.period))} · ${escapeHtml(detail.charges?.concept || 'Gasto común')}</td><td class="text-right">${formatMoney(detail.amount)}</td></tr>`).join('') : '<tr><td colspan="2" class="py-2">Sin cobros asociados</td></tr>'}
            </tbody></table></div>
            <p class="mt-3">Asignado a cobros: <strong id="paymentDetailAllocated">${formatMoney(allocated)}</strong></p>
            <p>Anticipo sin asignar: <strong id="paymentDetailAdvance">${formatMoney(p.amount - allocated)}</strong></p>
            <div class="mt-4 flex flex-wrap gap-2"><button id="paymentDetailsReceipt" type="button" class="btn btn-primary">Ver comprobante</button>
            ${p.status==='approved'?'<button id="paymentDetailsConfirmation" type="button" class="btn btn-secondary">Constancia de pago aprobado</button>':''}
            ${p.receipt_url && documentUrl(p.receipt_url) ? `<a class="btn btn-secondary" href="${documentHref(p.receipt_url)}" target="_blank" rel="noopener noreferrer">Adjunto bancario original</a>` : '<span>Sin adjunto bancario original</span>'}</div>`;
        document.getElementById('paymentDetailsReceipt').addEventListener('click', () => PrivateDocumentPreview.open(`/api/payments/${id}/receipt.pdf`,'Comprobante de registro de pago','comprobante-de-pago'));
        document.getElementById('paymentDetailsConfirmation')?.addEventListener('click',()=>PrivateDocumentPreview.open(`/api/payments/${id}/confirmation.pdf`,'Constancia de pago aprobado','constancia-de-pago-aprobado'));
    } catch (error) {
        if (request !== paymentDetailsRequest) return;
        document.getElementById('paymentDetailsContent').textContent = 'No se pudo verificar el pago. Cierre y vuelva a consultar; no se mostraron datos inventados.';
        showToast('Error al cargar pago', 'error');
    }
}

async function editPayment(id) {
    if (paymentSaving || paymentActionsInFlight.has(id)) return;
    resetPaymentModal(); const request = ++paymentEditorRequest;
    document.getElementById('paymentForm').dataset.editId = id;
    document.getElementById('paymentFormTitle').textContent = 'Editar pago';
    document.getElementById('paymentFormStatus').textContent = 'Cargando pago y saldos verificados...';
    setPaymentEditorLoading(true); openModal('paymentModal');
    try {
        const response = await api.getPayment(id);
        const p = response.data;
        if (paymentSaving || request !== paymentEditorRequest) return;
        paymentRequestKey = null; paymentOutcomeUncertain = false;
        paymentAllocationsDirty = false; paymentEditDetails = p.payment_details || []; paymentEditApproved = p.status === 'approved';
        paymentEditingProperty = { ...p.properties, id: p.property_id };
        
        // Cargar datos en el modal
        restorePaymentProperty(paymentEditingProperty);
        document.getElementById('paymentAmount').value = p.amount;
        document.getElementById('paymentDate').value = p.payment_date?.split('T')[0] || '';
        const method = document.getElementById('paymentMethod');
        if (p.method && ![...method.options].some(option => option.value === p.method)) {
            const option = new Option(p.method, p.method); option.dataset.paymentHistorical = 'true'; method.add(option);
        }
        method.required = !!p.method; method.value = p.method || '';
        document.getElementById('paymentReference').value = p.reference || '';
        
        // Mostrar y cargar estado (solo en modo edición)
        document.getElementById('paymentStatusSection').classList.remove('hidden');
        document.getElementById('paymentStatus').value = p.status || 'pending';
        document.getElementById('paymentRejectionReason').value = p.rejection_reason || '';
        document.getElementById('paymentPropertyId').disabled = true;
        
        // Guardar ID para actualizar
        document.getElementById('paymentForm').dataset.editId = id;
        
        // Cargar cobros pendientes + los asociados al pago (incluyendo los de pagos rechazados)
        const associatedCharges = p.payment_details || [];
        await loadPendingCharges(associatedCharges, p.status === 'approved', p.available_charges);
        if (request === paymentEditorRequest) document.getElementById('paymentFormStatus').textContent = 'Datos verificados. Solo los pagos aprobados descuentan deuda.';
        
    } catch (error) {
        if (request !== paymentEditorRequest) return;
        paymentEditorFailed = true; document.getElementById('paymentFormStatus').textContent = 'No se pudo cargar el pago. Cierre y reintente; no se habilitó un guardado incompleto.';
        showToast('Error al cargar pago para editar', 'error');
    }
    finally { if (request === paymentEditorRequest) setPaymentEditorLoading(false); }
}

async function deletePayment(id) {
    if (paymentSaving || paymentActionsInFlight.has(id)) return;
    if (!confirm('¿Eliminar este pago? Esta acción no se puede deshacer.')) return;
    
    await runPaymentAction(id, () => api.deletePayment(id), 'Pago eliminado');
}

function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
    if (id === 'paymentModal' && paymentSaving) return;
    if (id === 'paymentModal' && paymentOutcomeUncertain && !confirm('El guardado aún no está confirmado. Cerrar no lo cancela: revise el listado antes de registrar otro pago. ¿Cerrar el formulario?')) return;
    if (id === 'paymentModal') resetPaymentModal();
    else if (id === 'paymentDetailsModal') {
        paymentDetailsRequest++; document.getElementById(id).classList.add('hidden');
        document.getElementById('paymentDetailsContent').replaceChildren();
        if (paymentDetailsTrigger?.isConnected) paymentDetailsTrigger.focus();
    }
    else document.getElementById(id).classList.add('hidden');
}

function resetPaymentModal() {
    paymentEditorRequest++; paymentEditorLoading = false; paymentEditorFailed = false;
    paymentChargesRequest++; paymentChargesLoading = false; paymentChargesFailed = false;
    paymentAllocationsDirty = false; paymentEditDetails = []; paymentEditApproved = false; paymentEditingProperty = null;
    document.getElementById('paymentModal').classList.add('hidden');
    document.getElementById('paymentForm').reset();
    document.getElementById('paymentFormStatus').textContent = ''; document.getElementById('paymentFormTitle').textContent = 'Registrar pago recibido';
    document.getElementById('paymentFields').disabled = false;
    document.getElementById('newPaymentBtn').disabled = paymentSaving; document.getElementById('paymentForm').setAttribute('aria-busy', String(paymentSaving));
    document.getElementById('paymentPropertyId').disabled = false;
    delete document.getElementById('paymentForm').dataset.editId;
    document.getElementById('pendingChargesSection').classList.add('hidden');
    document.getElementById('paymentStatusSection').classList.add('hidden');
    document.getElementById('paymentAmount').readOnly = false;
    document.querySelectorAll('#paymentForm option[data-payment-historical]').forEach(option => option.remove());
    document.getElementById('paymentMethod').required = true;
    updatePaymentSaveButton();
    selectedCharges = [];
    paymentRequestKey = null; paymentOutcomeUncertain = false; document.getElementById('paymentFormError').textContent = '';
}

async function acknowledgePaymentReview() {
    if (paymentSaving || !paymentReviewKey) return;
    if (!confirm('Confirme que revisó el listado y el resultado de este intento. Esta acción solo cierra el intento; no elimina ni modifica pagos. Un pago posterior será una operación independiente. ¿Continuar?')) return;
    if (!await api.acknowledgePaymentOperation('/payments', paymentReviewKey)) {
        paymentNotice('No se pudo cerrar el intento en el navegador. Habilite el almacenamiento de sesión y vuelva a intentarlo; no se modificaron pagos.', true); return;
    }
    paymentReviewKey = null; resetPaymentModal(); document.getElementById('paymentResolveBtn').hidden = true;
    paymentNotice('Intento dado por revisado. No se modificaron pagos. Puede iniciar un pago independiente solo si corresponde.');
}

async function openPaymentModal(options = {}) {
    if (paymentSaving) return;
    if (!document.getElementById('paymentForm').dataset.editId) {
        resetPaymentModal();
        document.getElementById('paymentDate').value = new Date().toISOString().slice(0, 10);
        selectedCharges = [];
        paymentRequestKey = null; paymentOutcomeUncertain = false; document.getElementById('paymentFormError').textContent = '';
    }
    openModal('paymentModal');
    const rut = paymentRutKey(document.getElementById('filterRut').value);
    const matches = rut ? allProperties.filter(row => paymentRutKey(row.owner_rut) === rut) : [];
    const propertyId = options.propertyId || (matches.length === 1 ? matches[0].id : '');
    if (propertyId && !document.getElementById('paymentForm').dataset.editId) {
        const property = allProperties.find(row => row.id === propertyId);
        if (!property) { document.getElementById('paymentFormStatus').textContent = 'La unidad no está disponible para un pago nuevo en esta comunidad.'; return; }
        const request = paymentEditorRequest;
        document.getElementById('paymentPropertyId').value = propertyId; await loadPendingCharges();
        if (request !== paymentEditorRequest || document.getElementById('paymentPropertyId').value !== propertyId) return;
        if (options.overdueOnly && !paymentChargesFailed && !document.getElementById('paymentModal').classList.contains('hidden')) {
            for (const input of document.querySelectorAll('#pendingChargesList input[data-overdue="true"]')) input.checked = true;
            updateSelectedCharges();
            document.getElementById('paymentFormStatus').textContent = 'Monto vencido sugerido según saldos verificados. Puede registrar un abono parcial. El pago queda pendiente hasta aprobarse; no se cobra dinero automáticamente.';
        }
    }
}

function paymentRutKey(value) { return String(value || '').replace(/[.\-\s]/g,'').toUpperCase(); }
async function preparePaymentRoute() {
    const query = new URLSearchParams(location.search); const rut = query.get('owner_rut');
    if (rut) { document.getElementById('filterRut').value = rut; applyFilters(); }
    if (query.get('register') !== 'payment' || !AppAuth.can('finance.write')) return;
    const route = new URL(location.href); route.searchParams.delete('register');
    history.replaceState(null,'',route.pathname+route.search+route.hash);
    const id = query.get('property_id');
    if (!id || !allProperties.some(row => row.id === id)) { paymentNotice('La unidad del enlace no está disponible en esta comunidad. No se preparó ningún pago.',true); return; }
    await openPaymentModal({ propertyId: id, overdueOnly: true });
}

// Expose functions globally for HTML onclick handlers
window.openPaymentModal = openPaymentModal;
window.openModal = openModal;
window.closeModal = closeModal;
window.applyFilters = applyFilters;
window.clearFilters = clearFilters;
window.handlePaymentSubmit = handlePaymentSubmit;
window.approvePayment = approvePayment;
window.rejectPayment = rejectPayment;
window.viewPayment = viewPayment;
window.editPayment = editPayment;
window.deletePayment = deletePayment;
window.changePage = changePage;
window.loadPendingCharges = loadPendingCharges;
window.updateSelectedCharges = updateSelectedCharges;
window.allocateSelectedCharges = allocateSelectedCharges;
window.retryPaymentCharges = retryPaymentCharges;
