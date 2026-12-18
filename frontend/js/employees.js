// Employees Module

let allEmployees = [];
let filteredEmployees = [];
let currentEmployeeRut = null;
let currentHistoryEmployee = null;
let employeeSaving = false;
let employeeOriginal = null;
let employeeReadState = 'loading';
let employeeLoaded = false;
let employeeReturnFocus = null;
const employeeControlStates = new Map();
const employeeDeletes = new Set();

document.addEventListener('DOMContentLoaded', () => {
    loadEmployees();
    document.getElementById('filterType').addEventListener('change', updateEmployeeRutChoices);
    window.addEventListener('beforeunload', event => { if (employeeSaving) { event.preventDefault(); event.returnValue = ''; } });
    document.addEventListener('keydown', event => {
        const modal = document.getElementById('employeeModal'); if (modal.classList.contains('hidden')) return;
        if (event.key === 'Escape') { event.preventDefault(); closeModal('employeeModal'); }
        if (event.key === 'Tab') {
            const controls = [...modal.querySelectorAll('button,input,select')].filter(node => !node.matches(':disabled') && node.getClientRects().length);
            if (!controls.length) { event.preventDefault(); return; }
            if (document.activeElement === (event.shiftKey ? controls[0] : controls.at(-1))) { event.preventDefault(); (event.shiftKey ? controls.at(-1) : controls[0]).focus(); }
        }
    });
});

async function loadEmployees() {
    employeeReadState = 'loading'; updateEmployeeControls();
    updateEmployeeRutChoices();
    try {
        const response = await api.getEmployees();
        allEmployees = response.data || [];
        employeeLoaded = true;
        applyFilters();
        updateSummary();
        employeeReadState = 'ready';
        updateEmployeeRutChoices();
        document.getElementById('employeeDataNotice').textContent = 'Empleados actualizados. Los filtros se conservaron.';
        return true;
    } catch (error) {
        employeeReadState = 'error';
        document.getElementById('employeeDataNotice').textContent = 'No se pudo actualizar el listado. Use Actualizar; los datos visibles pueden estar desactualizados.';
        if (!employeeLoaded) {
            for (const id of ['totalEmployees', 'activeEmployees', 'licenseEmployees', 'inactiveEmployees']) document.getElementById(id).textContent = '—';
            document.getElementById('employeesTableBody').innerHTML = '<tr><td colspan="7">Información no disponible. Use Actualizar.</td></tr>';
        }
        showToast('Error al cargar empleados', 'error');
        return false;
    } finally { updateEmployeeControls(); }
}

function updateEmployeeRutChoices() {
    const records = employeeReadState === 'ready' ? allEmployees : [];
    window.RutPicker?.set('employeeRut', records);
    const type = document.getElementById('filterType').value;
    window.RutPicker?.set('filterText', !type || type === 'rut' ? records : [], { onSelect: applyFilters, label: 'Buscar empleados por nombre, RUT o cargo' });
}

function updateEmployeeControls() {
    document.getElementById('newEmployeeBtn').disabled = employeeSaving || employeeReadState !== 'ready';
    document.getElementById('refreshEmployeesBtn').disabled = employeeSaving || employeeReadState === 'loading';
    document.getElementById('employeeForm').setAttribute('aria-busy', String(employeeSaving));
    AppAuth.applyPermissions();
}

function setEmployeeSaving(value) {
    employeeSaving = value;
    if (value) for (const control of document.querySelectorAll('#employeeModal input,#employeeModal select,#employeeModal button')) {
        employeeControlStates.set(control, control.disabled); control.disabled = true;
    }
    else { for (const [control, disabled] of employeeControlStates) control.disabled = disabled; employeeControlStates.clear(); }
    updateEmployeeControls();
    if (!value && document.getElementById('employeeModal').classList.contains('hidden')) restoreEmployeeFocus();
}

function restoreEmployeeFocus() {
    const target = employeeReturnFocus?.isConnected && !employeeReturnFocus.matches(':disabled') ? employeeReturnFocus : document.getElementById('newEmployeeBtn');
    if (!target.disabled) target.focus(); employeeReturnFocus = null;
}

function updateSummary() {
    const active = allEmployees.filter(e => e.status === 'activo').length;
    const license = allEmployees.filter(e => e.status === 'licencia').length;
    const inactive = allEmployees.filter(e => e.status === 'inactivo' || e.status === 'desvinculado').length;
    document.getElementById('totalEmployees').textContent = allEmployees.length;
    document.getElementById('activeEmployees').textContent = active;
    document.getElementById('licenseEmployees').textContent = license;
    document.getElementById('inactiveEmployees').textContent = inactive;
}

