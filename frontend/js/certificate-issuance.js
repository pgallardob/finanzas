// Generated certificates use only server-verified identity, residence and balances.
let issuanceData = null;
let issuanceAdminData = null;
let issuanceReadFlight = null;
let issuanceAdminFlight = null;
let issuanceAction = null;
let issuanceDenied = false;
let issuanceIssuerVersion = null;
let issuanceIssuerBaseline = null;
let issuancePersonBaseline = null;
let issuancePersonVersion = null;
let issuanceSignatureData = null;
let issuanceSignatureVersion = null;
let issuanceSignatureIssuerVersion = null;
let issuanceSignatureFlight = null;
let issuanceRutChoiceEpoch = 0;
const issuanceEl = id => document.getElementById(id);
const issuanceFields = { rut: 'issuerRut', address: 'issuerAddress', city: 'issuerCity', responsible_name: 'issuerName', responsible_rut: 'issuerResponsibleRut', responsible_title: 'issuerTitle' };
const issuanceSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const issuanceUuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const issuanceIssuerDraft = () => ({ ...Object.fromEntries(Object.entries(issuanceFields).map(([key, id]) => [key, issuanceEl(id).value])), use_default_logo: issuanceEl('issuerDefaultLogo').checked });
const issuanceIssuerDirty = () => !!issuanceIssuerBaseline && (!issuanceSame(issuanceIssuerDraft(), issuanceIssuerBaseline) || !!issuanceEl('issuerLogo').files[0]);
const issuancePersonDraft = () => ({ profile_id: issuanceEl('certificateProfile').value, full_name: issuanceEl('verifiedPersonName').value, rut: issuanceEl('verifiedPersonRut').value,
    active: issuanceEl('verifiedPersonActive').checked, residences: [...document.querySelectorAll('#certificateResidenceChoices input:checked')].map(input => ({ property_id: input.value, relationship: issuanceEl('residence-' + input.value).value })) });

