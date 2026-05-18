// Owners Module - Condominio Manager

let allOwners = [];
let filteredOwners = [];
let allTenants = [];
let filteredTenants = [];
let currentPage = 1;
const itemsPerPage = 5;
let currentTab = 'owners'; // 'owners' or 'tenants'
let allProperties = []; // Para almacenar propiedades y mostrar asignación

// Helper function to get property assigned to owner
function getOwnerProperty(owner) {
    console.log(`🔍 Buscando propiedad para RUT: ${owner.rut}`);
    console.log(`📦 Total propiedades cargadas: ${allProperties.length}`);
    console.log(`📋 Propiedades:`, allProperties.map(p => ({ id: p.id, unit: p.unit_number, owner: p.owner_rut })));
    const property = allProperties.find(p => p.owner_rut === owner.rut);
    console.log(`✅ Propiedad encontrada:`, property);
    return property ? property.unit_number : null;
}

// Load owners on page load
document.addEventListener('DOMContentLoaded', () => {
    loadOwners();
    loadTenants();
    
    // Form submit handlers
    document.getElementById('ownerForm').addEventListener('submit', handleFormSubmit);
    document.getElementById('tenantForm').addEventListener('submit', handleTenantFormSubmit);
    
    // Filter change handler
    document.getElementById('filterType').addEventListener('change', updateFilterFields);
});

// Update filter fields visibility based on selection
function updateFilterFields() {
    const filterType = document.getElementById('filterType').value;
    
    // Hide all filter containers
    document.getElementById('filterRutContainer').classList.add('hidden');
    document.getElementById('filterNameContainer').classList.add('hidden');
    document.getElementById('filterPropertyContainer').classList.add('hidden');
    
    // Show selected filter container
    if (filterType === 'rut') {
        document.getElementById('filterRutContainer').classList.remove('hidden');
    } else if (filterType === 'name') {
        document.getElementById('filterNameContainer').classList.remove('hidden');
    } else if (filterType === 'property') {
        document.getElementById('filterPropertyContainer').classList.remove('hidden');
    }
}

// Switch between Owners and Tenants tabs
function switchTab(tab) {
    currentTab = tab;
    currentPage = 1;
    
    // Update tab styles
    const tabOwners = document.getElementById('tabOwners');
    const tabTenants = document.getElementById('tabTenants');
    const btnNewOwner = document.getElementById('btnNewOwner');
    const btnNewTenant = document.getElementById('btnNewTenant');
    
    if (tab === 'owners') {
        tabOwners.className = 'px-6 py-3 font-medium text-blue-600 border-b-2 border-blue-600 bg-blue-50';
        tabTenants.className = 'px-6 py-3 font-medium text-gray-500 border-b-2 border-transparent hover:text-gray-700 hover:border-gray-300';
        btnNewOwner.classList.remove('hidden');
        btnNewTenant.classList.add('hidden');
        document.getElementById('pageTitle').textContent = 'Propietarios';
        document.getElementById('pageSubtitle').textContent = 'Administre los propietarios del condominio';
        filteredOwners = [...allOwners];
    } else {
        tabTenants.className = 'px-6 py-3 font-medium text-blue-600 border-b-2 border-blue-600 bg-blue-50';
        tabOwners.className = 'px-6 py-3 font-medium text-gray-500 border-b-2 border-transparent hover:text-gray-700 hover:border-gray-300';
        btnNewTenant.classList.remove('hidden');
        btnNewOwner.classList.add('hidden');
        document.getElementById('pageTitle').textContent = 'Arrendatarios';
        document.getElementById('pageSubtitle').textContent = 'Administre los arrendatarios del condominio';
        filteredTenants = [...allTenants];
    }
    
    // Clear filters
    document.getElementById('filterRut').value = '';
    document.getElementById('filterName').value = '';
    document.getElementById('filterProperty').value = '';
    
    renderTable();
    updatePaginationInfo();
}