function renderTable() {
    const tbody = document.getElementById('employeesTableBody');
    if (filteredEmployees.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-gray-500">No hay empleados</td></tr>';
        document.getElementById('paginationInfo').textContent = 'Sin registros';
        return;
    }
    tbody.innerHTML = filteredEmployees.map(e => `
        <tr>
            <td class="px-4 py-3 font-medium">${escapeHtml(e.rut)}</td>
            <td class="px-4 py-3">${escapeHtml(e.full_name)}</td>
            <td class="px-4 py-3">${escapeHtml(e.position || '-')}</td>
            <td class="px-4 py-3 text-right">${formatMoney(e.salary || 0)}</td>
            <td class="px-4 py-3 text-center">${renderStatus(e.status)}</td>
            <td class="px-4 py-3 text-center">${formatDate(e.start_date)}</td>
            <td class="px-4 py-3 text-center">
                <div class="flex justify-center gap-2">
                    <button onclick="viewHistory(${jsArgument(e.rut)})" class="text-blue-500 hover:text-blue-700" title="Ver historial"><i class="bi bi-clock-history" aria-hidden="true"></i></button>
                    <button data-permission="staff.write" onclick="editEmployee(${jsArgument(e.rut)})" class="text-green-500 hover:text-green-700" title="Editar"><i class="bi bi-pencil-square" aria-hidden="true"></i></button>
                    <button data-permission="staff.write" onclick="deleteEmployee(${jsArgument(e.rut)})" class="text-red-500 hover:text-red-700" title="Eliminar"><i class="bi bi-trash" aria-hidden="true"></i></button>
                </div>
            </td>
        </tr>
    `).join('');
    document.getElementById('paginationInfo').textContent = `${filteredEmployees.length} registros`;
}

function renderStatus(status) {
    const colors = { activo: 'bg-green-100 text-green-800', licencia: 'bg-yellow-100 text-yellow-800', inactivo: 'bg-red-100 text-red-800', desvinculado: 'bg-gray-100 text-gray-800' };
    const labels = { activo: 'Activo', licencia: 'Licencia', inactivo: 'Inactivo', desvinculado: 'Desvinculado' };
    const actualStatus = status || 'activo';
    return `<span class="px-2 py-1 rounded-full text-xs font-semibold ${colors[actualStatus] || 'bg-gray-100'}">${labels[actualStatus] || escapeHtml(actualStatus)}</span>`;
}

function applyFilters() {
    const status = document.getElementById('filterStatus').value;
    const filterType = document.getElementById('filterType').value;
    const filterText = document.getElementById('filterText').value.toLowerCase().trim();
    filteredEmployees = allEmployees.filter(e => {
        if (status && e.status !== status) return false;
        if (filterText) {
            if (filterType === 'name' && !e.full_name?.toLowerCase().includes(filterText)) return false;
            if (filterType === 'rut' && !e.rut?.toLowerCase().includes(filterText)) return false;
            if (filterType === 'position' && !e.position?.toLowerCase().includes(filterText)) return false;
            if (!filterType && ![e.full_name, e.rut, e.position].some(value => (value || '').toLowerCase().includes(filterText))) return false;
        }
        return true;
    });
    renderTable();
}

function clearFilters() {
    document.getElementById('filterStatus').value = '';
    document.getElementById('filterType').value = '';
    document.getElementById('filterText').value = '';
    filteredEmployees = [...allEmployees]; renderTable();
}

async function handleEmployeeSubmit(e) {
    e.preventDefault();
    if (employeeSaving || window.EmployeeLabor?.busy || employeeReadState !== 'ready' || !AppAuth.can('staff.write') || document.getElementById('employeeModal').classList.contains('hidden')) return;
    const form = document.getElementById('employeeForm'); if (!form.reportValidity()) return;
    const editRut = form.dataset.editRut;
    const employee = {
        rut: document.getElementById('employeeRut').value,
        full_name: document.getElementById('employeeFullName').value,
        position: document.getElementById('employeePosition').value,
        salary: Number(document.getElementById('employeeSalary').value),
        phone: document.getElementById('employeePhone').value,
        email: document.getElementById('employeeEmail').value,
        start_date: document.getElementById('employeeStartDate').value,
        status: document.getElementById('employeeStatus')?.value || 'activo'
    };
    if (!Number.isSafeInteger(employee.salary) || employee.salary < 0) return showToast('El sueldo debe ser un monto entero no negativo', 'error');
    if (employee.status === 'desvinculado') {
        const termDate = document.getElementById('employeeTerminationDate');
        if (termDate && termDate.value) employee.termination_date = termDate.value;
    }
    const data = editRut ? Object.fromEntries(Object.entries(employee).filter(([field, value]) => (typeof value === 'string' ? value.trim() : value) !== (employeeOriginal[field] ?? ''))) : employee;
    setEmployeeSaving(true); AppAuth.beginWrite(); document.getElementById('employeeFormError').textContent = '';
    try {
        if (editRut) { if (Object.keys(data).length) await api.updateEmployee(editRut, data); }
        else await api.createEmployee(employee);
        const message = editRut ? 'Empleado actualizado' : 'Empleado creado exitosamente';
        finishEmployeeForm();
        const refreshed = await loadEmployees();
        document.getElementById('employeeOperationNotice').textContent = message + (refreshed ? '' : '. No se pudo refrescar el listado; use Actualizar sin registrarlo otra vez.');
        document.getElementById('employeeOperationNotice').hidden = false; showToast(message, 'success');
    } catch (error) {
        const message = (error.message || 'Error al guardar') + (error.outcomeUncertain ? ' No se pudo confirmar el resultado. Revise el listado antes de reintentar; no cambie el RUT para crear otra ficha.' : '');
        document.getElementById('employeeFormError').textContent = message; showToast(message, 'error');
    } finally { setEmployeeSaving(false); AppAuth.endWrite(); }
}

