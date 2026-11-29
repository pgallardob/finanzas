// Payslips Module

let allPayslips = [];
let filteredPayslips = [];
let allEmployees = [];
let payslipReadState = 'loading';
let payslipEmployeeState = 'loading';
let payslipLoaded = false;
let payslipReadFlight = null;
let payslipEmployeeFlight = null;
let payslipSaving = false;
let payslipGenerating = false;
let payslipEditing = false;
let payslipOriginal = null;
let payslipReturnFocus = null;
let payslipDetailGeneration = 0;
const payslipActions = new Set();
const payslipReports = new Set();
const payslipDocumentFlights = new Set();
const payslipAttempts = { create: { uncertain: false, review: null }, generate: { uncertain: false, review: null } };
const payslipFilterReferences = new Map();
const payslipBusy = () => payslipSaving || payslipGenerating || payslipActions.size > 0;
const payslipReady = () => payslipReadState === 'ready' && payslipEmployeeState === 'ready';

document.addEventListener('DOMContentLoaded', async () => {
    const period = getCurrentPeriod();
    for (const id of ['filterPeriod', 'genPeriod', 'payslipPeriod']) document.getElementById(id).value = period;
    document.getElementById('currentMonth').textContent = formatPeriod(period + '-01');
    await Promise.all([loadPayslips(), loadEmployees()]);
    const editId = new URLSearchParams(window.location.search).get('edit');
    if (editId) await editPayslip(editId);
    const employeeRut = new URLSearchParams(window.location.search).get('employee_rut');
    if (employeeRut) {
        const filter = document.getElementById('filterEmployee');
        if (![...filter.options].some(option => option.value === employeeRut)) {
            try { const employee = (await api.getEmployee(employeeRut)).data; payslipFilterReferences.set(employee.rut, employee); updatePayslipSelectors(); }
            catch { showToast('No se pudo verificar la ficha solicitada en esta comunidad', 'error'); return; }
        }
        filter.value = employeeRut; document.getElementById('filterPeriod').value = ''; applyFilters();
    }
    window.addEventListener('beforeunload', event => { if (payslipBusy()) { event.preventDefault(); event.returnValue = ''; } });
    document.addEventListener('keydown', event => {
        const modal = document.querySelector('.payslips-page .modal:not(.hidden)'); if (!modal) return;
        if (event.key === 'Escape') { event.preventDefault(); closeModal(modal.id); }
        if (event.key === 'Tab') {
            const nodes = [...modal.querySelectorAll('button,input,select,a[href]')].filter(node => !node.matches(':disabled') && node.getClientRects().length);
            if (!nodes.length) { event.preventDefault(); return; }
            if (document.activeElement === (event.shiftKey ? nodes[0] : nodes.at(-1))) { event.preventDefault(); (event.shiftKey ? nodes.at(-1) : nodes[0]).focus(); }
        }
    });
});

function updatePayslipControls() {
    const busy = payslipBusy();
    document.getElementById('newPayslipBtn').disabled = busy || payslipEditing || !payslipReady();
    document.getElementById('generatePayslipsBtn').disabled = busy || payslipEditing || !payslipReady();
    document.getElementById('refreshPayslipsBtn').disabled = busy || payslipEditing || payslipReadState === 'loading' || payslipEmployeeState === 'loading';
    for (const id of ['payslipFields', 'generationFields']) document.getElementById(id).disabled = busy;
    for (const node of document.querySelectorAll('[data-payslip-close]')) node.disabled = busy;
    for (const node of document.querySelectorAll('#payslipsTableBody button,#payslipsTableBody input')) node.disabled = busy || payslipEditing || !payslipReady();
    for (const id of ['savePayslipBtn', 'confirmGenerateBtn']) document.getElementById(id).disabled = busy || !payslipReady();
    for (const [id, report] of [['exportPayslipsBtn', 'export'], ['printPayslipsBtn', 'print']]) document.getElementById(id).disabled = busy || payslipReadState !== 'ready' || !filteredPayslips.length || payslipReports.has(report);
    for (const [kind, id] of [['create', 'reviewPayslipAttemptBtn'], ['generate', 'reviewGenerationAttemptBtn']]) {
        const button = document.getElementById(id); button.hidden = !payslipAttempts[kind].review; button.disabled = busy;
    }
    document.getElementById('payslipForm').setAttribute('aria-busy', String(payslipSaving));
    document.getElementById('generateModal').setAttribute('aria-busy', String(payslipGenerating));
    const notice = document.getElementById('payslipDataNotice');
    notice.dataset.state = [payslipReadState, payslipEmployeeState].includes('error') ? 'error' : payslipReady() ? 'ready' : 'loading';
    notice.textContent = notice.dataset.state === 'ready' ? 'Liquidaciones actualizadas. Los filtros se conservaron.'
        : notice.dataset.state === 'loading' ? 'Consultando liquidaciones y empleados...'
            : 'No se pudo actualizar toda la información. Use Actualizar; los datos visibles pueden estar desactualizados.';
    AppAuth.applyPermissions();
}

