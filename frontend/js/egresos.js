// Egresos Module
let allExpenses=[],filteredExpenses=[],allProviders=[],allCategories=[];
let currentPage=1,itemsPerPage=10,currentExpense=null;

document.addEventListener('DOMContentLoaded',()=>{
    loadProviders();loadCategories();loadExpenses();
});

async function loadProviders(){
    try{const r=await apiRequest('/providers');console.log('Providers response:',r);if(r.success){allProviders=r.data||[];console.log('Providers loaded:',allProviders.length);populateProviderSelect();}}catch(e){console.error('Error loading providers:',e);}
}

async function loadCategories(){
    try{const r=await apiRequest('/expense-categories');console.log('Categories response:',r);if(r.success){allCategories=r.data||[];console.log('Categories loaded:',allCategories.length);populateCategorySelect();}}catch(e){console.error('Error loading categories:',e);}
}

function populateProviderSelect(){
    const s=document.getElementById('expenseProvider');
    if(s)s.innerHTML='<option value="">Seleccionar proveedor</option>'+allProviders.map(p=>`<option value="${p.rut}">${p.name}</option>`).join('');
}

function populateCategorySelect(){
    const s=document.getElementById('expenseCategory');
    if(s)s.innerHTML='<option value="">Seleccionar categoría</option>'+allCategories.map(c=>`<option value="${c.id}">${c.name}</option>`).join('');
}

async function loadExpenses(){
    const tb=document.getElementById('expensesTableBody');
    if(tb)tb.innerHTML='<tr><td colspan="7" class="text-center py-4">Cargando...</td></tr>';
    try{const r=await apiRequest('/expenses');if(r.success){allExpenses=r.data||[];updateSummary();filteredExpenses=[...allExpenses];renderTable();}}catch(e){if(tb)tb.innerHTML='<tr><td colspan="7" class="text-center text-red-500">Error: '+e.message+'</td></tr>';}
}

function updateSummary(){
    const s={total:0,pending:0,approved:0,paid:0};
    allExpenses.forEach(e=>{s.total+=e.amount||0;if(e.status==='pending')s.pending+=e.amount||0;else if(e.status==='approved')s.approved+=e.amount||0;else if(e.status==='paid')s.paid+=e.amount||0;});
    const el1=document.getElementById('totalExpenses'),el2=document.getElementById('pendingAmount'),el3=document.getElementById('approvedAmount'),el4=document.getElementById('paidAmount');
    if(el1)el1.textContent=fmtMoney(s.total);if(el2)el2.textContent=fmtMoney(s.pending);if(el3)el3.textContent=fmtMoney(s.approved);if(el4)el4.textContent=fmtMoney(s.paid);
}

function renderTable(){
    const tb=document.getElementById('expensesTableBody');
    if(!tb)return;
    const start=(currentPage-1)*itemsPerPage;
    const page=filteredExpenses.slice(start,start+itemsPerPage);
    if(page.length===0){tb.innerHTML='<tr><td colspan="8" class="text-center py-8">No hay egresos</td></tr>';renderPag();return;}
    tb.innerHTML=page.map(e=>{
        const st=getStatus(e.status);
        const prov=e.providers?.name||e.provider_rut||'-';
        const cat=e.expense_categories?.name||'-';
        const rut=e.provider_rut||'-';return`<tr class="hover:bg-gray-50"><td class="px-4 py-3">${fmtDate(e.expense_date)}</td><td class="px-4 py-3 text-gray-500 text-sm">${rut}</td><td class="px-4 py-3">${prov}</td><td class="px-4 py-3">${cat}</td><td class="px-4 py-3 truncate max-w-xs">${e.description||'-'}</td><td class="px-4 py-3 text-right font-semibold">${fmtMoney(e.amount)}</td><td class="px-4 py-3 text-center"><span class="px-2 py-1 rounded-full text-xs ${st.cls}">${st.lbl}</span></td><td class="px-4 py-3 text-center"><div class="flex justify-center gap-2"><button onclick='viewDetail("${e.id}")' class="text-blue-500"><i class="bi bi-eye"></i></button><button onclick='editExpense("${e.id}")' class="text-green-500"><i class="bi bi-pencil"></i></button><button onclick='approveExpense("${e.id}")' class="${e.status==='pending'?'text-orange-500 hover:text-orange-700':'text-gray-300 cursor-not-allowed'}" ${e.status!=='pending'?'disabled':''}><i class="bi bi-check-circle"></i></button><button onclick='payExpense("${e.id}")' class="${e.status!=='paid'?'text-purple-500 hover:text-purple-700':'text-gray-300 cursor-not-allowed'}" ${e.status==='paid'?'disabled':''}><i class="bi bi-cash"></i></button><button onclick='deleteExpense("${e.id}")' class="text-red-500"><i class="bi bi-trash"></i></button></div></td></tr>`;
    }).join('');
    renderPag();
}