// Load owners from API (real database)
async function loadOwners() {
    const tableBody = document.getElementById('ownersTableBody');
    try {
        console.log('📥 Cargando propietarios y propiedades desde API...');
        
        // Cargar propietarios y propiedades en paralelo
        const [ownersResponse, propertiesResponse] = await Promise.all([
            api.getOwners(),
            api.getProperties().catch((err) => {
                console.error('❌ Error cargando propiedades:', err);
                return { data: [] };
            })
        ]);
        
        allOwners = ownersResponse.data || [];
        allProperties = propertiesResponse.data || [];
        
        console.log('📊 Propiedades con owner_rut:', allProperties.filter(p => p.owner_rut).length);
        
        console.log('✅ Propietarios cargados:', allOwners.length);
        console.log('✅ Propiedades cargadas:', allProperties.length);
        
        if (currentTab === 'owners') {
            filteredOwners = [...allOwners];
            renderTable();
            updatePaginationInfo();
        }
    } catch (error) {
        console.error('❌ Error loading owners:', error);
        showToast('Error al cargar propietarios desde la base de datos', 'error');
        tableBody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-red-500">Error al conectar con la base de datos</td></tr>';
    }
}

// Load tenants from API (real database)
async function loadTenants() {
    const tableBody = document.getElementById('ownersTableBody');
    try {
        const response = await api.getTenants();
        allTenants = response.data || [];
        console.log('✅ Arrendatarios cargados:', allTenants.length, allTenants);
        if (currentTab === 'tenants') {
            filteredTenants = [...allTenants];
            renderTable();
            updatePaginationInfo();
        }
    } catch (error) {
        console.error('Error loading tenants:', error);
        showToast('Error al cargar arrendatarios desde la base de datos', 'error');
        tableBody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-red-500">Error al conectar con la base de datos</td></tr>';
    }
}

