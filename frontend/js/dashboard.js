// Dashboard Module - Conectado a API

let incomeExpenseChart = null;
let statusChart = null;
let expenseCategoryChart = null;
let debtChart = null;

// Utility function (formatMoney no está en utils.js)
function formatMoney(amount) {
    return '$' + (amount || 0).toLocaleString('es-CL');
}

document.addEventListener('DOMContentLoaded', () => {
    // Esperar a que el DOM esté completamente renderizado
    requestAnimationFrame(() => {
        setTimeout(() => {
            loadDashboardData();
        }, 100);
    });
});

async function loadDashboardData() {
    try {
        const year = new Date().getFullYear();
        console.log('📊 Cargando dashboard data...');
        
        const [kpisRes, monthlyRes, statusRes, alertsRes] = await Promise.all([
            api.getDashboardKPIs(),
            api.getDashboardMonthly(year),
            api.getDashboardChargeStatus(),
            api.getDashboardAlerts()
        ]);
        
        console.log('✅ KPIs:', kpisRes);
        console.log('✅ Monthly:', monthlyRes);
        console.log('✅ Status:', statusRes);
        console.log('✅ Alerts:', alertsRes);
        
        // Extraer datos - puede venir como res.data o directamente
        const kpisData = kpisRes.data || kpisRes;
        const monthlyData = monthlyRes.data || monthlyRes;
        const statusData = statusRes.data || statusRes;
        const alertsData = alertsRes.data || alertsRes;
        
        console.log('📦 Datos extraídos - Monthly:', monthlyData);
        console.log('📦 Datos extraídos - Status:', statusData);
        
        updateKPIs(kpisData);
        initCharts(monthlyData, statusData);
        renderAlerts(alertsData);
    } catch (error) {
        console.error('❌ Error cargando dashboard:', error);
        console.error('Stack:', error.stack);
    }
}

function updateKPIs(kpis) {
    if (!kpis) return;
    const monthIncome = document.getElementById('monthIncome');
    const monthExpenses = document.getElementById('monthExpenses');
    const totalDebt = document.getElementById('totalDebt');
    const totalProperties = document.getElementById('totalProperties');
    
    if (monthIncome) monthIncome.textContent = formatMoney(kpis.month_income || 0);
    if (monthExpenses) monthExpenses.textContent = formatMoney(kpis.month_expenses || 0);
    if (totalDebt) totalDebt.textContent = formatMoney(kpis.total_debt || 0);
    if (totalProperties) totalProperties.textContent = kpis.total_properties || 0;
}

function initCharts(monthlyData, statusData) {
    initIncomeExpenseChart(monthlyData);
    initStatusChart(statusData);
    initExpenseCategoryChart();
    initDebtChart();
}

function initIncomeExpenseChart(data) {
    const ctx = document.getElementById('incomeExpenseChart');
    if (!ctx) {
        console.warn('Canvas incomeExpenseChart no encontrado');
        return;
    }
    
    console.log('📊 Iniciando IncomeExpenseChart con datos:', data);
    
    // Verificar que Chart esté disponible
    if (typeof Chart === 'undefined') {
        console.error('Chart.js no está cargado');
        return;
    }
    
    // Destruir gráfico anterior si existe
    if (incomeExpenseChart) {
        incomeExpenseChart.destroy();
    }
    
    // Crear primero con datos vacíos (para que el canvas tenga dimensiones)
    try {
        incomeExpenseChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun'],
                datasets: [
                    {
                        label: 'Ingresos',
                        data: [0, 0, 0, 0, 0, 0],
                        backgroundColor: 'rgba(16, 185, 129, 0.8)',
                        borderColor: 'rgb(16, 185, 129)',
                        borderWidth: 1
                    },
                    {
                        label: 'Egresos',
                        data: [0, 0, 0, 0, 0, 0],
                        backgroundColor: 'rgba(239, 68, 68, 0.8)',
                        borderColor: 'rgb(239, 68, 68)',
                        borderWidth: 1
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'top' } },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: { callback: v => '$' + v.toLocaleString('es-CL') }
                    }
                }
            }
        });
        console.log('✅ IncomeExpenseChart creado vacío');
        
        // Ahora actualizar con datos reales si existen
        if (data && data.months && data.income && data.expense) {
            incomeExpenseChart.data.labels = data.months;
            incomeExpenseChart.data.datasets[0].data = data.income;
            incomeExpenseChart.data.datasets[1].data = data.expense;
            incomeExpenseChart.update();
            console.log('✅ IncomeExpenseChart actualizado con datos reales');
        }
    } catch (error) {
        console.error('❌ Error creando IncomeExpenseChart:', error);
    }
}

