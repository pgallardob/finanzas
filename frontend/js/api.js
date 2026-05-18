// API Service - Condominio Manager
const API_BASE_URL = 'http://localhost:3001/api';

class ApiService {
    constructor() {
        this.baseUrl = API_BASE_URL;
    }

    async request(endpoint, options = {}) {
        const url = `${this.baseUrl}${endpoint}`;
        console.log('🌐 API Request:', options.method || 'GET', url);
        console.log('📦 Request Body:', options.body);
        
        const config = {
            headers: {
                'Content-Type': 'application/json',
                ...options.headers
            },
            ...options
        };

        try {
            const response = await fetch(url, config);
            console.log('📥 Response Status:', response.status);
            
            const contentType = response.headers.get('content-type');
            console.log('📄 Content-Type:', contentType);
            
            // Si la respuesta no es JSON, mostrar el texto completo
            if (!contentType || !contentType.includes('application/json')) {
                const text = await response.text();
                console.error('❌ Respuesta no es JSON:', text.substring(0, 500));
                throw new Error('El servidor no devolvió JSON. ¿Está corriendo el backend en http://localhost:3000?');
            }
            
            const data = await response.json();
            console.log('✅ Response Data:', data);
            
            if (!response.ok) {
                throw new Error(data.error || 'Error en la petición');
            }
            
            return data;
        } catch (error) {
            console.error('❌ API Error:', error);
            throw error;
        }
    }

    // Owners
    getOwners() {
        return this.request('/owners');
    }

    getOwner(rut) {
        return this.request(`/owners/${rut}`);
    }

    createOwner(owner) {
        return this.request('/owners', {
            method: 'POST',
            body: JSON.stringify(owner)
        });
    }

    updateOwner(rut, owner) {
        return this.request(`/owners/${rut}`, {
            method: 'PUT',
            body: JSON.stringify(owner)
        });
    }

    deleteOwner(rut) {
        return this.request(`/owners/${rut}`, {
            method: 'DELETE'
        });
    }

    // Properties
    getProperties() {
        return this.request('/properties');
    }

    getProperty(id) {
        return this.request(`/properties/${id}`);
    }

    createProperty(property) {
        return this.request('/properties', {
            method: 'POST',
            body: JSON.stringify(property)
        });
    }

    updateProperty(id, property) {
        return this.request(`/properties/${id}`, {
            method: 'PUT',
            body: JSON.stringify(property)
        });
    }

    deleteProperty(id) {
        return this.request(`/properties/${id}`, {
            method: 'DELETE'
        });
    }

    // Tenants (Arrendatarios)
    getTenants() {
        return this.request('/tenants');
    }

    getTenant(rut) {
        return this.request(`/tenants/${rut}`);
    }

    createTenant(tenant) {
        return this.request('/tenants', {
            method: 'POST',
            body: JSON.stringify(tenant)
        });
    }

    updateTenant(rut, tenant) {
        return this.request(`/tenants/${rut}`, {
            method: 'PUT',
            body: JSON.stringify(tenant)
        });
    }

    deleteTenant(rut) {
        return this.request(`/tenants/${rut}`, {
            method: 'DELETE'
        });
    }

    // Charges (Cobros)
    getCharges() {
        return this.request('/charges');
    }

    getCharge(id) {
        return this.request(`/charges/${id}`);
    }

    createCharge(charge) {
        return this.request('/charges', {
            method: 'POST',
            body: JSON.stringify(charge)
        });
    }

    updateCharge(id, charge) {
        return this.request(`/charges/${id}`, {
            method: 'PUT',
            body: JSON.stringify(charge)
        });
    }

    deleteCharge(id) {
        return this.request(`/charges/${id}`, {
            method: 'DELETE'
        });
    }