function loadPayslips() {
    if (payslipReadFlight) return payslipReadFlight;
    payslipReadState = 'loading'; updatePayslipControls();
    payslipReadFlight = (async () => {
        try {
            const response = await api.getPayslips();
            allPayslips = response.data || []; payslipLoaded = true;
            updatePayslipSelectors(); applyFilters(); updateSummary(); payslipReadState = 'ready'; return true;
        } catch {
            payslipReadState = 'error';
            if (!payslipLoaded) {
                document.getElementById('totalPayslips').textContent = '—';
                document.getElementById('payslipsTableBody').innerHTML = '<tr><td colspan="8">Información no disponible. Use Actualizar.</td></tr>';
                document.getElementById('paginationInfo').textContent = 'Información no disponible';
            }
            showToast('No se pudieron actualizar las liquidaciones', 'error'); return false;
        } finally { payslipReadFlight = null; updatePayslipControls(); }
    })();
    return payslipReadFlight;
}

function loadEmployees() {
    if (payslipEmployeeFlight) return payslipEmployeeFlight;
    payslipEmployeeState = 'loading'; updatePayslipControls();
    payslipEmployeeFlight = (async () => {
        try {
            allEmployees = (await api.getActiveEmployees()).data || [];
            updatePayslipSelectors(); document.getElementById('activeEmployees').textContent = allEmployees.length;
            payslipEmployeeState = 'ready'; return true;
        } catch {
            payslipEmployeeState = 'error'; showToast('No se pudo verificar el catálogo de empleados', 'error'); return false;
        } finally { payslipEmployeeFlight = null; updatePayslipControls(); }
    })();
    return payslipEmployeeFlight;
}

async function refreshPayslips() {
    if (payslipBusy() || payslipEditing) return;
    await Promise.all([loadPayslips(), loadEmployees()]);
}

function updatePayslipSelectors() {
    const current = new Map(allEmployees.map(employee => [employee.rut, employee]));
    const historical = new Map(payslipFilterReferences);
    for (const slip of allPayslips) historical.set(slip.employee_rut, { rut: slip.employee_rut, ...slip.employees });
    for (const [rut, employee] of current) historical.set(rut, employee);
    const collator = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' });
    for (const [id, people] of [['filterEmployee', historical], ['payslipEmployee', current]]) {
        const select = document.getElementById(id); const saved = select.value;
        if (id === 'payslipEmployee' && payslipOriginal && !people.has(payslipOriginal.employee_rut)) people.set(payslipOriginal.employee_rut,
            { rut: payslipOriginal.employee_rut, ...payslipOriginal.employees });
        const choices = [...people.values()].map(employee => ({ value: employee.rut,
            label: `${employee.full_name || employee.rut} (${employee.rut})${!allEmployees.some(row => row.rut === employee.rut) ? ' — referencia histórica' : ''}` }));
        choices.sort((a, b) => collator.compare(a.label, b.label));
        select.replaceChildren(new Option('Seleccione una opción', ''), ...choices.map(choice => new Option(choice.label, choice.value)));
        if (choices.some(choice => choice.value === saved)) select.value = saved;
    }
}