function getStatus(s){
    const cfg={pending:{cls:'bg-yellow-100 text-yellow-800',lbl:'Pendiente'},approved:{cls:'bg-orange-100 text-orange-800',lbl:'Aprobado'},paid:{cls:'bg-green-100 text-green-800',lbl:'Pagado'}};
    return cfg[s]||{cls:'bg-gray-100',lbl:s};
}

function renderPag(){
    const c=document.getElementById('paginationContainer');
    if(!c)return;
    const tp=Math.ceil(filteredExpenses.length/itemsPerPage);
    if(tp<=1){c.innerHTML='';return;}
    let h=`<button onclick="chgPage(${currentPage-1})" ${currentPage===1?'disabled':''} class="px-3 py-1 rounded ${currentPage===1?'bg-gray-200':'bg-blue-500 text-white'}">←</button>`;
    for(let i=1;i<=tp;i++)h+=`<button onclick="chgPage(${i})" class="px-3 py-1 rounded ${i===currentPage?'bg-blue-600 text-white font-bold':'bg-gray-200'}">${i}</button>`;
    h+=`<button onclick="chgPage(${currentPage+1})" ${currentPage===tp?'disabled':''} class="px-3 py-1 rounded ${currentPage===tp?'bg-gray-200':'bg-blue-500 text-white'}">→</button>`;
    c.innerHTML=h;
}

function chgPage(p){
    const tp=Math.ceil(filteredExpenses.length/itemsPerPage);
    if(p<1||p>tp)return;
    currentPage=p;
    renderTable();
}

function applyFilters(){
    const txt=(document.getElementById('filterText')?.value||'').toLowerCase();
    const st=document.getElementById('filterStatus')?.value||'';
    const from=document.getElementById('filterDateFrom')?.value||'';
    const to=document.getElementById('filterDateTo')?.value||'';
    filteredExpenses=allExpenses.filter(e=>{
        if(st&&e.status!==st)return false;
        if(from&&e.expense_date<from)return false;
        if(to&&e.expense_date>to)return false;
        if(txt){const p=(e.providers?.name||e.provider_rut||'').toLowerCase();const c=(e.expense_categories?.name||'').toLowerCase();const d=(e.description||'').toLowerCase();if(!p.includes(txt)&&!c.includes(txt)&&!d.includes(txt))return false;}
        return true;
    });
    filteredExpenses.sort((a,b)=>new Date(b.expense_date)-new Date(a.expense_date));
    currentPage=1;
    renderTable();
}

function clearFilters(){
    const f1=document.getElementById('filterText'),f2=document.getElementById('filterStatus'),f3=document.getElementById('filterDateFrom'),f4=document.getElementById('filterDateTo');
    if(f1)f1.value='';if(f2)f2.value='';if(f3)f3.value='';if(f4)f4.value='';
    loadExpenses();
}

function openExpenseModal(){
    populateProviderSelect();populateCategorySelect();
    const t=document.getElementById('modalTitle'),f=document.getElementById('expenseForm'),i=document.getElementById('expenseId'),d=document.getElementById('expenseDate');
    if(t)t.textContent='Nuevo Egreso';if(f)f.reset();if(i)i.value='';if(d)d.value=new Date().toISOString().split('T')[0];
    openModal('expenseModal');
}

function editExpense(id){
    const e=allExpenses.find(x=>x.id===id);
    if(!e)return;
    currentExpense=e;
    const t=document.getElementById('modalTitle');if(t)t.textContent='Editar Egreso';
    const i=document.getElementById('expenseId');if(i)i.value=e.id;
    const d=document.getElementById('expenseDate');if(d)d.value=e.expense_date;
    const a=document.getElementById('expenseAmount');if(a)a.value=e.amount;
    const p=document.getElementById('expenseProvider');if(p)p.value=e.provider_rut;
    const c=document.getElementById('expenseCategory');if(c)c.value=e.category_id;
    const desc=document.getElementById('expenseDescription');if(desc)desc.value=e.description||'';
    const s=document.getElementById('expenseStatus');if(s)s.value=e.status;
    openModal('expenseModal');
}

