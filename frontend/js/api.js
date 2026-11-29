// API Service - Administrador Condominio
const API_BASE_URL = '/api';

class ApiService {
    constructor() {
        this.baseUrl = API_BASE_URL;
        this.writeFlights = new Map();
    }

    async request(endpoint, options = {}) {
        await AppAuth.ready;
        const method = (options.method || 'GET').toUpperCase();
        if (['GET', 'HEAD', 'OPTIONS'].includes(method) || options.body instanceof FormData) return this.performRequest(endpoint, options);
        const headers = new Headers(options.headers);
        const explicit = options.idempotencyKey || headers.get('Idempotency-Key') || '';
        const signature = JSON.stringify([AppAuth.user?.id, AppAuth.communityId, method, this.baseUrl + endpoint, this.canonicalBody(options.body), explicit]);
        if (this.writeFlights.has(signature)) return this.writeFlights.get(signature);
        const work = this.performWrite(endpoint, { ...options, method, headers }, explicit);
        this.writeFlights.set(signature, work);
        try { return await work; }
        finally { if (this.writeFlights.get(signature) === work) this.writeFlights.delete(signature); }
    }

    canonicalBody(body) {
        const ordered = value => Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object'
            ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
        try { return JSON.stringify(ordered(JSON.parse(body || 'null'))); } catch { return String(body || ''); }
    }