function loadEmployeeInfo() {
    const rut = document.getElementById('payslipEmployee').value;
    const emp = allEmployees.find(e => e.rut === rut);
    
    const infoCard = document.getElementById('employeeInfoCard');
    
    if (!rut || !emp) {
        infoCard.classList.add('hidden');
        document.getElementById('payslipBase').value = '';
        calculateTotal();
        return;
    }
    
    // Show employee info card
    infoCard.classList.remove('hidden');
    document.getElementById('infoName').textContent = emp.full_name || '-';
    document.getElementById('infoRut').textContent = emp.rut || '-';
    document.getElementById('infoPosition').textContent = emp.position || '-';
    document.getElementById('infoSalary').textContent = emp.salary == null ? '-' : formatMoney(emp.salary);
    
    // Auto-fill base salary if available
    if (emp.salary != null) {
        document.getElementById('payslipBase').value = emp.salary;
    } else {
        document.getElementById('payslipBase').value = '';
    }
    
    calculateTotal();
}

function calculateTotal() {
    const base = Number(document.getElementById('payslipBase').value);
    const bonuses = Number(document.getElementById('payslipBonuses').value);
    const deductions = Number(document.getElementById('payslipDeductions').value);
    document.getElementById('payslipTotal').value = base + bonuses - deductions;
}

function updateSummary() {
    const total = allPayslips.reduce((sum, p) => sum + (p.total || 0), 0);
    document.getElementById('totalPayslips').textContent = formatMoney(total);
}

