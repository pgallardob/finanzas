// Employee history: one read context, explicit writes, no independent payroll creation.
window.EmployeeLabor = (() => {
    const state = { rut: null, generation: 0, busy: false, ready: false, capabilitiesKnown: false, replacementGeneration: 0, replacementContext: '',
        keys: {}, uncertain: {}, review: {}, initialized: {}, dirty: {}, licenseFile: null, drafts: [], vacations: [] };
    const definitions = {
        contract: { path: 'contract-drafts', form: 'newContractForm', error: 'contractDraftError', review: 'reviewContractAttempt' },
        license: { path: 'licenses', form: 'newLicenseForm', error: 'licenseError', review: 'reviewLicenseAttempt' },
        vacation: { path: 'vacations', form: 'vacationForm', error: 'vacationError', review: 'reviewVacationAttempt' }
    };
    const contractFields = { employer_name: 'contractEmployerName', employer_rut: 'contractEmployerRut', employer_address: 'contractEmployerAddress', representative_name: 'contractRepresentativeName', representative_rut: 'contractRepresentativeRut',
        worker_nationality: 'contractNationality', worker_birth_date: 'contractBirthDate', worker_address: 'contractWorkerAddress', city: 'contractCity', document_date: 'contractDocumentDate', employment_start_date: 'contractEmploymentStart',
        start_date: 'contractStart', end_date: 'contractEnd', functions: 'contractFunctions', workplace: 'contractWorkplace', payment_terms: 'contractPaymentTerms', schedule_kind: 'contractScheduleKind', schedule_description: 'contractScheduleDescription', additional_terms: 'contractAdditionalTerms', employer_email: 'contractEmployerEmail', worker_email: 'contractWorkerEmail' };
    const el = id => document.getElementById(id);
    const endpoint = (kind, rut = state.rut) => '/employees/' + encodeURIComponent(rut) + '/' + definitions[kind].path;
    const current = (rut, generation) => state.rut === rut && state.generation === generation;
    const notice = text => { el('employeeLaborNotice').textContent = text; };
    const card = html => `<div class="employees-labor-card">${html}</div>`;
    let contractRutEpoch = 0;

    async function loadContractRutChoices(rut, generation) {
        const scope = RutPicker.scope(); const epoch = ++contractRutEpoch;
        for (const id of ['contractEmployerRut', 'contractRepresentativeRut']) RutPicker.set(id, []);
        const records = await RutPicker.sources(['issuer', 'responsible', 'owners', 'tenants', 'employees']);
        if (!current(rut, generation) || epoch !== contractRutEpoch || scope !== RutPicker.scope()) return;
        RutPicker.set('contractEmployerRut', records.filter(row => row.rut_source === 'issuer'));
        RutPicker.set('contractRepresentativeRut', records.filter(row => row.rut_source !== 'issuer'));
    }

    function controls() {
        for (const node of document.querySelectorAll('#contractsModal [data-labor-close],#contractsModal .tab-btn,#licensesList input[type=file],#vacationsList [data-cancel-vacation]')) node.disabled = state.busy;
        for (const id of ['contractDraftFields', 'licenseFields', 'vacationFields']) el(id).disabled = state.busy || !AppAuth.can('staff.write') || (id !== 'licenseFields' && !state.ready);
        el('newContractDraftBtn').disabled = state.busy || !state.ready;
        el('saveContractDraftBtn').disabled = state.busy || !state.ready;
        el('saveLicenseBtn').disabled = state.busy || !AppAuth.can('staff.write');
        el('saveVacationBtn').disabled = state.busy || !state.ready || state.replacementContext !== replacementContext();
        el('refreshReplacementsBtn').disabled = state.busy || !state.ready;
        el('contractsModal').setAttribute('aria-busy', String(state.busy)); AppAuth.applyPermissions();
    }
    async function capabilities(rut, generation) {
        try { const result = await api.request('/employees/labor-capabilities'); if (!current(rut, generation)) return; state.ready = result.data.ready === true; state.capabilitiesKnown = true; }
        catch { if (!current(rut, generation)) return; state.ready = false; state.capabilitiesKnown = false; }
        el('laborStructureNotice').textContent = state.ready ? 'Estructura laboral disponible. Los contratos generados son borradores sin firma.'
            : state.capabilitiesKnown ? 'Vacaciones y borradores requieren activar la actualización laboral. El historial anterior se conserva.' : 'No se pudo verificar la estructura laboral. Reabra el historial para reintentar.';
        controls();
    }
    function profile() {
        const emp = currentHistoryEmployee;
        el('historyEmployeeName').textContent = emp.full_name; el('historyEmployeeRut').textContent = 'RUT: ' + emp.rut;
        el('historyEmployeePosition').textContent = 'Cargo: ' + (emp.position || '-'); el('historyEmployeeStart').textContent = formatDate(emp.start_date);
        el('historyEmployeeStatus').textContent = ({ activo: 'Activo', licencia: 'Licencia', inactivo: 'Inactivo', desvinculado: 'Desvinculado' })[emp.status] || emp.status;
        const url = new URL('/pages/payslips.html', location.origin); url.searchParams.set('employee_rut', emp.rut);
        if (AppAuth.communityId) url.searchParams.set('community_id', AppAuth.communityId); el('manageEmployeePayslips').href = url.pathname + url.search;
    }
    async function open(rut) {
        if (state.busy || employeeSaving) return;
        if (!el('employeeModal').classList.contains('hidden')) { showToast('Cierre la edición de la ficha antes de abrir otro historial', 'warning'); return; }
        if (Object.values(state.dirty).some(Boolean) && !confirm('Se descartará el borrador no guardado al cambiar de ficha. No se copiarán datos a otro empleado. ¿Continuar?')) return;
        const emp = allEmployees.find(row => row.rut === rut); if (!emp) return;
        state.rut = rut; const generation = ++state.generation; currentEmployeeRut = rut; currentHistoryEmployee = { ...emp };
        state.keys = {}; state.review = {}; state.uncertain = {}; state.initialized = {}; state.dirty = {}; state.licenseFile = null; state.drafts = []; state.vacations = []; state.replacementContext = '';
        for (const [kind, definition] of Object.entries(definitions)) { el(definition.form).reset(); el(definition.error).textContent = ''; el(definition.review).hidden = true; if (kind !== 'vacation') el(definition.form).classList.add('hidden'); }
        el('vacationReplacement').replaceChildren(new Option('Seleccione una opción', '')); el('vacationReplacement').disabled = true; el('replacementNotice').textContent = '';
        profile(); notice('Consultando historial...');
        for (const id of ['payrollsList', 'contractsList', 'licensesList', 'contractDraftsList', 'vacationsList']) el(id).textContent = 'Cargando...';
        openModal('contractsModal'); document.body.style.overflow = 'hidden'; switchTab('payrolls'); el('closeEmployeeHistory').focus();
        await capabilities(rut, generation); if (!current(rut, generation)) return;
        void loadContractRutChoices(rut, generation);
        const loaded = await Promise.all([payrolls(rut, generation), contracts(rut, generation), licenses(rut, generation), vacations(rut, generation)]);
        if (current(rut, generation)) { notice(loaded.every(Boolean) ? 'Consultas del empleado seleccionado actualizadas.' : 'Algunas consultas no están disponibles. Reabra el historial para verificarlo completo.'); controls(); }
    }
    async function payrolls(rut = state.rut, generation = state.generation) {
        try {
            const rows = (await api.getPayslipsByEmployee(rut)).data || []; if (!current(rut, generation)) return false;
            el('payrollsList').innerHTML = rows.length ? rows.map(p => card(`<strong>${escapeHtml(formatPeriod(p.period))}</strong><p>Base: ${escapeHtml(formatMoney(p.base_salary))} | Bonos: ${escapeHtml(formatMoney(p.bonuses))} | Descuentos: ${escapeHtml(formatMoney(p.deductions))} | Total: ${escapeHtml(formatMoney(p.total))}</p>${p.pdf_url && documentUrl(p.pdf_url) ? `<a href="${documentHref(p.pdf_url)}" target="_blank" rel="noopener noreferrer">Ver documento de Liquidaciones</a>` : '<p>Sin documento adjunto; gestione su emisión en Liquidaciones.</p>'}`)).join('') : 'No hay liquidaciones registradas.'; return true;
        } catch { if (current(rut, generation)) el('payrollsList').textContent = 'No se pudieron consultar las liquidaciones. Reabra el historial para reintentar.'; return false; }
    }
    async function contracts(rut = state.rut, generation = state.generation) {
        const reads = [api.request(endpoint('contract', rut).replace('/contract-drafts', '/contracts'))];
        if (state.ready) reads.push(api.request(endpoint('contract', rut)));
        const results = await Promise.allSettled(reads); if (!current(rut, generation)) return false;
        const legacy = results[0];
        el('contractsList').innerHTML = legacy.status === 'fulfilled' ? (legacy.value.data || []).map(row => card(`<strong>${escapeHtml(row.contract_type)}</strong><p>${escapeHtml(formatDate(row.start_date))} — ${escapeHtml(row.end_date ? formatDate(row.end_date) : 'Sin término informado')}</p><p>${row.active ? 'Vigente registrado' : 'Histórico'}</p>${(row.file_url || row.contract_url) && documentUrl(row.file_url || row.contract_url) ? `<a href="${documentHref(row.file_url || row.contract_url)}" target="_blank" rel="noopener noreferrer">Ver documento anterior</a>` : '<p>Sin archivo anterior adjunto.</p>'}`)).join('') || 'No hay contratos anteriores registrados.' : 'No se pudieron consultar los contratos anteriores.';
        const drafts = results[1];
        if (!drafts) { el('contractDraftsList').textContent = 'Los borradores estarán disponibles al activar la estructura laboral.'; return legacy.status === 'fulfilled'; }
        if (drafts.status !== 'fulfilled') { el('contractDraftsList').textContent = 'No se pudieron actualizar los borradores. No vuelva a registrar uno ya confirmado.'; return false; }
        state.drafts = drafts.value.data || [];
        el('contractDraftsList').innerHTML = state.drafts.length ? state.drafts.map(row => card(`<strong>Borrador sin firma — ${escapeHtml(row.contract_type)}</strong><p>Creado: ${escapeHtml(formatDate(row.created_at))}. Plantilla: ${escapeHtml(row.template_version)}</p><a href="${documentHref('/api/employees/contract-drafts/' + row.id + '/document')}" target="_blank" rel="noopener noreferrer">Ver / imprimir / guardar como PDF</a>`)).join('') : 'No hay borradores de contrato.'; return legacy.status === 'fulfilled';
    }
    async function licenses(rut = state.rut, generation = state.generation) {
        try {
            const rows = (await api.request(endpoint('license', rut))).data || []; if (!current(rut, generation)) return false;
            el('licensesList').innerHTML = rows.length ? rows.map(row => card(`<strong>${escapeHtml(row.license_type)}</strong><p>${escapeHtml(formatDate(row.start_date))} — ${escapeHtml(formatDate(row.end_date))} (${escapeHtml(row.days_count)} días)</p>${row.file_url && documentUrl(row.file_url) ? `<a href="${documentHref(row.file_url)}" target="_blank" rel="noopener noreferrer">Ver licencia cargada</a>` : `<p>Registro anterior sin documento adjunto.</p>${AppAuth.can('staff.write') ? `<label>Adjuntar documento emitido sin crear otra licencia<input type="file" accept="application/pdf,image/png,image/jpeg" class="form-input" data-license-attachment="${escapeHtml(row.id)}"></label>` : ''}`}`)).join('') : 'No hay licencias registradas.';
            for (const input of el('licensesList').querySelectorAll('[data-license-attachment]')) input.addEventListener('change', () => attachLicense(input.dataset.licenseAttachment, input.files[0], input));
            return true;
        } catch { if (current(rut, generation)) el('licensesList').textContent = 'No se pudieron actualizar las licencias. No registre otra si la anterior ya fue confirmada.'; return false; }
    }
    async function vacations(rut = state.rut, generation = state.generation) {
        if (!state.ready) { el('vacationsList').textContent = 'La programación requiere activar la estructura laboral.'; return true; }
        try {
            const rows = (await api.request(endpoint('vacation', rut))).data || []; if (!current(rut, generation)) return false;
            state.vacations = rows;
            el('vacationsList').innerHTML = rows.length ? rows.map(row => card(`<strong>${escapeHtml(formatDate(row.start_date))} — ${escapeHtml(formatDate(row.end_date))}</strong><p>Reemplazante: ${escapeHtml(row.replacement_name)} — ${escapeHtml(row.replacement_rut)} (${escapeHtml(row.replacement_position || 'Sin cargo informado')})</p><p>${row.status === 'cancelled' ? 'Canceladas — historial conservado' : row.review_required ? 'Requiere revisión: existe una ausencia o cambio posterior que afecta esta planificación.' : 'Programadas; no representan un cálculo de saldo legal.'}</p><p>${escapeHtml(row.notes || '')}</p>${row.status !== 'cancelled' && AppAuth.can('staff.write') ? `<button type="button" class="btn btn-secondary" data-cancel-vacation="${escapeHtml(row.id)}">Cancelar programación</button>` : ''}`)).join('') : 'No hay períodos de vacaciones registrados.';
            for (const button of el('vacationsList').querySelectorAll('[data-cancel-vacation]')) button.addEventListener('click', () => cancelVacation(button.dataset.cancelVacation)); return true;
        } catch { if (current(rut, generation)) el('vacationsList').textContent = 'No se pudieron actualizar las vacaciones. No se conoce el estado actual de la planificación.'; return false; }
    }
    function openContract() {
        if (state.busy || !state.ready || !AppAuth.can('staff.write')) return;
        void loadContractRutChoices(state.rut, state.generation);
        if (!state.initialized.contract) { el('newContractForm').reset(); el('contractDocumentDate').value = new Date().toLocaleDateString('sv-SE'); el('contractEmploymentStart').value = currentHistoryEmployee.start_date || ''; el('contractWorkerEmail').value = currentHistoryEmployee.email || ''; state.initialized.contract = true; }
        el('newContractForm').classList.remove('hidden'); contractTypeChanged(); el('contractType').focus();
    }
    function contractTypeChanged() {
        const kind = el('contractType').value; const independent = kind === 'honorarios';
        for (const node of document.querySelectorAll('[data-labor-schedule]')) { node.hidden = independent; for (const control of node.querySelectorAll('input,select,textarea')) { control.disabled = independent; control.required = !independent; } }
        el('contractIndependentContainer').hidden = !independent; el('contractIndependent').required = independent;
        el('contractEnd').required = kind === 'plazo_fijo';
        el('contractAmountLabel').textContent = independent ? 'Honorarios brutos pactados en pesos *' : 'Remuneración bruta pactada en pesos *';
    }
    function openLicense() { if (state.busy || !AppAuth.can('staff.write')) return; if (AppAuth.documentStorageAvailable === false) { notice('La carga de licencias emitidas no está disponible. El historial se conserva.'); return; } el('newLicenseForm').classList.remove('hidden'); el('licenseType').focus(); }
    function closeForm(id) { if (state.busy) return; if (Object.values(state.uncertain).some(Boolean) && !confirm('Cerrar no cancela un guardado incierto. Revise el historial antes de registrar otro. ¿Cerrar?')) return; el(id).classList.add('hidden'); }
    function closeHistory() {
        if (state.busy) return;
        if ((Object.values(state.uncertain).some(Boolean) || Object.values(state.dirty).some(Boolean)) && !confirm('Puede haber un borrador sin guardar o un intento pendiente de confirmar. Cerrar no revierte registros. ¿Cerrar?')) return;
        ++state.generation; state.dirty = {}; el('contractsModal').classList.add('hidden'); document.body.style.overflow = '';
    }
    function replacementContext() { return state.rut + '|' + el('vacationStart').value + '|' + el('vacationEnd').value; }
    async function loadReplacements() {
        const select = el('vacationReplacement'); const sequence = ++state.replacementGeneration; const generation = state.generation; const rut = state.rut;
        const from = el('vacationStart').value; const to = el('vacationEnd').value; const context = replacementContext();
        select.replaceChildren(new Option('Seleccione una opción', '')); select.disabled = true; state.replacementContext = ''; controls();
        if (!state.ready || !from || !to || to < from) { el('replacementNotice').textContent = 'Complete un período válido para consultar los reemplazantes.'; return false; }
        el('replacementNotice').textContent = 'Verificando disponibilidad...';
        try {
            const result = await api.request('/employees/' + encodeURIComponent(rut) + '/replacements?start_date=' + from + '&end_date=' + to);
            if (!current(rut, generation) || sequence !== state.replacementGeneration || context !== replacementContext()) return false;
            const people = (result.data || []).filter(row => row.eligible); const collator = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' });
            for (const person of people.sort((a, b) => collator.compare(a.full_name, b.full_name))) select.add(new Option(`${person.full_name} — ${person.rut} — ${person.position || 'Sin cargo informado'}`, person.rut));
            state.replacementContext = context; select.disabled = state.busy || !people.length;
            el('replacementNotice').textContent = people.length ? `${people.length} empleados disponibles de esta comunidad. No se exige el mismo cargo; se revalidará al guardar.` : 'No hay reemplazantes disponibles para este período. No se asignó ninguna persona.'; return true;
        } catch { if (current(rut, generation) && sequence === state.replacementGeneration) el('replacementNotice').textContent = 'No se pudo verificar la disponibilidad. Modifique o vuelva a confirmar las fechas para reintentar.'; return false; }
        finally { controls(); }
    }
    async function save(kind, event, build) {
        event.preventDefault(); const definition = definitions[kind];
        if (state.busy || !state.rut || !AppAuth.can('staff.write') || kind !== 'license' && !state.ready || !el(definition.form).reportValidity()) return;
        const rut = state.rut; const generation = state.generation; const url = endpoint(kind, rut); let committed = false;
        state.busy = true; controls(); AppAuth.beginWrite(); el(definition.error).textContent = ''; notice('Guardando la operación. Espere la confirmación antes de cerrar.');
        try {
            const key = state.keys[kind] || await api.getOperationKey(url); state.keys[kind] = key;
            const body = await build(key);
            const result = await api.request(url, { method: 'POST', body: JSON.stringify(body), idempotencyKey: key }); committed = true;
            state.keys[kind] = null; state.uncertain[kind] = false; state.review[kind] = null; state.dirty[kind] = false; el(definition.review).hidden = true;
            const message = result.idempotencyReplayed ? 'Este intento ya estaba registrado. No se creó otro.' : kind === 'contract' ? 'Borrador guardado, pendiente de revisión y firma.' : kind === 'license' ? 'Licencia emitida registrada con su archivo.' : 'Vacaciones y reemplazo registrados.';
            el(definition.form).reset(); if (kind !== 'vacation') el(definition.form).classList.add('hidden'); state.initialized[kind] = false;
            if (kind === 'license') state.licenseFile = null;
            let refreshed = kind === 'contract' ? await contracts(rut, generation) : kind === 'license' ? await licenses(rut, generation) : await vacations(rut, generation);
            if (kind === 'license') { refreshed = await vacations(rut, generation) && refreshed; await loadEmployees(); if (current(rut, generation)) { currentHistoryEmployee = allEmployees.find(row => row.rut === rut) || currentHistoryEmployee; profile(); } }
            if (kind === 'vacation') { state.replacementContext = ''; el('vacationReplacement').replaceChildren(new Option('Seleccione una opción', '')); el('vacationReplacement').disabled = true; }
            if (current(rut, generation)) { notice(message + (refreshed ? kind === 'license' ? ' Revise las planificaciones si existe una ausencia que las afecte.' : '' : ' No se pudo refrescar todo el historial; reábralo sin registrar otra vez.')); showToast(message, 'success'); }
        } catch (error) {
            if (committed) { notice('La operación se registró. No se pudo actualizar la vista; reabra el historial sin volver a guardarla.'); return; }
            state.keys[kind] = error.operationKey || state.keys[kind]; state.uncertain[kind] ||= error.outcomeUncertain === true;
            if (kind === 'vacation' && error.code === 'EMPLOYEE_UNAVAILABLE') { state.replacementContext = ''; el('vacationReplacement').disabled = true; }
            el(definition.error).textContent = (error.message || 'No se pudo confirmar la operación') + (state.uncertain[kind] ? ' Reintente este mismo intento; no registre otro.' : '');
            notice('No se pudo confirmar el guardado. Revise el mensaje del formulario antes de reintentar.');
            if (['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_ARCHIVED'].includes(error.code)) { state.review[kind] = { url, key: state.keys[kind] }; el(definition.review).hidden = false; }
        } finally { state.busy = false; controls(); AppAuth.endWrite(); }
    }
    function saveContract(event) {
        return save('contract', event, async () => { const terms = Object.fromEntries(Object.entries(contractFields).map(([key, id]) => [key, el(id).value])); terms.amount = Number(el('contractAmount').value); terms.weekly_hours = Number(el('contractWeeklyHours').value); terms.independent_acknowledgement = el('contractIndependent').checked; return { contract_type: el('contractType').value, terms }; });
    }
    function saveLicense(event) {
        return save('license', event, async key => {
            const file = el('licenseFile').files[0]; if (!file || file.size > 10 * 1024 * 1024) throw new Error('Seleccione un documento válido de hasta 10 MB');
            if (!state.licenseFile || state.licenseFile.file !== file) state.licenseFile = { file, result: await api.uploadFile(file, 'licenses', await api.fileOperationKey(key, file)) };
            return { license_type: el('licenseType').value, start_date: el('licenseStart').value, end_date: el('licenseEnd').value, file_url: state.licenseFile.result.fileUrl, file_name: file.name };
        });
    }
    function saveVacation(event) {
        if (state.replacementContext !== replacementContext()) { event.preventDefault(); el('vacationError').textContent = 'Verifique la disponibilidad del período antes de guardar.'; return; }
        return save('vacation', event, async () => ({ replacement_rut: el('vacationReplacement').value, start_date: el('vacationStart').value, end_date: el('vacationEnd').value, notes: el('vacationNotes').value }));
    }
    async function cancelVacation(id) {
        if (state.busy || !AppAuth.can('staff.write') || !confirm('¿Cancelar esta programación conservando su historial? No se modifican remuneraciones ni saldos.')) return;
        state.busy = true; controls(); AppAuth.beginWrite(); notice('Cancelando la programación...');
        try { await api.request('/employees/vacations/' + id, { method: 'DELETE' }); const fresh = await vacations(); notice(fresh ? 'Programación cancelada. Historial conservado.' : 'Cancelación registrada; reabra el historial para actualizar sin repetirla.'); }
        catch (error) { notice(error.message + ' Verifique el historial antes de repetir la operación.'); }
        finally { state.busy = false; controls(); AppAuth.endWrite(); }
    }
    async function attachLicense(id, file, input) {
        if (!file || state.busy || !AppAuth.can('staff.write')) return;
        if (file.size > 10 * 1024 * 1024) { notice('El documento supera 10 MB.'); input.value = ''; return; }
        const rut = state.rut; const generation = state.generation; state.busy = true; controls(); input.disabled = true; AppAuth.beginWrite(); notice('Adjuntando el documento al registro existente...');
        let committed = false;
        try {
            const uploaded = await api.uploadFile(file, 'licenses', await api.fileOperationKey('license-attachment:' + id, file));
            await api.request('/employees/licenses/' + id, { method: 'PUT', body: JSON.stringify({ file_url: uploaded.fileUrl, file_name: file.name }) }); committed = true;
            const fresh = await licenses(rut, generation); notice(fresh ? 'Documento adjuntado al registro existente; no se creó otra licencia.' : 'Documento guardado; reabra el historial para actualizar sin repetir el registro.');
        } catch (error) { notice(committed ? 'Documento guardado. Reabra el historial para confirmar la vista.' : error.message + ' Revise el registro antes de reintentar; seleccione el mismo archivo.'); }
        finally { input.value = ''; input.disabled = false; state.busy = false; controls(); AppAuth.endWrite(); }
    }
    async function reviewAttempt(kind) {
        const pending = state.review[kind]; if (state.busy || !pending || !confirm('Confirme que revisó el resultado en el historial. Solo se cierra el intento del navegador; no se modifica ningún registro. ¿Continuar?')) return;
        if (!await api.acknowledgeOperation(pending.url, pending.key)) { notice('No se pudo cerrar el intento. Habilite el almacenamiento de sesión.'); return; }
        state.keys[kind] = null; state.review[kind] = null; state.uncertain[kind] = false; el(definitions[kind].review).hidden = true; notice('Intento dado por revisado; no se modificaron registros.');
    }
    document.addEventListener('DOMContentLoaded', () => {
        for (const [kind, definition] of Object.entries(definitions)) el(definition.form).addEventListener('input', () => { state.dirty[kind] = true; });
        el('licenseFile').addEventListener('change', () => { state.licenseFile = null; });
        window.addEventListener('beforeunload', event => { if (state.busy) { event.preventDefault(); event.returnValue = ''; } });
        document.addEventListener('keydown', event => {
            if (el('contractsModal').classList.contains('hidden')) return;
            if (event.key === 'Escape') { event.preventDefault(); closeHistory(); }
            if (event.key === 'Tab') {
                const nodes = [...el('contractsModal').querySelectorAll('button,a[href],input,select,textarea')].filter(node => !node.matches(':disabled') && node.getClientRects().length);
                if (!nodes.length) { event.preventDefault(); return; }
                if (document.activeElement === (event.shiftKey ? nodes[0] : nodes.at(-1))) { event.preventDefault(); (event.shiftKey ? nodes.at(-1) : nodes[0]).focus(); }
            }
        });
    });
    return { open, closeHistory, openContract, contractTypeChanged, openLicense, closeForm, loadReplacements, saveContract, saveLicense, saveVacation, cancelVacation, reviewAttempt, get busy() { return state.busy; } };
})();