async function editEmployee(rut) {
    if (employeeSaving || window.EmployeeLabor?.busy || employeeReadState !== 'ready' || !AppAuth.can('staff.write')) return;
    const emp = allEmployees.find(e => e.rut === rut); if (!emp) return;
    employeeOriginal = { ...emp }; document.getElementById('employeeFormError').textContent = '';
    document.getElementById('employeeModalTitle').textContent = 'Editar Empleado';
    document.getElementById('employeeForm').dataset.editRut = rut;
    document.getElementById('employeeRut').value = emp.rut;
    document.getElementById('employeeFullName').value = emp.full_name;
    document.getElementById('employeePosition').value = emp.position || '';
    document.getElementById('employeeSalary').value = emp.salary ?? '';
    document.getElementById('employeePhone').value = emp.phone || '';
    document.getElementById('employeeEmail').value = emp.email || '';
    document.getElementById('employeeStartDate').value = emp.start_date || '';
    const statusEl = document.getElementById('employeeStatus'); if (statusEl) statusEl.value = emp.status || 'activo';
    handleStatusChange(emp.status || 'activo');
    if (emp.status === 'desvinculado' && emp.termination_date) { const termEl = document.getElementById('employeeTerminationDate'); if (termEl) termEl.value = emp.termination_date; }
    openModal('employeeModal');
}

async function deleteEmployee(rut) {
    if (employeeSaving || window.EmployeeLabor?.busy || employeeReadState !== 'ready' || employeeDeletes.has(rut) || !AppAuth.can('staff.write')) return;
    if (!confirm('¿Eliminar este empleado?')) return;
    employeeDeletes.add(rut); AppAuth.beginWrite();
    try { await api.deleteEmployee(rut); showToast('Empleado eliminado'); await loadEmployees(); }
    catch (error) { showToast(error.message || 'Error al eliminar', 'error'); }
    finally { employeeDeletes.delete(rut); AppAuth.endWrite(); }
}

async function viewHistory(rut) { return window.EmployeeLabor.open(rut); }

function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
    if (id === 'employeeModal') { employeeReturnFocus = document.activeElement; document.body.style.overflow = 'hidden'; document.getElementById('employeeRut').focus(); }
}

function closeModal(id) {
    if (id === 'contractsModal' && window.EmployeeLabor) return window.EmployeeLabor.closeHistory();
    if (id === 'employeeModal' && employeeSaving) return;
    document.getElementById(id).classList.add('hidden');
    if (id === 'employeeModal') finishEmployeeForm();
}

function finishEmployeeForm() {
    document.getElementById('employeeModal').classList.add('hidden');
    document.getElementById('employeeForm').reset(); employeeOriginal = null;
    delete document.getElementById('employeeForm').dataset.editRut;
    document.getElementById('terminationDateContainer').classList.add('hidden');
    document.getElementById('employeeTerminationDate').value = ''; document.getElementById('employeeTerminationDate').required = false;
    document.getElementById('employeeFormError').textContent = '';
    document.body.style.overflow = document.querySelector('.modal:not(.hidden)') ? 'hidden' : '';
    if (!employeeSaving) restoreEmployeeFocus();
}

function openEmployeeModal() {
    if (employeeSaving || window.EmployeeLabor?.busy || employeeReadState !== 'ready' || !AppAuth.can('staff.write')) return;
    closeModal('employeeModal'); document.getElementById('employeeModalTitle').textContent = 'Nuevo Empleado'; openModal('employeeModal');
}

window.openEmployeeModal = openEmployeeModal;
window.handleStatusChange = handleStatusChange;

function handleStatusChange(status) {
    const container = document.getElementById('terminationDateContainer'); document.getElementById('employeeTerminationDate').required = status === 'desvinculado';
    if (status === 'desvinculado') container.classList.remove('hidden');
    else { container.classList.add('hidden'); document.getElementById('employeeTerminationDate').value = ''; }
}

// Labor history and document workflows are owned by employee-labor.js.
function switchTab(tabName) {
    if (window.EmployeeLabor?.busy) return;
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.getElementById(`content-${tabName}`).classList.remove('hidden');
    document.querySelectorAll('.tab-btn').forEach(btn => { btn.classList.remove('border-blue-500', 'text-blue-600'); btn.classList.add('border-transparent', 'text-gray-500'); });
    document.getElementById(`tab-${tabName}`).classList.remove('border-transparent', 'text-gray-500');
    document.getElementById(`tab-${tabName}`).classList.add('border-blue-500', 'text-blue-600');
}