function renderTable() {
    const tbody = document.getElementById('payslipsTableBody');
    if (!payslipLoaded) {
        const message = payslipReadState === 'error' ? 'Información no disponible. Use Actualizar.' : 'Consultando liquidaciones...';
        tbody.innerHTML = `<tr><td colspan="8">${message}</td></tr>`;
        document.getElementById('paginationInfo').textContent = payslipReadState === 'error' ? 'Información no disponible' : 'Consultando...';
        updatePayslipControls(); return;
    }
    
    if (filteredPayslips.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-gray-500">No hay liquidaciones</td></tr>';
        document.getElementById('paginationInfo').textContent = 'Sin registros';
        updatePayslipControls();
        return;
    }
    
    tbody.innerHTML = filteredPayslips.map(p => `
        <tr>
            <td class="px-4 py-3">${formatPeriod(p.period)}</td>
            <td class="px-4 py-3 font-medium">${escapeHtml(p.employees?.full_name || p.employee_rut)}</td>
            <td class="px-4 py-3">${escapeHtml(p.employees?.position || '-')}</td>
            <td class="px-4 py-3 text-right">${formatMoney(p.base_salary)}</td>
            <td class="px-4 py-3 text-right text-green-600">${p.bonuses > 0 ? '+' + formatMoney(p.bonuses) : '-'}</td>
            <td class="px-4 py-3 text-right text-red-600">${p.deductions > 0 ? '-' + formatMoney(p.deductions) : '-'}</td>
            <td class="px-4 py-3 text-right font-bold">${formatMoney(p.total)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    <button onclick="viewPayslip('${p.id}')" class="text-blue-500 hover:text-blue-700" title="Ver">
                        <i class="bi bi-eye" aria-hidden="true"></i>
                    </button>
                    <button data-permission="staff.write" onclick="editPayslip('${p.id}')" class="text-yellow-500 hover:text-yellow-700" title="Editar">
                        <i class="bi bi-pencil" aria-hidden="true"></i>
                    </button>
                    ${p.pdf_url ? payslipDocumentUrl(p.pdf_url) ? `
                        <a href="${escapeHtml(payslipDocumentUrl(p.pdf_url))}" target="_blank" rel="noopener noreferrer" class="text-green-500 hover:text-green-700" title="Ver PDF">
                            <i class="bi bi-file-earmark-pdf" aria-hidden="true"></i>
                        </a>
                        <a href="${escapeHtml(payslipDocumentUrl(p.pdf_url))}" download class="text-green-600 hover:text-green-800" title="Descargar PDF">
                            <i class="bi bi-download" aria-hidden="true"></i>
                        </a>
                    ` : '<span title="Referencia anterior sin verificar">Documento no verificable</span>' : `
                        <label data-permission="staff.write" class="text-gray-400 hover:text-blue-500 cursor-pointer" title="Subir PDF">
                            <i class="bi bi-upload" aria-hidden="true"></i>
                            <input type="file" class="hidden" accept="application/pdf" aria-label="Subir PDF de liquidación" onchange="uploadPayslipPdf('${p.id}', this.files[0], this)">
                        </label>
                    `}
                    <button onclick="printPayslip('${p.id}')" class="text-purple-500 hover:text-purple-700" title="Imprimir">
                        <i class="bi bi-printer" aria-hidden="true"></i>
                    </button>
                    <button data-permission="staff.write" onclick="deletePayslip('${p.id}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash" aria-hidden="true"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
    
    document.getElementById('paginationInfo').textContent = `${filteredPayslips.length} registros`;
    updatePayslipControls();
}

function applyFilters() {
    const period = document.getElementById('filterPeriod').value;
    const employee = document.getElementById('filterEmployee').value;
    
    filteredPayslips = allPayslips.filter(p => {
        if (period && !p.period?.startsWith(period)) return false;
        if (employee && p.employee_rut !== employee) return false;
        return true;
    });
    
    renderTable();
}

function clearFilters() {
    document.getElementById('filterPeriod').value = '';
    document.getElementById('filterEmployee').value = '';
    filteredPayslips = [...allPayslips];
    renderTable();
}

async function handlePayslipSubmit(e) {
    e.preventDefault();
    if (payslipBusy() || payslipEditing || !payslipReady() || !AppAuth.can('staff.write') || document.getElementById('payslipModal').classList.contains('hidden')) return;
    const form = document.getElementById('payslipForm'); if (!form.reportValidity()) return;
    const editId = form.dataset.editId;
    const payslip = {
        base_salary: Number(document.getElementById('payslipBase').value),
        bonuses: Number(document.getElementById('payslipBonuses').value),
        deductions: Number(document.getElementById('payslipDeductions').value)
    };
    const errorNode = document.getElementById('payslipFormError'); errorNode.textContent = '';
    if (Object.values(payslip).some(value => !Number.isSafeInteger(value) || value < 0)
        || !Number.isSafeInteger(payslip.base_salary + payslip.bonuses - payslip.deductions)
        || payslip.base_salary + payslip.bonuses < payslip.deductions) {
        errorNode.textContent = 'Ingrese montos enteros no negativos y descuentos que no superen los haberes.'; return;
    }
    const data = editId ? Object.fromEntries(Object.entries(payslip).filter(([field, value]) => value !== (payslipOriginal[field] ?? 0))) : payslip;
    payslipSaving = true; updatePayslipControls(); AppAuth.beginWrite();
    try {
        let result;
        if (editId) {
            if (Object.keys(data).length) await api.updatePayslip(editId, data);
        } else {
            payslip.employee_rut = document.getElementById('payslipEmployee').value;
            payslip.period = document.getElementById('payslipPeriod').value + '-01';
            result = await api.createPayslip(payslip); payslipAttempts.create = { uncertain: false, review: null };
        }
        finishPayslipForm();
        const refreshed = await loadPayslips();
        const message = editId ? 'Liquidación actualizada' : result?.idempotencyReplayed ? 'Este intento ya estaba registrado. No se creó otra liquidación' : 'Liquidación guardada';
        payslipOperationNotice(message + (refreshed ? '. Los filtros se conservaron.' : '. No se pudo refrescar el listado; use Actualizar sin registrarla otra vez.'));
        showToast(message, 'success');
    } catch (error) {
        if (!editId) rememberPayslipAttempt('create', error);
        errorNode.textContent = (error.message || 'No se pudo guardar la liquidación') + (error.outcomeUncertain
            ? ' El resultado no está confirmado. Reintente el mismo intento; no cambie empleado o período para evitar un conflicto.' : '');
        showToast('No se pudo confirmar el guardado. Revise el mensaje del formulario.', 'error');
    } finally { payslipSaving = false; updatePayslipControls(); AppAuth.endWrite(); if (document.getElementById('payslipModal').classList.contains('hidden')) restorePayslipFocus(); }
}

function payslipOperationNotice(message) {
    const node = document.getElementById('payslipOperationNotice'); node.textContent = message; node.hidden = false;
}

function rememberPayslipAttempt(kind, error) {
    payslipAttempts[kind].uncertain ||= error.outcomeUncertain === true;
    if (['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_ARCHIVED'].includes(error.code)) payslipAttempts[kind].review = error.operationKey;
}

async function reviewPayslipAttempt(kind) {
    const attempt = payslipAttempts[kind]; if (!attempt || payslipBusy() || !attempt.review) return;
    if (!confirm('Confirme que revisó el resultado en el listado. Solo se cierra el intento del navegador; no se modifica ni elimina ninguna liquidación. ¿Continuar?')) return;
    const endpoint = kind === 'create' ? '/payslips' : '/payslips/generate';
    if (!await api.acknowledgeOperation(endpoint, attempt.review)) return showToast('No se pudo cerrar el intento. Habilite el almacenamiento de sesión.', 'error');
    payslipAttempts[kind] = { uncertain: false, review: null };
    document.getElementById(kind === 'create' ? 'payslipFormError' : 'generationError').textContent = 'Intento dado por revisado; no se modificaron registros.';
    updatePayslipControls();
}

async function generatePayslips(event) {
    event?.preventDefault();
    if (payslipBusy() || payslipEditing || !payslipReady() || !AppAuth.can('staff.write') || document.getElementById('generateModal').classList.contains('hidden')) return;
    if (!document.getElementById('generateForm').reportValidity()) return;
    const period = document.getElementById('genPeriod').value;
    
    if (!period) {
        showToast('Seleccione un período', 'error');
        return;
    }
    
    if (!confirm(`¿Generar liquidaciones para ${formatPeriod(period + '-01')}?`)) return;
    payslipGenerating = true; updatePayslipControls(); AppAuth.beginWrite(); document.getElementById('generationError').textContent = '';
    try {
        const response = await api.generatePayslips({ period: period + '-01' });
        payslipAttempts.generate = { uncertain: false, review: null };
        
        if (response.success) {
            const count = response.data?.count || 0;
            const message = response.data?.message || '';
            
            if (count > 0) {
                showToast(`${count} liquidaciones generadas exitosamente`);
            } else {
                showToast(message || 'No se generaron liquidaciones (pueden existir ya para este período)', 'warning');
            }
            
            hidePayslipModal('generateModal');
            const refreshed = await loadPayslips();
            payslipOperationNotice((response.idempotencyReplayed ? `Este intento ya estaba registrado (${count} liquidaciones). No se generaron otras.` : `${count} liquidaciones generadas.`)
                + (refreshed ? ' Los filtros se conservaron.' : ' No se pudo refrescar el listado; use Actualizar antes de volver a generar.'));
        } else {
            showToast(response.error || 'Error al generar', 'error');
        }
    } catch (error) {
        rememberPayslipAttempt('generate', error);
        document.getElementById('generationError').textContent = (error.message || 'No se pudo confirmar la generación')
            + ' Reintente el mismo intento. No cambie de período para resolver un resultado incierto.';
        showToast('No se pudo confirmar la generación', 'error');
    } finally { payslipGenerating = false; updatePayslipControls(); AppAuth.endWrite(); if (document.getElementById('generateModal').classList.contains('hidden')) restorePayslipFocus(); }
}

async function viewPayslip(id) {
    if (payslipBusy() || document.querySelector('.payslips-page .modal:not(.hidden):not(#payslipDetailModal)')) return;
    const sequence = ++payslipDetailGeneration; const community = AppAuth.communityId;
    document.getElementById('payslipDetailBody').textContent = 'Consultando liquidación...'; openModal('payslipDetailModal');
    try {
        const response = await api.getPayslip(id);
        const p = response.data;
        if (sequence !== payslipDetailGeneration || community !== AppAuth.communityId) return;
        const rows = [['Empleado', p.employees?.full_name || p.employee_rut], ['RUT', p.employee_rut], ['Cargo', p.employees?.position || '—'],
            ['Período', formatPeriod(p.period)], ['Sueldo base', formatMoney(p.base_salary)], ['Bonos', formatMoney(p.bonuses)],
            ['Descuentos', formatMoney(p.deductions)], ['Total registrado', formatMoney(p.total)], ['Notas', p.notes || '—']];
        const url = payslipDocumentUrl(p.pdf_url);
        document.getElementById('payslipDetailBody').innerHTML = `<dl>${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`
            + (url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Ver PDF privado</a>`
                : `<p>${p.pdf_url ? 'La referencia anterior no se pudo verificar como PDF privado de esta comunidad.' : 'Sin PDF adjunto. El registro no genera un documento firmado automáticamente.'}</p>`);
    } catch (error) {
        if (sequence === payslipDetailGeneration) document.getElementById('payslipDetailBody').textContent = 'No se pudo consultar la liquidación. Cierre y vuelva a intentarlo.';
    }
}