async function saveExpense(){
    try{
        const id=document.getElementById('expenseId')?.value||'';
        const data={
            expense_date:document.getElementById('expenseDate')?.value||'',
            amount:parseFloat(document.getElementById('expenseAmount')?.value||0),
            provider_rut:document.getElementById('expenseProvider')?.value||'',
            category_id:document.getElementById('expenseCategory')?.value||'',
            description:document.getElementById('expenseDescription')?.value||'',
            status:document.getElementById('expenseStatus')?.value||'pending'
        };
        if(!data.expense_date||!data.amount||!data.provider_rut||!data.category_id){showToast('Complete campos obligatorios','error');return;}
        const r=await apiRequest(id?`/expenses/${id}`:'/expenses',{method:id?'PUT':'POST',body:JSON.stringify(data)});
        if(r.success){showToast(id?'Actualizado':'Creado','success');closeModal('expenseModal');loadExpenses();}
        else throw new Error(r.error);
    }catch(e){showToast('Error: '+e.message,'error');}
}

async function approveExpense(id){if(!confirm('¿Aprobar?'))return;try{const r=await apiRequest(`/expenses/${id}/approve`,{method:'PUT'});if(r.success){showToast('Aprobado','success');loadExpenses();}else throw new Error(r.error);}catch(e){showToast('Error: '+e.message,'error');}}

async function payExpense(id){if(!confirm('¿Pagar?'))return;try{const r=await apiRequest(`/expenses/${id}/pay`,{method:'PUT'});if(r.success){showToast('Pagado','success');loadExpenses();}else throw new Error(r.error);}catch(e){showToast('Error: '+e.message,'error');}}

async function deleteExpense(id){if(!confirm('¿Eliminar?'))return;try{const r=await apiRequest(`/expenses/${id}`,{method:'DELETE'});if(r.success){showToast('Eliminado','success');loadExpenses();}else throw new Error(r.error);}catch(e){showToast('Error: '+e.message,'error');}}

function viewDetail(id){
    const e=allExpenses.find(x=>x.id===id);if(!e)return;
    const st=getStatus(e.status),prov=e.providers?.name||e.provider_rut||'-',cat=e.expense_categories?.name||'-';
    const dc=document.getElementById('detailContent');
    if(dc)dc.innerHTML=`<div class="space-y-4"><div class="grid grid-cols-2 gap-4"><div class="bg-gray-50 p-3 rounded"><p class="text-sm text-gray-500">Fecha</p><p class="font-semibold">${fmtDate(e.expense_date)}</p></div><div class="bg-gray-50 p-3 rounded"><p class="text-sm text-gray-500">Monto</p><p class="font-semibold text-lg">${fmtMoney(e.amount)}</p></div><div class="bg-gray-50 p-3 rounded"><p class="text-sm text-gray-500">Proveedor</p><p class="font-semibold">${prov}</p></div><div class="bg-gray-50 p-3 rounded"><p class="text-sm text-gray-500">Categoría</p><p class="font-semibold">${cat}</p></div></div><div class="bg-gray-50 p-3 rounded"><p class="text-sm text-gray-500">Descripción</p><p class="font-semibold">${e.description||'-'}</p></div><div class="text-center"><span class="px-3 py-1 rounded-full text-sm ${st.cls}">${st.lbl}</span></div></div>`;
    openModal('detailModal');
}

function exportData(){if(filteredExpenses.length===0)return showToast('No hay datos','error');const data=filteredExpenses.map(e=>({'Fecha':e.expense_date,'Proveedor':e.providers?.name||e.provider_rut,'Categoría':e.expense_categories?.name||'-','Descripción':e.description||'-','Monto':e.amount,'Estado':getStatus(e.status).lbl}));exportToExcel(data,'egresos');showToast('Exportado','success');}

function printData(){printTable('expensesTable','Egresos');}

function fmtMoney(a){return new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP'}).format(a||0);}
function fmtDate(d){if(!d)return'-';return new Date(d).toLocaleDateString('es-CL');}

function openModal(id){
    const m=document.getElementById(id);
    if(m){
        m.classList.add('active');
        m.classList.remove('hidden');
        m.style.display='flex';
        m.style.zIndex='1000';
    }
}

function closeModal(id){
    const m=document.getElementById(id);
    if(m){
        m.classList.remove('active');
        m.classList.add('hidden');
        m.style.display='none';
    }
}

window.loadExpenses=loadExpenses;window.applyFilters=applyFilters;window.clearFilters=clearFilters;window.chgPage=chgPage;window.openExpenseModal=openExpenseModal;window.editExpense=editExpense;window.saveExpense=saveExpense;window.approveExpense=approveExpense;window.payExpense=payExpense;window.deleteExpense=deleteExpense;window.viewDetail=viewDetail;window.exportData=exportData;window.printData=printData;window.closeModal=closeModal;