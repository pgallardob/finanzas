import { can, type AuthUser } from './context.js';
import { BUSINESS_TABLES } from '../services/communityProvisioningService.js';

const limitedTables = ['charges', 'payments', 'payment_details', 'expenses', 'providers', 'employees', 'payslips', 'employee_contracts', 'employee_licenses'];
const reads: Record<string, string[]> = {
  owners: ['owners.read'], properties: ['properties.read'], profile_properties: ['properties.read'], review_fixture_units: ['properties.read'],
  tenants: ['tenants.read'], tenant_history: ['tenants.read', 'properties.read'], person_archives: ['owners.read', 'tenants.read', 'properties.read'],
  charges: ['finance.read'], payments: ['finance.read'], payment_details: ['finance.read'], expenses: ['finance.read'], providers: ['finance.read'], expense_categories: ['finance.read'], monthly_closures: ['finance.read'],
  employees: ['staff.read'], payslips: ['staff.read'], employee_contracts: ['staff.read'], employee_licenses: ['staff.read'], employee_contract_drafts: ['staff.read'], employee_vacations: ['staff.read'],
  certificates: ['certificates.read', 'certificates.financial'], files: ['finance.read', 'staff.read', 'certificates.read']
};
export function auditableTables(user: AuthUser): string[] {
  if (user.role === 'super_admin') return [...BUSINESS_TABLES, 'arrears_notifications'];
  // Preserve the existing role-specific audit ceiling and additionally honour
  // resource read permissions when a global policy removes an area of access.
  const base = user.role === 'community_admin' ? BUSINESS_TABLES : limitedTables;
  return [...base.filter(table => !!reads[table] && reads[table].every(permission => can(user, permission))),
    ...(can(user,'finance.read') ? ['arrears_notifications'] : [])];
}