function payslipDocumentUrl(value) {
    if (!value) return '';
    try {
        const url = new URL(value, location.origin); const provenance = url.searchParams.get('community_id');
        if (url.origin !== location.origin || !/^\/uploads\/(payslips|payrolls)\/[a-f0-9-]{36}\.pdf$/.test(url.pathname)
            || url.searchParams.getAll('community_id').length > 1 || provenance && provenance.toLowerCase() !== String(AppAuth.communityId).toLowerCase()) return '';
        return documentUrl(url.href);
    } catch { return ''; }
}

async function downloadPayslip(id) {
    return openPayslipDocument(id);
}

async function uploadPayslipPdf(id, file, input) {
    if (!file || payslipBusy() || payslipEditing || !payslipReady() || !AppAuth.can('staff.write')) return;
    payslipActions.add(id); updatePayslipControls(); AppAuth.beginWrite();
    let committed = false;
    try {
        showToast('Subiendo PDF...', 'info');
        
        if (file.size > 10 * 1024 * 1024) throw new Error('Seleccione un PDF de hasta 10 MB');
        const current = (await api.getPayslip(id)).data;
        const uploadResult = await api.uploadFile(file, 'payslips', await api.fileOperationKey('payslip-attachment:' + id, file));
        await api.updatePayslip(id, { pdf_url: uploadResult.fileUrl, expected_pdf_url: current.pdf_url ?? null }); committed = true;
        
        showToast('PDF subido correctamente');
        const refreshed = await loadPayslips();
        payslipOperationNotice('PDF guardado.' + (refreshed ? '' : ' No se pudo refrescar el listado; use Actualizar sin volver a cargarlo.'));
    } catch (error) {
        payslipOperationNotice(committed ? 'El PDF quedó guardado. Actualice el listado sin volver a cargarlo.'
            : (error.message || 'No se pudo confirmar el PDF') + ' Revise el documento vigente; para confirmar un intento incierto vuelva a seleccionar el mismo archivo.');
        showToast('No se pudo completar la consulta del documento. Revise el aviso del listado.', 'warning');
    } finally { if (input) input.value = ''; payslipActions.delete(id); updatePayslipControls(); AppAuth.endWrite(); }
}