// Render table with pagination
function renderTable() {
    const tableBody = document.getElementById('ownersTableBody');
    const start = (currentPage - 1) * itemsPerPage;
    const end = start + itemsPerPage;
    
    if (currentTab === 'owners') {
        const pageData = filteredOwners.slice(start, end);
        
        if (pageData.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-gray-500">No hay registros</td></tr>';
            return;
        }
        
        tableBody.innerHTML = pageData.map(owner => `
            <tr>
                <td class="font-mono">${formatRut(owner.rut)}</td>
                <td class="font-semibold">${owner.full_name}</td>
                <td>${owner.email || '-'}</td>
                <td>${owner.phone || '-'}</td>
                <td>${getOwnerProperty(owner) || '-'}</td>
                <td>
                    <span class="badge ${owner.active ? 'badge-success' : 'badge-danger'}">
                        ${owner.active ? 'Activo' : 'Inactivo'}
                    </span>
                </td>
                <td>
                    <div class="flex gap-2">
                        <button onclick="editOwner('${owner.rut}')" class="text-blue-500 hover:text-blue-700" title="Editar">
                            <i class="bi bi-pencil-square text-lg"></i>
                        </button>
                        <button onclick="deleteOwner('${owner.rut}', '${owner.full_name}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                            <i class="bi bi-trash text-lg"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');
    } else {
        const pageData = filteredTenants.slice(start, end);
        
        if (pageData.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-gray-500">No hay registros</td></tr>';
            return;
        }
        
        tableBody.innerHTML = pageData.map(tenant => `
            <tr>
                <td class="font-mono">${formatRut(tenant.rut)}</td>
                <td class="font-semibold">${tenant.full_name}</td>
                <td>${tenant.email || '-'}</td>
                <td>${tenant.phone || '-'}</td>
                <td>${tenant.property_number || '-'}</td>
                <td>
                    <span class="badge ${tenant.active ? 'badge-success' : 'badge-danger'}">
                        ${tenant.status || (tenant.active ? 'Activo' : 'Inactivo')}
                    </span>
                </td>
                <td>
                    <div class="flex gap-2">
                        <button onclick="editTenant('${tenant.rut}')" class="text-blue-500 hover:text-blue-700" title="Editar">
                            <i class="bi bi-pencil-square text-lg"></i>
                        </button>
                        <button onclick="deleteTenant('${tenant.rut}', '${tenant.full_name}')" class="text-red-500 hover:text-red-700" title="Eliminar">
                            <i class="bi bi-trash text-lg"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');
    }
    
    renderPagination();
    updateTotalRecords();
}

// Render pagination controls
function renderPagination() {
    const container = document.getElementById('paginationContainer');
    const dataLength = currentTab === 'owners' ? filteredOwners.length : filteredTenants.length;
    const totalPages = Math.ceil(dataLength / itemsPerPage);
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    const pagination = createPagination(dataLength, itemsPerPage, currentPage, (page) => {
        currentPage = page;
        renderTable();
    });
    
    container.innerHTML = '';
    container.appendChild(pagination);
}

// Update pagination info text
function updatePaginationInfo() {
    const data = currentTab === 'owners' ? filteredOwners : filteredTenants;
    const start = (currentPage - 1) * itemsPerPage + 1;
    const end = Math.min(currentPage * itemsPerPage, data.length);
    const total = data.length;
    
    document.getElementById('paginationInfo').textContent = 
        total > 0 ? `Mostrando ${start}-${end} de ${total} registros` : 'Sin registros';
}

// Update total records count
function updateTotalRecords() {
    const data = currentTab === 'owners' ? filteredOwners : filteredTenants;
    document.getElementById('totalRecords').textContent = `${data.length} registros`;
}

// Normalize RUT for comparison (remove dots and dash)
function normalizeRut(rut) {
    return rut.toLowerCase().replace(/[.\-]/g, '');
}

// Apply filters
function applyFilters() {
    const filterType = document.getElementById('filterType').value;
    let filterValue = '';
    
    // Get value from the appropriate filter field
    if (filterType === 'rut') {
        filterValue = document.getElementById('filterRut').value;
    } else if (filterType === 'name') {
        filterValue = document.getElementById('filterName').value.toLowerCase();
    } else if (filterType === 'property') {
        filterValue = document.getElementById('filterProperty').value.toLowerCase();
    }
    
    const data = currentTab === 'owners' ? allOwners : allTenants;
    console.log('🔍 Aplicando filtro:', { currentTab, filterType, filterValue, totalData: data.length });
    
    if (!filterValue || !filterType) {
        if (currentTab === 'owners') {
            filteredOwners = [...allOwners];
        } else {
            filteredTenants = [...allTenants];
        }
    } else {
        // Normalize filter value for RUT
        const normalizedFilterValue = filterType === 'rut' ? normalizeRut(filterValue) : filterValue;
        
        if (currentTab === 'owners') {
            filteredOwners = allOwners.filter(owner => {
                switch (filterType) {
                    case 'rut':
                        const normalizedOwnerRut = owner.rut ? normalizeRut(owner.rut) : '';
                        return normalizedOwnerRut.includes(normalizedFilterValue);
                    case 'name':
                        return owner.full_name && owner.full_name.toLowerCase().includes(filterValue);
                    case 'property':
                        const propUnit = getOwnerProperty(owner);
                        return (propUnit || '').toLowerCase().includes(filterValue);
                    default:
                        const normRut = owner.rut ? normalizeRut(owner.rut) : '';
                        return normRut.includes(normalizedFilterValue) ||
                               (owner.full_name && owner.full_name.toLowerCase().includes(filterValue));
                }
            });
        } else {
            filteredTenants = allTenants.filter(tenant => {
                switch (filterType) {
                    case 'rut':
                        const normalizedTenantRut = tenant.rut ? normalizeRut(tenant.rut) : '';
                        return normalizedTenantRut.includes(normalizedFilterValue);
                    case 'name':
                        return tenant.full_name && tenant.full_name.toLowerCase().includes(filterValue);
                    case 'property':
                        return (tenant.property_number || '').toLowerCase().includes(filterValue);
                    default:
                        const normRut = tenant.rut ? normalizeRut(tenant.rut) : '';
                        return normRut.includes(normalizedFilterValue) ||
                               (tenant.full_name && tenant.full_name.toLowerCase().includes(filterValue));
                }
            });
        }
    }
    
    const resultCount = currentTab === 'owners' ? filteredOwners.length : filteredTenants.length;
    console.log('✅ Filtro aplicado:', { resultados: resultCount });
    
    currentPage = 1;
    renderTable();
    updatePaginationInfo();
}

// Clear filters
function clearFilters() {
    document.getElementById('filterType').value = '';
    document.getElementById('filterRut').value = '';
    document.getElementById('filterName').value = '';
    document.getElementById('filterProperty').value = '';
    
    // Hide all filter containers
    document.getElementById('filterRutContainer').classList.add('hidden');
    document.getElementById('filterNameContainer').classList.add('hidden');
    document.getElementById('filterPropertyContainer').classList.add('hidden');
    
    if (currentTab === 'owners') {
        filteredOwners = [...allOwners];
    } else {
        filteredTenants = [...allTenants];
    }
    currentPage = 1;
    renderTable();
    updatePaginationInfo();
}

// Export to Excel
function exportData() {
    const data = filteredOwners.map(owner => ({
        RUT: owner.rut,
        Nombre: owner.full_name,
        Email: owner.email || '',
        Telefono: owner.phone || '',
        Propiedad: getOwnerProperty(owner) || '',
        Estado: owner.active ? 'Activo' : 'Inactivo'
    }));
    exportToExcel(data, 'propietarios');
    showToast('Datos exportados correctamente');
}

// Print data - use browser print without opening new window
function printTableData() {
    // Create a hidden iframe for printing
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.bottom = '-1000px';
    iframe.style.width = '0';
    iframe.style.height = '0';
    document.body.appendChild(iframe);
    
    const printContent = `
        <html>
        <head>
            <title>Lista de Propietarios</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; }
                h1 { text-align: center; color: #333; }
                table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                th, td { padding: 10px; border: 1px solid #ddd; text-align: left; }
                th { background-color: #f5f5f5; font-weight: bold; }
                tr:nth-child(even) { background-color: #f9f9f9; }
                .badge { padding: 4px 8px; border-radius: 4px; font-size: 12px; }
                .badge-success { background-color: #d1fae5; color: #065f46; }
                .badge-danger { background-color: #fee2e2; color: #991b1b; }
            </style>
        </head>
        <body>
            <h1>Lista de Propietarios - Condominio Manager</h1>
            <p>Fecha: ${new Date().toLocaleDateString('es-CL')}</p>
            <table>
                <thead>
                    <tr>
                        <th>RUT</th>
                        <th>Nombre Completo</th>
                        <th>Email</th>
                        <th>Teléfono</th>
                        <th>Dirección</th>
                        <th>Estado</th>
                    </tr>
                </thead>
                <tbody>
                    ${filteredOwners.map(owner => `
                        <tr>
                            <td>${formatRut(owner.rut)}</td>
                            <td>${owner.full_name}</td>
                            <td>${owner.email || '-'}</td>
                            <td>${owner.phone || '-'}</td>
                            <td>${getOwnerProperty(owner) || '-'}</td>
                            <td><span class="badge ${owner.active ? 'badge-success' : 'badge-danger'}">${owner.active ? 'Activo' : 'Inactivo'}</span></td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </body>
        </html>
    `;
    
    iframe.contentWindow.document.open();
    iframe.contentWindow.document.write(printContent);
    iframe.contentWindow.document.close();
    
    iframe.onload = function() {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        setTimeout(() => {
            document.body.removeChild(iframe);
        }, 1000);
    };
}

// Handle owner form submit (create or update) - using real API
async function handleFormSubmit(e) {
    e.preventDefault();
    
    const ownerData = {
        rut: document.getElementById('ownerRut').value,
        full_name: document.getElementById('ownerName').value,
        email: document.getElementById('ownerEmail').value,
        phone: document.getElementById('ownerPhone').value,
        active: document.getElementById('ownerStatus').value === 'active'
    };
    
    const propertyNumber = document.getElementById('ownerPropertyNumber').value.trim();
    const originalRut = document.getElementById('ownerRutOriginal').value;
    
    console.log('🏠 N° de casa ingresado:', propertyNumber);
    
    try {
        if (originalRut) {
            // Update existing in database
            await api.updateOwner(originalRut, ownerData);
            showToast('Propietario actualizado correctamente en la base de datos');
        } else {
            // Create new in database
            await api.createOwner(ownerData);
            showToast('Propietario creado correctamente en la base de datos');
        }
        
        // Asignar propiedad si se especificó un número de casa
        if (propertyNumber) {
            try {
                // Recargar propiedades si no están cargadas
                if (allProperties.length === 0) {
                    const propResponse = await api.getProperties();
                    allProperties = propResponse.data || [];
                }
                
                // Buscar la propiedad por número de unidad (búsqueda flexible)
                const property = allProperties.find(p => {
                    const normalizedInput = propertyNumber.toLowerCase().trim();
                    const normalizedUnit = (p.unit_number || '').toLowerCase().trim();
                    return normalizedUnit === normalizedInput || 
                           normalizedUnit === normalizedInput.padStart(3, '0'); // 001 -> 1
                });
                if (property) {
                    // Actualizar la propiedad con el RUT del propietario
                    await api.updateProperty(property.id, {
                        ...property,
                        owner_rut: ownerData.rut
                    });
                    console.log(`✅ Propiedad ${propertyNumber} asignada a propietario ${ownerData.rut}`);
                    
                    // Actualizar allProperties localmente para reflejar el cambio inmediatamente
                    property.owner_rut = ownerData.rut;
                    
                    // Recargar propiedades explícitamente para asegurar sincronización
                    const refreshedProps = await api.getProperties();
                    allProperties = refreshedProps.data || [];
                    console.log('🔄 Propiedades recargadas después de asignación');
                } else {
                    console.warn(`⚠️ No se encontró propiedad con número ${propertyNumber}`);
                    showToast(`Advertencia: No se encontró la propiedad ${propertyNumber}`, 'warning');
                }
            } catch (propError) {
                console.error('Error asignando propiedad:', propError);
                showToast('Propietario guardado pero error al asignar propiedad', 'warning');
            }
        }
        
        closeModal('ownerModal');
        // Esperar un momento para que Supabase actualice los datos
        await new Promise(resolve => setTimeout(resolve, 500));
        await loadOwners(); // Reload from database
    } catch (error) {
        console.error('Error saving owner:', error);
        showToast(error.message || 'Error al guardar propietario en la base de datos', 'error');
    }
}

// Handle tenant form submit - using real API
async function handleTenantFormSubmit(e) {
    e.preventDefault();
    
    const tenantData = {
        rut: document.getElementById('tenantRut').value,
        full_name: document.getElementById('tenantName').value,
        phone: document.getElementById('tenantPhone').value,
        email: document.getElementById('tenantEmail').value,
        family_group: parseInt(document.getElementById('tenantFamilyGroup').value) || 1,
        property_number: document.getElementById('tenantPropertyNumber').value,
        status: document.getElementById('tenantStatus').value,
        active: true
    };
    
    const originalRut = document.getElementById('tenantRutOriginal').value;
    
    try {
        if (originalRut) {
            // Update existing in database
            await api.updateTenant(originalRut, tenantData);
            showToast('Arrendatario actualizado correctamente en la base de datos');
        } else {
            // Create new in database
            await api.createTenant(tenantData);
            showToast('Arrendatario creado correctamente en la base de datos');
        }
        
        closeModal('tenantModal');
        await loadTenants(); // Reload from database
    } catch (error) {
        console.error('Error saving tenant:', error);
        showToast(error.message || 'Error al guardar arrendatario en la base de datos', 'error');
    }
}

// Edit owner - open modal with data
function editOwner(rut) {
const owner = allOwners.find(o => o.rut === rut);
if (!owner) return;

    document.getElementById('modalTitle').textContent = 'Editar Propietario';
    document.getElementById('ownerRutOriginal').value = owner.rut;
    document.getElementById('ownerRut').value = owner.rut;
    document.getElementById('ownerName').value = owner.full_name;
    document.getElementById('ownerEmail').value = owner.email || '';
    document.getElementById('ownerPhone').value = owner.phone || '';
    document.getElementById('ownerStatus').value = owner.active !== false ? 'active' : 'inactive';
    
    // Buscar y cargar el número de propiedad asignada
    const property = allProperties.find(p => p.owner_rut === owner.rut);
    document.getElementById('ownerPropertyNumber').value = property ? property.unit_number : '';
    
    openModal('ownerModal');
}

// Edit tenant
function editTenant(rut) {
const tenant = allTenants.find(t => t.rut === rut);
if (!tenant) return;

document.getElementById('tenantModalTitle').textContent = 'Editar Arrendatario';
document.getElementById('tenantRutOriginal').value = tenant.rut;
document.getElementById('tenantRut').value = tenant.rut;
document.getElementById('tenantName').value = tenant.full_name;
document.getElementById('tenantEmail').value = tenant.email || '';
document.getElementById('tenantPhone').value = tenant.phone || '';
document.getElementById('tenantFamilyGroup').value = tenant.family_group || 1;
document.getElementById('tenantPropertyNumber').value = tenant.property_number || '';
document.getElementById('tenantStatus').value = tenant.status || 'activo';

openModal('tenantModal');
}

// Delete tenant - using real API
async function deleteTenant(rut, name) {
    if (!confirm(`¿Está seguro de eliminar al arrendatario ${name}?`)) return;
    
    try {
        // Soft delete in database
        await api.deleteTenant(rut);
        showToast('Arrendatario eliminado correctamente de la base de datos');
        await loadTenants(); // Reload from database
    } catch (error) {
        console.error('Error deleting tenant:', error);
        showToast(error.message || 'Error al eliminar arrendatario de la base de datos', 'error');
    }
}

// Delete owner - using real API
async function deleteOwner(rut, name) {
    if (!confirm(`¿Está seguro de eliminar al propietario ${name}?`)) return;

    try {
        // Soft delete in database
        await api.deleteOwner(rut);
        showToast('Propietario eliminado correctamente de la base de datos');
        await loadOwners(); // Reload from database
    } catch (error) {
        console.error('Error deleting owner:', error);
        showToast(error.message || 'Error al eliminar propietario de la base de datos', 'error');
    }
}

// Open modal for NEW owner
function openNewOwnerModal() {
    document.getElementById('modalTitle').textContent = 'Nuevo Propietario';
    document.getElementById('ownerForm').reset();
    document.getElementById('ownerRutOriginal').value = '';
    document.getElementById('ownerRut').readOnly = false;
    // Valores por defecto
    document.getElementById('ownerStatus').value = 'active';
    document.getElementById('ownerPropertyNumber').value = '';
    openModal('ownerModal');
}

// Open modal for NEW tenant  
function openNewTenantModal() {
    document.getElementById('tenantModalTitle').textContent = 'Nuevo Arrendatario';
    document.getElementById('tenantForm').reset();
    document.getElementById('tenantRutOriginal').value = '';
    document.getElementById('tenantRut').readOnly = false;
    openModal('tenantModal');
}
