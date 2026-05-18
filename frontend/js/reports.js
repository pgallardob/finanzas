// Reports Module

document.addEventListener('DOMContentLoaded', () => {
    const today = new Date();
    const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
    
    document.getElementById('dateFrom').value = firstDay.toISOString().split('T')[0];
    document.getElementById('dateTo').value = today.toISOString().split('T')[0];
    
    generateReport();
});

async function generateReport() {
    const type = document.getElementById('reportType').value;
    const from = document.getElementById('dateFrom').value;
    const to = document.getElementById('dateTo').value;
    
    if (!from || !to) {
        showToast('Seleccione fechas válidas', 'error');
        return;
    }
    
    const titles = {
        income: 'Reporte de Ingresos',
        expenses: 'Reporte de Egresos',
        debt: 'Reporte de Morosidad',
        charges: 'Reporte de Cobros',
        payments: 'Reporte de Pagos',
        balance: 'Balance General'
    };
    
    document.getElementById('reportTitle').textContent = titles[type];
    document.getElementById('reportPeriod').textContent = `${formatDate(from)} - ${formatDate(to)}`;
    
    try {
        let data = [];
        
        switch (type) {
            case 'income':
            case 'payments':
                const paymentsRes = await api.getPayments();
                data = (paymentsRes.data || []).filter(p => 
                    p.payment_date >= from && p.payment_date <= to && p.status === 'approved'
                );
                renderPaymentReport(data);
                break;
                
            case 'expenses':
                const expensesRes = await api.getExpenses();
                data = (expensesRes.data || []).filter(e => 
                    e.expense_date >= from && e.expense_date <= to
                );
                renderExpenseReport(data);
                break;
                
            case 'charges':
                const chargesRes = await api.getCharges();
                data = (chargesRes.data || []).filter(c => 
                    c.period >= from && c.period <= to + '-31'
                );
                renderChargeReport(data);
                break;
                
            case 'debt':
                const allCharges = await api.getCharges();
                data = (allCharges.data || []).filter(c => 
                    (c.status === 'pending' || c.status === 'overdue') && c.due_date <= to
                );
                renderDebtReport(data);
                break;
                
            case 'balance':
                await generateBalanceReport(from, to);
                return;
        }
        
        updateTotal(data, type);
    } catch (error) {
        showToast('Error al generar reporte', 'error');
        console.error(error);
    }
}

function renderPaymentReport(data) {
    setHeaders(['Fecha', 'Propiedad', 'Propietario', 'Monto']);
    const tbody = document.getElementById('reportBody');
    
    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-gray-500">No hay datos</td></tr>';
        return;
    }
    
    tbody.innerHTML = data.map(p => `
        <tr>
            <td class="px-4 py-3">${formatDate(p.payment_date)}</td>
            <td class="px-4 py-3">${p.properties?.unit_number || '-'}</td>
            <td class="px-4 py-3">${p.properties?.owners?.full_name || '-'}</td>
            <td class="px-4 py-3 text-right font-semibold text-green-600">${formatMoney(p.amount)}</td>
        </tr>
    `).join('');
}

function renderExpenseReport(data) {
    setHeaders(['Fecha', 'Proveedor', 'Categoría', 'Monto']);
    const tbody = document.getElementById('reportBody');
    
    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-gray-500">No hay datos</td></tr>';
        return;
    }
    
    tbody.innerHTML = data.map(e => `
        <tr>
            <td class="px-4 py-3">${formatDate(e.expense_date)}</td>
            <td class="px-4 py-3">${e.providers?.name || e.provider_rut || '-'}</td>
            <td class="px-4 py-3">${e.expense_categories?.name || '-'}</td>
            <td class="px-4 py-3 text-right font-semibold text-red-600">${formatMoney(e.amount)}</td>
        </tr>
    `).join('');
}

function renderChargeReport(data) {
    setHeaders(['Período', 'Propiedad', 'Concepto', 'Monto']);
    const tbody = document.getElementById('reportBody');
    
    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-gray-500">No hay datos</td></tr>';
        return;
    }
    
    tbody.innerHTML = data.map(c => `
        <tr>
            <td class="px-4 py-3">${formatPeriod(c.period)}</td>
            <td class="px-4 py-3">${c.properties?.unit_number || '-'}</td>
            <td class="px-4 py-3">${c.concept || 'Gasto común'}</td>
            <td class="px-4 py-3 text-right font-semibold">${formatMoney(c.total)}</td>
        </tr>
    `).join('');
}

