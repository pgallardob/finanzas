import { supabase } from "../config/supabase.js";

export interface ArrearRecord {
  property_id: string;
  unit_number: string;
  owner_rut: string;
  owner_name: string;
  owner_phone?: string;
  owner_email?: string;
  months_overdue: number;
  total_debt: number;
  last_due_date: string;
  oldest_due_date: string;
  status: 'pending' | 'overdue';
  days_overdue: number;
}

export interface ArrearsSummary {
  total_debtors: number;
  total_debt: number;
  critical_count: number; // > 90 días
  warning_count: number;  // 30-90 días
  arrears: ArrearRecord[];
}

export const getArrears = async (options?: {
  minMonths?: number;
  status?: string;
  sortBy?: 'debt' | 'months' | 'days';
}): Promise<ArrearsSummary> => {
  const today = new Date().toISOString().split('T')[0];
  const minMonths = options?.minMonths || 1;
  
  // Obtener cobros pendientes/vencidos agrupados por propiedad
  const { data: charges, error } = await supabase
    .from("charges")
    .select(`
      id,
      total,
      due_date,
      status,
      properties(
        id,
        unit_number,
        owner_rut,
        owners(full_name, phone, email)
      )
    `)
    .in("status", ['pending', 'partial', 'overdue'])
    .lt("due_date", today) // Solo vencidos
    .is("deleted_at", null)
    .order("due_date", { ascending: true });

  if (error) throw new Error(error.message);

  // Agrupar por propiedad
  const propertyMap = new Map<string, {
    property_id: string;
    unit_number: string;
    owner_rut: string;
    owner_name: string;
    owner_phone?: string;
    owner_email?: string;
    charges: { total: number; due_date: string; status: string }[];
  }>();

  charges?.forEach((c: any) => {
    const prop = c.properties;
    if (!prop) return;

    const propId = prop.id;
    if (!propertyMap.has(propId)) {
      propertyMap.set(propId, {
        property_id: propId,
        unit_number: prop.unit_number,
        owner_rut: prop.owner_rut,
        owner_name: prop.owners?.full_name || '-',
        owner_phone: prop.owners?.phone,
        owner_email: prop.owners?.email,
        charges: []
      });
    }

    propertyMap.get(propId)!.charges.push({
      total: c.total,
      due_date: c.due_date,
      status: c.status
    });
  });

  // Calcular estadísticas
  const arrears: ArrearRecord[] = [];
  let totalDebt = 0;
  let criticalCount = 0;
  let warningCount = 0;

  propertyMap.forEach((prop) => {
    const monthsOverdue = prop.charges.length;
    if (monthsOverdue < minMonths) return;

    const totalDebtProp = prop.charges.reduce((sum, c) => sum + (c.total || 0), 0);
    const lastDue = prop.charges[prop.charges.length - 1].due_date;
    const oldestDue = prop.charges[0].due_date;
    
    const daysOverdue = Math.floor(
      (new Date(today).getTime() - new Date(oldestDue).getTime()) / (1000 * 60 * 60 * 24)
    );

    const hasOverdue = prop.charges.some(c => c.status === 'overdue');
    const status = hasOverdue ? 'overdue' : 'pending';

    if (daysOverdue > 90) criticalCount++;
    else if (daysOverdue >= 30) warningCount++;

    totalDebt += totalDebtProp;

    arrears.push({
      property_id: prop.property_id,
      unit_number: prop.unit_number,
      owner_rut: prop.owner_rut,
      owner_name: prop.owner_name,
      owner_phone: prop.owner_phone,
      owner_email: prop.owner_email,
      months_overdue: monthsOverdue,
      total_debt: totalDebtProp,
      last_due_date: lastDue,
      oldest_due_date: oldestDue,
      status,
      days_overdue: daysOverdue
    });
  });

  // Ordenar
  const sortBy = options?.sortBy || 'days';
  arrears.sort((a, b) => {
    if (sortBy === 'debt') return b.total_debt - a.total_debt;
    if (sortBy === 'months') return b.months_overdue - a.months_overdue;
    return b.days_overdue - a.days_overdue;
  });

  return {
    total_debtors: arrears.length,
    total_debt: totalDebt,
    critical_count: criticalCount,
    warning_count: warningCount,
    arrears
  };
};

export const getArrearsByProperty = async (propertyId: string): Promise<ArrearRecord | null> => {
  const today = new Date().toISOString().split('T')[0];

  const { data: charges, error } = await supabase
    .from("charges")
    .select(`
      id,
      total,
      due_date,
      status,
      properties(
        id,
        unit_number,
        owner_rut,
        owners(full_name, phone, email)
      )
    `)
    .eq("property_id", propertyId)
    .in("status", ['pending', 'partial', 'overdue'])
    .lt("due_date", today)
    .is("deleted_at", null)
    .order("due_date", { ascending: true });

  if (error || !charges || charges.length === 0) return null;

  const prop = charges[0].properties;
  if (!prop) return null;

  const totalDebt = charges.reduce((sum: number, c: any) => sum + (c.total || 0), 0);
  const lastDue = charges[charges.length - 1].due_date;
  const oldestDue = charges[0].due_date;
  
  const daysOverdue = Math.floor(
    (new Date(today).getTime() - new Date(oldestDue).getTime()) / (1000 * 60 * 60 * 24)
  );

  const hasOverdue = charges.some((c: any) => c.status === 'overdue');

  return {
    property_id: prop.id,
    unit_number: prop.unit_number,
    owner_rut: prop.owner_rut,
    owner_name: prop.owners?.full_name || '-',
    owner_phone: prop.owners?.phone,
    owner_email: prop.owners?.email,
    months_overdue: charges.length,
    total_debt: totalDebt,
    last_due_date: lastDue,
    oldest_due_date: oldestDue,
    status: hasOverdue ? 'overdue' : 'pending',
    days_overdue: daysOverdue
  };
};

export const getArrearsStats = async (): Promise<{
  total_debtors: number;
  total_debt: number;
  critical_count: number;
  warning_count: number;
  current_month_debt: number;
}> => {
  const today = new Date().toISOString().split('T')[0];
  const currentMonth = today.substring(0, 7);

  const { data: charges, error } = await supabase
    .from("charges")
    .select(`
      total,
      due_date,
      status
    `)
    .in("status", ['pending', 'partial', 'overdue'])
    .lt("due_date", today)
    .is("deleted_at", null);

  if (error) throw new Error(error.message);

  const stats = {
    total_debtors: new Set(charges?.map((c: any) => c.property_id)).size,
    total_debt: 0,
    critical_count: 0,
    warning_count: 0,
    current_month_debt: 0
  };

  charges?.forEach((c: any) => {
    stats.total_debt += c.total || 0;
    
    const daysOverdue = Math.floor(
      (new Date(today).getTime() - new Date(c.due_date).getTime()) / (1000 * 60 * 60 * 24)
    );

    if (daysOverdue > 90) stats.critical_count++;
    else if (daysOverdue >= 30) stats.warning_count++;

    if (c.due_date.startsWith(currentMonth)) {
      stats.current_month_debt += c.total || 0;
    }
  });

  return stats;
};
