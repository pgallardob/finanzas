// Payments Module

let allPayments = [];
let filteredPayments = [];
let currentPage = 1;
const itemsPerPage = 5;
let allProperties = [];
let selectedCharges = [];

document.addEventListener('DOMContentLoaded', () => {
    loadPayments();
    loadProperties();
    loadSummary();
    document.getElementById('paymentDate').value = new Date().toISOString().split('T')[0];
});

async function loadPayments() {
    try {
        const response = await api.getPayments();
        allPayments = response.data || [];
        filteredPayments = [...allPayments];
        renderTable();
    } catch (error) {
        showToast('Error al cargar pagos', 'error');
    }
}

async function loadProperties() {
    try {
        const response = await api.getProperties();
        allProperties = response.data || [];
        const select = document.getElementById('paymentPropertyId');
        select.innerHTML = '<option value="">Seleccionar...</option>' +
            allProperties.map(p => `<option value="${p.id}">${p.unit_number} - ${p.owners?.full_name || 'Sin propietario'}</option>`).join('');
    } catch (error) {
        console.error('Error cargando propiedades:', error);
    }
}

async function loadPendingCharges(associatedCharges = []) {
    const propertyId = document.getElementById('paymentPropertyId').value;
    if (!propertyId) {
        document.getElementById('pendingChargesSection').classList.add('hidden');
        return;
    }
    
    try {
        const response = await api.getChargesByProperty(propertyId);
        const pendingCharges = (response.data || []).filter(c => c.status === 'pending' || c.status === 'overdue');
        
        // Combinar cobros pendientes con los asociados al pago (para edición)
        const associatedIds = associatedCharges.map(ac => ac.charge_id || ac.charges?.id);
        const allCharges = [...pendingCharges];
        
        // Agregar cobros asociados que no estén ya en la lista
        associatedCharges.forEach(ac => {
            const chargeId = ac.charge_id || ac.charges?.id;
            if (!allCharges.find(c => c.id === chargeId)) {
                allCharges.push({
                    id: chargeId,
                    period: ac.charges?.period || ac.period,
                    concept: ac.charges?.concept || ac.concept || 'Gasto común',
                    total: ac.amount || ac.charges?.amount
                });
            }
        });
        
        const container = document.getElementById('pendingChargesList');
        if (allCharges.length === 0) {
            container.innerHTML = '<div class="text-orange-500 text-center p-2 bg-orange-50 rounded">No hay cobros pendientes. Puede registrar un pago anticipado ingresando el monto manualmente.</div>';
        } else {
            container.innerHTML = allCharges.map(c => {
                const isAssociated = associatedIds.includes(c.id);
                return `
                <div class="flex items-center gap-2 p-2 border rounded hover:bg-gray-50 ${isAssociated ? 'bg-blue-50 border-blue-200' : ''}">
                    <input type="checkbox" id="charge_${c.id}" value="${c.id}" data-amount="${c.total}" 
                        onchange="updateSelectedCharges()" class="rounded" ${isAssociated ? 'checked' : ''}>
                    <label for="charge_${c.id}" class="flex-1 text-sm cursor-pointer">
                        <div class="font-medium">${formatPeriod(c.period)} - ${c.concept || 'Gasto común'} ${isAssociated ? '<span class="text-blue-600 text-xs">(asociado)</span>' : ''}</div>
                        <div class="text-gray-600">${formatMoney(c.total)}</div>
                    </label>
                </div>
            `}).join('');
            
            // Si hay cobros asociados, actualizar el monto total
            if (associatedCharges.length > 0) {
                const total = associatedCharges.reduce((sum, ac) => sum + (ac.amount || 0), 0);
                document.getElementById('paymentAmount').value = total;
            }
        }
        
        document.getElementById('pendingChargesSection').classList.remove('hidden');
        // Habilitar input de monto para pago anticipado cuando no hay cobros
        document.getElementById('paymentAmount').readOnly = allCharges.length > 0;
    } catch (error) {
        console.error('Error cargando cobros:', error);
    }
}