function renderDebtReport(data) {
    setHeaders(['Propiedad', 'Propietario', 'Vencimiento', 'Deuda']);
    const tbody = document.getElementById('reportBody');
    
    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-gray-500">No hay morosidad</td></tr>';
        return;
    }
    
    tbody.innerHTML = data.map(c => `
        <tr>
            <td class="px-4 py-3">${c.properties?.unit_number || '-'}</td>
            <td class="px-4 py-3">${c.properties?.owners?.full_name || '-'}</td>
            <td class="px-4 py-3">${formatDate(c.due_date)}</td>
            <td class="px-4 py-3 text-right font-semibold text-red-600">${formatMoney(c.total)}</td>
        </tr>
    `).join('');
}

async function generateBalanceReport(from, to) {
    try {
        const [paymentsRes, expensesRes] = await Promise.all([
            api.getPayments(),
            api.getExpenses()
        ]);
        
        const income = (paymentsRes.data || [])
            .filter(p => p.payment_date >= from && p.payment_date <= to && p.status === 'approved')
            .reduce((sum, p) => sum + (p.amount || 0), 0);
        
        const expenses = (expensesRes.data || [])
            .filter(e => e.expense_date >= from && e.expense_date <= to)
            .reduce((sum, e) => sum + (e.amount || 0), 0);
        
        setHeaders(['Concepto', '', '', 'Monto']);
        const tbody = document.getElementById('reportBody');
        tbody.innerHTML = `
            <tr>
                <td class="px-4 py-3 font-semibold text-green-600" colspan="3">Ingresos (Pagos Aprobados)</td>
                <td class="px-4 py-3 text-right font-bold text-green-600">${formatMoney(income)}</td>
            </tr>
            <tr>
                <td class="px-4 py-3 font-semibold text-red-600" colspan="3">Egresos</td>
                <td class="px-4 py-3 text-right font-bold text-red-600">${formatMoney(expenses)}</td>
            </tr>
            <tr class="bg-gray-100">
                <td class="px-4 py-3 font-bold" colspan="3">Balance (Ingresos - Egresos)</td>
                <td class="px-4 py-3 text-right font-bold text-lg ${income - expenses >= 0 ? 'text-green-600' : 'text-red-600'}">${formatMoney(income - expenses)}</td>
            </tr>
        `;
        
        document.getElementById('reportTotal').textContent = formatMoney(income - expenses);
    } catch (error) {
        showToast('Error al generar balance', 'error');
    }
}

function setHeaders(headers) {
    document.getElementById('reportHeaders').innerHTML = headers.map(h => 
        `<th class="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">${h}</th>`
    ).join('');
}

function updateTotal(data, type) {
    const total = data.reduce((sum, item) => sum + (item.amount || item.total || 0), 0);
    const el = document.getElementById('reportTotal');
    el.textContent = formatMoney(total);
    
    if (type === 'expenses' || type === 'debt') {
        el.className = 'px-4 py-3 text-right font-bold text-lg text-red-600';
    } else if (type === 'income' || type === 'payments') {
        el.className = 'px-4 py-3 text-right font-bold text-lg text-green-600';
    } else {
        el.className = 'px-4 py-3 text-right font-bold text-lg';
    }
}

function exportReport() {
    const type = document.getElementById('reportType').value;
    const from = document.getElementById('dateFrom').value;
    const to = document.getElementById('dateTo').value;
    const title = document.getElementById('reportTitle').textContent;
    
    const headers = [];
    const rows = [];
    
    document.querySelectorAll('#reportHeaders th').forEach(th => {
        headers.push(th.textContent);
    });
    
    document.querySelectorAll('#reportBody tr').forEach(tr => {
        const row = [];
        tr.querySelectorAll('td').forEach(td => {
            row.push(td.textContent.trim());
        });
        if (row.length > 0) rows.push(row);
    });
    
    let csv = `${title}\nPeríodo: ${from} - ${to}\n\n`;
    csv += headers.join(',') + '\n';
    rows.forEach(row => {
        csv += row.join(',') + '\n';
    });
    csv += `\nTotal: ${document.getElementById('reportTotal').textContent}`;
    
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `reporte_${type}_${from}_${to}.csv`;
    link.click();
}
