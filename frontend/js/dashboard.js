// Both the home summary and dashboard render actual database values only.
const dashboardCharts = new Map();
let dashboardLoading = false;
document.addEventListener('DOMContentLoaded', initializeDashboard);

function initializeDashboard() {
    const year = document.getElementById('dashboardYear');
    const requestedYear = new URLSearchParams(location.search).get('year');
    if (year) year.value = /^\d{4}$/.test(requestedYear || '') && Number(requestedYear) >= 1900 && Number(requestedYear) <= 9998
        ? requestedYear : String(new Date().getFullYear());
    document.getElementById('dashboardFilters')?.addEventListener('submit', event => {
        event.preventDefault();
        void loadDashboardData();
    });
    void loadDashboardData();
}

function setDashboardStatus(message, state) {
    const status = document.getElementById('dashboardStatus');
    if (!status) return;
    status.textContent = message;
    status.dataset.state = state;
}

async function loadDashboardData() {
    if (dashboardLoading) return;
    const year = document.getElementById('dashboardYear');
    const targetYear = year ? Number(year.value) : new Date().getFullYear();
    if (!Number.isInteger(targetYear) || targetYear < 1900 || targetYear > 9998) {
        setDashboardStatus('Indique un año entre 1900 y 9998.', 'error');
        year?.reportValidity();
        return;
    }
    const refresh = document.getElementById('refreshDashboard');
    const content = document.getElementById('dashboardContent');
    dashboardLoading = true;
    if (refresh) { refresh.disabled = true; refresh.textContent = 'Actualizando...'; }
    if (year) year.disabled = true;
    content?.setAttribute('aria-busy', 'true');
    setDashboardStatus('Actualizando el resumen...', 'loading');
    try {
        await AppAuth.ready;
        if (!AppAuth.can('finance.read')) {
            setDashboardStatus('No fue posible verificar el acceso al resumen financiero.', 'error');
            return;
        }
        const [kpis, monthly, status, alerts, categories, debt] = await Promise.all([
            api.getDashboardKPIs(), api.getDashboardMonthly(targetYear),
            api.getDashboardChargeStatus(), document.getElementById('alertsList') ? api.getDashboardAlerts() : Promise.resolve({ data: [] }),
            api.getDashboardExpenses(), api.getDashboardDebt()
        ]);
        updateKPIs(kpis.data);
        renderAlerts(alerts.data);
        renderExpenseBreakdown(categories.data);
        if (year) {
            const route = new URL(location.href); route.searchParams.set('year', String(targetYear));
            history.replaceState(null, '', route.pathname + route.search + route.hash);
        }
        const selectedYear = document.getElementById('annualChartYear');
        if (selectedYear) selectedYear.textContent = String(targetYear);
        const period = document.getElementById('dashboardPeriod');
        if (period) period.textContent = `Mes de referencia de los indicadores: ${kpis.data.month}. La deuda es acumulada.`;
        const empty = document.getElementById('annualChartEmpty');
        if (empty) empty.hidden = monthly.data.income.some(value => value !== 0) || monthly.data.expense.some(value => value !== 0);
        document.getElementById('connectionNotice')?.remove();
        if (typeof Chart === 'undefined') {
            setDashboardStatus('Los datos se actualizaron, pero el módulo local de gráficos no está disponible.', 'warning');
            showToast('No se pudo cargar el módulo local de gráficos.', 'warning');
            return;
        }
        renderChart('incomeExpenseChart', 'bar', monthly.data.months, [
            { label: 'Ingresos', data: monthly.data.income, backgroundColor: '#10b981' },
            { label: 'Egresos pagados', data: monthly.data.expense, backgroundColor: '#ef4444' }
        ]);
        renderChart('paymentStatusChart', 'doughnut', status.data.labels, [{ data: status.data.data, backgroundColor: ['#fbbf24', '#3b82f6', '#10b981', '#ef4444'] }]);
        renderChart('expenseCategoryChart', 'bar', categories.data.map(row => row.name), [{ label: 'Egresos pagados', data: categories.data.map(row => row.total), backgroundColor: '#3b82f6' }]);
        renderChart('debtChart', 'doughnut', debt.data.labels, [{ data: debt.data.data, backgroundColor: ['#10b981', '#fbbf24', '#3b82f6', '#ef4444'] }]);
        setDashboardStatus(`Actualizado a las ${new Date().toLocaleTimeString('es-CL')}.`, 'ready');
    } catch (error) {
        setDashboardStatus('No se pudo actualizar el resumen. Los datos pueden estar desactualizados. Use Actualizar para volver a intentarlo.', 'error');
        showToast(error.message || 'No se pudo cargar el dashboard', 'error');
    } finally {
        dashboardLoading = false;
        if (refresh) { refresh.disabled = false; refresh.textContent = 'Actualizar'; }
        if (year) year.disabled = false;
        content?.setAttribute('aria-busy', 'false');
    }
}

function updateKPIs(kpis) {
    const money = value => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(value);
    const values = {
        monthIncome: money(kpis.totalIncome), monthlyIncome: money(kpis.totalIncome),
        monthExpenses: money(kpis.totalExpenses), monthlyExpenses: money(kpis.totalExpenses),
        totalDebt: money(kpis.totalDebt), totalProperties: kpis.totalProperties,
        monthlyBalance: money(kpis.balance), debtorCount: `${kpis.totalDebtors} ${kpis.totalDebtors === 1 ? 'unidad' : 'unidades'} en mora`,
        pendingPaymentsCount: kpis.pendingPayments,
        balanceLabel: kpis.balance >= 0 ? 'Saldo no negativo' : 'Déficit del mes'
    };
    for (const [id, value] of Object.entries(values)) {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    }
}

function renderChart(id, type, labels, datasets) {
    const canvas = document.getElementById(id);
    if (!canvas) return;
    dashboardCharts.get(id)?.destroy();
    dashboardCharts.set(id, new Chart(canvas, { type, data: { labels, datasets }, options: {
        responsive: true, maintainAspectRatio: false,
        ...(type === 'bar' ? { scales: { y: { beginAtZero: true } } } : {})
    } }));
}

function renderAlerts(alerts) {
    const container = document.getElementById('alertsList');
    if (!container) return;
    const count = document.getElementById('dashboardAlertsCount');
    if (count) { count.textContent = '(' + alerts.length + ')'; count.setAttribute('aria-label', alerts.length + (alerts.length === 1 ? ' alerta' : ' alertas')); }
    container.innerHTML = alerts.length ? alerts.map(alert => `<div class="p-3 border rounded-lg">
        <div class="font-medium">${escapeHtml(alert.title)}</div><p>${escapeHtml(alert.message)}</p>${alert.property?UnitStates.badges({unit_number:alert.property}):''}</div>`).join('')
        : '<p class="text-gray-500">No hay alertas</p>';
}

function renderExpenseBreakdown(categories) {
    const container = document.getElementById('expenseBreakdown');
    if (!container) return;
    container.innerHTML = categories.length ? categories.map(row => `<div class="flex justify-between p-3 bg-gray-50 rounded-lg">
        <span>${escapeHtml(row.name)}</span><strong>${escapeHtml(new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(row.total))}</strong></div>`).join('')
        : '<p class="text-gray-500">No hay egresos pagados este mes</p>';
}