function updateSelectedCharges() {
    selectedCharges = [];
    let total = 0;
    document.querySelectorAll('#pendingChargesList input[type="checkbox"]:checked').forEach(cb => {
        selectedCharges.push({
            charge_id: cb.value,
            amount: parseInt(cb.dataset.amount)
        });
        total += parseInt(cb.dataset.amount);
    });
    document.getElementById('paymentAmount').value = total;
}

async function loadSummary() {
    try {
        const response = await api.getPaymentsSummary();
        const s = response.data;
        document.getElementById('totalPayments').textContent = formatMoney(s.total || 0);
        document.getElementById('approvedPayments').textContent = formatMoney(s.approved || 0);
        document.getElementById('pendingPayments').textContent = formatMoney(s.pending || 0);
        document.getElementById('rejectedPayments').textContent = formatMoney(s.rejected || 0);
    } catch (error) {
        console.error('Error cargando resumen:', error);
    }
}

function renderTable() {
    const tbody = document.getElementById('paymentsTableBody');
    const start = (currentPage - 1) * itemsPerPage;
    const pageData = filteredPayments.slice(start, start + itemsPerPage);
    
    if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-gray-500">No hay pagos</td></tr>';
        return;
    }
    
    tbody.innerHTML = pageData.map(p => `
        <tr>
            <td class="px-4 py-3">${formatDate(p.payment_date)}</td>
            <td class="px-4 py-3 font-medium">${p.properties?.unit_number || '-'}</td>
            <td class="px-4 py-3">${p.properties?.owners?.full_name || '-'}</td>
            <td class="px-4 py-3 text-right font-semibold">${formatMoney(p.amount)}</td>
            <td class="px-4 py-3 text-center capitalize">${p.method || '-'}</td>
            <td class="px-4 py-3 text-center">${p.reference || '-'}</td>
            <td class="px-4 py-3 text-center">${renderStatus(p.status)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    ${p.status === 'pending' ? `
                        <button onclick="approvePayment('${p.id}')" class="text-green-500 hover:text-green-700" title="Aprobar">
                            <i class="bi bi-check-lg"></i>
                        </button>
                        <button onclick="rejectPayment('${p.id}')" class="text-red-500 hover:text-red-700" title="Rechazar">
                            <i class="bi bi-x-lg"></i>
                        </button>
                    ` : ''}
                    <button onclick="viewPayment('${p.id}')" class="text-blue-500 hover:text-blue-700" title="Ver">
                        <i class="bi bi-eye"></i>
                    </button>
                    <button onclick="editPayment('${p.id}')" class="text-orange-500 hover:text-orange-700" title="Editar">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button onclick="deletePayment('${p.id}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
    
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
        <button onclick="changePage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''} 
            class="px-3 py-1 rounded border ${currentPage === 1 ? 'bg-gray-100 text-gray-400' : 'bg-white hover:bg-gray-50'}">
            <i class="bi bi-chevron-left"></i>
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
        <button onclick="changePage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''} 
            class="px-3 py-1 rounded border ${currentPage === totalPages ? 'bg-gray-100 text-gray-400' : 'bg-white hover:bg-gray-50'}">
            <i class="bi bi-chevron-right"></i>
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
    const property = document.getElementById('filterProperty').value.toLowerCase();
    const from = document.getElementById('filterFrom').value;
    const to = document.getElementById('filterTo').value;
    
    filteredPayments = allPayments.filter(p => {
        if (status && p.status !== status) return false;
        if (property && !p.properties?.unit_number?.toLowerCase().includes(property)) return false;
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
    document.getElementById('filterFrom').value = '';
    document.getElementById('filterTo').value = '';
    filteredPayments = [...allPayments];
    renderTable();
}

async function handlePaymentSubmit(e) {
    e.preventDefault();
    
    const amount = parseInt(document.getElementById('paymentAmount').value);
    if (!amount || amount <= 0) {
        showToast('Ingrese un monto válido mayor a 0', 'error');
        return;
    }
    
    const payment = {
        property_id: document.getElementById('paymentPropertyId').value,
        amount: amount,
        payment_date: document.getElementById('paymentDate').value,
        method: document.getElementById('paymentMethod').value,
        reference: document.getElementById('paymentReference').value,
        details: selectedCharges.length > 0 ? selectedCharges : [] // Permitir pago sin cobros
    };
    
    const editId = document.getElementById('paymentForm').dataset.editId;
    
    // Si está en modo edición, incluir el estado
    if (editId) {
        payment.status = document.getElementById('paymentStatus').value;
    }
    
    try {
        if (editId) {
            // Actualizar pago existente
            await api.updatePayment(editId, payment);
            showToast('Pago actualizado exitosamente');
            delete document.getElementById('paymentForm').dataset.editId;
        } else {
            // Crear nuevo pago
            await api.createPayment(payment);
            showToast('Pago registrado exitosamente');
        }
        closeModal('paymentModal');
        loadPayments();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al registrar pago', 'error');
    }
}

async function approvePayment(id) {
    if (!confirm('¿Aprobar este pago?')) return;
    
    try {
        await api.approvePayment(id);
        showToast('Pago aprobado');
        loadPayments();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al aprobar', 'error');
    }
}

async function rejectPayment(id) {
    const reason = prompt('Motivo del rechazo:');
    if (reason === null) return;
    if (!reason.trim()) {
        showToast('Debe ingresar un motivo para rechazar', 'error');
        return;
    }
    
    try {
        await api.rejectPayment(id, reason.trim());
        showToast('Pago rechazado: ' + reason.trim());
        loadPayments();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al rechazar', 'error');
    }
}

async function viewPayment(id) {
    try {
        const response = await api.getPayment(id);
        const p = response.data;
        const statusLabels = { pending: 'Pendiente', approved: 'Aprobado', rejected: 'Rechazado' };
        let message = `Pago #${p.id.slice(0, 8)}\n`;
        message += `Propiedad: ${p.properties?.unit_number || 'N/A'}\n`;
        message += `Monto: ${formatMoney(p.amount)}\n`;
        message += `Fecha: ${formatDate(p.payment_date)}\n`;
        message += `Método: ${p.method || 'N/A'}\n`;
        message += `Estado: ${statusLabels[p.status] || p.status}`;
        
        if (p.status === 'rejected' && p.rejection_reason) {
            message += `\n\n⚠️ MOTIVO DEL RECHAZO:\n${p.rejection_reason}`;
        }
        
        alert(message);
    } catch (error) {
        showToast('Error al cargar pago', 'error');
    }
}