async function printPayslip(id) {
    return openPayslipDocument(id);
}

async function openPayslipDocument(id) {
    if (payslipDocumentFlights.has(id)) return;
    const preview = window.open('about:blank', '_blank'); if (!preview) return showToast('Permita abrir la ventana del documento', 'warning');
    preview.opener = null; payslipDocumentFlights.add(id);
    try {
        const response = await api.getPayslip(id);
        const p = response.data;
        
        const url = payslipDocumentUrl(p.pdf_url);
        if (url) preview.location.href = url;
        else { preview.close(); showToast('No hay un PDF privado verificable para abrir. No se generó un documento.', 'warning'); }
    } catch (error) {
        preview.close(); showToast('No se pudo consultar el PDF', 'error');
    } finally { setTimeout(() => payslipDocumentFlights.delete(id), 500); }
}

async function editPayslip(id) {
    if (payslipBusy() || payslipEditing || !payslipReady() || !AppAuth.can('staff.write') || document.querySelector('.payslips-page .modal:not(.hidden)')) return;
    payslipEditing = true; updatePayslipControls();
    const community = AppAuth.communityId;
    try {
        const response = await api.getPayslip(id);
        const p = response.data;
        if (community !== AppAuth.communityId) return;
        payslipOriginal = { ...p }; updatePayslipSelectors(); document.getElementById('payslipFormError').textContent = '';
        
        // Llenar el modal con los datos existentes
        document.getElementById('payslipEmployee').value = p.employee_rut;
        document.getElementById('payslipEmployee').disabled = true; // No cambiar empleado en edición
        document.getElementById('payslipPeriod').value = p.period.slice(0, 7);
        document.getElementById('payslipPeriod').disabled = true; // No cambiar período en edición
        document.getElementById('payslipBase').value = p.base_salary;
        document.getElementById('payslipBonuses').value = p.bonuses || 0;
        document.getElementById('payslipDeductions').value = p.deductions || 0;
        document.getElementById('payslipTotal').value = p.total;
        
        // Cambiar el formulario a modo edición
        document.getElementById('payslipForm').dataset.editId = id;
        document.querySelector('#payslipModal h3').textContent = 'Editar Liquidación';
        document.getElementById('employeeInfoCard').classList.add('hidden');
        
        openModal('payslipModal');
    } catch (error) {
        showToast('Error al cargar liquidación', 'error');
    } finally { payslipEditing = false; updatePayslipControls(); }
}

