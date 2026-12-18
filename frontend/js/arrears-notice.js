// Preview and delivery are separate operations. Only opaque attempt keys persist.
window.ArrearsNotice = (() => {
    let property = null; let data = null; let key = null; let outcome = null; let busy = false; let sending = false; let generation = 0;
    const el = id => document.getElementById(id);
    const path = () => '/arrears/property/' + property;
    const operation = () => path() + '/notifications';
    function message(text,state='info') { el('arrearsNoticeStatus').textContent=text;el('arrearsNoticeStatus').dataset.state=state; }
    function resultMessage() { return (outcome?.message||'')+(outcome?.version&&data?.version&&outcome.version!==data.version
        ? ' Este estado corresponde a una versión anterior del aviso; la vista previa actual no es el contenido de ese envío.' : ''); }
    function controls() {
        const uncertain = outcome && outcome.status!=='none';
        el('sendArrearsNoticeBtn').disabled=busy||!data?.can_send||!AppAuth.can('finance.write')||!el('arrearsNoticeConfirmed').checked||!!uncertain;
        el('arrearsNoticeConfirmed').disabled=busy||!data?.can_send||!AppAuth.can('finance.write')||!!uncertain;
        el('closeArrearsNoticeBtn').disabled=sending;el('refreshArrearsNoticeBtn').disabled=busy;
        el('previewArrearsNoticeBtn').disabled=busy||!data;
        el('checkArrearsNoticeBtn').hidden=!key;el('checkArrearsNoticeBtn').disabled=busy;
        el('reviewArrearsNoticeBtn').hidden=!key||!uncertain;el('reviewArrearsNoticeBtn').disabled=busy;
        el('arrearsNoticeDialog').setAttribute('aria-busy',String(busy));
    }
    function close() {
        if(sending)return;
        generation++;busy=false;property=null;data=null;key=null;outcome=null;el('arrearsNoticePreview').replaceChildren();
        el('arrearsNoticeConfirmed').checked=false;message('');el('arrearsNoticeDialog').close();
    }
    async function check() {
        if(!key||busy)return;
        const version=generation;
        busy=true;controls();
        try { const result=(await api.request(path()+'/notification-status',{headers:{'Idempotency-Key':key}})).data;
            if(version!==generation)return;outcome=result;
            message(resultMessage()||'No hay un envío registrado para este intento. Puede usar la vista previa actual.',outcome.status==='sent'?'success':'warning');
        }catch(error){if(version===generation)message(error.message,'error');}
        finally{if(version===generation){busy=false;controls();}}
    }
    async function open(id) {
        if(busy)return;
        const version=++generation;const base='/arrears/property/'+id;property=id;data=null;outcome=null;key=null;
        el('arrearsNoticePreview').replaceChildren();el('arrearsNoticeConfirmed').checked=false;
        if(!el('arrearsNoticeDialog').open)el('arrearsNoticeDialog').showModal();
        message('Preparando el desglose y contacto registrados...');busy=true;controls();
        try {
            const result=(await api.request(base+'/notice')).data;if(version!==generation)return;
            if(!result||!Array.isArray(result.charges)||!/^[a-f0-9]{64}$/.test(result.version))throw new Error('La vista previa no está completa');
            data=result;el('arrearsNoticePreview').innerHTML=result.html;
            const storage=await api.operationStorageKey(base+'/notifications');if(version!==generation)return;
            key=api.readOperationKey(storage);
            if(key){const status=(await api.request(base+'/notification-status',{headers:{'Idempotency-Key':key}})).data;if(version!==generation)return;outcome=status;}
            if(version!==generation)return;
            message(resultMessage()||result.delivery_reason||(!AppAuth.can('finance.write')?'Su cuenta puede consultar el aviso, pero no enviarlo.':'Revise destinatario, deuda y corte. El envío incluirá este detalle y un PDF; la aceptación por SMTP no acredita entrega al buzón.'),
                outcome?.status==='sent'?'success':result.can_send?'info':'warning');
        }catch(error){if(version===generation){data=null;message(error.message||'No se pudo preparar el aviso','error');}}
        finally{if(version===generation){busy=false;controls();}}
    }
    async function send() {
        if(busy||!data?.can_send||!AppAuth.can('finance.write')||!el('arrearsNoticeConfirmed').checked||outcome&&outcome.status!=='none')return;
        busy=true;sending=true;controls();message('Enviando el aviso. Espere la confirmación y no inicie otro intento.');
        try {
            if(!key)key=await api.getOperationKey(operation());
            outcome=(await api.request(operation(),{method:'POST',body:JSON.stringify({expected_version:data.version}),idempotencyKey:key,
                deferOperationAcknowledgement:true,signal:AbortSignal.timeout(45000)})).data;
            message(outcome.message,outcome.status==='sent'?'success':'warning');
            if(outcome.status==='sent'&&await api.acknowledgeOperation(operation(),key))key=null;
        }catch(error){key=error.operationKey||key;message((error.message||'No se confirmó el resultado')+' Revise este mismo intento antes de enviar otra vez.','error');}
        finally{busy=false;sending=false;controls();}
    }
    async function review() {
        if(busy||!key||!confirm('Confirme que revisó el resultado por un canal autorizado. Descartar la clave no cancela un correo: un resultado incierto pudo haber sido enviado. ¿Dar por revisado este intento?'))return;
        const version=generation;const cleared=await api.acknowledgeOperation(operation(),key);if(version!==generation)return;
        if(!cleared){message('No se pudo cerrar el intento del navegador. No se modificó ningún pago.','error');return;}
        key=null;outcome=null;el('arrearsNoticeConfirmed').checked=false;message('Intento dado por revisado. Actualice la vista previa antes de preparar un nuevo envío.','warning');controls();
    }
    document.addEventListener('DOMContentLoaded',()=>{
        el('closeArrearsNoticeBtn').addEventListener('click',close);
        el('arrearsNoticeDialog').addEventListener('cancel',event=>{event.preventDefault();close();});
        el('refreshArrearsNoticeBtn').addEventListener('click',()=>{if(property)void open(property);});
        el('arrearsNoticeConfirmed').addEventListener('change',controls);
        el('sendArrearsNoticeBtn').addEventListener('click',send);el('checkArrearsNoticeBtn').addEventListener('click',check);
        el('reviewArrearsNoticeBtn').addEventListener('click',review);
        el('previewArrearsNoticeBtn').addEventListener('click',()=>{if(data)void PrivateDocumentPreview.open('/api'+path()+'/notice.pdf?version='+data.version,'Aviso de deuda vencida','aviso-de-deuda');});
    });
    return {open,close};
})();