async function editPayment(id) {
    try {
        const response = await api.getPayment(id);
        const p = response.data;
        
        // Cargar datos en el modal
        document.getElementById('paymentPropertyId').value = p.property_id;
        document.getElementById('paymentAmount').value = p.amount;
        document.getElementById('paymentDate').value = p.payment_date?.split('T')[0] || '';
        document.getElementById('paymentMethod').value = p.method || 'efectivo';
        document.getElementById('paymentReference').value = p.reference || '';
        
        // Mostrar y cargar estado (solo en modo edición)
        document.getElementById('paymentStatusSection').classList.remove('hidden');
        document.getElementById('paymentStatus').value = p.status || 'pending';
        
        // Guardar ID para actualizar
        document.getElementById('paymentForm').dataset.editId = id;
        
        openPaymentModal();
        
        // Cargar cobros pendientes + los asociados al pago (incluyendo los de pagos rechazados)
        const associatedCharges = p.payment_details || [];
        await loadPendingCharges(associatedCharges);
        
    } catch (error) {
        showToast('Error al cargar pago para editar', 'error');
    }
}

async function deletePayment(id) {
    if (!confirm('¿Eliminar este pago? Esta acción no se puede deshacer.')) return;
    
    try {
        await api.deletePayment(id);
        showToast('Pago eliminado');
        loadPayments();
        loadSummary();
    } catch (error) {
        showToast(error.message || 'Error al eliminar pago', 'error');
    }
}

function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    if (id === 'paymentModal') {
        document.getElementById('paymentForm').reset();
        delete document.getElementById('paymentForm').dataset.editId;
        document.getElementById('pendingChargesSection').classList.add('hidden');
        document.getElementById('paymentStatusSection').classList.add('hidden');
        document.getElementById('paymentAmount').readOnly = false;
        selectedCharges = [];
    }
}

function openPaymentModal() {
    openModal('paymentModal');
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