    generateCharges(data) {
        return this.request('/charges/generate', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    }

    applyInterest(id, data) {
        return this.request(`/charges/${id}/interest`, {
            method: 'POST',
            body: JSON.stringify(data)
        });
    }

    getChargesSummary() {
        return this.request('/charges/summary');
    }

    // Payments (Pagos)
    getPayments() {
        return this.request('/payments');
    }

    getPayment(id) {
        return this.request(`/payments/${id}`);
    }

    createPayment(data) {
        return this.request('/payments', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    }

    updatePayment(id, payment) {
        return this.request(`/payments/${id}`, {
            method: 'PUT',
            body: JSON.stringify(payment)
        });
    }

    deletePayment(id) {
        return this.request(`/payments/${id}`, {
            method: 'DELETE'
        });
    }

    approvePayment(id) {
        return this.request(`/payments/${id}/approve`, {
            method: 'POST'
        });
    }

    rejectPayment(id, reason) {
        return this.request(`/payments/${id}/reject`, {
            method: 'POST',
            body: JSON.stringify({ reason })
        });
    }

    getPaymentsSummary() {
        return this.request('/payments/summary');
    }

    // Expenses (Egresos)
    getExpenses() {
        return this.request('/expenses');
    }

    getExpense(id) {
        return this.request(`/expenses/${id}`);
    }

    createExpense(expense) {
        return this.request('/expenses', {
            method: 'POST',
            body: JSON.stringify(expense)
        });
    }

    updateExpense(id, expense) {
        return this.request(`/expenses/${id}`, {
            method: 'PUT',
            body: JSON.stringify(expense)
        });
    }

    deleteExpense(id) {
        return this.request(`/expenses/${id}`, {
            method: 'DELETE'
        });
    }

    approveExpense(id) {
        return this.request(`/expenses/${id}/approve`, {
            method: 'POST'
        });
    }

    payExpense(id) {
        return this.request(`/expenses/${id}/pay`, {
            method: 'POST'
        });
    }

    // Providers (Proveedores)
    getProviders() {
        return this.request('/providers');
    }

    getProvider(rut) {
        return this.request(`/providers/${rut}`);
    }

    createProvider(provider) {
        return this.request('/providers', {
            method: 'POST',
            body: JSON.stringify(provider)
        });
    }

    updateProvider(rut, provider) {
        return this.request(`/providers/${rut}`, {
            method: 'PUT',
            body: JSON.stringify(provider)
        });
    }

    deleteProvider(rut) {
        return this.request(`/providers/${rut}`, {
            method: 'DELETE'
        });
    }

    // Employees (Empleados)
    getEmployees() {
        return this.request('/employees');
    }

    getEmployee(rut) {
        return this.request(`/employees/${rut}`);
    }

    createEmployee(employee) {
        return this.request('/employees', {
            method: 'POST',
            body: JSON.stringify(employee)
        });
    }

    updateEmployee(rut, employee) {
        return this.request(`/employees/${rut}`, {
            method: 'PUT',
            body: JSON.stringify(employee)
        });
    }

    deleteEmployee(rut) {
        return this.request(`/employees/${rut}`, {
            method: 'DELETE'
        });
    }

    getActiveEmployees() {
        return this.request('/employees/active');
    }

    createContract(rut, contract) {
        return this.request(`/employees/${rut}/contracts`, {
            method: 'POST',
            body: JSON.stringify(contract)
        });
    }

    // Payslips (Liquidaciones)
    getPayslips() {
        return this.request('/payslips');
    }

    getPayslipsByEmployee(employeeRut) {
        return this.request(`/payslips/employee/${employeeRut}`);
    }

    getPayslip(id) {
        return this.request(`/payslips/${id}`);
    }

    createPayslip(payslip) {
        return this.request('/payslips', {
            method: 'POST',
            body: JSON.stringify(payslip)
        });
    }

    updatePayslip(id, payslip) {
        return this.request(`/payslips/${id}`, {
            method: 'PUT',
            body: JSON.stringify(payslip)
        });
    }

    deletePayslip(id) {
        return this.request(`/payslips/${id}`, {
            method: 'DELETE'
        });
    }

    generatePayslips(data) {
        return this.request('/payslips/generate', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    }

    // Dashboard
    getDashboardKPIs() {
        return this.request('/dashboard/kpis');
    }

    getDashboardMonthly(year) {
        return this.request(`/dashboard/chart/monthly?year=${year}`);
    }

    getDashboardChargeStatus() {
        return this.request('/dashboard/chart/charges');
    }

    getDashboardActivity() {
        return this.request('/dashboard/activity');
    }

    getDashboardAlerts() {
        return this.request('/dashboard/alerts');
    }

    // Additional endpoints
    getChargesByProperty(propertyId) {
        return this.request(`/charges?property_id=${propertyId}`);
    }

    getExpensesSummary() {
        return this.request('/expenses/summary');
    }

    getPayslipPdf(id) {
        return this.request(`/payslips/${id}/pdf`);
    }
}

const api = new ApiService();

// Global wrapper function for compatibility
async function apiRequest(endpoint, options) {
    return api.request(endpoint, options);
}