async function deletePayslip(id) {
    if (payslipBusy() || payslipEditing || !payslipReady() || !AppAuth.can('staff.write')) return;
    if (!confirm('¿Eliminar esta liquidación?')) return;
    payslipActions.add(id); updatePayslipControls(); AppAuth.beginWrite();
    try {
        await api.deletePayslip(id);
        showToast('Liquidación eliminada');
        const refreshed = await loadPayslips();
        payslipOperationNotice('Liquidación dada de baja.' + (refreshed ? '' : ' No se pudo refrescar el listado; use Actualizar sin repetir la baja.'));
    } catch (error) {
        showToast(error.message || 'Error al eliminar', 'error');
    } finally { payslipActions.delete(id); updatePayslipControls(); AppAuth.endWrite(); }
}

function openModal(id) {
    if (payslipBusy()) return;
    const modal = document.getElementById(id);
    if (modal) {
        if (modal.classList.contains('hidden')) payslipReturnFocus = document.activeElement;
        modal.classList.remove('hidden');
        modal.classList.add('active');
        document.body.style.overflow = 'hidden';
        modal.querySelector('select:not(:disabled),input:not(:disabled),button:not(:disabled)')?.focus();
    }
}

function closeModal(id) {
    if (payslipBusy()) return;
    const kind = id === 'payslipModal' ? 'create' : id === 'generateModal' ? 'generate' : null;
    if (kind && payslipAttempts[kind].uncertain && !confirm('Cerrar no cancela un intento pendiente de confirmar. Revise el listado antes de otra operación. ¿Cerrar?')) return;
    if (id === 'payslipDetailModal') ++payslipDetailGeneration;
    if (id === 'payslipModal') finishPayslipForm(); else hidePayslipModal(id);
    restorePayslipFocus();
}

function hidePayslipModal(id) {
    const modal = document.getElementById(id); if (!modal) return;
    modal.classList.remove('active'); modal.classList.add('hidden');
    document.body.style.overflow = document.querySelector('.payslips-page .modal:not(.hidden)') ? 'hidden' : '';
}

function finishPayslipForm() {
    hidePayslipModal('payslipModal'); document.getElementById('payslipForm').reset();
    delete document.getElementById('payslipForm').dataset.editId; payslipOriginal = null;
    document.getElementById('payslipEmployee').disabled = false; document.getElementById('payslipPeriod').disabled = false;
    document.querySelector('#payslipModal h3').textContent = 'Nueva Liquidación';
    document.getElementById('employeeInfoCard').classList.add('hidden'); document.getElementById('payslipFormError').textContent = '';
    updatePayslipSelectors();
}

function restorePayslipFocus() {
    const target = payslipReturnFocus?.isConnected && payslipReturnFocus.getClientRects().length && !payslipReturnFocus.matches(':disabled') ? payslipReturnFocus : document.getElementById('newPayslipBtn');
    if (!target.disabled) target.focus(); payslipReturnFocus = null;
}

