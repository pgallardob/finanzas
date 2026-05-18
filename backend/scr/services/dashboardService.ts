import { supabase } from "../config/supabase.js";

export const getKPIs = async () => {
  const today = new Date().toISOString().split('T')[0];
  const currentMonth = today.substring(0, 7);
  
  const { data: incomeData, error: incomeError } = await supabase
    .from("payments")
    .select("amount")
    .eq("status", 'approved')
    .gte("payment_date", `${currentMonth}-01`)
    .lte("payment_date", today);
  
  if (incomeError) throw new Error(incomeError.message);
  
  const { data: expenseData, error: expenseError } = await supabase
    .from("expenses")
    .select("amount")
    .eq("status", 'paid')
    .gte("expense_date", `${currentMonth}-01`)
    .lte("expense_date", today);
  
  if (expenseError) throw new Error(expenseError.message);
  
  const { data: debtData, error: debtError } = await supabase
    .from("charges")
    .select("total")
    .in("status", ['pending', 'partial', 'overdue'])
    .is("deleted_at", null);
  
  if (debtError) throw new Error(debtError.message);
  
  const totalIncome = incomeData?.reduce((sum: number, p: any) => sum + (p.amount || 0), 0) || 0;
  const totalExpenses = expenseData?.reduce((sum: number, e: any) => sum + (e.amount || 0), 0) || 0;
  const totalDebt = debtData?.reduce((sum: number, c: any) => sum + (c.total || 0), 0) || 0;
  
  return {
    month: currentMonth,
    totalIncome,
    totalExpenses,
    balance: totalIncome - totalExpenses,
    totalDebt,
    pendingPayments: await getPendingPaymentsCount(),
    overdueCharges: await getOverdueChargesCount()
  };
};

const getPendingPaymentsCount = async () => {
  const { count, error } = await supabase
    .from("payments")
    .select("*", { count: 'exact', head: true })
    .eq("status", 'pending');
  
  if (error) return 0;
  return count || 0;
};

const getOverdueChargesCount = async () => {
  const today = new Date().toISOString().split('T')[0];
  const { count, error } = await supabase
    .from("charges")
    .select("*", { count: 'exact', head: true })
    .lt("due_date", today)
    .in("status", ['pending', 'partial'])
    .is("deleted_at", null);
  
  if (error) return 0;
  return count || 0;
};

export const getMonthlyData = async (year?: string) => {
  const targetYear = year || new Date().getFullYear().toString();
  
  const { data: payments, error: payError } = await supabase
    .from("payments")
    .select("payment_date, amount")
    .eq("status", 'approved')
    .gte("payment_date", `${targetYear}-01-01`)
    .lte("payment_date", `${targetYear}-12-31`);
  
  if (payError) throw new Error(payError.message);
  
  const { data: expenses, error: expError } = await supabase
    .from("expenses")
    .select("expense_date, amount")
    .eq("status", 'paid')
    .gte("expense_date", `${targetYear}-01-01`)
    .lte("expense_date", `${targetYear}-12-31`);
  
  if (expError) throw new Error(expError.message);
  
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const income = new Array(12).fill(0);
  const expense = new Array(12).fill(0);
  
  payments?.forEach((p: any) => {
    const month = new Date(p.payment_date).getMonth();
    income[month] += p.amount || 0;
  });
  
  expenses?.forEach((e: any) => {
    const month = new Date(e.expense_date).getMonth();
    expense[month] += e.amount || 0;
  });
  
  return { months, income, expense };
};

export const getChargeStatusData = async () => {
  const { data, error } = await supabase
    .from("charges")
    .select("status")
    .is("deleted_at", null);
  
  if (error) throw new Error(error.message);
  
  const counts = { pending: 0, partial: 0, paid: 0, overdue: 0 };
  data?.forEach((c: any) => {
    if (counts[c.status] !== undefined) {
      counts[c.status]++;
    }
  });
  
  return {
    labels: ['Pendiente', 'Parcial', 'Pagado', 'Vencido'],
    data: [counts.pending, counts.partial, counts.paid, counts.overdue]
  };
};

export const getRecentActivity = async () => {
  const { data: payments, error: payError } = await supabase
    .from("payments")
    .select(`
      id,
      amount,
      payment_date,
      status,
      properties(unit_number, owners(full_name))
    `)
    .order("created_at", { ascending: false })
    .limit(5);
  
  if (payError) throw new Error(payError.message);
  
  return payments?.map((p: any) => ({
    type: 'payment',
    description: `Pago de $${p.amount} - ${p.properties?.unit_number}`,
    date: p.payment_date,
    status: p.status
  })) || [];
};

export const getAlerts = async () => {
  const today = new Date().toISOString().split('T')[0];
  const alerts = [];
  
  const { data: overdue, error } = await supabase
    .from("charges")
    .select(`
      id,
      total,
      due_date,
      properties(unit_number, owners(full_name, phone))
    `)
    .lt("due_date", today)
    .in("status", ['pending', 'partial'])
    .is("deleted_at", null)
    .order("due_date", { ascending: true })
    .limit(5);
  
  if (error) throw new Error(error.message);
  
  overdue?.forEach((c: any) => {
    const days = Math.floor((new Date(today).getTime() - new Date(c.due_date).getTime()) / (1000 * 60 * 60 * 24));
    alerts.push({
      type: 'overdue',
      severity: days > 30 ? 'high' : 'medium',
      message: `Cobro vencido hace ${days} días - ${c.properties?.unit_number}`,
      amount: c.total,
      property: c.properties?.unit_number,
      owner: c.properties?.owners?.full_name
    });
  });
  
  return alerts;
};
