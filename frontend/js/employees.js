// Employees Module

let allEmployees = [];
let filteredEmployees = [];
let currentEmployeeRut = null;
let currentHistoryEmployee = null;

document.addEventListener('DOMContentLoaded', () => {
    loadEmployees();
});

async function loadEmployees() {
    try {
        const response = await api.getEmployees();
        allEmployees = response.data || [];
        console.log('loadEmployees - statuses:', allEmployees.map(e => ({rut: e.rut, status: e.status})));
        filteredEmployees = [...allEmployees];
        renderTable();
        updateSummary();
    } catch (error) {
        showToast('Error al cargar empleados', 'error');
    }
}

function updateSummary() {
    const active = allEmployees.filter(e => e.status === 'activo').length;
    const license = allEmployees.filter(e => e.status === 'licencia').length;
    const inactive = allEmployees.filter(e => e.status === 'inactivo' || e.status === 'desvinculado').length;
    console.log('updateSummary - activos:', active, 'licencia:', license, 'inactivo/desvinculado:', inactive, 'all statuses:', allEmployees.map(e => e.status));
    document.getElementById('totalEmployees').textContent = allEmployees.length;
    document.getElementById('activeEmployees').textContent = active;
    document.getElementById('licenseEmployees').textContent = license;
    document.getElementById('inactiveEmployees').textContent = inactive;
}

