// Properties Module - Condominio Manager

let allProperties = [];
let filteredProperties = [];
let allOwners = [];
let currentPage = 1;
const itemsPerPage = 5;

// Load properties on page load
document.addEventListener('DOMContentLoaded', async () => {
    console.log('🚀 Iniciando properties.js...');

    // Cargar propietarios PRIMERO, luego propiedades para evitar race condition
    await loadOwners();
    await loadProperties();

    // Form submit handler
    const form = document.getElementById('propertyForm');
    if (form) {
        form.addEventListener('submit', handleFormSubmit);
    }

    console.log('✅ properties.js inicializado');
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
    if (typeof showLoading === 'function') {
        showLoading(tableBody);
    } else {
        tableBody.innerHTML = '<tr><td colspan="5" class="text-center py-4">Cargando...</td></tr>';
    }
    
    try {
        console.log('📥 Cargando propiedades desde API...');
        const response = await api.getProperties();
        
        allProperties = response.data || [];
        console.log('✅ Propiedades cargadas:', allProperties.length);
        
        filteredProperties = [...allProperties];
        currentPage = 1;
        renderTable();
    } catch (error) {
        console.error('❌ Error al cargar propiedades:', error);
        if (typeof showToast === 'function') {
            showToast('Error al cargar propiedades', 'error');
        }
        tableBody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-red-500">Error al conectar con la base de datos</td></tr>';
    }
}

// Render table with pagination
function renderTable() {
    const tableBody = document.getElementById('propertiesTableBody');
    const start = (currentPage - 1) * itemsPerPage;
    const end = start + itemsPerPage;
    const pageData = filteredProperties.slice(start, end);
    
    if (pageData.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-gray-500">No hay propiedades</td></tr>';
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
            <td>
                <span class="badge ${prop.active ? 'badge-success' : 'badge-danger'}">
                    ${prop.active ? 'Activa' : 'Inactiva'}
                </span>
            </td>
            <td>
                <div class="flex gap-2">
                    <button type="button" onclick='editProperty("${prop.id}")' class="text-blue-500 hover:text-blue-700" title="Editar">
                        <i class="bi bi-pencil-square text-lg pointer-events-none"></i>
                    </button>
                    <button type="button" onclick='deleteProperty("${prop.id}", "${prop.unit_number}")' class="text-red-500 hover:text-red-700" title="Eliminar">
                        <i class="bi bi-trash text-lg pointer-events-none"></i>
                    </button>
                </div>
            </td>
        </tr>
    `}).join('');
    
    renderPagination();
    updateTotalRecords();
    updatePaginationInfo();
}

// Render pagination controls
function renderPagination() {
    const container = document.getElementById('paginationContainer');
    const totalPages = Math.ceil(filteredProperties.length / itemsPerPage);
    
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    // Crear controles de paginación manualmente
    let html = '<div class="flex justify-center gap-2 mt-4">';
    
    // Botón Anterior
    html += `<button onclick="changePage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''} 
             class="px-3 py-1 rounded ${currentPage === 1 ? 'bg-gray-300' : 'bg-blue-500 hover:bg-blue-600 text-white'}">←</button>`;
    
    // Números de página
    for (let i = 1; i <= totalPages; i++) {
        if (i === currentPage) {
            html += `<button class="px-3 py-1 rounded bg-blue-600 text-white font-bold">${i}</button>`;
        } else {
            html += `<button onclick="changePage(${i})" class="px-3 py-1 rounded bg-gray-200 hover:bg-gray-300">${i}</button>`;
        }
    }
    
    // Botón Siguiente
    html += `<button onclick="changePage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''} 
             class="px-3 py-1 rounded ${currentPage === totalPages ? 'bg-gray-300' : 'bg-blue-500 hover:bg-blue-600 text-white'}">→</button>`;
    
    html += '</div>';
    container.innerHTML = html;
}

// Update pagination info text
function updatePaginationInfo() {
    const start = (currentPage - 1) * itemsPerPage + 1;
    const end = Math.min(currentPage * itemsPerPage, filteredProperties.length);
    const total = filteredProperties.length;
    
    document.getElementById('paginationInfo').textContent = 
        total > 0 ? `Mostrando ${start}-${end} de ${total} registros` : 'Sin registros';
}

// Update total records display
function updateTotalRecords() {
    const total = filteredProperties.length;
    document.getElementById('totalRecords').textContent = `${total} registros`;
}

// Apply filters
function applyFilters() {
    const searchText = document.getElementById('filterText').value.toLowerCase().trim();
    
    if (!searchText) {
        filteredProperties = [...allProperties];
    } else {
        // Normalizar texto de búsqueda (quitar guiones y puntos)
        const normalizedSearch = searchText.replace(/[.-]/g, '');
        
        filteredProperties = allProperties.filter(prop => {
            const owner = allOwners.find(o => o.rut === prop.owner_rut);
            const ownerName = owner ? owner.full_name.toLowerCase() : '';
            const ownerRut = prop.owner_rut ? prop.owner_rut.toLowerCase() : '';
            const ownerRutNormalized = ownerRut.replace(/[.-]/g, '');
            const unitNumber = prop.unit_number ? prop.unit_number.toLowerCase() : '';
            
            // Buscar en N° Casa, Nombre o RUT (normalizado y original)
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
    currentPage = 1;
    renderTable();
    updatePaginationInfo();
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
    try {
        console.log('✏️ Editando propiedad ID:', id);
        
        const prop = allProperties.find(p => p.id === id);
        if (!prop) {
            console.error('❌ Propiedad no encontrada:', id);
            showToast('Propiedad no encontrada', 'error');
            return;
        }
        
        console.log('📋 Propiedad encontrada:', prop);
        
        // Asegurarnos de que los propietarios estén cargados
        if (allOwners.length === 0) {
            console.log('📥 Cargando propietarios...');
            await loadOwners();
        }
        
        document.getElementById('modalTitle').textContent = 'Editar Propiedad';
        document.getElementById('propertyId').value = prop.id;
        document.getElementById('unitNumber').value = prop.unit_number;
        document.getElementById('ownerRut').value = prop.owner_rut || '';
        
        // Actualizar nombre del propietario
        updateOwnerName();
        
        console.log('✅ Abriendo modal...');
        openModal('propertyModal');
    } catch (error) {
        console.error('❌ Error en editProperty:', error);
        showToast('Error al editar: ' + error.message, 'error');
    }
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
    try {
        console.log('🆕 Abriendo modal Nueva Propiedad...');
        
        // Cargar propietarios
        await loadOwners();
        
        // Configurar modal para nueva propiedad
        document.getElementById('modalTitle').textContent = 'Nueva Propiedad';
        document.getElementById('propertyForm').reset();
        document.getElementById('propertyId').value = '';
        document.getElementById('ownerName').value = '';
        
        console.log('✅ Modal configurado, abriendo...');
        openModal('propertyModal');
    } catch (error) {
        console.error('❌ Error en openPropertyModal:', error);
        showToast('Error al abrir modal: ' + error.message, 'error');
    }
}

// Modal functions
function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('active');
        console.log('✅ Modal abierto:', id);
    } else {
        console.error('❌ Modal no encontrado:', id);
        showToast('Error: Modal no encontrado', 'error');
    }
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.classList.remove('active');
        modal.classList.add('hidden');
    }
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

// Change page with bounds validation
function changePage(page) {
    const totalPages = Math.ceil(filteredProperties.length / itemsPerPage);

    // Validar límites
    if (page < 1) page = 1;
    if (page > totalPages) page = totalPages;

    currentPage = page;
    renderTable();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Format RUT
function formatRut(rut) {
    if (!rut) return '';
    return rut;
}

// Expose functions to global scope for onclick handlers
window.openPropertyModal = openPropertyModal;
window.editProperty = editProperty;
window.deleteProperty = deleteProperty;
window.openModal = openModal;
window.closeModal = closeModal;
window.clearFilters = clearFilters;
window.exportData = exportData;
window.printData = printData;
window.changePage = changePage;