    async operationStorageKey(endpoint) {
        await AppAuth.ready;
        const operation = /^\/(?:portal\/)?payments\/?$/.test(endpoint) ? '/payments' : endpoint.replace(/\/$/, '');
        const scope = JSON.stringify([AppAuth.user?.id, AppAuth.communityId, this.baseUrl + operation]);
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
        const labor = /^\/employees\/[^/]+\/(contract-drafts|licenses|vacations)\/?$/.exec(endpoint);
        const family = /^\/arrears\/property\/[^/]+\/notifications\/?$/.test(endpoint) ? 'arrears-notification'
            : /^\/users\/?$/.test(endpoint) ? 'account' : /^\/users\/[^/]+\/reset-password\/?$/.test(endpoint) ? 'account-password-reset'
            : /^\/expenses\/?$/.test(endpoint) ? 'expense' : /^\/payslips\/generate\/?$/.test(endpoint) ? 'payslip-generation'
             : /^\/payslips\/?$/.test(endpoint) ? 'payslip' : /^\/certificates\/?$/.test(endpoint) ? 'certificate' : labor ? 'employee-' + labor[1] : 'payment';
        return 'condominio:' + family + '-operation:' + [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    }

    readOperationKey(storageKey) {
        try { return sessionStorage.getItem(storageKey); } catch { return null; }
    }

    async getOperationKey(endpoint) {
        const storageKey = await this.operationStorageKey(endpoint);
        const key = this.readOperationKey(storageKey) || crypto.randomUUID();
        this.persistOperationKey(storageKey, key);
        return key;
    }

    persistOperationKey(storageKey, key) {
        try {
            sessionStorage.setItem(storageKey, key);
            if (sessionStorage.getItem(storageKey) !== key) throw new Error('Operation key was not retained');
        } catch {
            throw new Error('No se pudo conservar la clave de este intento. Habilite el almacenamiento de sesión del navegador antes de continuar. No se envió esta solicitud de registro.');
        }
    }

    async acknowledgePaymentOperation(endpoint, key) {
        return this.acknowledgeOperation(endpoint, key);
    }

    async acknowledgeOperation(endpoint, key) {
        const storageKey = await this.operationStorageKey(endpoint);
        try {
            const stored = sessionStorage.getItem(storageKey);
            if (stored && stored !== key) return false;
            if (stored === key) sessionStorage.removeItem(storageKey);
            return sessionStorage.getItem(storageKey) === null;
        } catch { return false; }
    }

    async performWrite(endpoint, options, explicit) {
        const persistent = options.method === 'POST' && /^\/(?:(?:portal\/)?payments|expenses|payslips(?:\/generate)?|employees\/[^/]+\/(?:contract-drafts|licenses|vacations)|users(?:\/[^/]+\/reset-password)?|certificates)\/?$/.test(endpoint);
        const storageKey = persistent ? await this.operationStorageKey(endpoint) : null;
        const key = explicit || (storageKey && this.readOperationKey(storageKey)) || crypto.randomUUID();
        options.headers.set('Idempotency-Key', key);
        if (storageKey) this.persistOperationKey(storageKey, key);
        const clear = () => {
            if (!storageKey) return;
            try {
                if (this.readOperationKey(storageKey) === key) sessionStorage.removeItem(storageKey);
            } catch { /* No credentials or financial values are stored here. */ }
        };
        try { const result = await this.performRequest(endpoint, options); if (!options.deferOperationAcknowledgement) clear(); return result; }
        catch (error) {
            error.operationKey = key;
            // A validation/authorization error on this retry cannot prove that
            // an earlier request with this key did not already commit.
            throw error;
        }
    }

    async performRequest(endpoint, options = {}) {
        const url = `${this.baseUrl}${endpoint}`;
        const headers = new Headers(options.headers);
        if (!(options.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
        const config = {
            ...options,
            headers,
            signal: options.signal || AbortSignal.timeout(20000)
        };

        try {
            const response = await authenticatedFetch(url, config);
            const contentType = response.headers.get('content-type');

            // Si la respuesta no es JSON, mostrar el texto completo
            if (!contentType || !contentType.includes('application/json')) {
                throw new Error('El servidor no devolvió JSON. Abra la aplicación desde su servidor web.');
            }

            const data = await response.json();
            if (data.community_id && !AppAuth.isolationReady) await AppAuth.refreshCommunities();
            if (data.community_id && data.community_id !== AppAuth.communityId) throw new Error('Se rechazó una respuesta de otra comunidad');
            if (response.status === 503) showConnectionNotice(data.error);
            if (data.code === 'PASSWORD_CHANGE_REQUIRED') window.location.replace('/change-password.html');
            if (!response.ok || data.success === false) {
                const failure = new Error(data.error || 'Error en la petición');
                failure.responseStatus = response.status; failure.code = data.code;
                failure.outcomeUncertain = response.status >= 500 || ['IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_ARCHIVED'].includes(data.code);
                throw failure;
            }

            return data;
        } catch (error) {
            if (!error.responseStatus) error.outcomeUncertain = !['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase());
            if (error instanceof TypeError || error.name === 'TimeoutError') {
                showConnectionNotice('No se pudo conectar con el servidor. Verifique que la aplicación esté iniciada.');
            }
            throw error;
        }
    }

    // Owners
    getOwners() {
        return this.request('/owners');
    }
    getOwnerArchives() { return this.request('/owners/archives'); }
    getTenantArchives() { return this.request('/tenants/archives'); }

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

    getCommunity() { return this.request('/community'); }
    saveCommunity(data) { return this.request('/community', { method: 'PUT', body: JSON.stringify(data) }); }
    getCommunities() { return this.request('/communities'); }
    createCommunity(data) { return this.request('/communities', { method: 'POST', body: JSON.stringify(data) }); }
    updateCommunityRegistration(id, data) { return this.request(`/communities/${id}`, { method: 'PUT', body: JSON.stringify(data) }); }
    prepareCommunity(id) { return this.request(`/communities/${id}/prepare`, { method: 'POST', signal: AbortSignal.timeout(120000) }); }

    // Properties
    getProperties(includeInactive = false) {
        return this.request('/properties' + (includeInactive ? '?include_inactive=true' : ''));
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

    createPayment(data, idempotencyKey) {
        return this.request('/payments', {
            method: 'POST',
            body: JSON.stringify(data), idempotencyKey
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

    createPayslip(payslip, idempotencyKey) {
        return this.request('/payslips', {
            method: 'POST',
            body: JSON.stringify(payslip), ...(idempotencyKey ? { idempotencyKey } : {})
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

    generatePayslips(data, idempotencyKey) {
        return this.request('/payslips/generate', {
            method: 'POST',
            body: JSON.stringify(data), ...(idempotencyKey ? { idempotencyKey } : {})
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
        return this.request(`/charges/property/${encodeURIComponent(propertyId)}`);
    }

    getExpensesSummary() {
        return this.request('/expenses/summary');
    }

    getPayslipPdf(id) {
        return this.request(`/payslips/${id}/pdf`);
    }

    getDashboardExpenses() { return this.request('/dashboard/chart/expenses'); }
    getDashboardDebt() { return this.request('/dashboard/chart/debt'); }

    async uploadFile(file, folder, idempotencyKey) {
        await AppAuth.ready;
        window.DocumentStorage?.requireAvailable();
        const body = new FormData(); body.append('file', file); body.append('folder', folder);
        return this.request('/upload', { method: 'POST', body, ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}) });
    }

    async fileOperationKey(operation, file) {
        const content = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(byte => byte.toString(16).padStart(2, '0')).join('');
        const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([operation, content, file.name, file.type])))).slice(0, 16);
        bytes[6] = (bytes[6] & 15) | 128; bytes[8] = (bytes[8] & 63) | 128;
        const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
}

function showConnectionNotice(message) {
    let notice = document.getElementById('connectionNotice');
    if (!notice) {
        notice = document.createElement('div');
        notice.id = 'connectionNotice';
        notice.setAttribute('role', 'alert');
        notice.className = 'bg-red-100 text-red-800 border border-red-300 rounded p-4 m-4';
        document.body.prepend(notice);
    }
    notice.textContent = message;
}

const api = new ApiService();

// Global wrapper function for compatibility
async function apiRequest(endpoint, options) {
    return api.request(endpoint, options);
}
