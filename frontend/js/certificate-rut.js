// Document types are a reusable catalog, not a search for already-issued files.
// RUT identifies an authorized subject; it never grants access by itself.
let rutCertificates = null;
let rutDocumentCatalog = [];
let rutCertificateAction = null;
let rutCertificateDenied = false;
let rutResolutionEpoch = 0;
let rutChoiceEpoch = 0;
const rutEl = id => document.getElementById(id);
const compactCertificateRut = value => String(value || '').replace(/[.\s-]/g, '').toUpperCase();
const rutDocumentTypes = ['residency','debt_status','payment_receipt','payment_confirmation','expense_receipt'];
const rutDocumentUuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const rutDocumentsEndpoint = '/certificate-issuance/documents';
const rutDocumentNames = { residency:'certificado-de-residencia',debt_status:'certificado-de-situacion-de-deuda',payment_receipt:'comprobante-de-registro-de-pago',payment_confirmation:'constancia-de-pago-aprobado',expense_receipt:'comprobante-de-registro-de-egreso' };

document.addEventListener('DOMContentLoaded', () => {
    rutEl('certificateRutForm').addEventListener('submit', findRutCertificates);
    rutEl('findRutCertificatesBtn').addEventListener('click',event=>{if(!rutDocumentCatalog.length&&!rutCertificateAction&&!rutCertificateDenied){event.preventDefault();void loadRutDocumentCatalog();}});
    for (const [id,event] of [['certificateRut','input'],['rutCertificateChoice','change']]) rutEl(id).addEventListener(event,()=>{
        clearRutResults();rutEl('certificateRutStatus').hidden=true;rutEl('certificateRut').removeAttribute('aria-invalid');
        if (id === 'rutCertificateChoice') void loadRutChoices();
    });
    rutEl('rutDocumentTargets').addEventListener('change',syncRutDownloadControls);
    rutEl('rutCertificateDownloadForm').addEventListener('submit',event=>{event.preventDefault();void downloadRutCertificate();});
    rutEl('previewRutCertificateBtn').addEventListener('click',()=>{void downloadRutCertificate(true);});
    window.addEventListener('beforeunload',event=>{if(rutCertificateAction){event.preventDefault();event.returnValue='';}});
    void loadRutDocumentCatalog();
});
function rutNotice(state,message) { const notice=rutEl('certificateRutStatus');notice.hidden=false;notice.dataset.state=state;notice.textContent=message; }
function clearRutResults({keepPreview=false}={}) {
    rutResolutionEpoch++;if(!keepPreview)window.PrivateDocumentPreview?.close();rutCertificates=null;
    rutEl('rutCertificateResults').hidden=true;rutEl('rutCertificatePerson').textContent='';
    rutEl('rutDocumentTargets').replaceChildren();rutEl('rutDocumentTargets').hidden=true;rutEl('rutCertificateDisclaimer').textContent='';syncRutDownloadControls();
    rutEl('rutCommunityLogo').src='/img/community-logo-default.svg';
}
function resetRutQuery(keepPreview=false) {
    rutEl('certificateRutForm').reset();rutEl('certificateRut').removeAttribute('aria-invalid');
    clearRutResults({keepPreview});
}
function selectedRutDocument() {
    if(!rutCertificates||rutCertificates.type!==rutEl('rutCertificateChoice').value)return null;
    if(rutCertificates.targets.length===1)return rutCertificates.targets[0];
    const selected=rutEl('rutDocumentTargets').querySelector('input:checked')?.value;
    return rutCertificates.targets.find(target=>target.id===selected)||null;
}
function syncRutDownloadControls() {
    const locked=!!rutCertificateAction||rutCertificateDenied;
    rutEl('certificateRutLabel').textContent=rutEl('rutCertificateChoice').value==='expense_receipt'?'RUT del proveedor':'RUT de la persona';
    rutEl('rutCertificateChoice').disabled=locked||!rutDocumentCatalog.length;
    rutEl('certificateRut').disabled=locked;rutEl('findRutCertificatesBtn').disabled=locked;
    rutEl('findRutCertificatesBtn').textContent=rutCertificateAction==='lookup'?'Verificando...':!rutDocumentCatalog.length&&!rutCertificateAction?'Reintentar catálogo':'Continuar';
    for(const radio of rutEl('rutDocumentTargets').querySelectorAll('input'))radio.disabled=locked;
    rutEl('downloadRutCertificateBtn').disabled=locked||!selectedRutDocument();rutEl('previewRutCertificateBtn').disabled=locked||!selectedRutDocument();
    rutEl('previewRutCertificateBtn').textContent=rutCertificateAction==='preview'?'Preparando vista previa...':'Vista previa';
    rutEl('downloadRutCertificateBtn').textContent=rutCertificateAction==='download'?'Preparando PDF...':'Emitir y descargar PDF';
}
function rutBusy(action) {
    if(action&&rutCertificateAction)return false;
    if(action)AppAuth.beginWrite();else if(rutCertificateAction)AppAuth.endWrite();rutCertificateAction=action;syncRutDownloadControls();
    rutEl('certificateRutForm').setAttribute('aria-busy',String(!!action));rutEl('rutCertificateDownloadForm').setAttribute('aria-busy',String(['download','preview'].includes(action)));return true;
}
function denyRutCertificates() {
    rutChoiceEpoch++; window.RutPicker?.set('certificateRut', []);
    rutCertificateDenied=true;clearRutResults();rutDocumentCatalog=[];FormSelects.populate('rutCertificateChoice',[]);rutEl('certificateRut').value='';
    rutNotice('error','Su sesión o autorización cambió. Vuelva a ingresar para emitir documentos.');syncRutDownloadControls();
}
async function loadRutDocumentCatalog() {
    if(rutCertificateAction||rutCertificateDenied)return;rutBusy('catalog');
    try {
        const data=(await api.request(rutDocumentsEndpoint+'/catalog')).data;
        if(!Array.isArray(data?.types)||!data.types.length||data.types.some(item=>!rutDocumentTypes.includes(item.code)||typeof item.label!=='string'||!item.label.trim()||typeof item.signed!=='boolean')||new Set(data.types.map(item=>item.code)).size!==data.types.length)throw new Error('No se pudo verificar el catálogo de documentos.');
        rutDocumentCatalog=data.types;FormSelects.populate('rutCertificateChoice',data.types.map(item=>({value:item.code,label:item.label})));rutEl('certificateRutStatus').hidden=true;
        void loadRutChoices();
    } catch(error) { if([401,403].includes(error.responseStatus))denyRutCertificates();else rutNotice('error',error.message||'No se pudo cargar el catálogo de documentos.'); }
    finally { rutBusy(null); }
}
async function loadRutChoices() {
    const epoch = ++rutChoiceEpoch; const scope = RutPicker.scope();
    RutPicker.set('certificateRut', []);
    const provider = rutEl('rutCertificateChoice').value === 'expense_receipt';
    const kinds = AppAuth.user?.role === 'user' ? ['self'] : provider ? ['providers'] : ['owners', 'tenants', 'self'];
    const records = await RutPicker.sources(kinds);
    if (epoch === rutChoiceEpoch && !rutCertificateDenied && scope === RutPicker.scope()) RutPicker.set('certificateRut', records);
}
async function findRutCertificates(event) {
    event.preventDefault();if(rutCertificateAction||rutCertificateDenied)return;
    if(!rutDocumentCatalog.length)return loadRutDocumentCatalog();
    const rut=rutEl('certificateRut').value.trim(),type=rutEl('rutCertificateChoice').value;
    if(!rut||!type){rutEl(!rut?'certificateRut':'rutCertificateChoice').focus();return;}
    const prior=rutCertificates?.type===type&&compactCertificateRut(rutCertificates.person.rut)===compactCertificateRut(rut)?selectedRutDocument()?.id:null;
    clearRutResults();const epoch=rutResolutionEpoch;rutBusy('lookup');rutNotice('loading','Verificando el RUT para el documento seleccionado...');
    try {
        const data=(await api.request(rutDocumentsEndpoint+'/resolve',{method:'POST',body:JSON.stringify({rut,type})})).data;
        if(epoch!==rutResolutionEpoch||rutCertificateDenied)return;
        if(!data||data.type!==type||!['ready','unavailable','not_found','review_required'].includes(data.status)||!Array.isArray(data.targets))throw new Error('No se pudo confirmar la respuesta del servicio.');
        if(data.status==='ready'){
            const definition=rutDocumentCatalog.find(item=>item.code===type);
            if(!data.person||typeof data.person.full_name!=='string'||!data.person.full_name.trim()||compactCertificateRut(data.person.rut)!==compactCertificateRut(rut)||typeof data.label!=='string'||data.signed!==definition.signed||!data.targets.length||data.targets.length>10000||data.targets.some(target=>!rutDocumentUuid(target.id)||typeof target.label!=='string')||new Set(data.targets.map(target=>target.id)).size!==data.targets.length||(data.logo_url!=null&&data.logo_url!=='/api/certificate-issuance/logo?community_id='+AppAuth.communityId))throw new Error('No se recibieron referencias verificables para este documento.');
            rutCertificates={...data,targets:data.targets.slice()};rutEl('rutResultsTitle').textContent=data.label;
            rutEl('rutCertificatePerson').textContent=`${data.person.full_name} · ${data.preview?'Identificación':'RUT'}: ${data.person.rut}${data.community_name?' · '+data.community_name:''}`;
            rutEl('rutCommunityLogo').src=data.logo_url||'/img/community-logo-default.svg';
            const unitState=target=>rutDocumentUuid(target.unit_reference?.id)&&typeof target.unit_reference.unit_number==='string'?UnitStates.badges(target.unit_reference):'';
            if(data.targets.length>1){rutEl('rutDocumentTargets').innerHTML='<legend>Seleccione la unidad o movimiento</legend>'+data.targets.map(target=>`<label class="certificate-document-target"><input type="radio" name="rutDocumentTarget" value="${escapeHtml(target.id)}" ${prior===target.id?'checked':''}><span>${escapeHtml(target.label)}${unitState(target)}</span></label>`).join('');rutEl('rutDocumentTargets').hidden=false;}
            else {rutEl('rutCertificatePerson').append(document.createTextNode(' · '+data.targets[0].label));rutEl('rutCertificatePerson').insertAdjacentHTML('beforeend',unitState(data.targets[0]));}
            rutEl('rutCertificateDisclaimer').textContent=data.signed?'El certificado incluye firma electrónica y un QR con los datos registrados de la comunidad emisora.':'Documento administrativo del registro. No reemplaza el comprobante bancario original ni ejecuta transferencias. La constancia de pago corresponde únicamente a pagos aprobados.';
            rutEl('rutCertificateResults').hidden=false;rutNotice('ready',data.targets.length>1?'Seleccione la unidad o movimiento y emita el documento.':'El documento seleccionado está listo para emitir.');
        } else if(data.status==='unavailable')rutNotice('warning',data.unavailable_reason==='capability'?'Este certificado requiere habilitar el servicio de emisión. Administración debe revisarlo.':'Este certificado no puede emitirse: la ficha de emisión de la comunidad está incompleta.');
        else if(data.status==='review_required')rutNotice('warning','Los antecedentes registrados no permiten emitir este tipo de documento. Administración debe revisarlos.');
        else rutNotice('warning',type==='payment_confirmation'?'No hay pagos aprobados disponibles para este RUT y esta cuenta.':'No hay registros autorizados para emitir este documento con el RUT indicado.');
    } catch(error) {
        if(epoch!==rutResolutionEpoch)return;
        if([401,403].includes(error.responseStatus))denyRutCertificates();else{clearRutResults();rutEl('certificateRut').setAttribute('aria-invalid',String(error.responseStatus===400));rutNotice('error',error.message||'No se pudo verificar la solicitud.');}
    } finally { rutBusy(null); }
}
async function downloadRutCertificate(preview=false) {
    const resolved=rutCertificates,target=selectedRutDocument();if(rutCertificateAction||rutCertificateDenied||!resolved||!target)return;
    if(compactCertificateRut(rutEl('certificateRut').value)!==compactCertificateRut(resolved.person.rut)){clearRutResults();return;}
    const payload={rut:resolved.person.rut,type:resolved.type,target_id:target.id};let completed=false;
    rutBusy(preview?'preview':'download');rutNotice('loading','Preparando el documento elegido con los registros actuales...');
    try {
        if(preview){const ready=await PrivateDocumentPreview.open('/api'+rutDocumentsEndpoint+'/request',resolved.label,rutDocumentNames[resolved.type],{request:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)},onDenied:denyRutCertificates,returnFocus:rutEl('certificateRut')});
            if(ready){resetRutQuery(true);completed=true;rutNotice('success','Puede iniciar una nueva consulta.');}
            else if(!rutCertificateDenied)rutNotice('warning','La vista previa no se completó. Puede volver a intentarlo.');return;}
        const response=await authenticatedFetch('/api'+rutDocumentsEndpoint+'/request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
        if(!response.ok){const body=await response.json().catch(()=>({}));throw Object.assign(new Error(body.error||'No se pudo emitir el documento.'),{responseStatus:response.status});}
        if(!response.headers.get('Content-Type')?.includes('application/pdf'))throw new Error('No se recibió un PDF válido.');
        const blob=await response.blob();if(rutCertificateDenied||rutCertificates!==resolved)return;if(await blob.slice(0,5).text()!=='%PDF-')throw new Error('No se pudo confirmar el PDF.');
        const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=rutDocumentNames[resolved.type]+'.pdf';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
        resetRutQuery();completed=true;rutNotice('success','PDF preparado para descargar. Puede iniciar una nueva consulta.');
    } catch(error) {if([401,403].includes(error.responseStatus))denyRutCertificates();else{clearRutResults();rutNotice('error',error.message+' Vuelva a verificar la solicitud.');}}
    finally { rutBusy(null);if(completed&&(!preview||!document.getElementById('privateDocumentPreview')?.open))rutEl('certificateRut').focus(); }
}
