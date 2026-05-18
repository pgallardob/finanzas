// Properties Module - Condominio Manager

let allProperties = [];
let filteredProperties = [];
let allOwners = [];
let currentPage = 1;
const itemsPerPage = 5;

// Load properties on page load
document.addEventListener('DOMContentLoaded', async () => {
    await loadOwners();  // Esperar a que carguen los propietarios primero
    await loadProperties();  // Luego cargar propiedades
    
    // Form submit handler
    document.getElementById('propertyForm').addEventListener('submit', handleFormSubmit);
});

// Load owners for autocomplete
async function loadOwners() {
    try {
        console.log('ðŸ“¥ Cargando propietarios desde API...');
        const response = await api.getOwners();
        allOwners = response.data || [];
        console.log('âœ… Propietarios cargados:', allOwners.length);
    } catch (error) {
        console.error('âŒ Error loading owners:', error);
    }
}

// Update owner name display when RUT is typed
function updateOwnerName() {
    const rut = document.getElementById('ownerRut').value.trim();
    const nameInput = document.getElementById('ownerName');
    
    // Buscar propietario existente por RUT
    const owner = allOwners.find(o => o.rut === rut);
    
    if (owner) {
        // Si existe, autocompletar el nombre
        nameInput.value = owner.full_name;
    }
    // Si no existe, dejar el campo para que el usuario lo complete manualmente
}

// Load all properties from API
async function loadProperties() {
    const tableBody = document.getElementById('propertiesTableBody');
    showLoading(tableBody);
    
    try {
        // Cargar propiedades y propietarios en paralelo
        console.log('ðŸ“¥ Cargando propiedades y propietarios desde API...');
        const [propResponse, ownersResponse] = await Promise.all([
            api.getProperties(),
            api.getOwners()
        ]);
        
        allProperties = propResponse.data || [];
        allOwners = ownersResponse.data || [];
        
        console.log('âœ… Propiedades cargadas:', allProperties.length);
        console.log('âœ… Propietarios cargados:', allOwners.length);
        
        filteredProperties = [...allProperties];
        renderTable();
        updatePaginationInfo();
    } catch (error) {
        console.error('âŒ Error al cargar propiedades:', error);
        showToast('Error al cargar propiedades', 'error');
        tableBody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-red-500">Error al conectar con la base de datos</td></tr>';
    }
}

// Render table with pagination
function renderTable() {
    const tableBody = document.getElementById('propertiesTableBody');
    const start = (currentPage - 1) * itemsPerPage;
    const end = start + itemsPerPage;
    const pageData = filteredProperties.slice(start, end);
    
    if (pageData.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-gray-500">No hay propiedades</td></tr>';
        return;
    }
    
    tableBody.innerHTML = pageData.map(prop => {
        // Usar el objeto owners que incluye la API, o buscar en allOwners como fallback
        const ownerFromAPI = prop.owners;
        const ownerFromList = allOwners.find(o => o.rut === prop.owner_rut);
        const ownerName = ownerFromAPI?.full_name || ownerFromList?.full_name || prop.owner_name || '-';
        
        return `
        <tr data-id="${prop.id}">
            <td class="font-semibold">${prop.unit_number}</td>
            <td>${formatRut(prop.owner_rut) || '-'}</td>
            <td>${ownerName}</td>
                </span>
            </td>
            <td>
                <div class="flex gap-2">
                    <button onclick="editProperty(&quot;${prop.id}&quot;)" class="text-blue-500 hover:text-blue-700" title="Editar">
                        <i class="bi bi-pencil-square text-lg"></i>
                    </button>
                    <button onclick="deleteProperty(&quot;${prop.id}&quot;, &quot;${prop.unit_number}&quot;)" class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash text-lg"></i>
                    </button>
                </div>
            </td>
        </tr>
    `}).join('');
    
    renderPagination();
    updateTotalRecords();
}

// Render pagination controls
function renderPagination() {
    const container = document.getElementById('paginationContainer');
    const totalPages = Math.ceil(filteredProperties.length / itemsPerPage);
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    const pagination = createPagination(filteredProperties.length, itemsPerPage, currentPage, (page) => {
        currentPage = page;
        renderTable();
    });
    
    container.innerHTML = '';
    container.appendChild(pagination);
}

// Update pagination info text
function updatePaginationInfo() {
    const start = (currentPage - 1) * itemsPerPage + 1;
    const end = Math.min(currentPage * itemsPerPage, filteredProperties.length);
    const total = filteredProperties.length;
    
    document.getElementById('paginationInfo').textContent = 
        total > 0 ? `Mostrando ${start}-${end} de ${total} registros` : 'Sin registros';
}

// Update total records count
function updateTotalRecords() {
    document.getElementById('totalRecords').textContent = `${filteredProperties.length} registros`;
}

