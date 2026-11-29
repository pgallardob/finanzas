// Private documents stay in memory. Their original bytes are never rewritten.
window.PrivateDocumentPreview = (() => {
    let active = null;
    let dialog = null;
    const el = id => document.getElementById(id);
    function mount() {
        if (dialog) return;
        dialog = document.createElement('dialog'); dialog.id = 'privateDocumentPreview'; dialog.className = 'document-preview';
        dialog.setAttribute('aria-labelledby','documentPreviewTitle');
        dialog.innerHTML = `<div class="document-preview-heading"><div><p class="document-preview-eyebrow">VISTA PREVIA · DOCUMENTO PRIVADO</p><h2 id="documentPreviewTitle"></h2><p id="documentPreviewCommunity"></p></div><button type="button" id="closeDocumentPreview" class="document-preview-button">Cerrar</button></div>
          <p id="documentPreviewStatus" class="document-preview-status" role="status" aria-live="polite"></p>
          <div id="documentPreviewContent" class="document-preview-content"><iframe id="documentPreviewFrame" title="Vista previa del PDF" referrerpolicy="no-referrer" hidden></iframe><img id="documentPreviewImage" alt="Comprobante adjunto" hidden></div>
          <div class="document-preview-actions"><p>Se conserva el archivo recibido, incluidas sus firmas.</p><button type="button" id="printDocumentPreview" class="document-preview-button" disabled>Imprimir</button><button type="button" id="downloadDocumentPreview" class="document-preview-button document-preview-primary" disabled>Descargar</button></div>`;
        document.body.append(dialog);
        el('closeDocumentPreview').addEventListener('click',close);
        dialog.addEventListener('cancel',event => { event.preventDefault(); close(); });
        el('downloadDocumentPreview').addEventListener('click',download);
        el('printDocumentPreview').addEventListener('click',print);
    }
    function status(state,message) { el('documentPreviewStatus').dataset.state=state; el('documentPreviewStatus').textContent=message; }
    function close() {
        if (!active) return;
        const view=active; active=null; view.controller.abort();
        el('documentPreviewFrame').onload=null; el('documentPreviewFrame').src='about:blank'; el('documentPreviewFrame').hidden=true;
        el('documentPreviewImage').onload=null; el('documentPreviewImage').onerror=null; el('documentPreviewImage').removeAttribute('src'); el('documentPreviewImage').hidden=true;
        el('documentPreviewTitle').textContent=''; el('documentPreviewCommunity').textContent=''; status('idle','');
        if (view.url) URL.revokeObjectURL(view.url); if(dialog.open)dialog.close();
        AppAuth.endWrite(); if(view.opener?.isConnected)view.opener.focus();
    }
    function download() {
        if (!active?.url) return;
        const link=document.createElement('a'); link.href=active.url;link.download=active.filename;document.body.append(link);link.click();link.remove();
        status('success','Descarga preparada con los mismos bytes de la vista previa.');
    }
    function print() {
        if (!active?.url) return;
        try {
            const paper=window.open('about:blank','_blank');if(!paper)throw new Error('Permita abrir la ventana de impresión.');paper.opener=null;
            const printUrl=URL.createObjectURL(active.blob);
            const cleanup=setInterval(()=>{if(paper.closed){clearInterval(cleanup);URL.revokeObjectURL(printUrl);}},500);
            if(active.mime==='application/pdf') {
                // Let the browser's native PDF viewer own its print lifecycle;
                // printing an embedded plugin directly can close its renderer.
                paper.location.replace(printUrl);
                status('ready','PDF abierto en otra pestaña. Seleccione Imprimir en su visor; también puede guardar como PDF.');
            }else {
                const title=paper.document.createElement('title');title.textContent=active.title;paper.document.head.append(title);
                const image=paper.document.createElement('img');image.alt=active.title;image.style.maxWidth='100%';image.onload=()=>{if(!paper.closed){paper.focus();paper.print();}};image.src=printUrl;paper.document.body.append(image);
                status('ready','Use el diálogo de impresión del navegador. También puede guardar como PDF.');
            }
        }catch(error){status('error','No se pudo abrir la pestaña de impresión. Permita ventanas emergentes o descargue el archivo.');}
    }
    async function open(path,title,filename,options={}) {
        if(active)return false;
        await AppAuth.ready; if(active)return false; mount();
        const url=new URL(path,location.origin);
        const financePdf = /^\/api\/(?:payments|expenses)\/[a-f0-9-]{36}\/(?:receipt|confirmation)\.pdf$/.test(url.pathname)
            || /^\/api\/arrears\/property\/[a-f0-9-]{36}\/notice\.pdf$/.test(url.pathname);
        if(url.origin!==location.origin || !(financePdf || /^\/(?:api\/(?:portal\/|certificate-issuance\/(?:documents\/)?request)|uploads\/receipts\/)/.test(url.pathname)))throw new Error('Documento fuera del alcance permitido.');
        const view={controller:new AbortController(),opener:options.returnFocus instanceof HTMLElement?options.returnFocus:document.activeElement,scope:AppAuth.communityId,actor:AppAuth.user?.id,title,filename,url:null,mime:null};
        active=view;AppAuth.beginWrite();
        el('documentPreviewTitle').textContent=title;el('documentPreviewCommunity').textContent=AppAuth.communities.find(c=>c.id===view.scope)?.name||'';
        el('downloadDocumentPreview').disabled=true;el('printDocumentPreview').disabled=true;el('documentPreviewContent').setAttribute('aria-busy','true');status('loading','Preparando el documento...');dialog.showModal();el('closeDocumentPreview').focus();
        if(view.scope)url.searchParams.set('community_id',view.scope);
        try {
            const response=await authenticatedFetch(url.pathname+url.search,{...(options.request||{}),cache:'no-store',signal:AbortSignal.any([view.controller.signal,AbortSignal.timeout(20000)])});
            if(!response.ok){const body=await response.json().catch(()=>({}));throw Object.assign(new Error(body.error||'No se pudo obtener el documento.'),{responseStatus:response.status});}
            const mime=response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
            if(!['application/pdf','image/png','image/jpeg'].includes(mime))throw new Error('No se recibió un PDF o una imagen verificable.');
            const blob=await response.blob();if(active!==view)return false;
            if(view.scope!==AppAuth.communityId||view.actor!==AppAuth.user?.id){close();return false;}
            const prefix=new Uint8Array(await blob.slice(0,8).arrayBuffer());
            const valid=mime==='application/pdf'?new TextDecoder().decode(prefix.slice(0,5))==='%PDF-':mime==='image/png'?[137,80,78,71,13,10,26,10].every((b,i)=>b===prefix[i]):prefix[0]===255&&prefix[1]===216&&prefix[2]===255;
            if(!valid)throw new Error('El contenido del documento no coincide con su formato.');
            if(active!==view)return false;
            view.blob=new Blob([blob],{type:mime});view.url=URL.createObjectURL(view.blob);view.mime=mime;
            view.filename=filename+(filename.includes('.')?'':mime==='application/pdf'?'.pdf':mime==='image/png'?'.png':'.jpg');
            status('ready','Documento recibido. Puede descargarlo mientras se prepara el visor.');
            const ready=()=>{if(active===view){el('printDocumentPreview').disabled=false;status('ready','Documento listo. Puede revisarlo, imprimirlo o descargarlo.');}};
            if(mime==='application/pdf'){el('documentPreviewFrame').onload=ready;el('documentPreviewFrame').hidden=false;el('documentPreviewFrame').src=view.url;}
            else{el('documentPreviewImage').onload=ready;el('documentPreviewImage').onerror=()=>{if(active===view)status('error','No se pudo mostrar la imagen. Puede descargar el adjunto original para revisarlo.');};el('documentPreviewImage').hidden=false;el('documentPreviewImage').src=view.url;}
            el('downloadDocumentPreview').disabled=false;el('documentPreviewContent').setAttribute('aria-busy','false');return true;
        }catch(error){
            if(active!==view)return false;
            if([401,403].includes(error.responseStatus)){close();options.onDenied?.(error);return false;}
            el('documentPreviewContent').setAttribute('aria-busy','false');status('error',error.message||'No se pudo preparar la vista previa.');return false;
        }
    }
    return {open,close};
})();