function openPayslipModal() {
    if (payslipBusy() || payslipEditing || !payslipReady() || !AppAuth.can('staff.write') || document.querySelector('.payslips-page .modal:not(.hidden)')) return;
    finishPayslipForm();
    document.getElementById('payslipPeriod').value = getCurrentPeriod();
    openModal('payslipModal');
}

function openGenerateModal() {
    if (payslipBusy() || payslipEditing || !payslipReady() || !AppAuth.can('staff.write') || document.querySelector('.payslips-page .modal:not(.hidden)')) return;
    document.getElementById('generationError').textContent = '';
    openModal('generateModal');
}

// Export data to Excel
function exportData() {
    if (payslipReadState !== 'ready' || payslipBusy()) return showToast('Actualice las liquidaciones antes de exportar', 'warning');
    if (payslipReports.has('export')) return;
    if (filteredPayslips.length === 0) {
        showToast('No hay datos para exportar', 'error');
        return;
    }
    
    payslipReports.add('export'); updatePayslipControls();
    try { exportToExcel(payslipReportRows(), 'liquidaciones'); showToast('Datos exportados correctamente', 'success'); }
    finally { setTimeout(() => { payslipReports.delete('export'); updatePayslipControls(); }, 500); }
}

function payslipReportRows() {
    return filteredPayslips.map(p => ({
        'Período': formatPeriod(p.period),
        'RUT': p.employee_rut,
        'Empleado': p.employees?.full_name || p.employee_rut,
        'Cargo': p.employees?.position || '-',
        'Sueldo Base': p.base_salary,
        'Bonos': p.bonuses,
        'Descuentos': p.deductions,
        'Total': p.total
    }));
}

// Print data
function printData() {
    if (payslipReadState !== 'ready' || payslipBusy()) return showToast('Actualice las liquidaciones antes de imprimir', 'warning');
    if (payslipReports.has('print') || !filteredPayslips.length) return;
    const report = window.open('', '_blank'); if (!report) return showToast('Permita abrir la ventana de impresión', 'warning');
    payslipReports.add('print'); updatePayslipControls(); report.opener = null;
    try {
        const rows = payslipReportRows(); const headings = Object.keys(rows[0]);
        const community = AppAuth.communities.find(row => row.id === AppAuth.communityId)?.name || 'Comunidad seleccionada';
        report.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Listado de liquidaciones</title><style>body{font:12px Arial,sans-serif}table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:6px;text-align:left}</style></head><body><h1>Listado de liquidaciones</h1><p>${escapeHtml(community)} — ${rows.length} resultados filtrados. No representa una transferencia ni un documento firmado.</p><table><thead><tr>${headings.map(label => `<th>${escapeHtml(label)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${Object.values(row).map(value => `<td>${escapeHtml(typeof value === 'number' ? formatMoney(value) : value)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
        report.document.close(); report.print();
    } catch { showToast('No se pudo abrir el reporte de impresión', 'error'); }
    finally { setTimeout(() => { payslipReports.delete('print'); updatePayslipControls(); }, 500); }
}

// Expose functions globally for HTML onclick handlers
window.openPayslipModal = openPayslipModal;
window.openGenerateModal = openGenerateModal;
window.openModal = openModal;
window.closeModal = closeModal;
window.applyFilters = applyFilters;
window.clearFilters = clearFilters;
window.handlePayslipSubmit = handlePayslipSubmit;
window.generatePayslips = generatePayslips;
window.viewPayslip = viewPayslip;
window.downloadPayslip = downloadPayslip;
window.uploadPayslipPdf = uploadPayslipPdf;
window.printPayslip = printPayslip;
window.editPayslip = editPayslip;
window.deletePayslip = deletePayslip;
window.loadEmployeeInfo = loadEmployeeInfo;
window.calculateTotal = calculateTotal;
window.exportData = exportData;
window.printData = printData;
window.refreshPayslips = refreshPayslips;
window.reviewPayslipAttempt = reviewPayslipAttempt;
