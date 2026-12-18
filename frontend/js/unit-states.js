window.UnitStates = window.UnitStates || (() => {
    const occupancy = [
        { value: 'rented', label: 'Arrendada' },
        { value: 'vacant', label: 'Desocupada' },
        { value: 'owner_occupied', label: 'Habitada por su dueño' }
    ];
    const commercial = [
        { value: 'available', label: 'Disponible' },
        { value: 'for_rent', label: 'En arriendo' },
        { value: 'for_rent_and_sale', label: 'En arriendo y en venta' },
        { value: 'for_sale', label: 'En venta' },
        { value: 'not_listed', label: 'Sin publicación' },
        { value: 'sold', label: 'Vendida' }
    ];
    const label = (choices, value) => choices.find(choice => choice.value === value)?.label;
    const summary = unit => `${label(occupancy, unit.occupancy_status) || 'Ocupación sin especificar'} · ${label(commercial, unit.commercial_status) || 'Situación comercial sin especificar'}`;
    const occupantLabel = (unit, owner = unit.owners) => unit.current_tenant?.full_name
        || (unit.occupancy_status === 'owner_occupied' ? owner?.full_name || 'Propietario sin registrar'
            : unit.occupancy_status === 'vacant' ? 'Sin ocupante' : unit.occupancy_status === 'rented' ? 'Arrendatario sin vincular' : 'Sin especificar');
    const colors = { owner_occupied: 'inhabited', rented: 'rented', vacant: 'vacant', for_sale: 'sale', for_rent: 'rent-offer',
        available: 'available', sold: 'sold', inactive: 'inactive', active: 'neutral', unknown: 'neutral', first_owner: 'available', not_listed: 'neutral' };
    function badge(code, text) { return `<span class="unit-state-badge unit-state-${Object.hasOwn(colors,code)?colors[code]:'neutral'}" data-state-code="${escapeHtml(code)}">${escapeHtml(text)}</span>`; }
    function stateMarkup(unit, field = 'all') {
        const parts = [];
        if (field === 'all' || field === 'administrative') {
            if (typeof unit.active === 'boolean') parts.push(badge(unit.active?'active':'inactive',unit.active?'Activa':'Inhabilitada'));
        }
        if (field === 'all' || field === 'occupancy') parts.push(badge(unit.occupancy_status || 'unknown',label(occupancy,unit.occupancy_status)||'Ocupación sin especificar'));
        if (field === 'all' || field === 'commercial') {
            if(unit.commercial_status==='for_rent_and_sale')parts.push(badge('for_rent','En arriendo'),badge('for_sale','En venta'));
            else parts.push(badge(unit.commercial_status||'unknown',label(commercial,unit.commercial_status)||'Situación comercial sin especificar'));
        }
        if(field==='all'&&(unit.owner_registered===false||Object.hasOwn(unit,'owner_rut')&&unit.owner_rut===null))parts.push(badge('first_owner','Sin propietario registrado'));
        return parts.join(' ');
    }
    function badges(unit = {}, field = 'all') {
        const id=unit.property_id||unit.id;
        const identity=id&&/^[a-f0-9-]{36}$/i.test(id)?`data-unit-state-id="${escapeHtml(id)}"`:unit.unit_number?`data-unit-state-number="${escapeHtml(unit.unit_number)}"`:'';
        const scope=unit.community_id||window.AppAuth?.communityId||'';
        return `<span class="unit-state-tags" ${identity} data-unit-state-community="${escapeHtml(scope)}" data-unit-state-field="${escapeHtml(field)}" role="group" aria-label="Estado actual de la unidad">${stateMarkup(unit,field)}</span>`;
    }
    function reference(unit, text) {
        const record=typeof unit==='string'?{unit_number:unit}:unit||{};
        const name=text??record.unit_number;
        return name?`<span class="unit-reference">${escapeHtml(name)}${badges(record)}</span>`:escapeHtml(text||'—');
    }
    function textBadge(text){
        const value=String(text??'');const choice=[...occupancy,...commercial].find(item=>item.label===value);
        if(value==='En arriendo y venta'||choice?.value==='for_rent_and_sale')return badge('for_rent','En arriendo')+' '+badge('for_sale','En venta');
        if(choice)return badge(choice.value,value);
        if(['Activo','Activa'].includes(value))return badge('active',value);
        if(['Inactivo','Inactiva','Inhabilitada'].includes(value))return badge('inactive',value);
        return escapeHtml(value);
    }
    const optionLabels=new WeakMap();
    function select(selectOrId, units) {
        const element=typeof selectOrId==='string'?document.getElementById(selectOrId):selectOrId;
        if(!element)return;
        const byId=new Map(units.map(unit=>[unit.id,unit]));
        for(const option of element.options){const unit=byId.get(option.value);if(!unit)continue;
            if(!optionLabels.has(option))optionLabels.set(option,option.textContent);
            option.textContent=optionLabels.get(option)+' — '+summary(unit);option.title=summary(unit);
            const code=unit.active===false?'inactive':unit.commercial_status==='for_rent_and_sale'?'for_sale':unit.commercial_status&&unit.commercial_status!=='not_listed'?unit.commercial_status:unit.occupancy_status||'unknown';
            option.className='unit-option-'+(Object.hasOwn(colors,code)?colors[code]:'neutral');
        }
        let status=element.nextElementSibling;
        if(!status?.classList.contains('unit-selection-state')){status=document.createElement('div');status.className='unit-selection-state';element.after(status);}
        const update=()=>{const unit=byId.get(element.value);status.innerHTML=element.value?badges(unit||{id:element.value}):'';};
        if(element._unitStateChange)element.removeEventListener('change',element._unitStateChange);
        element._unitStateChange=update;element.addEventListener('change',update);update();
        if(element.form){if(element._unitStateReset)element.form.removeEventListener('reset',element._unitStateReset);element._unitStateReset=()=>queueMicrotask(update);element.form.addEventListener('reset',element._unitStateReset);}
    }
    let timer=null,flight=false;
    // DOM updates must not cancel a forced refresh or discard an in-flight follow-up.
    let scheduledForce=false,queuedRefresh=false,queuedForce=false;
    const seen=new WeakSet();
    const unitUuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
    function validUnits(units,scope){
        if(!Array.isArray(units)||units.length>100)return false;
        const identifiers=new Set();
        return units.every(unit=>{
            if(!unit||typeof unit!=='object'||typeof unit.id!=='string'||!unitUuid.test(unit.id)||identifiers.has(unit.id))return false;
            identifiers.add(unit.id);
            return typeof unit.unit_number==='string'&&unit.unit_number.length>0&&typeof unit.active==='boolean'
                &&typeof unit.owner_registered==='boolean'&&typeof unit.updated_at==='string'&&!Number.isNaN(Date.parse(unit.updated_at))
                &&(unit.occupancy_status===null||occupancy.some(state=>state.value===unit.occupancy_status))
                &&(unit.commercial_status===null||commercial.some(state=>state.value===unit.commercial_status))
                &&(!AppAuth.isolationReady||unit.community_id===scope);
        });
    }
    function legend(){return badge('for_sale','En venta')+badge('for_rent','En arriendo')+badge('rented','Arrendada')+badge('owner_occupied','Habitada')+badge('vacant','Desocupada')+badge('available','Disponible')+badge('sold','Vendida')+badge('inactive','Inhabilitada');}
    function schedule(force=false) {
        if(typeof document==='undefined'||document.hidden)return;
        const main=document.querySelector('main');
        if(main&&!document.getElementById('unitStateLegend')&&document.querySelector('[data-unit-state-id],[data-unit-state-number]')){
            const explanation=document.createElement('details');explanation.id='unitStateLegend';explanation.className='unit-state-legend';
            explanation.innerHTML='<summary>Colores de estados de unidades</summary><div class="unit-state-tags">'+legend()+'</div><p>Ocupación, situación comercial y habilitación son datos independientes. Los colores no conceden accesos ni cambian al propietario.</p>';
            main.before(explanation);
        }
        scheduledForce=scheduledForce||force;
        clearTimeout(timer);timer=setTimeout(()=>{
            const required=scheduledForce;scheduledForce=false;void refresh(required);
        },80);
    }
    async function refresh(force=false) {
        if(flight){queuedRefresh=true;queuedForce=queuedForce||force;return;}
        if(!window.AppAuth?.user||typeof api==='undefined'||AppAuth.isolationReady&&!AppAuth.communityId)return;
        const slots=[...document.querySelectorAll('[data-unit-state-id],[data-unit-state-number]')].filter(node=>{
            if(AppAuth.isolationReady&&node.dataset.unitStateCommunity&&node.dataset.unitStateCommunity!==AppAuth.communityId){if(!seen.has(node)){node.innerHTML=badge('unknown','Estado no disponible');seen.add(node);}return false;}
            if(!force&&seen.has(node))return false;const box=node.getBoundingClientRect();return box.width>0&&box.height>0&&box.bottom>=0&&box.top<=innerHeight;
        });
        if(!slots.length)return;flight=true;const scope=AppAuth.communityId;
        try {
            const queryFor=batch=>{const ids=[...new Set(batch.map(node=>node.dataset.unitStateId).filter(Boolean))],numbers=[...new Set(batch.filter(node=>!node.dataset.unitStateId).map(node=>node.dataset.unitStateNumber))];const query=new URLSearchParams();if(ids.length)query.set('ids',ids.join(','));if(numbers.length)query.set('unit_numbers',JSON.stringify(numbers));return query;};
            const batches=[];let pending=[];
            for(const node of slots){const candidate=[...pending,node];if(pending.length&&(candidate.length>20||String(queryFor(candidate)).length>6000)){batches.push(pending);pending=[node];}else pending=candidate;}
            if(pending.length)batches.push(pending);
            for(const batch of batches){const query=queryFor(batch);
                const result=await api.request('/unit-states?'+query);if(scope!==AppAuth.communityId)return;
                if(!validUnits(result.data?.units,scope))throw new Error('Estados no verificables');
                for(const node of batch){if(!node.isConnected)continue;const matches=result.data.units.filter(unit=>node.dataset.unitStateId?unit.id===node.dataset.unitStateId:unit.unit_number===node.dataset.unitStateNumber);
                    node.innerHTML=matches.length===1?stateMarkup(matches[0],node.dataset.unitStateField):badge('unknown','Estado no disponible');seen.add(node);
                }
            }
        }catch{for(const node of slots){if(node.isConnected)node.innerHTML=badge('unknown','Estado no disponible');seen.add(node);}}
        finally{
            flight=false;
            if(queuedRefresh){const required=queuedForce;queuedRefresh=false;queuedForce=false;schedule(required);}
        }
    }
    let channel=null;
    function changed() { schedule(true);document.dispatchEvent(new CustomEvent('unit-state-changed'));if(channel)channel.postMessage({community:window.AppAuth?.communityId}); }
    let editor=null,editing=null,saving=false,editingScope=null,editorGeneration=0;
    function ensureEditor(){
        if(editor)return;
        editor=document.createElement('dialog');editor.id='unitStateEditor';editor.className='unit-state-editor';editor.setAttribute('aria-labelledby','unitStateEditorTitle');
        editor.innerHTML='<h2 id="unitStateEditorTitle">Cambiar estado de unidad</h2><p id="unitStateEditorUnit"></p><p class="unit-state-editor-help">Estos estados se comparten en las consultas de esta unidad. No cambian al propietario, arrendatario, cuentas ni movimientos.</p><form id="unitStateEditorForm"><label>Estado administrativo<select id="unitStateAdministrative" required></select></label><label>Ocupación<select id="unitStateOccupancy"></select></label><label>Situación comercial<select id="unitStateCommercial"></select></label><p id="unitStateEditorMessage" role="status" aria-live="polite"></p><div class="unit-state-editor-actions"><button type="submit" id="saveUnitState">Guardar estado</button><button type="button" id="closeUnitState">Cancelar</button></div></form>';
        document.body.append(editor);
        editor.addEventListener('cancel',event=>{event.preventDefault();if(!saving)editor.close();});
        editor.querySelector('#closeUnitState').addEventListener('click',()=>{if(!saving)editor.close();});
        editor.addEventListener('close',()=>{if(editor.open)return;editorGeneration++;editor.querySelector('form').reset();editing=null;});
        editor.querySelector('form').addEventListener('submit',async event=>{
            event.preventDefault();if(saving||!editing||!AppAuth.can('properties.write')||editingScope!==AppAuth.communityId)return;
            const values={active:editor.querySelector('#unitStateAdministrative').value==='true',occupancy_status:editor.querySelector('#unitStateOccupancy').value||null,commercial_status:editor.querySelector('#unitStateCommercial').value||null};
            const data={};for(const [key,value] of Object.entries(values))if(value!==(editing[key]??null))data[key]=value;
            if(!Object.keys(data).length){editor.querySelector('#unitStateEditorMessage').textContent='No hay cambios para guardar.';return;}
            data.expected_state_version=editing.state_version;saving=true;AppAuth.beginWrite();
            for(const control of editor.querySelectorAll('select,button'))control.disabled=true;
            editor.querySelector('#unitStateEditorMessage').textContent='Guardando estado...';
            try{await api.request('/properties/'+editing.id,{method:'PUT',body:JSON.stringify(data)});editor.close();changed();}
            catch(error){editor.querySelector('#unitStateEditorMessage').textContent=error.message;}
            finally{saving=false;AppAuth.endWrite();for(const control of editor.querySelectorAll('select,button'))control.disabled=false;}
        });
    }
    async function edit(unit){
        if(saving||!window.AppAuth?.can('properties.write'))return;ensureEditor();if(editor.open)return;
        const generation=++editorGeneration;
        editing=null;editingScope=AppAuth.communityId;editor.querySelector('#unitStateEditorUnit').textContent=unit.unit_number||'Unidad seleccionada';
        editor.querySelector('#unitStateEditorMessage').textContent='Consultando el estado vigente...';
        for(const control of editor.querySelectorAll('select,button'))control.disabled=control.id!=='closeUnitState';editor.showModal();
        try{const response=await api.request('/properties/'+unit.id);if(!editor.open||generation!==editorGeneration||editingScope!==AppAuth.communityId)return;
            if(response.data?.id!==unit.id||typeof response.data.state_version!=='string')throw new Error('No se pudo verificar la versión de la unidad.');
            editing=response.data;FormSelects.populate('unitStateAdministrative',[{value:'true',label:'Activa'},{value:'false',label:'Inhabilitada'}],String(editing.active));
            FormSelects.populate('unitStateOccupancy',occupancy,editing.occupancy_status||'');FormSelects.populate('unitStateCommercial',commercial,editing.commercial_status||'');
            for(const control of editor.querySelectorAll('select,button'))control.disabled=false;editor.querySelector('#unitStateEditorMessage').textContent='Revise los estados y confirme Guardar estado.';
        }catch(error){if(editor.open&&generation===editorGeneration)editor.querySelector('#unitStateEditorMessage').textContent=error.message;}
    }
    function start(){
        new MutationObserver(()=>schedule()).observe(document.body,{childList:true,subtree:true});
        window.addEventListener('focus',()=>schedule(true));window.addEventListener('scroll',()=>schedule(),{passive:true});
        document.addEventListener('visibilitychange',()=>schedule(true));
        document.addEventListener('toggle',()=>schedule(true),true);
        if(typeof BroadcastChannel!=='undefined'){channel=new BroadcastChannel('condominio:unit-states');channel.onmessage=event=>{if(event.data?.community===window.AppAuth?.communityId)schedule(true);};}
        setInterval(()=>schedule(true),30000);void window.AppAuth?.ready?.then(()=>schedule());
    }
    if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();}
    return { occupancy, commercial, summary, occupantLabel, badges, reference, badge, select, changed, refresh, edit,legend,textBadge,
        occupancyLabel: value => label(occupancy, value) || 'Sin especificar', commercialLabel: value => label(commercial, value) || 'Sin especificar' };
})();
