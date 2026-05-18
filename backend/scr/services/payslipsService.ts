import { supabase } from "../config/supabase.js";

export const getAllPayslips = async () => {
  // Obtener payslips sin joins para evitar error de schema cache
  const { data: payslips, error } = await supabase
    .from("payslips")
    .select("*")
    .order("period", { ascending: false });
  
  if (error) throw new Error(error.message);
  if (!payslips || payslips.length === 0) return [];
  
  // Obtener empleados relacionados
  const employeeRuts = [...new Set(payslips.map((p: any) => p.employee_rut).filter(Boolean))];
  let employees: any[] = [];
  
  if (employeeRuts.length > 0) {
    const { data: empsData } = await supabase
      .from("employees")
      .select("rut, full_name, position")
      .in("rut", employeeRuts);
    employees = empsData || [];
  }
  
  // Unir datos manualmente
  return payslips.map((p: any) => ({
    ...p,
    employees: employees.find((e: any) => e.rut === p.employee_rut) || null
  }));
};

export const getPayslipById = async (id: string) => {
  // Obtener payslip sin joins
  const { data: payslip, error } = await supabase
    .from("payslips")
    .select("*")
    .eq("id", id)
    .single();
  
  if (error) throw new Error(error.message);
  if (!payslip) return null;
  
  // Obtener empleado relacionado
  if (payslip.employee_rut) {
    const { data: employee } = await supabase
      .from("employees")
      .select("rut, full_name, position, email, phone")
      .eq("rut", payslip.employee_rut)
      .single();
    
    payslip.employees = employee || null;
  }
  
  return payslip;
};

export const createPayslip = async (payslip: any) => {
  // Verificar si ya existe una liquidación para este empleado y período
  const { data: existing } = await supabase
    .from("payslips")
    .select("id")
    .eq("employee_rut", payslip.employee_rut)
    .eq("period", payslip.period)
    .single();
  
  if (existing) {
    throw new Error(`Ya existe una liquidación para este empleado en el período ${payslip.period}`);
  }
  
  const total = (payslip.base_salary || 0) + (payslip.bonuses || 0) - (payslip.deductions || 0);
  
  const { data, error } = await supabase
    .from("payslips")
    .insert([{
      ...payslip,
      total,
      created_at: new Date().toISOString()
    }])
    .select();
  
  if (error) {
    // Si es error de duplicado, dar mensaje amigable
    if (error.message?.includes('duplicate') || error.message?.includes('idx_payslips_employee_period')) {
      throw new Error(`Ya existe una liquidación para este empleado en el período ${payslip.period}`);
    }
    throw new Error(error.message);
  }
  
  return data ? data[0] : null;
};

export const updatePayslip = async (id: string, payslip: any) => {
  const updateData: any = { ...payslip };
  
  if (payslip.base_salary !== undefined || payslip.bonuses !== undefined || payslip.deductions !== undefined) {
    const current = await getPayslipById(id);
    const base = payslip.base_salary !== undefined ? payslip.base_salary : current.base_salary;
    const bonuses = payslip.bonuses !== undefined ? payslip.bonuses : (current.bonuses || 0);
    const deductions = payslip.deductions !== undefined ? payslip.deductions : (current.deductions || 0);
    updateData.total = base + bonuses - deductions;
  }
  
  const { data, error } = await supabase
    .from("payslips")
    .update(updateData)
    .eq("id", id)
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const deletePayslip = async (id: string) => {
  const { error } = await supabase
    .from("payslips")
    .delete()
    .eq("id", id);
  
  if (error) throw new Error(error.message);
  return true;
};

export const getPayslipsByEmployee = async (employeeRut: string) => {
  const { data, error } = await supabase
    .from("payslips")
    .select("*")
    .eq("employee_rut", employeeRut)
    .order("period", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const generateMonthlyPayslips = async (period: string) => {
  console.log(`🔄 Generando liquidaciones para período: ${period}`);
  
  const { data: employees, error: empError } = await supabase
    .from("employees")
    .select("rut, salary, full_name, status")
    .eq("active", true)
    .is("deleted_at", null);
  
  if (empError) {
    console.error('❌ Error al buscar empleados:', empError);
    throw new Error(empError.message);
  }
  
  // Filtrar manualmente por status (incluye 'activo', 'licencia')
  const activeEmployees = employees?.filter((e: any) => {
    return e.status === 'activo' || e.status === 'licencia' || e.status === null || e.status === undefined;
  }) || [];
  
  console.log(`👥 ${activeEmployees.length} empleados encontrados para liquidar (de ${employees?.length || 0} total)`);
  
  if (activeEmployees.length === 0) {
    return { count: 0, message: "No hay empleados activos para liquidar" };
  }
  
  // Verificar si ya existen liquidaciones para este período
  const { data: existingPayslips } = await supabase
    .from("payslips")
    .select("employee_rut")
    .eq("period", period);
  
  const existingRuts = new Set(existingPayslips?.map((p: any) => p.employee_rut) || []);
  
  // Filtrar solo empleados que no tienen liquidación para este período
  const newEmployees = activeEmployees.filter((emp: any) => !existingRuts.has(emp.rut));
  
  console.log(`🆕 ${newEmployees.length} empleados sin liquidación para ${period}`);
  
  if (newEmployees.length === 0) {
    return { count: 0, message: "Todos los empleados ya tienen liquidación para este período" };
  }
  
  const payslips = newEmployees.map((emp: any) => ({
    employee_rut: emp.rut,
    period,
    base_salary: emp.salary || 0,
    bonuses: 0,
    deductions: 0,
    total: emp.salary || 0
  }));
  
  console.log('💾 Insertando liquidaciones:', payslips.length);
  
  const { data, error } = await supabase
    .from("payslips")
    .insert(payslips)
    .select();
  
  if (error) {
    console.error('❌ Error al insertar liquidaciones:', error);
    throw new Error(error.message);
  }
  
  console.log(`✅ ${data?.length || 0} liquidaciones generadas exitosamente`);
  return { count: data ? data.length : 0, payslips: data };
};

export const getPayslipPdf = async (id: string) => {
  const { data, error } = await supabase
    .from("payslips")
    .select("pdf_url")
    .eq("id", id)
    .single();
  
  if (error) throw new Error(error.message);
  return data?.pdf_url;
};

export const getPayslipsSummary = async () => {
  const { data, error } = await supabase
    .from("payslips")
    .select("total, base_salary, bonuses, deductions");
  
  if (error) throw new Error(error.message);
  
  const summary = {
    total_payslips: data?.length || 0,
    total_amount: 0,
    total_base: 0,
    total_bonuses: 0,
    total_deductions: 0
  };
  
  data?.forEach((p: any) => {
    summary.total_amount += p.total || 0;
    summary.total_base += p.base_salary || 0;
    summary.total_bonuses += p.bonuses || 0;
    summary.total_deductions += p.deductions || 0;
  });
  
  return summary;
};
