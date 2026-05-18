// Charges Module

let allCharges = [];
let filteredCharges = [];
let currentPage = 1;
const itemsPerPage = 10;
let allProperties = [];

document.addEventListener('DOMContentLoaded', () => {
    loadCharges();
    loadProperties();
    loadSummary();
    
    // Set default dates
    const today = new Date();
    document.getElementById('filterPeriod').value = today.toISOString().slice(0, 7);
    document.getElementById('genPeriod').value = today.toISOString().slice(0, 7);
    document.getElementById('chargePeriod').value = today.toISOString().slice(0, 7);
    
    // Set due date to end of month
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    document.getElementById('genDueDate').value = lastDay.toISOString().split('T')[0];
    document.getElementById('chargeDueDate').value = lastDay.toISOString().split('T')[0];
});

async function loadCharges() {
    try {
        const response = await api.getCharges();
        allCharges = response.data || [];
        filteredCharges = [...allCharges];
        renderTable();
    } catch (error) {
        showToast('Error al cargar cobros', 'error');
    }
}

async function loadProperties() {
    try {
        const response = await api.getProperties();
        console.log('📦 Propiedades recibidas:', response);
        allProperties = response.data || [];
        
        const select = document.getElementById('chargePropertyId');
        
        if (allProperties.length === 0) {
            select.innerHTML = '<option value="">No hay propiedades activas</option>';
            console.warn('⚠️ No hay propiedades activas en la base de datos');
            return;
        }
        
        select.innerHTML = '<option value="">Seleccionar...</option>' +
            allProperties.map(p => `<option value="${p.id}">${p.unit_number} - ${p.owners?.full_name || 'Sin propietario'}</option>`).join('');
        console.log(`✅ ${allProperties.length} propiedades cargadas`);
    } catch (error) {
        console.error('❌ Error cargando propiedades:', error);
        const select = document.getElementById('chargePropertyId');
        select.innerHTML = '<option value="">Error al cargar propiedades</option>';
    }
}

async function loadSummary() {
    try {
        const response = await api.getChargesSummary();
        const s = response.data;
        
        document.getElementById('totalCharges').textContent = formatMoney(s.total);
        document.getElementById('paidCharges').textContent = formatMoney(s.paid);
        document.getElementById('pendingCharges').textContent = formatMoney(s.pending + s.partial);
        document.getElementById('overdueCharges').textContent = formatMoney(s.overdue);
    } catch (error) {
        console.error('Error cargando resumen:', error);
    }
}