document.addEventListener('DOMContentLoaded', () => {
    issuanceEl('certificateRequestForm').addEventListener('submit', downloadOwnCertificate);
    issuanceEl('issuanceType').addEventListener('change', renderIssuanceUnits);
    issuanceEl('issuanceUnit').addEventListener('change', updateIssuanceControls);
    issuanceEl('refreshIssuanceBtn').addEventListener('click', () => { void loadIssuance(); });
    issuanceEl('refreshIssuanceAdminBtn').addEventListener('click', () => { void reloadIssuanceAdmin(); });
    issuanceEl('certificateIssuerForm').addEventListener('submit', saveIssuanceIssuer);
    issuanceEl('issuerLogo').addEventListener('change', () => { if (issuanceEl('issuerLogo').files[0]) issuanceEl('issuerDefaultLogo').checked = false; });
    issuanceEl('issuerDefaultLogo').addEventListener('change', () => { if (issuanceEl('issuerDefaultLogo').checked) issuanceEl('issuerLogo').value = ''; });
    issuanceEl('issuerBrandLogo').addEventListener('error', () => { issuanceEl('issuerBrandLogo').src = '/img/community-logo-default.svg'; }, { once: true });
    issuanceEl('certificatePersonForm').addEventListener('submit', saveIssuancePerson);
    issuanceEl('certificateSigningForm').addEventListener('submit', saveIssuanceSigning);
    issuanceEl('refreshCertificateSigningBtn').addEventListener('click', () => { void loadIssuanceSigning(); });
    issuanceEl('disableCertificateSigningBtn').addEventListener('click', () => { void disableIssuanceSigning(); });
    issuanceEl('certificateProfile').addEventListener('change', () => {
        const selected = issuanceEl('certificateProfile').value;
        const previousDraft = { ...issuancePersonDraft(), profile_id: issuancePersonBaseline?.profile_id };
        if (issuancePersonBaseline && !issuanceSame(previousDraft, issuancePersonBaseline) && !confirm('Hay cambios sin guardar en la verificación. ¿Descartarlos y consultar otra cuenta?')) { issuanceEl('certificateProfile').value = issuancePersonBaseline.profile_id; return; }
        renderIssuancePerson(selected);
    });
    issuanceEl('certificateResidenceChoices').addEventListener('change', event => {
        if (event.target.type === 'checkbox') { const select = issuanceEl('residence-' + event.target.value); select.disabled = !event.target.checked; select.required = event.target.checked; }
    });
    issuanceEl('verifiedPersonActive').addEventListener('change', () => {
        if (!issuanceEl('verifiedPersonActive').checked) for (const input of document.querySelectorAll('#certificateResidenceChoices input')) { input.checked = false; issuanceEl('residence-' + input.value).disabled = true; issuanceEl('residence-' + input.value).required = false; }
    });
    window.addEventListener('beforeunload', event => { if (issuanceAction) { event.preventDefault(); event.returnValue = ''; } });
    void (async () => { await AppAuth.ready; issuanceEl('certificateAdministration').hidden = AppAuth.user?.role !== 'super_admin'; await loadIssuance(); if (AppAuth.user?.role === 'super_admin' && issuanceData?.ready) { await loadIssuanceAdmin(); await loadIssuanceSigning(); } })();
});
function issuanceNotice(id, state, message) { const node = issuanceEl(id); node.dataset.state = state; node.textContent = message; node.hidden = !message; }
function updateIssuanceControls() {
    const busy = !!issuanceAction;
    const adminBusy = busy || !!issuanceAdminFlight;
    const verified = !issuanceDenied && issuanceData?.ready && issuanceData.issuer_configured && issuanceData.person && issuanceData.units.length;
    for (const id of ['issuanceUnit', 'issuanceType', 'downloadIssuedCertificateBtn']) issuanceEl(id).disabled = busy || !!issuanceReadFlight || !verified;
    const selected = issuanceData?.units.find(unit => unit.id === issuanceEl('issuanceUnit').value);
    issuanceEl('downloadIssuedCertificateBtn').disabled = busy || !!issuanceReadFlight || !verified || !selected || !issuanceEl('issuanceType').value
        || (issuanceEl('issuanceType').value === 'residency' && !selected.residency_allowed);
    issuanceEl('refreshIssuanceBtn').disabled = busy || !!issuanceReadFlight || issuanceDenied;
    for (const node of document.querySelectorAll('#certificateIssuerForm input,#certificateIssuerForm button,#certificatePersonForm input,#certificatePersonForm button,#certificateProfile')) node.disabled = adminBusy || issuanceDenied || !issuanceAdminData;
    issuanceEl('saveCertificateIssuerBtn').disabled = busy || issuanceDenied || !issuanceAdminData || !!issuanceAdminFlight;
    issuanceEl('refreshIssuanceAdminBtn').disabled = busy || issuanceDenied || !!issuanceAdminFlight;
    issuanceEl('saveCertificatePersonBtn').disabled = busy || issuanceDenied || !issuanceAdminData || !!issuanceAdminFlight || !issuancePersonBaseline;
    for (const input of document.querySelectorAll('#certificateResidenceChoices input')) { const select = issuanceEl('residence-' + input.value); select.disabled = adminBusy || issuanceDenied || !input.checked; }
    issuanceEl('certificateRequestForm').setAttribute('aria-busy', String(busy || !!issuanceReadFlight));
    for (const id of ['certificateIssuerForm', 'certificatePersonForm']) issuanceEl(id).setAttribute('aria-busy', String(adminBusy));
    updateIssuanceSigningControls();
}
function issuanceBusy(action) {
    if (action && issuanceAction) return false;
    if (action) AppAuth.beginWrite(); else if (issuanceAction) AppAuth.endWrite();
    issuanceAction = action; updateIssuanceControls(); return true;
}
function clearIssuanceAccess() {
    issuanceRutChoiceEpoch++;
    for (const id of ['issuerRut', 'issuerResponsibleRut', 'verifiedPersonRut']) window.RutPicker?.set(id, []);
    issuanceDenied = true; issuanceData = null; issuanceAdminData = null; issuanceIssuerBaseline = null; issuancePersonBaseline = null; issuancePersonVersion = null;
    issuanceSignatureData = null; issuanceSignatureVersion = null; issuanceSignatureIssuerVersion = null;
    for (const id of ['certificateRequestForm', 'certificateIssuerForm', 'certificatePersonForm', 'certificateSigningForm']) issuanceEl(id).reset();
    issuanceEl('certificateSigningInfo').textContent = '';
    for (const id of ['issuanceUnit', 'issuanceType', 'certificateProfile']) FormSelects.populate(id, []);
    issuanceEl('certificateResidenceChoices').replaceChildren(); issuanceEl('issuancePerson').textContent = ''; issuanceEl('certificateAdministration').hidden = true;
    issuanceEl('issuerBrandLogo').src = '/img/community-logo-default.svg';
    issuanceNotice('issuanceStatus', 'error', 'No se pudo verificar su autorización. Vuelva a ingresar antes de solicitar documentos.'); updateIssuanceControls();
}
async function loadIssuance() {
    if (issuanceReadFlight) return issuanceReadFlight;
    if (issuanceAction || issuanceDenied) return false;
    issuanceNotice('issuanceStatus', 'loading', 'Verificando identidad, residencia y datos de emisión...');
    const work = (async () => {
        try {
            const data = (await api.request('/certificate-issuance')).data;
            if (issuanceDenied) return false;
            if (!data || typeof data.ready !== 'boolean' || typeof data.issuer_configured !== 'boolean'
                || !Array.isArray(data.templates) || !data.templates.length || data.templates.some(type => !['residency', 'debt_status'].includes(type.code) || typeof type.label !== 'string')
                || !Array.isArray(data.units) || data.units.some(unit => !issuanceUuid(unit.id) || typeof unit.unit_number !== 'string' || typeof unit.residency_allowed !== 'boolean')
                || (data.person !== null && (!data.person || typeof data.person.full_name !== 'string' || !data.person.full_name.trim() || typeof data.person.rut !== 'string'))
                || (data.logo_url != null && data.logo_url !== '/api/certificate-issuance/logo?community_id=' + AppAuth.communityId)) throw new Error('La respuesta de emisión está incompleta');
            issuanceData = data;
            issuanceEl('issuerBrandLogo').src = data.logo_url || '/img/community-logo-default.svg';
            FormSelects.populate('issuanceType', data.templates.map(type => ({ value: type.code, label: type.label })), issuanceEl('issuanceType').value);
            renderIssuanceUnits();
            issuanceEl('issuancePerson').textContent = data.person ? `Solicitante verificado: ${data.person.full_name} · RUT: ${data.person.rut}` : '';
            const noResidence = issuanceEl('issuanceType').value === 'residency' && !data.units.some(unit => unit.residency_allowed);
            const message = !data.ready ? 'Falta activar la ampliación de certificados. No se emitirán documentos con datos incompletos.'
                : !data.issuer_configured ? 'La Administración debe completar el RUT, dirección y responsable de esta comunidad.'
                    : !data.person || !data.units.length ? 'La Administración debe verificar su identidad y sus unidades autorizadas; para residencia, también dónde vive. Tener acceso o propiedad no acredita residencia por sí solo.'
                        : noResidence ? 'No hay una residencia actual verificada. La Administración debe revisarla antes de emitir residencia.' : 'Datos verificados. Elija el tipo y una unidad autorizada para descargar su PDF.';
            issuanceNotice('issuanceStatus', data.ready && data.issuer_configured && data.person && data.units.length && !noResidence ? 'ready' : 'warning', message); return true;
        } catch (error) {
            if ([401, 403].includes(error.responseStatus)) clearIssuanceAccess();
            else { issuanceData = null; issuanceNotice('issuanceStatus', 'error', 'No se pudo verificar la emisión. No se asumieron datos ni saldos. ' + error.message); }
            return false;
        }
    })();
    issuanceReadFlight = work; updateIssuanceControls();
    try { return await work; } finally { if (issuanceReadFlight === work) issuanceReadFlight = null; updateIssuanceControls(); }
}
function renderIssuanceUnits() {
    const rows = (issuanceData?.units || []).filter(unit => issuanceEl('issuanceType').value !== 'residency' || unit.residency_allowed);
    FormSelects.populate('issuanceUnit', rows.map(unit => ({ value: unit.id, label: unit.unit_number })), issuanceEl('issuanceUnit').value);
    UnitStates.select('issuanceUnit',rows);
    if (issuanceData?.person && issuanceData.issuer_configured && issuanceEl('issuanceType').value === 'residency' && !rows.length) issuanceNotice('issuanceStatus', 'warning', 'No hay una residencia actual verificada. La Administración debe revisarla; tener una unidad autorizada no acredita dónde vive.');
    else if (issuanceData?.person && issuanceData.issuer_configured && rows.length) issuanceNotice('issuanceStatus', 'ready', 'Elija una unidad autorizada para el tipo seleccionado. El PDF usa exclusivamente los datos verificados del servidor.');
    updateIssuanceControls();
}
async function reloadIssuanceAdmin() {
    if (issuanceAction || issuanceAdminFlight || issuanceDenied || AppAuth.user?.role !== 'super_admin') return false;
    const personChanged = !!issuancePersonBaseline && !issuanceSame(issuancePersonDraft(), issuancePersonBaseline);
    if ((issuanceIssuerDirty() || personChanged) && !confirm('Hay cambios sin guardar. ¿Descartarlos y cargar la ficha guardada?')) return false;
    const loaded = await loadIssuanceAdmin({ replaceEdits: true });
    if (loaded) await loadIssuanceSigning();
    return loaded;
}
async function loadIssuanceAdmin({ replaceEdits = false } = {}) {
    if (issuanceAdminFlight) return issuanceAdminFlight;
    if (issuanceAction || issuanceDenied || AppAuth.user?.role !== 'super_admin') return false;
    if (!issuanceData?.ready) {
        await loadIssuance();
        if (issuanceAdminFlight) return issuanceAdminFlight;
        if (!issuanceData?.ready || issuanceDenied) { issuanceNotice('issuanceAdminStatus', 'warning', 'La configuración estará disponible después de activar la ampliación de certificados. No se ejecuta ninguna migración desde esta pantalla.'); return false; }
    }
    issuanceNotice('issuanceAdminStatus', 'loading', 'Cargando datos guardados...');
    const work = (async () => {
        try {
            const data = (await api.request('/certificate-issuance/admin')).data;
            if (issuanceDenied) return false;
            if (!data || !Array.isArray(data.people) || (data.issuer_version !== null && !/^[a-f0-9]{64}$/.test(data.issuer_version))
                || data.people.some(row => !issuanceUuid(row.id) || typeof row.full_name !== 'string' || typeof row.email !== 'string' || !Array.isArray(row.properties)
                    || row.properties.some(unit => !issuanceUuid(unit.id) || typeof unit.unit_number !== 'string') || !Array.isArray(row.residences)
                    || (row.version !== null && !/^[a-f0-9]{64}$/.test(row.version)) || (row.person !== null && (!row.person || typeof row.person.full_name !== 'string' || typeof row.person.rut !== 'string' || typeof row.person.active !== 'boolean')))) throw new Error('La respuesta de administración está incompleta');
            const selected = issuanceEl('certificateProfile').value;
            const preserveIssuer = !replaceEdits && issuanceIssuerDirty(); const personDraft = issuancePersonBaseline ? issuancePersonDraft() : null;
            const preservePerson = !replaceEdits && personDraft && !issuanceSame(personDraft, issuancePersonBaseline);
            const remoteChanged = preserveIssuer && issuanceIssuerVersion !== data.issuer_version
                || preservePerson && issuancePersonVersion !== (data.people.find(person => person.id === selected)?.version ?? null);
            issuanceAdminData = data;
            populateIssuanceRutChoices(data);
            void loadIssuanceRutChoices(data);
            if (!preserveIssuer) {
                for (const [key, id] of Object.entries(issuanceFields)) issuanceEl(id).value = data.issuer?.[key] || '';
                issuanceEl('issuerDefaultLogo').checked = !data.issuer?.logo_file_id;
                issuanceEl('issuerLogo').value = '';
                issuanceIssuerVersion = data.issuer_version; issuanceIssuerBaseline = issuanceIssuerDraft();
            }
            FormSelects.populate('certificateProfile', data.people.map(person => ({ value: person.id, label: person.full_name + ' · ' + person.email })), selected);
            if (!preservePerson) renderIssuancePerson(issuanceEl('certificateProfile').value);
            issuanceNotice('issuanceAdminStatus', remoteChanged ? 'warning' : 'ready', remoteChanged
                ? 'La ficha cambió en otra sesión. Recargue los datos guardados antes de guardar.' : replaceEdits ? 'Datos guardados cargados.' : ''); return true;
        } catch (error) {
            if ([401, 403].includes(error.responseStatus)) clearIssuanceAccess();
            else { issuanceAdminData = null; populateIssuanceRutChoices(null); issuanceNotice('issuanceAdminStatus', 'error', 'No se pudo verificar la configuración. Actualice antes de guardar. ' + error.message); }
            return false;
        }
    })();
    issuanceAdminFlight = work; updateIssuanceControls();
    try { return await work; } finally { if (issuanceAdminFlight === work) issuanceAdminFlight = null; updateIssuanceControls(); }
}
function populateIssuanceRutChoices(data, contacts = []) {
    const verified = (data?.people || []).map(row => row.person?.rut).filter(Boolean);
    RutPicker.set('issuerRut', [data?.issuer?.rut]);
    RutPicker.set('issuerResponsibleRut', [data?.issuer?.responsible_rut, ...verified, ...contacts]);
    RutPicker.set('verifiedPersonRut', [...verified, ...contacts]);
}
async function loadIssuanceRutChoices(data) {
    const epoch = ++issuanceRutChoiceEpoch; const scope = RutPicker.scope();
    const contacts = await RutPicker.sources(['owners', 'tenants', 'employees']);
    if (epoch === issuanceRutChoiceEpoch && data === issuanceAdminData && !issuanceDenied && scope === RutPicker.scope()) populateIssuanceRutChoices(data, contacts);
}
function renderIssuancePerson(id) {
    const row = issuanceAdminData?.people.find(person => person.id === id);
    issuanceEl('verifiedPersonName').value = row?.person?.full_name || ''; issuanceEl('verifiedPersonRut').value = row?.person?.rut || '';
    issuanceEl('verifiedPersonActive').checked = row?.person?.active === true; issuanceEl('confirmCertificateResidence').checked = false;
    const choices = issuanceEl('certificateResidenceChoices'); choices.innerHTML = '<legend class="form-label">Residencias verificadas entre sus unidades ya autorizadas</legend>';
    for (const unit of (row?.properties || []).slice().sort((a, b) => new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' }).compare(a.unit_number, b.unit_number))) {
        const existing = row.residences.find(residence => residence.property_id === unit.id && residence.active);
        const line = document.createElement('div'); line.className = 'certificate-residence-choice'; const label = document.createElement('label');
        const input = document.createElement('input'); input.type = 'checkbox'; input.value = unit.id; input.checked = !!existing; const reference=document.createElement('span');reference.innerHTML=UnitStates.reference(unit);label.append(input,reference);
        const select = document.createElement('select'); select.id = 'residence-' + unit.id; select.className = 'form-input'; select.setAttribute('aria-label', 'Vínculo verificado de unidad ' + unit.unit_number);
        FormSelects.populate(select, [{ value: 'owner', label: 'Propietario residente registrado' }, { value: 'tenant', label: 'Arrendatario vigente registrado' }, { value: 'resident', label: 'Otro residente verificado expresamente' }], existing?.relationship || '');
        select.disabled = !existing; select.required = !!existing; line.append(label, select); choices.append(line);
    }
    if (row && !row.properties.length) { const note = document.createElement('p'); note.className = 'certificate-help'; note.textContent = 'Esta cuenta no tiene unidades activas autorizadas en esta comunidad. Asígnelas desde Usuarios antes de verificar una residencia.'; choices.append(note); }
    issuancePersonVersion = row?.version ?? null; issuancePersonBaseline = row ? issuancePersonDraft() : null;
    updateIssuanceControls();
}
async function saveIssuanceIssuer(event) {
    event.preventDefault();
    if (issuanceAction || !issuanceAdminData || issuanceAdminFlight || issuanceDenied || AppAuth.user?.role !== 'super_admin') return;
    const { use_default_logo, ...draft } = issuanceIssuerDraft();
    const payload = { ...draft, expected_version: issuanceIssuerVersion, logo_file_id: use_default_logo ? null : issuanceAdminData.issuer?.logo_file_id || null }; const logo = issuanceEl('issuerLogo').files[0];
    issuanceBusy('issuer'); let saved = false;
    try {
        if (logo) {
            if (!['image/png', 'image/jpeg'].includes(logo.type) || logo.size > 1024 * 1024) throw new Error('Seleccione un logo PNG o JPEG de hasta 1 MB');
            const key = await api.fileOperationKey('certificate-issuer-logo', logo); const result = await api.uploadFile(logo, 'community-logos', key);
            if (typeof result.fileId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(result.fileId)) throw new Error('No se recibió una confirmación verificable del logo');
            payload.logo_file_id = result.fileId;
        }
        const result = (await api.request('/certificate-issuance/issuer', { method: 'PUT', body: JSON.stringify(payload) })).data;
        if (!result?.issuer || typeof result.version !== 'string') throw new Error('No se recibió una confirmación verificable');
        issuanceIssuerVersion = result.version; issuanceAdminData.issuer = result.issuer; issuanceIssuerBaseline = issuanceIssuerDraft(); issuanceEl('issuerLogo').value = '';
        populateIssuanceRutChoices(issuanceAdminData); void loadIssuanceRutChoices(issuanceAdminData);
        issuanceNotice('issuanceAdminStatus', 'success', result.changed ? 'Ficha de documentos guardada en esta comunidad.' : 'Ficha confirmada, sin cambios.'); saved = true;
    } catch (error) { if ([401, 403].includes(error.responseStatus)) clearIssuanceAccess(); issuanceNotice('issuanceAdminStatus', error.outcomeUncertain ? 'warning' : 'error', error.outcomeUncertain ? 'No se pudo confirmar el guardado. Recargue los datos guardados antes de reintentar. ' + error.message : error.message); }
    finally { issuanceBusy(null); }
    if (saved) { await loadIssuance(); await loadIssuanceSigning(); }
}
async function saveIssuancePerson(event) {
    event.preventDefault();
    if (issuanceAction || !issuanceAdminData || !issuancePersonBaseline || issuanceDenied || issuanceAdminFlight || AppAuth.user?.role !== 'super_admin') return;
    const draft = issuancePersonDraft(); const payload = { ...draft, confirmed: issuanceEl('confirmCertificateResidence').checked, expected_version: issuancePersonVersion }; delete payload.profile_id;
    issuanceBusy('person'); let saved = false;
    try {
        if (!payload.confirmed) throw new Error('Confirme que verificó la identidad y residencia real del solicitante');
        const result = (await api.request('/certificate-issuance/people/' + encodeURIComponent(draft.profile_id), { method: 'PUT', body: JSON.stringify(payload) })).data;
        if (!result?.person || typeof result.version !== 'string') throw new Error('No se recibió una confirmación verificable');
        const index = issuanceAdminData.people.findIndex(person => person.id === draft.profile_id); issuanceAdminData.people[index] = { ...issuanceAdminData.people[index], ...result };
        renderIssuancePerson(draft.profile_id); issuanceNotice('issuanceAdminStatus', 'success', result.changed ? 'Identidad y residencias verificadas guardadas. No se modificaron cuentas, permisos o propietarios.' : 'Verificación confirmada sin repetir cambios.'); saved = true;
        populateIssuanceRutChoices(issuanceAdminData); void loadIssuanceRutChoices(issuanceAdminData);
    } catch (error) { if ([401, 403].includes(error.responseStatus)) clearIssuanceAccess(); issuanceNotice('issuanceAdminStatus', error.outcomeUncertain ? 'warning' : 'error', error.outcomeUncertain ? 'No se pudo confirmar la verificación. Recargue los datos guardados antes de reintentar. ' + error.message : error.message); }
    finally { issuanceBusy(null); }
    if (saved) await loadIssuance();
}
async function downloadOwnCertificate(event) {
    event.preventDefault();
    if (issuanceAction || issuanceDenied || !issuanceData?.ready || !issuanceData.issuer_configured) return;
    const unit = issuanceEl('issuanceUnit').value; const type = issuanceEl('issuanceType').value;
    if (!issuanceData.units.some(row => row.id === unit && (type !== 'residency' || row.residency_allowed)) || !issuanceData.templates.some(row => row.code === type)) return;
    issuanceBusy('download');
    try {
        const query = new URLSearchParams({ type, property_id: unit });
        const response = await authenticatedFetch('/api/certificate-issuance/download?' + query, { signal: AbortSignal.timeout(20000) });
        if (!response.ok) { const body = await response.json().catch(() => ({})); throw Object.assign(new Error(body.error || 'No se pudo emitir el certificado'), { responseStatus: response.status }); }
        if (!response.headers.get('Content-Type')?.includes('application/pdf')) throw new Error('El servidor no confirmó un documento PDF válido');
        const blob = await response.blob(); if (issuanceDenied) return;
        if (await blob.slice(0, 5).text() !== '%PDF-') throw new Error('La respuesta no contiene una firma de archivo PDF válida');
        const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = type === 'residency' ? 'certificado-de-residencia.pdf' : 'certificado-de-situacion-de-deuda.pdf'; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        issuanceNotice('issuanceStatus', 'success', 'Certificado descargado. El área de firma del PDF indica su estado y código identificador.');
    } catch (error) { if ([401, 403].includes(error.responseStatus)) clearIssuanceAccess(); else issuanceData = null; issuanceNotice('issuanceStatus', 'error', error.message + ' Actualice sus datos antes de reintentar.'); }
    finally { issuanceBusy(null); }
}

function issuanceSigningSecureOrigin(protocol = location.protocol, hostname = location.hostname) {
    return protocol === 'https:' || ['localhost','127.0.0.1','[::1]','::1'].includes(hostname.toLowerCase());
}
function updateIssuanceSigningControls() {
    const busy = !!issuanceAction || issuanceDenied || !!issuanceSignatureFlight || !!issuanceAdminFlight;
    const enabled = AppAuth.documentStorageAvailable !== false && issuanceSigningSecureOrigin() && !!issuanceSignatureData?.ready && issuanceSignatureData.encryption_ready && issuanceSignatureData.issuer_ready;
    for (const id of ['certificateSigningFile','certificateSigningPassword','certificateSigningConfirmed','saveCertificateSigningBtn']) issuanceEl(id).disabled = busy || !enabled;
    issuanceEl('refreshCertificateSigningBtn').disabled = busy || AppAuth.user?.role !== 'super_admin';
    issuanceEl('disableCertificateSigningBtn').disabled = busy || !issuanceSignatureData?.configured;
    issuanceEl('certificateSigningForm').setAttribute('aria-busy', String(!!issuanceAction));
}
async function loadIssuanceSigning() {
    if (issuanceSignatureFlight) return issuanceSignatureFlight;
    if (issuanceAction || issuanceAdminFlight || issuanceDenied || AppAuth.user?.role !== 'super_admin' || !issuanceData?.ready) return false;
    const work = (async () => {
        try {
            const data = (await api.request('/certificate-issuance/signing')).data;
            if (issuanceDenied) return false;
            if (!data || typeof data.responsible_name !== 'string' || ['ready','encryption_ready','system_available','configured','issuer_ready','issuer_matches','certificate_valid'].some(key => typeof data[key] !== 'boolean')
                || (data.version !== null && !/^[a-f0-9]{64}$/.test(data.version)) || (data.issuer_version !== null && !/^[a-f0-9]{64}$/.test(data.issuer_version))
                || (data.certificate !== null && (!data.certificate || typeof data.certificate.name !== 'string' || !/^[a-f0-9]{64}$/.test(data.certificate.fingerprint) || !Number.isFinite(Date.parse(data.certificate.valid_until))))) throw new Error('La respuesta de firma está incompleta');
            const dirty = !!issuanceEl('certificateSigningFile').files[0] || !!issuanceEl('certificateSigningPassword').value || issuanceEl('certificateSigningConfirmed').checked;
            issuanceSignatureData = data;
            if (!dirty) { issuanceSignatureVersion = data.version; issuanceSignatureIssuerVersion = data.issuer_version; }
            if (data.custom_signing_available === false) {
                issuanceEl('certificateSigningInfo').textContent = '';
                issuanceNotice('certificateSigningStatus', 'ready', '');
                return true;
            }
            issuanceEl('certificateSigningInfo').textContent = data.certificate
                ? `Titular: ${data.certificate.name} · Vigencia hasta ${new Date(data.certificate.valid_until).toLocaleString('es-CL')} · Huella SHA-256: ${data.certificate.fingerprint}`
                : data.responsible_name ? 'Responsable registrado: ' + data.responsible_name : 'Firma del sistema disponible. Puede configurar el certificado propio de esta comunidad cuando lo necesite.';
            const message = !issuanceSigningSecureOrigin() ? 'Para cargar credenciales reales, abra esta pantalla mediante HTTPS. No ingrese contraseñas de certificados por una conexión HTTP remota.'
                : dirty ? 'Hay cambios de firma sin guardar. La consulta no los modificó.'
                    : !data.encryption_ready ? 'Firma del sistema disponible. Para cargar un certificado propio, el operador debe habilitar el almacén cifrado del servidor.'
                    : !data.issuer_ready ? 'Complete primero la ficha real del responsable para activar su firma electrónica.'
                        : data.configured && (!data.issuer_matches || !data.certificate_valid) ? 'La firma real necesita revisión por cambio de responsable o vigencia. No se sustituye por una firma simulada.'
                            : data.configured ? 'Certificado propio activado para los PDFs de esta comunidad.' : 'Se utiliza el certificado autofirmado del sistema. Puede configurar un certificado propio cuando lo necesite.';
            issuanceNotice('certificateSigningStatus', !issuanceSigningSecureOrigin() || dirty || !data.encryption_ready || !data.issuer_ready || (data.configured && (!data.issuer_matches || !data.certificate_valid)) ? 'warning' : 'ready', message);
            return true;
        } catch (error) {
            if ([401,403].includes(error.responseStatus)) clearIssuanceAccess();
            else { issuanceSignatureData = null; issuanceNotice('certificateSigningStatus', 'error', 'No se pudo consultar la firma. No se asumió una configuración vacía. ' + error.message); }
            return false;
        }
    })();
    issuanceSignatureFlight = work; updateIssuanceControls();
    try { return await work; } finally { issuanceSignatureFlight = null; updateIssuanceControls(); }
}
async function saveIssuanceSigning(event) {
    event.preventDefault();
    if (!issuanceSigningSecureOrigin() || issuanceAction || issuanceAdminFlight || issuanceSignatureFlight || issuanceDenied || !issuanceSignatureData?.encryption_ready || !issuanceSignatureData.issuer_ready || AppAuth.user?.role !== 'super_admin') return;
    const file = issuanceEl('certificateSigningFile').files[0];
    if (!file || !/\.(p12|pfx)$/i.test(file.name) || file.size > 1024 * 1024 || !issuanceEl('certificateSigningConfirmed').checked) { issuanceNotice('certificateSigningStatus', 'error', 'Seleccione un PKCS#12 de hasta 1 MB y confirme la autorización de su titular.'); return; }
    const form = new FormData(); form.set('file', file); form.set('passphrase', issuanceEl('certificateSigningPassword').value);
    form.set('expected_version', issuanceSignatureVersion || ''); form.set('issuer_version', issuanceSignatureIssuerVersion || ''); form.set('confirmed', 'true');
    issuanceBusy('signing'); let saved = false;
    try {
        const response = await authenticatedFetch('/api/certificate-issuance/signing', { method: 'PUT', body: form, signal: AbortSignal.timeout(20000) });
        const result = await response.json();
        if (!response.ok) throw Object.assign(new Error(result.error || 'No se confirmó la firma'), { responseStatus: response.status });
        if (!result.data || !/^[a-f0-9]{64}$/.test(result.data.version)) throw new Error('La confirmación de firma está incompleta');
        issuanceSignatureVersion = result.data.version; saved = true;
        issuanceNotice('certificateSigningStatus', 'success', result.data.changed ? 'Firma guardada y activada únicamente en esta comunidad.' : 'Firma confirmada sin repetir cambios.');
    } catch (error) { if ([401,403].includes(error.responseStatus)) clearIssuanceAccess(); issuanceSignatureData = null; issuanceNotice('certificateSigningStatus', 'error', 'No se confirmó el guardado. Actualice antes de otro intento. ' + error.message); }
    finally { issuanceEl('certificateSigningForm').reset(); issuanceBusy(null); }
    if (saved && !await loadIssuanceSigning() && !issuanceDenied) issuanceNotice('certificateSigningStatus', 'warning', 'La firma fue guardada, pero no se pudo actualizar su consulta. No vuelva a enviarla sin revisar.');
}
async function disableIssuanceSigning() {
    if (issuanceAction || issuanceAdminFlight || issuanceSignatureFlight || issuanceDenied || !issuanceSignatureData?.configured || !confirm('¿Desactivar el certificado propio y continuar con la firma del sistema? No se eliminan ni revocan documentos anteriores.')) return;
    issuanceBusy('signing'); let saved = false;
    try {
        const result = (await api.request('/certificate-issuance/signing', { method: 'DELETE', body: JSON.stringify({ expected_version: issuanceSignatureVersion }) })).data;
        if (!result || !/^[a-f0-9]{64}$/.test(result.version)) throw new Error('Confirmación de firma incompleta');
        issuanceSignatureVersion = result.version; saved = true;
    } catch (error) { if ([401,403].includes(error.responseStatus)) clearIssuanceAccess(); issuanceSignatureData = null; issuanceNotice('certificateSigningStatus', 'error', 'No se confirmó la desactivación. ' + error.message); }
    finally { issuanceBusy(null); }
    if (saved && !await loadIssuanceSigning() && !issuanceDenied) issuanceNotice('certificateSigningStatus', 'warning', 'La firma fue desactivada, pero no se pudo actualizar su consulta.');
}
