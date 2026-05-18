import { supabase } from "../config/supabase.js";

export const getAllEmployees = async () => {
  // Obtener empleados sin joins para evitar error de schema cache
  const { data: employees, error } = await supabase
    .from("employees")
    .select("*")
    .is("deleted_at", null)
    .order("full_name");
  
  if (error) throw new Error(error.message);
  if (!employees || employees.length === 0) return [];
  
  // Obtener contratos activos
  const employeeRuts = employees.map((e: any) => e.rut);
  const { data: contracts } = await supabase
    .from("employee_contracts")
    .select("id, start_date, end_date, salary, active, employee_rut")
    .in("employee_rut", employeeRuts)
    .eq("active", true);
  
  // Unir datos manualmente
  return employees.map((e: any) => ({
    ...e,
    employee_contracts: (contracts || []).filter((c: any) => c.employee_rut === e.rut)
  }));
};

export const getEmployeeByRut = async (rut: string) => {
  // Obtener empleado sin joins
  const { data: employee, error } = await supabase
    .from("employees")
    .select("*")
    .eq("rut", rut)
    .is("deleted_at", null)
    .single();
  
  if (error) throw new Error(error.message);
  if (!employee) return null;
  
  // Obtener contratos y liquidaciones por separado
  const [{ data: contracts }, { data: payslips }] = await Promise.all([
    supabase.from("employee_contracts").select("*").eq("employee_rut", rut),
    supabase.from("payslips").select("id, period, base_salary, total").eq("employee_rut", rut).order("period", { ascending: false })
  ]);
  
  return {
    ...employee,
    employee_contracts: contracts || [],
    payslips: payslips || []
  };
};

export const createEmployee = async (employee: any) => {
  const { data, error } = await supabase
    .from("employees")
    .insert([{
      ...employee,
      active: true,
      status: 'activo',
      created_at: new Date().toISOString()
    }])
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const updateEmployee = async (rut: string, employee: any) => {
  const { data, error } = await supabase
    .from("employees")
    .update(employee)
    .eq("rut", rut)
    .select();
  
  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const deleteEmployee = async (rut: string) => {
  const { error } = await supabase
    .from("employees")
    .update({ 
      deleted_at: new Date().toISOString(), 
      active: false,
      status: 'inactivo',
      end_date: new Date().toISOString().split('T')[0]
    })
    .eq("rut", rut);
  
  if (error) throw new Error(error.message);
  return true;
};

export const getEmployeeContracts = async (rut: string) => {
  const { data, error } = await supabase
    .from("employee_contracts")
    .select("*")
    .eq("employee_rut", rut)
    .order("start_date", { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
};

export const createContract = async (employeeRut: string, contract: any) => {
  await supabase
    .from("employee_contracts")
    .update({ active: false })
    .eq("employee_rut", employeeRut)
    .eq("active", true);
  
  const { data, error } = await supabase
    .from("employee_contracts")
    .insert([{
      employee_rut: employeeRut,
      ...contract,
      active: true,
      created_at: new Date().toISOString()
    }])
    .select();
  
  if (error) throw new Error(error.message);
  
  if (contract.salary) {
    await supabase
      .from("employees")
      .update({ salary: contract.salary })
      .eq("rut", employeeRut);
  }
  
  return data ? data[0] : null;
};

export const getActiveEmployees = async () => {
  // Obtener empleados activos - más permisivo con el filtro de status
  console.log('🔍 Buscando empleados activos...');
  
  // Primero buscar todos sin filtro de status para debug
  let { data: employees, error } = await supabase
    .from("employees")
    .select("*")
    .eq("active", true)
    .is("deleted_at", null)
    .order("full_name");
  
  if (error) {
    console.error('❌ Error al buscar empleados:', error);
    throw new Error(error.message);
  }
  
  // Filtrar manualmente por status (incluye 'activo', 'licencia', o null)
  employees = employees?.filter((e: any) => {
    return e.status === 'activo' || e.status === 'licencia' || e.status === null || e.status === undefined;
  }) || [];
  
  console.log(`✅ ${employees.length} empleados activos encontrados`);
  if (employees.length > 0) {
    employees.forEach((e: any) => {
      console.log(`👤 ${e.rut}: ${e.full_name}, status: ${e.status}, active: ${e.active}, salary: ${e.salary}`);
    });
  }
  
  return employees;
};

export const getEmployeeHistory = async (rut: string) => {
  const { data: contracts, error: contractsError } = await supabase
    .from("employee_contracts")
    .select("*")
    .eq("employee_rut", rut)
    .order("start_date", { ascending: false });
  
  if (contractsError) throw new Error(contractsError.message);
  
  const { data: payslips, error: payslipsError } = await supabase
    .from("payslips")
    .select("id, period, base_salary, bonuses, deductions, total")
    .eq("employee_rut", rut)
    .order("period", { ascending: false });
  
  if (payslipsError) throw new Error(payslipsError.message);
  
  return {
    contracts: contracts || [],
    payslips: payslips || []
  };
};

// Licencias médicas y permisos
export const getEmployeeLicenses = async (rut: string) => {
  const { data, error } = await supabase
    .from("employee_licenses")
    .select("*")
    .eq("employee_rut", rut)
    .order("start_date", { ascending: false });

  if (error) throw new Error(error.message);
  return data || [];
};

export const createLicense = async (employeeRut: string, license: any) => {
  // Calcular días si no vienen
  let daysCount = license.days_count;
  if (!daysCount && license.start_date && license.end_date) {
    const start = new Date(license.start_date);
    const end = new Date(license.end_date);
    daysCount = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  }

  const { data, error } = await supabase
    .from("employee_licenses")
    .insert([{
      employee_rut: employeeRut,
      license_type: license.license_type,
      start_date: license.start_date,
      end_date: license.end_date,
      days_count: daysCount,
      notes: license.notes,
      file_url: license.file_url,
      created_at: new Date().toISOString()
    }])
    .select();

  if (error) throw new Error(error.message);

  // Actualizar estado del empleado a 'licencia'
  await supabase
    .from("employees")
    .update({ status: 'licencia' })
    .eq("rut", employeeRut);

  return data ? data[0] : null;
};

export const updateLicense = async (licenseId: string, license: any) => {
  const { data, error } = await supabase
    .from("employee_licenses")
    .update({
      ...license,
      updated_at: new Date().toISOString()
    })
    .eq("id", licenseId)
    .select();

  if (error) throw new Error(error.message);
  return data ? data[0] : null;
};

export const deleteLicense = async (licenseId: string) => {
  const { error } = await supabase
    .from("employee_licenses")
    .delete()
    .eq("id", licenseId);

  if (error) throw new Error(error.message);
  return true;
};

// Actualizar estado de empleado cuando termina licencia
export const checkAndUpdateEmployeeStatus = async (rut: string) => {
  const today = new Date().toISOString().split('T')[0];

  // Verificar si tiene licencias vigentes
  const { data: activeLicenses } = await supabase
    .from("employee_licenses")
    .select("id")
    .eq("employee_rut", rut)
    .gte("end_date", today)
    .lte("start_date", today);

  const newStatus = (activeLicenses && activeLicenses.length > 0) ? 'licencia' : 'activo';

  await supabase
    .from("employees")
    .update({ status: newStatus })
    .eq("rut", rut);

  return newStatus;
};

// Obtener liquidación por ID (para imprimir)
export const getPayrollById = async (id: string) => {
  // Obtener payslip sin join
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
