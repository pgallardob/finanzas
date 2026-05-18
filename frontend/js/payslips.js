// Payslips Module

let allPayslips = [];
let filteredPayslips = [];
let allEmployees = [];

document.addEventListener('DOMContentLoaded', () => {
    loadPayslips();
    loadEmployees();
    
    const today = new Date();
    document.getElementById('filterPeriod').value = today.toISOString().slice(0, 7);
    document.getElementById('genPeriod').value = today.toISOString().slice(0, 7);
    document.getElementById('payslipPeriod').value = today.toISOString().slice(0, 7);
    document.getElementById('currentMonth').textContent = formatPeriod(today.toISOString().slice(0, 7) + '-01');
});

async function loadPayslips() {
    try {
        console.log('📥 Cargando liquidaciones...');
        const response = await api.getPayslips();
        console.log('✅ Respuesta:', response);
        allPayslips = response.data || [];
        filteredPayslips = [...allPayslips];
        renderTable();
        updateSummary();
    } catch (error) {
        console.error('❌ Error al cargar liquidaciones:', error);
        showToast('Error al cargar liquidaciones: ' + (error.message || 'Ver consola'), 'error');
    }
}

async function loadEmployees() {
    try {
        console.log('📥 Cargando empleados activos...');
        const response = await api.getActiveEmployees();
        console.log('✅ Respuesta empleados:', response);
        
        allEmployees = response.data || [];
        console.log(`👥 ${allEmployees.length} empleados cargados:`, allEmployees);
        
        const filterSelect = document.getElementById('filterEmployee');
        const payslipSelect = document.getElementById('payslipEmployee');
        
        if (allEmployees.length === 0) {
            console.warn('⚠️ No hay empleados activos para mostrar');
            showToast('No hay empleados activos. Verifique que existan empleados con estado "activo".', 'warning');
        }
        
        const options = allEmployees.map(e => `<option value="${e.rut}" data-salary="${e.salary || 0}">${e.full_name} (${e.rut})</option>`).join('');
        filterSelect.innerHTML = '<option value="">Todos</option>' + options;
        payslipSelect.innerHTML = '<option value="">Seleccionar...</option>' + options;
        
        document.getElementById('activeEmployees').textContent = allEmployees.length;
    } catch (error) {
        console.error('❌ Error cargando empleados:', error);
        showToast('Error al cargar empleados: ' + error.message, 'error');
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
    document.getElementById('infoSalary').textContent = emp.salary ? formatMoney(emp.salary) : '-';
    
    // Auto-fill base salary if available
    if (emp.salary) {
        document.getElementById('payslipBase').value = emp.salary;
    } else {
        document.getElementById('payslipBase').value = '';
    }
    
    calculateTotal();
}

function calculateTotal() {
    const base = parseInt(document.getElementById('payslipBase').value) || 0;
    const bonuses = parseInt(document.getElementById('payslipBonuses').value) || 0;
    const deductions = parseInt(document.getElementById('payslipDeductions').value) || 0;
    document.getElementById('payslipTotal').value = base + bonuses - deductions;
}

function updateSummary() {
    const total = allPayslips.reduce((sum, p) => sum + (p.total || 0), 0);
    document.getElementById('totalPayslips').textContent = formatMoney(total);
}

function renderTable() {
    const tbody = document.getElementById('payslipsTableBody');
    
    if (filteredPayslips.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-gray-500">No hay liquidaciones</td></tr>';
        return;
    }
    
    tbody.innerHTML = filteredPayslips.map(p => `
        <tr>
            <td class="px-4 py-3">${formatPeriod(p.period)}</td>
            <td class="px-4 py-3 font-medium">${p.employees?.full_name || p.employee_rut}</td>
            <td class="px-4 py-3">${p.employees?.position || '-'}</td>
            <td class="px-4 py-3 text-right">${formatMoney(p.base_salary)}</td>
            <td class="px-4 py-3 text-right text-green-600">${p.bonuses > 0 ? '+' + formatMoney(p.bonuses) : '-'}</td>
            <td class="px-4 py-3 text-right text-red-600">${p.deductions > 0 ? '-' + formatMoney(p.deductions) : '-'}</td>
            <td class="px-4 py-3 text-right font-bold">${formatMoney(p.total)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    <button onclick="viewPayslip('${p.id}')" class="text-blue-500 hover:text-blue-700" title="Ver">
                        <i class="bi bi-eye"></i>
                    </button>
                    <button onclick="editPayslip('${p.id}')" class="text-yellow-500 hover:text-yellow-700" title="Editar">
                        <i class="bi bi-pencil"></i>
                    </button>
                    ${p.pdf_url ? `
                        <a href="${p.pdf_url}" target="_blank" class="text-green-500 hover:text-green-700" title="Ver PDF">
                            <i class="bi bi-file-earmark-pdf"></i>
                        </a>
                        <a href="${p.pdf_url}" download class="text-green-600 hover:text-green-800" title="Descargar PDF">
                            <i class="bi bi-download"></i>
                        </a>
                    ` : `
                        <label class="text-gray-400 hover:text-blue-500 cursor-pointer" title="Subir PDF">
                            <i class="bi bi-upload"></i>
                            <input type="file" class="hidden" accept=".pdf" onchange="uploadPayslipPdf('${p.id}', this.files[0])">
                        </label>
                    `}
                    <button onclick="printPayslip('${p.id}')" class="text-purple-500 hover:text-purple-700" title="Imprimir">
                        <i class="bi bi-printer"></i>
                    </button>
                    <button onclick="deletePayslip('${p.id}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
    
    document.getElementById('paginationInfo').textContent = `${filteredPayslips.length} registros`;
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
    
    const editId = document.getElementById('payslipForm').dataset.editId;
    
    const payslip = {
        base_salary: parseInt(document.getElementById('payslipBase').value) || 0,
        bonuses: parseInt(document.getElementById('payslipBonuses').value) || 0,
        deductions: parseInt(document.getElementById('payslipDeductions').value) || 0,
        total: parseInt(document.getElementById('payslipTotal').value) || 0
        // Notas removido temporalmente - columna no existe en BD
    };
    
    try {
        if (editId) {
            // Modo edición
            await api.updatePayslip(editId, payslip);
            showToast('Liquidación actualizada exitosamente');
        } else {
            // Modo creación
            payslip.employee_rut = document.getElementById('payslipEmployee').value;
            payslip.period = document.getElementById('payslipPeriod').value + '-01';
            await api.createPayslip(payslip);
            showToast('Liquidación creada exitosamente');
        }
        
        // Resetear formulario
        document.getElementById('payslipForm').reset();
        document.getElementById('payslipForm').dataset.editId = '';
        document.getElementById('payslipEmployee').disabled = false;
        document.getElementById('payslipPeriod').disabled = false;
        document.querySelector('#payslipModal h3').textContent = 'Nueva Liquidación';
        document.getElementById('employeeInfoCard')?.classList.add('hidden');
        
        closeModal('payslipModal');
        loadPayslips();
    } catch (error) {
        showToast(error.message || 'Error al guardar liquidación', 'error');
    }
}

async function generatePayslips() {
    const period = document.getElementById('genPeriod').value;
    
    if (!period) {
        showToast('Seleccione un período', 'error');
        return;
    }
    
    if (!confirm(`¿Generar liquidaciones para ${formatPeriod(period + '-01')}?`)) return;
    
    try {
        console.log('🔄 Enviando solicitud para generar liquidaciones...');
        const response = await api.generatePayslips({ period: period + '-01' });
        console.log('✅ Respuesta:', response);
        
        if (response.success) {
            const count = response.data?.count || 0;
            const message = response.data?.message || '';
            
            if (count > 0) {
                showToast(`${count} liquidaciones generadas exitosamente`);
            } else {
                showToast(message || 'No se generaron liquidaciones (pueden existir ya para este período)', 'warning');
            }
            
            closeModal('generateModal');
            await loadPayslips();
        } else {
            showToast(response.error || 'Error al generar', 'error');
        }
    } catch (error) {
        console.error('❌ Error al generar:', error);
        showToast(error.message || 'Error al generar', 'error');
    }
}

async function viewPayslip(id) {
    try {
        const response = await api.getPayslip(id);
        const p = response.data;
        // Notas removido temporalmente
        alert(`Liquidación #${p.id.slice(0, 8)}\n\nEmpleado: ${p.employees?.full_name}\nPeríodo: ${formatPeriod(p.period)}\n\nSueldo Base: ${formatMoney(p.base_salary)}\nBonos: ${formatMoney(p.bonuses)}\nDescuentos: ${formatMoney(p.deductions)}\n\nTotal: ${formatMoney(p.total)}`);
    } catch (error) {
        showToast('Error al cargar', 'error');
    }
}

async function downloadPayslip(id) {
    try {
        const response = await api.getPayslipPdf(id);
        if (response.data?.pdf_url) {
            window.open(response.data.pdf_url, '_blank');
        } else {
            showToast('PDF no disponible', 'error');
        }
    } catch (error) {
        showToast('Error al descargar', 'error');
    }
}

async function uploadPayslipPdf(id, file) {
    if (!file) return;
    
    try {
        showToast('Subiendo PDF...', 'info');
        
        // 1. Subir archivo a storage
        const formData = new FormData();
        formData.append('file', file);
        formData.append('folder', 'payslips');
        
        const uploadResponse = await fetch('/api/upload', {
            method: 'POST',
            body: formData
        });
        
        if (!uploadResponse.ok) {
            throw new Error('Error al subir archivo');
        }
        
        const uploadResult = await uploadResponse.json();
        
        if (!uploadResult.success) {
            throw new Error(uploadResult.error || 'Error al subir');
        }
        
        // 2. Actualizar payslip con la URL del PDF
        await api.updatePayslip(id, { pdf_url: uploadResult.fileUrl });
        
        showToast('PDF subido correctamente');
        loadPayslips();
    } catch (error) {
        console.error('Error subiendo PDF:', error);
        showToast(error.message || 'Error al subir PDF', 'error');
    }
}

async function printPayslip(id) {
    try {
        const response = await api.getPayslip(id);
        const p = response.data;
        
        if (p.pdf_url) {
            window.open(p.pdf_url, '_blank');
        } else {
            showToast('No hay PDF disponible para imprimir', 'error');
        }
    } catch (error) {
        showToast('Error al cargar liquidación', 'error');
    }
}

async function editPayslip(id) {
    try {
        const response = await api.getPayslip(id);
        const p = response.data;
        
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
        
        loadEmployeeInfo();
        openModal('payslipModal');
    } catch (error) {
        showToast('Error al cargar liquidación', 'error');
    }
}

async function deletePayslip(id) {
    if (!confirm('¿Eliminar esta liquidación?')) return;
    
    try {
        await api.deletePayslip(id);
        showToast('Liquidación eliminada');
        loadPayslips();
    } catch (error) {
        showToast(error.message || 'Error al eliminar', 'error');
    }
}

function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('active');
    }
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.classList.remove('active');
        modal.classList.add('hidden');
    }
    if (id === 'payslipModal') {
        document.getElementById('payslipForm').reset();
    }
}

function openPayslipModal() {
    openModal('payslipModal');
}

function openGenerateModal() {
    openModal('generateModal');
}

// Export data to Excel
function exportData() {
    if (filteredPayslips.length === 0) {
        showToast('No hay datos para exportar', 'error');
        return;
    }
    
    const data = filteredPayslips.map(p => ({
        'Período': formatPeriod(p.period),
        'Empleado': p.employees?.full_name || p.employee_rut,
        'Cargo': p.employees?.position || '-',
        'Sueldo Base': p.base_salary,
        'Bonos': p.bonuses,
        'Descuentos': p.deductions,
        'Total': p.total
        // Notas removido temporalmente
    }));
    
    exportToExcel(data, 'liquidaciones');
    showToast('Datos exportados correctamente', 'success');
}

// Print data
function printData() {
    printTable('payslipsTableBody', 'Liquidaciones');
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