function initStatusChart(data) {
    const ctx = document.getElementById('paymentStatusChart');
    if (!ctx) {
        console.warn('Canvas paymentStatusChart no encontrado');
        return;
    }
    
    console.log('📊 Iniciando StatusChart con datos:', data);
    
    // Verificar que Chart esté disponible
    if (typeof Chart === 'undefined') {
        console.error('Chart.js no está cargado');
        return;
    }
    
    if (statusChart) {
        statusChart.destroy();
    }
    
    // Crear primero vacío (para que el canvas tenga dimensiones)
    try {
        statusChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['Pendiente', 'Parcial', 'Pagado', 'Vencido'],
                datasets: [{
                    data: [0, 0, 0, 0],
                    backgroundColor: [
                        'rgba(251, 191, 36, 0.8)',
                        'rgba(59, 130, 246, 0.8)',
                        'rgba(16, 185, 129, 0.8)',
                        'rgba(239, 68, 68, 0.8)'
                    ]
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false
            }
        });
        console.log('✅ StatusChart creado vacío');
        
        // Ahora actualizar con datos reales si existen
        if (data && data.labels && data.data) {
            statusChart.data.labels = data.labels;
            statusChart.data.datasets[0].data = data.data;
            statusChart.update();
            console.log('✅ StatusChart actualizado con datos reales');
        }
    } catch (error) {
        console.error('❌ Error creando StatusChart:', error);
    }
}

function renderAlerts(alerts) {
    const container = document.getElementById('alertsList');
    if (!container) return;
    
    if (!alerts || alerts.length === 0) {
        container.innerHTML = '<div class="text-gray-500 text-center py-4">No hay alertas</div>';
        return;
    }
    
    container.innerHTML = alerts.map(a => `
        <div class="flex items-center gap-3 p-3 border rounded-lg ${a.type === 'error' ? 'bg-red-50 border-red-200' : a.type === 'warning' ? 'bg-yellow-50 border-yellow-200' : 'bg-blue-50 border-blue-200'}">
            <i class="bi ${a.type === 'error' ? 'bi-exclamation-triangle text-red-500' : a.type === 'warning' ? 'bi-exclamation-circle text-yellow-500' : 'bi-info-circle text-blue-500'}"></i>
            <div class="flex-1">
                <div class="font-medium">${a.title}</div>
                <div class="text-sm text-gray-600">${a.message}</div>
            </div>
        </div>
    `).join('');
}

function initExpenseCategoryChart() {
    const ctx = document.getElementById('expenseCategoryChart');
    if (!ctx) {
        console.warn('Canvas expenseCategoryChart no encontrado');
        return;
    }
    
    if (expenseCategoryChart) expenseCategoryChart.destroy();
    
    expenseCategoryChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Mantención', 'Servicios', 'Seguridad', 'Limpieza', 'Otros'],
            datasets: [{
                label: 'Gastos',
                data: [320000, 280000, 450000, 180000, 120000],
                backgroundColor: [
                    'rgba(59, 130, 246, 0.8)',
                    'rgba(16, 185, 129, 0.8)',
                    'rgba(239, 68, 68, 0.8)',
                    'rgba(251, 191, 36, 0.8)',
                    'rgba(139, 92, 246, 0.8)'
                ]
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false
        }
    });
}

function initDebtChart() {
    const ctx = document.getElementById('debtChart');
    if (!ctx) {
        console.warn('Canvas debtChart no encontrado');
        return;
    }
    
    if (debtChart) debtChart.destroy();
    
    debtChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['Al día', '1-30 días', '31-60 días', '60+ días'],
            datasets: [{
                data: [16, 4, 2, 2],
                backgroundColor: [
                    'rgba(16, 185, 129, 0.8)',
                    'rgba(251, 191, 36, 0.8)',
                    'rgba(59, 130, 246, 0.8)',
                    'rgba(239, 68, 68, 0.8)'
                ]
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false
        }
    });
}