function renderTable() {
    const tbody = document.getElementById('chargesTableBody');
    const start = (currentPage - 1) * itemsPerPage;
    const pageData = filteredCharges.slice(start, start + itemsPerPage);
    
    if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" class="text-center py-4 text-gray-500">No hay cobros</td></tr>';
        return;
    }
    
    tbody.innerHTML = pageData.map(charge => `
        <tr>
            <td class="px-4 py-3 font-medium">${charge.properties?.unit_number || '-'}</td>
            <td class="px-4 py-3">${charge.properties?.owners?.full_name || '-'}</td>
            <td class="px-4 py-3">${formatPeriod(charge.period)}</td>
            <td class="px-4 py-3">${charge.concept || 'Gasto común'}</td>
            <td class="px-4 py-3 text-right">${formatMoney(charge.amount)}</td>
            <td class="px-4 py-3 text-right ${charge.interest > 0 ? 'text-red-600' : ''}">${formatMoney(charge.interest)}</td>
            <td class="px-4 py-3 text-right font-semibold">${formatMoney(charge.total)}</td>
            <td class="px-4 py-3 text-center">${renderStatus(charge.status)}</td>
            <td class="px-4 py-3 text-center">${formatDate(charge.due_date)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    <button onclick="editCharge('${charge.id}')" class="text-blue-500 hover:text-blue-700" title="Editar">
                        <i class="bi bi-pencil-square"></i>
                    </button>
                    <button onclick="applyInterest('${charge.id}')" class="text-orange-500 hover:text-orange-700" title="Aplicar interés">
                        <i class="bi bi-percent"></i>
                    </button>
                    <button onclick="deleteCharge('${charge.id}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
    
    document.getElementById('paginationInfo').textContent = 
        `Mostrando ${start + 1}-${Math.min(start + itemsPerPage, filteredCharges.length)} de ${filteredCharges.length}`;
}

function renderStatus(status) {
    const colors = {
        pending: 'bg-yellow-100 text-yellow-800',
        partial: 'bg-blue-100 text-blue-800',
        paid: 'bg-green-100 text-green-800',
        overdue: 'bg-red-100 text-red-800'
    };
    const labels = {
        pending: 'Pendiente',
        partial: 'Parcial',
        paid: 'Pagado',
        overdue: 'Vencido'
    };
    return `<span class="px-2 py-1 rounded-full text-xs font-semibold ${colors[status] || 'bg-gray-100'}">${labels[status] || status}</span>`;
}

function applyFilters() {
    const period = document.getElementById('filterPeriod').value;
    const status = document.getElementById('filterStatus').value;
    const property = document.getElementById('filterProperty').value.toLowerCase();
    
    console.log('🔍 Aplicando filtros:', { period, status, property });
    console.log('📦 Total cobros cargados:', allCharges.length);

    filteredCharges = allCharges.filter(charge => {
        const matchesPeriod = !period || charge.period.startsWith(period);
        const matchesStatus = !status || charge.status === status;
        const matchesProperty = !property || 
            (charge.properties?.unit_number && charge.properties.unit_number.toLowerCase().includes(property));
        
        return matchesPeriod && matchesStatus && matchesProperty;
    });
    
    console.log('✅ Cobros filtrados:', filteredCharges.length);

    currentPage = 1;
    renderTable();
    updatePaginationInfo();
}

function clearFilters() {
    document.getElementById('filterPeriod').value = '';
    document.getElementById('filterStatus').value = '';
    document.getElementById('filterProperty').value = '';
    filteredCharges = [...allCharges];
    renderTable();
}

async function handleChargeSubmit(e) {
    e.preventDefault();
    
    const chargeId = document.getElementById('chargeId').value;
    const propertyId = document.getElementById('chargePropertyId').value;
    const period = document.getElementById('chargePeriod').value;
    const amount = document.getElementById('chargeAmount').value;
    const dueDate = document.getElementById('chargeDueDate').value;
    
    // Validaciones
    if (!propertyId) {
        showToast('Debe seleccionar una propiedad', 'error');
        return;
    }
    if (!period) {
        showToast('Debe seleccionar un período', 'error');
        return;
    }
    if (!amount || parseFloat(amount) <= 0) {
        showToast('Debe ingresar un monto válido', 'error');
        return;
    }
    if (!dueDate) {
        showToast('Debe seleccionar una fecha de vencimiento', 'error');
        return;
    }
    
    // Verificar si ya existe un cobro para esta propiedad y período
    if (!chargeId) {
        const fullPeriod = period + '-01';
        const existingCharge = allCharges.find(c => 
            c.property_id === propertyId && c.period === fullPeriod
        );
        if (existingCharge) {
            showToast('Ya existe un cobro para esta propiedad en este período. Use "Editar" para modificarlo.', 'error');
            return;
        }
    }
    
    const charge = {
        property_id: propertyId,
        period: period + '-01',
        concept: document.getElementById('chargeConcept').value,
        amount: parseFloat(amount),
        interest: parseFloat(document.getElementById('chargeInterest').value) || 0,
        due_date: dueDate,
        status: document.getElementById('chargeStatus').value
    };
    
    try {
        if (chargeId) {
            // Update existing charge
            await api.updateCharge(chargeId, charge);
            showToast('Cobro actualizado correctamente');
        } else {
            // Create new charge
            await api.createCharge(charge);
            showToast('Cobro guardado correctamente');
        }
        closeModal('chargeModal');
        loadCharges();
        loadSummary();
    } catch (error) {
        console.error('Error guardando cobro:', error);
        showToast(error.message || 'Error al guardar el cobro', 'error');
    }
}

async function generateCharges() {
    const period = document.getElementById('genPeriod').value;
    const amount = parseFloat(document.getElementById('genAmount').value);
    const dueDate = document.getElementById('genDueDate').value;
    
    if (!period || !amount || !dueDate) {
        showToast('Complete todos los campos', 'error');
        return;
    }
    
    try {
        const response = await api.generateCharges({ period: period + '-01', amount, dueDate });
        const count = response.data?.count || 0;
        showToast(`${count} cobro(s) generado(s) exitosamente para ${formatPeriod(period)}`);
        closeModal('generateModal');
        loadCharges();
        loadSummary();
    } catch (error) {
        console.error('Error al generar cobros:', error);
        showToast(error.message || 'Error al generar cobros. Verifique que existan propiedades activas.', 'error');
    }
}

async function editCharge(id) {
    try {
        const response = await api.getCharge(id);
        const charge = response.data;
        
        document.getElementById('chargeId').value = id;
        document.getElementById('chargePropertyId').value = charge.property_id;
        document.getElementById('chargePeriod').value = charge.period?.slice(0, 7);
        document.getElementById('chargeConcept').value = charge.concept || '';
        document.getElementById('chargeAmount').value = charge.amount;
        document.getElementById('chargeInterest').value = charge.interest || 0;
        document.getElementById('chargeDueDate').value = charge.due_date;
        document.getElementById('chargeStatus').value = charge.status || 'pending';
        
        document.getElementById('chargeModalTitle').textContent = 'Editar Cobro';
        openModal('chargeModal');
    } catch (error) {
        showToast('Error al cargar cobro', 'error');
    }
}

async function applyInterest(id) {
    if (!confirm('¿Aplicar interés de mora al cobro?')) return;
    
    try {
        await api.applyInterest(id, { interestRate: 0.02 });
        showToast('Interés aplicado exitosamente');
        loadCharges();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al aplicar interés', 'error');
    }
}

async function deleteCharge(id) {
    if (!confirm('¿Eliminar este cobro?')) return;
    
    try {
        await api.deleteCharge(id);
        showToast('Cobro eliminado');
        loadCharges();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al eliminar', 'error');
    }
}

function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    if (id === 'chargeModal') {
        document.getElementById('chargeForm').reset();
        document.getElementById('chargeId').value = '';
        document.getElementById('chargeModalTitle').textContent = 'Nuevo Cobro';
    }
}

function openGenerateModal() {
    openModal('generateModal');
}

async function openChargeModal() {
    // Cargar propiedades primero
    await loadProperties();
    
    // Reset form for new charge
    document.getElementById('chargeForm').reset();
    document.getElementById('chargeId').value = '';
    document.getElementById('chargeModalTitle').textContent = 'Nuevo Cobro';
    
    // Set default dates
    const today = new Date();
    const currentPeriod = today.toISOString().slice(0, 7); // YYYY-MM
    document.getElementById('chargePeriod').value = currentPeriod;
    
    // Due date = end of month
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    document.getElementById('chargeDueDate').value = lastDay.toISOString().slice(0, 10);
    
    // Set default status
    document.getElementById('chargeStatus').value = 'pending';
    
    openModal('chargeModal');
}