function renderTable() {
    const tbody = document.getElementById('employeesTableBody');
    
    if (filteredEmployees.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-gray-500">No hay empleados</td></tr>';
        return;
    }
    
    tbody.innerHTML = filteredEmployees.map(e => `
        <tr>
            <td class="px-4 py-3 font-medium">${e.rut}</td>
            <td class="px-4 py-3">${e.full_name}</td>
            <td class="px-4 py-3">${e.position || '-'}</td>
            <td class="px-4 py-3 text-right">${formatMoney(e.salary || 0)}</td>
            <td class="px-4 py-3 text-center">${renderStatus(e.status)}</td>
            <td class="px-4 py-3 text-center">${formatDate(e.start_date)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    <button onclick="viewHistory('${e.rut}')" class="text-blue-500 hover:text-blue-700" title="Ver historial">
                        <i class="bi bi-clock-history"></i>
                    </button>
                    <button onclick="editEmployee('${e.rut}')" class="text-green-500 hover:text-green-700" title="Editar">
                        <i class="bi bi-pencil-square"></i>
                    </button>
                    <button onclick="deleteEmployee('${e.rut}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
    
    document.getElementById('paginationInfo').textContent = `${filteredEmployees.length} registros`;
}

function renderStatus(status) {
    console.log('renderStatus called with:', status, 'type:', typeof status);
    const colors = {
        activo: 'bg-green-100 text-green-800',
        licencia: 'bg-yellow-100 text-yellow-800',
        inactivo: 'bg-red-100 text-red-800',
        desvinculado: 'bg-gray-100 text-gray-800'
    };
    const labels = {
        activo: 'Activo',
        licencia: 'Licencia',
        inactivo: 'Inactivo',
        desvinculado: 'Desvinculado'
    };
    const actualStatus = status || 'activo';
    return `<span class="px-2 py-1 rounded-full text-xs font-semibold ${colors[actualStatus] || 'bg-gray-100'}">${labels[actualStatus] || actualStatus}</span>`;
}

function applyFilters() {
    const status = document.getElementById('filterStatus').value;
    const filterType = document.getElementById('filterType').value;
    const filterText = document.getElementById('filterText').value.toLowerCase().trim();
    
    filteredEmployees = allEmployees.filter(e => {
        if (status && e.status !== status) return false;
        if (filterText) {
            const text = filterText;
            if (filterType === 'name' && !e.full_name?.toLowerCase().includes(text)) return false;
            if (filterType === 'rut' && !e.rut?.toLowerCase().includes(text)) return false;
            if (filterType === 'position' && !e.position?.toLowerCase().includes(text)) return false;
        }
        return true;
    });
    
    renderTable();
}

function clearFilters() {
    document.getElementById('filterStatus').value = '';
    document.getElementById('filterType').value = 'name';
    document.getElementById('filterText').value = '';
    filteredEmployees = [...allEmployees];
    renderTable();
}

async function handleEmployeeSubmit(e) {
    e.preventDefault();
    
    const employee = {
        rut: document.getElementById('employeeRut').value,
        full_name: document.getElementById('employeeFullName').value,
        position: document.getElementById('employeePosition').value,
        salary: parseInt(document.getElementById('employeeSalary').value) || 0,
        phone: document.getElementById('employeePhone').value,
        email: document.getElementById('employeeEmail').value,
        start_date: document.getElementById('employeeStartDate').value,
        status: document.getElementById('employeeStatus')?.value || 'activo'
    };
    
    // Agregar fecha de desvinculación si el estado es desvinculado
    if (employee.status === 'desvinculado') {
        const termDate = document.getElementById('employeeTerminationDate');
        if (termDate && termDate.value) {
            employee.termination_date = termDate.value;
        }
    }
    
    if (employee.status === 'desvinculado') {
        employee.termination_date = document.getElementById('employeeTerminationDate').value;
    }
    
    try {
        const existing = allEmployees.find(e => e.rut === employee.rut);
        if (existing) {
            await api.updateEmployee(employee.rut, employee);
            showToast('Empleado actualizado');
        } else {
            await api.createEmployee(employee);
            showToast('Empleado creado exitosamente');
        }
        closeModal('employeeModal');
        loadEmployees();
    } catch (error) {
        showToast(error.message || 'Error al guardar', 'error');
    }
}

async function editEmployee(rut) {
    const emp = allEmployees.find(e => e.rut === rut);
    if (!emp) return;
    
    document.getElementById('employeeRut').value = emp.rut;
    document.getElementById('employeeFullName').value = emp.full_name;
    document.getElementById('employeePosition').value = emp.position || '';
    document.getElementById('employeeSalary').value = emp.salary || '';
    document.getElementById('employeePhone').value = emp.phone || '';
    document.getElementById('employeeEmail').value = emp.email || '';
    document.getElementById('employeeStartDate').value = emp.start_date || '';
    const statusEl = document.getElementById('employeeStatus');
    if (statusEl) statusEl.value = emp.status || 'activo';
    handleStatusChange(emp.status || 'activo');
    if (emp.status === 'desvinculado' && emp.termination_date) {
        const termEl = document.getElementById('employeeTerminationDate');
        if (termEl) termEl.value = emp.termination_date;
    }
    
    openModal('employeeModal');
}

async function deleteEmployee(rut) {
    if (!confirm('¿Eliminar este empleado?')) return;
    
    try {
        await api.deleteEmployee(rut);
        showToast('Empleado eliminado');
        loadEmployees();
    } catch (error) {
        showToast(error.message || 'Error al eliminar', 'error');
    }
}

async function viewHistory(rut) {
    currentEmployeeRut = rut;
    currentHistoryEmployee = allEmployees.find(e => e.rut === rut);
    if (!currentHistoryEmployee) return;
    
    const emp = currentHistoryEmployee;
    
    // Mostrar info del empleado
    document.getElementById('historyEmployeeName').textContent = emp.full_name;
    document.getElementById('historyEmployeeRut').textContent = `RUT: ${emp.rut}`;
    document.getElementById('historyEmployeePosition').textContent = `Cargo: ${emp.position || '-'}`;
    document.getElementById('historyEmployeeStart').textContent = formatDate(emp.start_date);
    
    const statusEl = document.getElementById('historyEmployeeStatus');
    const statusColors = {
        activo: 'bg-green-100 text-green-800',
        licencia: 'bg-yellow-100 text-yellow-800',
        inactivo: 'bg-red-100 text-red-800',
        desvinculado: 'bg-gray-100 text-gray-800'
    };
    const statusLabels = {
        activo: 'Activo',
        licencia: 'Licencia',
        inactivo: 'Inactivo',
        desvinculado: 'Desvinculado'
    };
    statusEl.className = `px-3 py-1 rounded-full text-sm font-medium ${statusColors[emp.status] || 'bg-gray-100'}`;
    statusEl.textContent = statusLabels[emp.status] || emp.status;
    
    // Cargar todos los datos
    await loadEmployeePayrolls(rut);
    await loadEmployeeContracts(rut);
    await loadEmployeeLicenses(rut);
    
    // Mostrar primer tab por defecto
    switchTab('payrolls');
    
    openModal('contractsModal');
}

function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    if (id === 'employeeModal') {
        document.getElementById('employeeForm').reset();
        document.getElementById('terminationDateContainer').classList.add('hidden');
        document.getElementById('employeeTerminationDate').value = '';
    }
}

function openEmployeeModal() {
    openModal('employeeModal');
}

window.openEmployeeModal = openEmployeeModal;
window.handleStatusChange = handleStatusChange;

function handleStatusChange(status) {
    const container = document.getElementById('terminationDateContainer');
    if (status === 'desvinculado') {
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
        document.getElementById('employeeTerminationDate').value = '';
    }
}

// ============== HISTORIAL Y DOCUMENTOS ==============

function switchTab(tabName) {
    // Ocultar todos los contenidos
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.getElementById(`content-${tabName}`).classList.remove('hidden');
    
    // Actualizar estilos de tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('border-blue-500', 'text-blue-600');
        btn.classList.add('border-transparent', 'text-gray-500');
    });
    document.getElementById(`tab-${tabName}`).classList.remove('border-transparent', 'text-gray-500');
    document.getElementById(`tab-${tabName}`).classList.add('border-blue-500', 'text-blue-600');
}

// LIQUIDACIONES - Usando tabla payslips (unificada con payslips.html)
async function loadEmployeePayrolls(rut) {
    try {
        console.log(`📥 Cargando liquidaciones de payslips para ${rut}...`);
        const response = await api.getPayslipsByEmployee(rut);
        console.log('✅ Liquidaciones cargadas:', response);
        
        const payslips = response.data || [];
        const list = document.getElementById('payrollsList');
        
        if (payslips.length === 0) {
            list.innerHTML = '<p class="text-gray-500 text-center py-4">No hay liquidaciones registradas</p>';
            return;
        }
        
        list.innerHTML = payslips.map(p => `
            <div class="p-3 border rounded hover:bg-gray-50">
                <div class="flex justify-between items-center">
                    <div>
                        <span class="font-medium">Período: ${formatPeriod(p.period)}</span>
                        <div class="text-sm text-gray-600">
                            Base: ${formatMoney(p.base_salary)} | 
                            Bonos: ${formatMoney(p.bonuses || 0)} | 
                            Desc: ${formatMoney(p.deductions || 0)} | 
                            <strong>Total: ${formatMoney(p.total)}</strong>
                        </div>
                    </div>
                    <div class="flex gap-2 items-center">
                        ${p.pdf_url ? `
                            <a href="${p.pdf_url}" target="_blank" class="text-blue-500 hover:text-blue-700 p-1" title="Ver PDF"><i class="bi bi-eye"></i></a>
                            <a href="${p.pdf_url}" download class="text-green-500 hover:text-green-700 p-1" title="Descargar PDF"><i class="bi bi-download"></i></a>
                            <button onclick="printPayslip('${p.id}')" class="text-purple-500 hover:text-purple-700 p-1" title="Imprimir"><i class="bi bi-printer"></i></button>
                        ` : `
                            <label class="text-gray-400 hover:text-blue-500 p-1 cursor-pointer" title="Subir PDF">
                                <i class="bi bi-upload"></i>
                                <input type="file" class="hidden" accept=".pdf" onchange="uploadPayslipPdf('${p.id}', this.files[0])">
                            </label>
                        `}
                        <button onclick="editPayslipFromEmployee('${p.id}')" class="text-yellow-500 hover:text-yellow-700 p-1" title="Editar"><i class="bi bi-pencil"></i></button>
                        <button onclick="deletePayslip('${p.id}')" class="text-red-500 hover:text-red-700 p-1" title="Eliminar"><i class="bi bi-trash"></i></button>
                    </div>
                </div>
            </div>
        `).join('');
    } catch (error) {
        console.error('❌ Error cargando liquidaciones:', error);
        document.getElementById('payrollsList').innerHTML = '<p class="text-red-500 text-center py-4">Error al cargar liquidaciones</p>';
    }
}

function openPayrollModal() {
    document.getElementById('payrollPeriod').value = new Date().toISOString().slice(0, 7);
    document.getElementById('payrollGross').value = '';
    document.getElementById('payrollDeductions').value = '0';
    document.getElementById('payrollNet').value = '';
    document.getElementById('payrollFile').value = '';
    openModal('payrollModal');
}

function calculateNet() {
    const gross = parseInt(document.getElementById('payrollGross').value) || 0;
    const deductions = parseInt(document.getElementById('payrollDeductions').value) || 0;
    document.getElementById('payrollNet').value = gross - deductions;
}

async function savePayroll() {
    if (!currentEmployeeRut) return;
    
    // Usando campos de tabla payslips
    const baseSalary = parseInt(document.getElementById('payrollGross').value) || 0;
    const deductions = parseInt(document.getElementById('payrollDeductions').value) || 0;
    const total = baseSalary - deductions;
    
    const payslip = {
        employee_rut: currentEmployeeRut,
        period: document.getElementById('payrollPeriod').value + '-01',
        base_salary: baseSalary,
        bonuses: 0,
        deductions: deductions,
        total: total
    };
    
    if (!payslip.period || !payslip.base_salary) {
        showToast('Período y sueldo base son obligatorios', 'error');
        return;
    }
    
    try {
        await api.createPayslip(payslip);
        showToast('Liquidación emitida correctamente');
        closeModal('payrollModal');
        loadEmployeePayrolls(currentEmployeeRut);
    } catch (error) {
        showToast(error.message || 'Error al emitir liquidación', 'error');
    }
}

async function deletePayslip(id) {
    if (!confirm('¿Eliminar esta liquidación?')) return;
    try {
        await api.deletePayslip(id);
        showToast('Liquidación eliminada');
        loadEmployeePayrolls(currentEmployeeRut);
    } catch (error) {
        showToast(error.message || 'Error al eliminar', 'error');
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
        loadEmployeePayrolls(currentEmployeeRut);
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

async function editPayslipFromEmployee(id) {
    try {
        const response = await api.getPayslip(id);
        const p = response.data;
        
        // Cerrar modal de empleado y abrir payslips en modo edición
        closeModal('contractsModal');
        
        // Redirigir a payslips con parámetro de edición
        window.location.href = `/pages/payslips.html?edit=${id}`;
    } catch (error) {
        showToast('Error al cargar liquidación', 'error');
    }
}

// CONTRATOS
async function loadEmployeeContracts(rut) {
    try {
        const response = await apiRequest(`/employees/${rut}/contracts`);
        const contracts = response.data || [];
        const list = document.getElementById('contractsList');
        
        if (contracts.length === 0) {
            list.innerHTML = '<p class="text-gray-500 text-center py-4">No hay contratos registrados</p>';
            return;
        }
        
        list.innerHTML = contracts.map(c => `
            <div class="p-3 border rounded hover:bg-gray-50 ${c.status === 'active' ? 'bg-green-50' : ''}">
                <div class="flex justify-between items-start">
                    <div>
                        <span class="font-medium capitalize">${c.contract_type.replace('_', ' ')}</span>
                        <div class="text-sm text-gray-600">
                            ${formatDate(c.start_date)} - ${c.end_date ? formatDate(c.end_date) : 'Vigente'}
                        </div>
                        <span class="text-xs px-2 py-1 rounded ${c.status === 'active' ? 'bg-green-200 text-green-800' : 'bg-gray-200 text-gray-800'}">
                            ${c.status === 'active' ? 'Vigente' : 'Finalizado'}
                        </span>
                    </div>
                    <div class="flex gap-2 items-center">
                        ${c.file_url ? `
                            <a href="${c.file_url}" target="_blank" class="text-blue-500 hover:text-blue-700 p-1" title="Ver"><i class="bi bi-eye"></i></a>
                            <a href="${c.file_url}" download class="text-green-500 hover:text-green-700 p-1" title="Descargar"><i class="bi bi-download"></i></a>
                        ` : `
                            <label class="text-gray-400 hover:text-blue-500 p-1 cursor-pointer" title="Subir PDF">
                                <i class="bi bi-upload"></i>
                                <input type="file" class="hidden" accept=".pdf" onchange="uploadContractFile('${c.id}', this.files[0])">
                            </label>
                        `}
                    </div>
                </div>
            </div>
        `).join('');
    } catch (error) {
        console.error('Error cargando contratos:', error);
        document.getElementById('contractsList').innerHTML = '<p class="text-red-500 text-center py-4">Error al cargar contratos</p>';
    }
}

function openContractForm() {
    document.getElementById('newContractForm').classList.remove('hidden');
}

function closeContractForm() {
    document.getElementById('newContractForm').classList.add('hidden');
}

async function addContract() {
    if (!currentEmployeeRut) return;
    
    const contract = {
        contract_type: document.getElementById('contractType').value,
        start_date: document.getElementById('contractStart').value,
        end_date: document.getElementById('contractEnd').value || null
    };
    
    if (!contract.start_date) {
        showToast('Fecha de inicio es obligatoria', 'error');
        return;
    }
    
    try {
        console.log('Enviando contrato:', contract);
        const response = await apiRequest(`/employees/${currentEmployeeRut}/contracts`, {
            method: 'POST',
            body: JSON.stringify(contract)
        });
        console.log('Respuesta:', response);
        showToast('Contrato agregado correctamente');
        closeContractForm();
        loadEmployeeContracts(currentEmployeeRut);
    } catch (error) {
        console.error('Error al agregar contrato:', error);
        showToast('Error al agregar contrato: ' + (error.message || ''), 'error');
    }
}

async function uploadPayrollFile(payrollId, file) {
    if (!file) return;
    
    try {
        // Subir archivo a storage
        const formData = new FormData();
        formData.append('file', file);
        formData.append('folder', 'payrolls');
        
        const uploadResponse = await fetch('/api/upload', {
            method: 'POST',
            body: formData
        });
        
        if (!uploadResponse.ok) throw new Error('Error subiendo archivo');
        
        const { fileUrl } = await uploadResponse.json();
        
        // Actualizar liquidación con la URL del archivo
        await apiRequest(`/employees/payrolls/${payrollId}`, {
            method: 'PUT',
            body: JSON.stringify({ file_url: fileUrl, file_name: file.name })
        });
        
        showToast('Archivo subido correctamente');
        loadEmployeePayrolls(currentEmployeeRut);
    } catch (error) {
        console.error('Error:', error);
        showToast('Error al subir archivo', 'error');
    }
}

function printPayroll(payrollId) {
    window.open(`/api/employees/payrolls/${payrollId}/print`, '_blank');
}

// LICENCIAS
async function loadEmployeeLicenses(rut) {
    try {
        const response = await apiRequest(`/employees/${rut}/licenses`);
        const licenses = response.data || [];
        const list = document.getElementById('licensesList');
        
        if (licenses.length === 0) {
            list.innerHTML = '<p class="text-gray-500 text-center py-4">No hay licencias registradas</p>';
            return;
        }
        
        list.innerHTML = licenses.map(l => `
            <div class="p-3 border rounded hover:bg-gray-50">
                <div class="flex justify-between items-start">
                    <div>
                        <span class="font-medium capitalize">${(l.license_type || 'Sin tipo').replace('_', ' ')}</span>
                        <div class="text-sm text-gray-600">
                            ${formatDate(l.start_date)} - ${formatDate(l.end_date)}
                        </div>
                        <div class="text-xs text-gray-500">${l.days_count || calculateDays(l.start_date, l.end_date) || 0} días</div>
                    </div>
                    <div class="flex gap-2 items-center">
                        ${l.file_url ? `
                            <a href="${l.file_url}" target="_blank" class="text-blue-500 hover:text-blue-700 p-1" title="Ver"><i class="bi bi-eye"></i></a>
                            <a href="${l.file_url}" download class="text-green-500 hover:text-green-700 p-1" title="Descargar"><i class="bi bi-download"></i></a>
                        ` : `
                            <label class="text-gray-400 hover:text-blue-500 p-1 cursor-pointer" title="Subir PDF">
                                <i class="bi bi-upload"></i>
                                <input type="file" class="hidden" accept=".pdf" onchange="uploadLicenseFile('${l.id}', this.files[0])">
                            </label>
                        `}
                    </div>
                </div>
            </div>
        `).join('');
    } catch (error) {
        console.error('❌ Error cargando licencias:', error);
        showToast('Error al cargar licencias: ' + (error.message || 'Error desconocido'), 'error');
        document.getElementById('licensesList').innerHTML = '<p class="text-red-500 text-center py-4">Error al cargar licencias</p>';
    }
}

function openLicenseForm() {
    document.getElementById('newLicenseForm').classList.remove('hidden');
    // Auto-calcular días al cambiar fechas
    document.getElementById('licenseStart').addEventListener('change', calculateLicenseDays);
    document.getElementById('licenseEnd').addEventListener('change', calculateLicenseDays);
}

function closeLicenseForm() {
    document.getElementById('newLicenseForm').classList.add('hidden');
}

function calculateLicenseDays() {
    const start = document.getElementById('licenseStart').value;
    const end = document.getElementById('licenseEnd').value;
    if (start && end) {
        const days = calculateDays(start, end);
        document.getElementById('licenseDays').value = days;
    }
}

function calculateDays(start, end) {
    const s = new Date(start);
    const e = new Date(end);
    return Math.ceil((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

async function uploadLicenseFile(licenseId, file) {
    if (!file) return;
    try {
        console.log('📤 Subiendo archivo para licencia:', licenseId, file.name);
        const formData = new FormData();
        formData.append('file', file);
        formData.append('folder', 'licenses');
        const uploadResponse = await fetch('/api/upload', { method: 'POST', body: formData });
        if (!uploadResponse.ok) throw new Error('Error subiendo archivo a storage');
        const { fileUrl } = await uploadResponse.json();
        console.log('✅ Archivo subido:', fileUrl);

        console.log('📝 Actualizando licencia con file_url...');
        await apiRequest(`/employees/licenses/${licenseId}`, {
            method: 'PUT',
            body: JSON.stringify({ file_url: fileUrl, file_name: file.name })
        });
        showToast('Archivo subido correctamente');
        await loadEmployeeLicenses(currentEmployeeRut);
    } catch (error) {
        console.error('❌ Error subiendo archivo:', error);
        showToast('Error al subir archivo: ' + (error.message || 'Error desconocido'), 'error');
    }
}

async function uploadContractFile(contractId, file) {
    if (!file) return;
    try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('folder', 'contracts');
        const uploadResponse = await fetch('/api/upload', { method: 'POST', body: formData });
        if (!uploadResponse.ok) throw new Error('Error subiendo archivo');
        const { fileUrl } = await uploadResponse.json();
        await apiRequest(`/employees/contracts/${contractId}`, {
            method: 'PUT',
            body: JSON.stringify({ file_url: fileUrl, file_name: file.name })
        });
        showToast('Archivo subido correctamente');
        loadEmployeeContracts(currentEmployeeRut);
    } catch (error) {
        console.error('Error:', error);
        showToast('Error al subir archivo', 'error');
    }
}

function printPayroll(id) {
    window.open(`/api/employees/payrolls/${id}/print`, '_blank');
}

// Exponer funciones globalmente
window.switchTab = switchTab;
window.openPayrollModal = openPayrollModal;
window.savePayroll = savePayroll;
window.deletePayslip = deletePayslip;  // Actualizado para usar tabla payslips
window.printPayroll = printPayroll;
window.uploadPayrollFile = uploadPayrollFile;
window.openContractForm = openContractForm;
window.closeContractForm = closeContractForm;
window.addContract = addContract;
window.uploadContractFile = uploadContractFile;
// FORMATO
function formatPeriod(period) {
    if (!period) return '-';
    const [year, month] = period.split('-');
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return `${months[parseInt(month) - 1]} ${year}`;
}

// Exponer funciones globalmente
window.switchTab = switchTab;
window.openPayrollModal = openPayrollModal;
window.savePayroll = savePayroll;
window.deletePayslip = deletePayslip;  // Actualizado para usar tabla payslips
window.uploadPayslipPdf = uploadPayslipPdf;  // Nuevo: subir PDF
window.printPayslip = printPayslip;  // Nuevo: imprimir desde lista
window.editPayslipFromEmployee = editPayslipFromEmployee;  // Nuevo: editar desde empleado
window.printPayroll = printPayroll;
window.uploadPayrollFile = uploadPayrollFile;
window.openContractForm = openContractForm;
window.closeContractForm = closeContractForm;
window.addContract = addContract;
window.uploadContractFile = uploadContractFile;
window.openLicenseForm = openLicenseForm;
window.closeLicenseForm = closeLicenseForm;
window.addLicense = addLicense;
window.uploadLicenseFile = uploadLicenseFile;
window.calculateNet = calculateNet;
window.handleContractTypeChange = handleContractTypeChange;
window.calculateLicenseDays = calculateLicenseDays;

function handleContractTypeChange(type) {
    const endContainer = document.getElementById('contractEndContainer');
    if (endContainer) {
        endContainer.style.display = type === 'indefinido' ? 'none' : 'block';
    }
}

// Completa función addLicense que quedó truncada
async function addLicense() {
    if (!currentEmployeeRut) return;

    const licenseType = document.getElementById('licenseType')?.value;
    const startDate = document.getElementById('licenseStart')?.value;
    const endDate = document.getElementById('licenseEnd')?.value;
    let daysCount = document.getElementById('licenseDays')?.value;

    if (!licenseType || !startDate || !endDate) {
        showToast('Tipo, fecha inicio y fecha término son obligatorios', 'error');
        return;
    }

    // Calcular días si no están seteados
    if (!daysCount) {
        daysCount = calculateDays(startDate, endDate);
    }

    const license = {
        license_type: licenseType,
        start_date: startDate,
        end_date: endDate,
        days_count: parseInt(daysCount) || 0
    };

    try {
        await apiRequest(`/employees/${currentEmployeeRut}/licenses`, {
            method: 'POST',
            body: JSON.stringify(license)
        });
        showToast('Licencia registrada correctamente');
        closeLicenseForm();
        loadEmployeeLicenses(currentEmployeeRut);
    } catch (error) {
        console.error('❌ Error al registrar licencia:', error);
        showToast('Error al registrar licencia: ' + (error.message || 'Error desconocido'), 'error');
    }
}

window.addLicense = addLicense;