// Apply filters - busca en NÂ° Casa, Nombre o RUT
function applyFilters() {
    const searchText = document.getElementById('filterText').value.toLowerCase().trim();
    
    if (!searchText) {
        filteredProperties = [...allProperties];
    } else {
        // Normalizar texto de bÃºsqueda (quitar guiones y puntos)
        const normalizedSearch = searchText.replace(/[.-]/g, '');
        
        filteredProperties = allProperties.filter(prop => {
            const owner = allOwners.find(o => o.rut === prop.owner_rut);
            const ownerName = owner ? owner.full_name.toLowerCase() : '';
            const ownerRut = prop.owner_rut ? prop.owner_rut.toLowerCase() : '';
            const ownerRutNormalized = ownerRut.replace(/[.-]/g, '');
            const unitNumber = prop.unit_number ? prop.unit_number.toLowerCase() : '';
            
            // Buscar en NÂ° Casa, Nombre o RUT (normalizado y original)
            return unitNumber.includes(searchText) ||
                   ownerName.includes(searchText) ||
                   ownerRut.includes(searchText) ||
                   ownerRutNormalized.includes(normalizedSearch);
        });
    }
    
    currentPage = 1;
    renderTable();
    updatePaginationInfo();
}

// Clear filters
function clearFilters() {
    document.getElementById('filterText').value = '';
    filteredProperties = [...allProperties];
    renderTable();
    updatePaginationInfo();
}

// Export to Excel
function exportData() {
    const data = filteredProperties.map(prop => ({
        Casa: prop.unit_number,
        Propietario: prop.owner_name || '',
        RUT: prop.owner_rut || '',
        Estado: prop.active ? 'Activa' : 'Inactiva'
    }));
    exportToExcel(data, 'propiedades');
    showToast('Datos exportados correctamente');
}

// Print data
function printData() {
    printTable('propertiesTable', 'Lista de Propiedades');
}

// Handle form submit (create or update)
async function handleFormSubmit(e) {
    e.preventDefault();
    
    const rut = document.getElementById('ownerRut').value.trim();
    const ownerName = document.getElementById('ownerName').value.trim();
    
    if (!rut || !ownerName) {
        showToast('RUT y Nombre del propietario son obligatorios', 'error');
        return;
    }
    
    try {
        // Verificar si el propietario existe
        let owner = allOwners.find(o => o.rut === rut);
        
        if (!owner) {
            // Crear propietario nuevo
            const ownerData = {
                rut: rut,
                full_name: ownerName,
                email: '',
                phone: '',
                address: '',
                active: true
            };
            await api.createOwner(ownerData);
            showToast('Nuevo propietario creado correctamente');
            
            // Recargar lista de propietarios
            await loadOwners();
        }
        
        const propertyData = {
            unit_number: document.getElementById('unitNumber').value,
            owner_rut: rut || null
        };
        
        const propertyId = document.getElementById('propertyId').value;
        
        if (propertyId) {
            // Update existing
            await api.updateProperty(propertyId, propertyData);
            showToast('Propiedad actualizada correctamente');
        } else {
            // Create new
            await api.createProperty(propertyData);
            showToast('Propiedad creada correctamente');
        }
        
        closeModal('propertyModal');
        loadProperties();
    } catch (error) {
        showToast(error.message || 'Error al guardar propiedad', 'error');
    }
}

// Edit property - open modal with data
async function editProperty(id) {
    const prop = allProperties.find(p => p.id === id);
    if (!prop) return;
    
    // Asegurarnos de que los propietarios estÃ©n cargados antes de abrir el modal
    if (allOwners.length === 0) {
        await loadOwners();
    }
    
    document.getElementById('modalTitle').textContent = 'Editar Propiedad';
    document.getElementById('propertyId').value = prop.id;
    document.getElementById('unitNumber').value = prop.unit_number;
    document.getElementById('ownerRut').value = prop.owner_rut || '';
    
    // Actualizar nombre del propietario
    updateOwnerName();
    
    openModal('propertyModal');
}

// Delete property
async function deleteProperty(id, unitNumber) {
    if (!confirm(`Â¿EstÃ¡ seguro de eliminar la propiedad ${unitNumber}?`)) return;
    
    try {
        await api.deleteProperty(id);
        showToast('Propiedad eliminada correctamente');
        loadProperties();
    } catch (error) {
        showToast(error.message || 'Error al eliminar propiedad', 'error');
    }
}

// Open property modal - loads owners first
async function openPropertyModal() {
    // Cargar propietarios
    await loadOwners();
    
    // Configurar modal para nueva propiedad
    document.getElementById('modalTitle').textContent = 'Nueva Propiedad';
    document.getElementById('propertyForm').reset();
    document.getElementById('propertyId').value = '';
    document.getElementById('ownerName').value = '';
    
    openModal('propertyModal');
}

// Modal functions
function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
}

