import { db, controlDb, type Row } from '../config/database.js';
import { communityScope } from '../config/communityScope.js';
import { laborReady } from '../config/laborSchema.js';
import { can, demand, type AuthUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { date } from '../http/handlers.js';
import { auditableTables } from '../auth/auditAccess.js';
import { getKPIs, getMonthlyData } from './dashboardService.js';

type Format = 'text' | 'money' | 'number' | 'date' | 'datetime' | 'period';
interface Choice { value: string; label: string }
interface Column { key: string; label: string; sql: string; format: Format }
interface Definition {
  key: string; label: string; group: string; permission: string; note: string;
  mode?: 'financial' | 'records'; states?: Choice[]; dateRequired?: boolean; dateMode?: 'range' | 'none'; dateLabel?: string;
  minVersion?: number; labor?: boolean; manager?: boolean; unitStates?: boolean;
  columns?: Column[]; from?: string; where?: string | ((user: AuthUser) => string); id?: string; dateSql?: string; stateSql?: string;
  occupancySql?: string; commercialSql?: string; scopeBound?: boolean; special?: 'dashboard' | 'monthly';
}
const choices = (...pairs: string[][]): Choice[] => pairs.map(([value, label]) => ({ value, label }));
const lifecycle = choices(['active', 'Activo'], ['inactive', 'Inactivo'], ['archived', 'Archivado']);
const occupancy = choices(['owner_occupied', 'Habitada por su dueño'], ['rented', 'Arrendada'], ['vacant', 'Desocupada'], ['unspecified', 'Sin informar']);
const commercial = choices(['available','Disponible'],['for_rent', 'En arriendo'], ['for_rent_and_sale', 'En arriendo y venta'], ['for_sale', 'En venta'], ['not_listed', 'Sin publicación'],['sold','Vendida'], ['unspecified', 'Sin informar']);
const paymentStates = choices(['pending', 'Pendiente'], ['approved', 'Aprobado'], ['rejected', 'Rechazado'], ['archived', 'Archivado']);
const expenseStates = choices(['pending', 'Pendiente'], ['approved', 'Aprobado'], ['paid', 'Pagado']);
const staffStates = choices(['activo', 'Activo'], ['inactivo', 'Inactivo'], ['licencia', 'Licencia'], ['desvinculado', 'Desvinculado'], ['archived', 'Archivado']);
const contractStates = choices(['active', 'Vigente registrado'], ['terminated', 'Terminado'], ['expired', 'Vencido registrado'], ['archived', 'Archivado']);
const licenseStates = choices(['active', 'Activa registrada'], ['cancelled', 'Cancelada'], ['expired', 'Vencida registrada'], ['archived', 'Archivada']);
const roleNames = choices(['super_admin', 'Superadministrador'], ['community_admin', 'Administrador de comunidad'], ['treasurer', 'Tesorero'], ['secretary', 'Secretario'], ['user', 'Usuario']);
const contractTypes = choices(['indefinido', 'Indefinido'], ['plazo_fijo', 'Plazo fijo'], ['honorarios', 'Prestación de servicios a honorarios']);
const paymentMethods = choices(['transferencia', 'Transferencia bancaria'], ['bank_transfer', 'Transferencia bancaria'], ['transfer', 'Transferencia bancaria'], ['efectivo', 'Efectivo'], ['cash', 'Efectivo'], ['deposito', 'Depósito'], ['deposit', 'Depósito'], ['cheque', 'Cheque'], ['check', 'Cheque'], ['card', 'Tarjeta'], ['other', 'Otro medio de pago']);
const certificateTypes = choices(['residency', 'Residencia'], ['debt_status', 'Situación de deuda'], ['other', 'Otro administrativo']);
const documentAreas = choices(['general', 'Documentos generales'], ['receipts', 'Comprobantes de pago'], ['expenses', 'Egresos'], ['payslips', 'Liquidaciones'], ['payrolls', 'Liquidaciones'], ['contracts', 'Contratos laborales'], ['licenses', 'Licencias médicas'], ['certificates', 'Certificados']);
const documentFormats = choices(['application/pdf', 'Documento PDF'], ['image/png', 'Imagen PNG'], ['image/jpeg', 'Imagen JPEG']);
const auditActions = choices(['INSERT', 'Alta'], ['UPDATE', 'Actualización'], ['DELETE', 'Eliminación'], ['GENERATE', 'Generación']);
const auditResources: Record<string, [string, string]> = {
  owners: ['Propietarios', 'Propietario'], properties: ['Unidades', 'Unidad'], profile_properties: ['Asignaciones de unidades', 'Asignación de unidad'],
  tenants: ['Arrendatarios', 'Arrendatario'], tenant_history: ['Arriendos y ocupación', 'Período de ocupación'], review_fixture_units: ['Unidades de revisión', 'Unidad de revisión'],
  person_archives: ['Bajas de contactos', 'Baja de contacto'], charges: ['Cobros', 'Cobro'], payments: ['Pagos', 'Pago'], payment_details: ['Asignaciones de pagos', 'Asignación de pago'],
  providers: ['Proveedores', 'Proveedor'], expense_categories: ['Categorías de egresos', 'Categoría de egreso'], expenses: ['Egresos', 'Egreso'],
  employees: ['Empleados', 'Empleado'], employee_contracts: ['Contratos laborales', 'Contrato laboral'], employee_licenses: ['Licencias médicas', 'Licencia médica'],
  payslips: ['Liquidaciones', 'Liquidación'], audit_logs: ['Auditoría de operaciones', 'Operación auditada'], monthly_closures: ['Cierres mensuales', 'Cierre mensual'],
  files: ['Documentos', 'Documento'], certificates: ['Certificados', 'Certificado'], employee_contract_drafts: ['Borradores de contrato', 'Borrador de contrato'], employee_vacations: ['Vacaciones y reemplazos', 'Período de vacaciones'],
  certificate_issuers: ['Emisión de certificados', 'Configuración de emisión'], certificate_people: ['Identidades verificadas', 'Identidad verificada'], certificate_residences: ['Residencias verificadas', 'Residencia verificada']
};
const auditResourceChoices = (index: 0 | 1) => Object.entries(auditResources).map(([value, labels]) => ({ value, label: labels[index] }));
const uuidPattern = '([a-f0-9]{4})[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{8}([a-f0-9]{4})';
const reportText = (value: string) => value.replace(new RegExp(uuidPattern, 'gi'), '$1…$2');
const column = (key: string, label: string, sql: string, format: Format = 'text'): Column => ({ key, label, sql, format });
const quoted = (value: string) => "'" + value.replace(/'/g, "''") + "'";
const labelSql = (sql: string, values: Choice[], fallback = `coalesce((${sql})::text,'Sin informar')`) => `CASE (${sql}) ${values.map(value => `WHEN ${quoted(value.value)} THEN ${quoted(value.label)}`).join(' ')} ELSE ${fallback} END`;
const maskedTextSql = (sql: string) => `regexp_replace((${sql})::text,${quoted(uuidPattern)},'\\1…\\2','gi')`;
const floorDistributionSql = `CASE WHEN c.type='houses' THEN 'No aplica a comunidades de casas'
  WHEN jsonb_array_length(c.floor_counts)=0 THEN 'Sin distribución por piso informada'
  ELSE (SELECT string_agg('Piso '||f.position||': '||f.quantity||CASE WHEN f.quantity='1' THEN ' departamento' ELSE ' departamentos' END,'; ' ORDER BY f.position)
    FROM jsonb_array_elements_text(c.floor_counts) WITH ORDINALITY AS f(quantity,position)) END`;
const live = (alias: string) => `CASE WHEN ${alias}.deleted_at IS NOT NULL THEN 'archived' WHEN ${alias}.active THEN 'active' ELSE 'inactive' END`;
const calendar = (sql: string) => `(${sql} AT TIME ZONE 'America/Santiago')::date`;
const stateColumn = (sql: string, values = lifecycle) => column('state', 'Estado', labelSql(sql, values));
const createdColumn = (alias: string) => column('created_at', 'Fecha de registro', alias + '.created_at', 'datetime');
const employeeName = column('employee', 'Empleado', 'e.full_name');
const employeeRut = column('employee_rut', 'RUT del empleado', 'e.rut');
const MAX_ROWS = 10000;

const definitions: Definition[] = [
  { key: 'income', label: 'Ingresos', group: 'Finanzas', permission: 'finance.read', mode: 'financial', dateRequired: true, dateLabel: 'Fecha informada del pago', states: paymentStates.filter(s => s.value === 'approved'), note: 'Pagos aprobados por fecha informada.' },
  { key: 'payments', label: 'Pagos', group: 'Finanzas', permission: 'finance.read', mode: 'financial', dateRequired: true, dateLabel: 'Fecha informada del pago', states: paymentStates.filter(s => s.value === 'approved'), note: 'Pagos aprobados. Para todos los estados use Pagos registrados.' },
  { key: 'expenses', label: 'Egresos', group: 'Finanzas', permission: 'finance.read', mode: 'financial', dateRequired: true, dateLabel: 'Fecha informada del egreso', states: expenseStates, note: 'Egresos registrados; el Balance usa solo pagados.' },
  { key: 'charges', label: 'Cobros', group: 'Finanzas', permission: 'finance.read', mode: 'financial', dateRequired: true, dateLabel: 'Período del cobro', states: choices(['pending', 'Pendiente'], ['partial', 'Parcial'], ['paid', 'Pagado'], ['overdue', 'Vencido']), note: 'Totales de API por período del cobro.' },
  { key: 'debt', label: 'Morosidad', group: 'Finanzas', permission: 'finance.read', mode: 'financial', dateRequired: true, dateLabel: 'Vencimiento del cobro', note: 'Saldos vencidos según la fecha verificada de la base de datos.' },
  { key: 'balance', label: 'Balance General', group: 'Finanzas', permission: 'finance.read', mode: 'financial', dateRequired: true, dateLabel: 'Fechas informadas de pagos y egresos', note: 'Pagos aprobados menos egresos pagados; no es un saldo bancario. La búsqueda filtra los movimientos antes de resumir.' },
  { key: 'payments_all', label: 'Pagos registrados', group: 'Finanzas', permission: 'finance.read', dateRequired: true, dateLabel: 'Fecha informada del pago', states: paymentStates,
    note: 'Todos los estados conservados. El monto individual no acredita una transferencia.', from: 'payments p LEFT JOIN properties u ON u.id=p.property_id LEFT JOIN owners o ON o.rut=u.owner_rut', id: 'p.id', dateSql: 'p.payment_date', stateSql: "CASE WHEN p.deleted_at IS NOT NULL THEN 'archived' ELSE p.status END",
    columns: [column('date', 'Fecha de pago', 'p.payment_date', 'date'), column('unit', 'Unidad', 'u.unit_number'), column('owner', 'Propietario legal', 'o.full_name'), column('amount', 'Monto', 'p.amount', 'money'), stateColumn("CASE WHEN p.deleted_at IS NOT NULL THEN 'archived' ELSE p.status END", paymentStates), column('method', 'Método', labelSql('p.method', paymentMethods)), column('reference', 'Referencia', 'p.reference')] },
  { key: 'units', label: 'Unidades y estados', group: 'Administración', permission: 'properties.read', minVersion: 4, states: lifecycle, unitStates: true,
    note: 'Estados administrativos, de ocupación y comerciales independientes; no se infieren desde el propietario.', from: 'properties p LEFT JOIN owners o ON o.rut=p.owner_rut', id: 'p.id', dateSql: calendar('p.created_at'), stateSql: live('p'), occupancySql: "coalesce(p.occupancy_status,'unspecified')", commercialSql: "coalesce(p.commercial_status,'unspecified')",
    columns: [column('unit', 'Unidad', 'p.unit_number'), column('owner', 'Propietario legal actual', 'o.full_name'), column('owner_rut', 'RUT del propietario', 'p.owner_rut'), stateColumn(live('p')), column('occupancy', 'Ocupación', labelSql("coalesce(p.occupancy_status,'unspecified')", occupancy)), column('commercial', 'Situación comercial', labelSql("coalesce(p.commercial_status,'unspecified')", commercial)), column('tower', 'Edificio / torre', 'p.tower'), column('floor', 'Piso', 'p.floor', 'number'), createdColumn('p')] },
  { key: 'owners', label: 'Propietarios y estados', group: 'Administración', permission: 'owners.read', states: lifecycle,
    note: 'Contactos legales registrados, separados de cuentas de acceso.', from: 'owners o', id: 'o.rut', dateSql: calendar('o.created_at'), stateSql: live('o'),
    columns: [column('rut', 'RUT', 'o.rut'), column('name', 'Nombre', 'o.full_name'), stateColumn(live('o')), column('email', 'Correo', 'o.email'), column('phone', 'Teléfono', 'o.phone'), createdColumn('o')] },
  ...(['owner', 'tenant'] as const).map(kind => ({ key: kind === 'owner' ? 'owner_archives' : 'tenant_archives', label: kind === 'owner' ? 'Propietarios archivados' : 'Arrendatarios archivados', group: 'Administración', permission: kind === 'owner' ? 'owners.read' : 'tenants.read', minVersion: 5, states: lifecycle.filter(s => s.value === 'archived'),
    note: 'Bajas conservadas; no restaura ni modifica contactos.', from: 'person_archives a', where: `a.person_type=${quoted(kind)}`, id: 'a.id', dateSql: calendar('a.archived_at'), stateSql: "'archived'",
    columns: [column('rut', 'RUT original', 'a.person_key'), column('name', 'Nombre archivado', "a.snapshot->'person'->>'full_name'"), column('archived_at', 'Fecha de baja', 'a.archived_at', 'datetime'), column('reason', 'Motivo informado', 'a.reason'), stateColumn("'archived'")] })),
  { key: 'tenants', label: 'Arrendatarios y estados', group: 'Administración', permission: 'tenants.read', states: choices(['activo', 'Activo'], ['arrendada', 'Con ocupación informada'], ['inactivo', 'Inactivo'], ['archived', 'Archivado']),
    note: 'Contactos de arrendatarios; la relación con la unidad se consulta en Arriendos y ocupación.', from: 'tenants t', id: 't.rut', dateSql: calendar('t.created_at'), stateSql: "CASE WHEN t.deleted_at IS NOT NULL THEN 'archived' ELSE t.status END",
    columns: [column('rut', 'RUT', 't.rut'), column('name', 'Nombre', 't.full_name'), column('status', 'Estado registrado', "CASE WHEN t.deleted_at IS NOT NULL THEN 'Archivado' WHEN t.status='arrendada' THEN 'Con ocupación informada' WHEN t.status='inactivo' THEN 'Inactivo' ELSE 'Activo' END"), column('enabled', 'Ficha habilitada', "CASE WHEN t.active THEN 'Sí' ELSE 'No' END"), column('email', 'Correo', 't.email'), column('phone', 'Teléfono', 't.phone'), column('family', 'Grupo familiar', 't.family_group', 'number'), createdColumn('t')] },
  { key: 'rentals', label: 'Arriendos y ocupación', group: 'Administración', permission: 'tenants.read', states: choices(['current', 'Vigente'], ['closed', 'Finalizada']), dateLabel: 'Inicio de ocupación',
    note: 'Períodos registrados de ocupación. No inventa contratos de arriendo, valores de renta ni propietarios históricos.', from: 'tenant_history h JOIN tenants t ON t.rut=h.tenant_rut JOIN properties p ON p.id=h.property_id LEFT JOIN owners o ON o.rut=p.owner_rut', id: 'h.id', dateSql: 'h.start_date', stateSql: "CASE WHEN h.active AND h.end_date IS NULL THEN 'current' ELSE 'closed' END",
    columns: [column('unit', 'Unidad', 'p.unit_number'), column('tenant', 'Arrendatario', 't.full_name'), column('rut', 'RUT del arrendatario', 't.rut'), column('owner', 'Propietario legal actual', 'o.full_name'), column('start', 'Desde', 'h.start_date', 'date'), column('end', 'Hasta', 'h.end_date', 'date'), column('state', 'Vigencia registrada', "CASE WHEN h.active AND h.end_date IS NULL THEN 'Vigente' ELSE 'Finalizada' END")] },
  { key: 'employees', label: 'Empleados y estados', group: 'Personal', permission: 'staff.read', states: staffStates,
    note: 'Estado laboral y sueldo registrados; no clasifica jornada parcial por importe.', from: 'employees e', id: 'e.rut', dateSql: calendar('e.created_at'), stateSql: "CASE WHEN e.deleted_at IS NOT NULL THEN 'archived' ELSE e.status END",
    columns: [employeeRut, employeeName, column('position', 'Cargo', 'e.position'), column('salary', 'Sueldo de la ficha', 'e.salary', 'money'), column('state', 'Estado laboral', labelSql("CASE WHEN e.deleted_at IS NOT NULL THEN 'archived' ELSE e.status END", staffStates)), column('enabled', 'Ficha habilitada', "CASE WHEN e.active THEN 'Sí' ELSE 'No' END"), column('start', 'Ingreso informado', 'e.start_date', 'date'), column('termination', 'Desvinculación', 'e.termination_date', 'date'), createdColumn('e')] },
  { key: 'contracts', label: 'Contratos laborales registrados', group: 'Personal', permission: 'staff.read', states: contractStates, dateLabel: 'Inicio de contrato',
    note: 'Estado informado del contrato; no firma, termina o renueva documentos.', from: 'employee_contracts c JOIN employees e ON e.rut=c.employee_rut', id: 'c.id', dateSql: 'c.start_date', stateSql: "CASE WHEN c.deleted_at IS NOT NULL THEN 'archived' ELSE c.status END",
    columns: [employeeRut, employeeName, column('type', 'Tipo', labelSql('c.contract_type', contractTypes)), column('start', 'Inicio', 'c.start_date', 'date'), column('end', 'Término', 'c.end_date', 'date'), column('salary', 'Monto informado', 'c.salary', 'money'), stateColumn("CASE WHEN c.deleted_at IS NOT NULL THEN 'archived' ELSE c.status END", contractStates)] },
  { key: 'contract_drafts', label: 'Borradores de contrato', group: 'Personal', permission: 'staff.read', minVersion: 7, labor: true, states: choices(['draft', 'Borrador sin firma'], ['archived', 'Archivado']),
    note: 'Solo metadatos del borrador. No exporta las condiciones privadas completas ni lo presenta firmado.', from: 'employee_contract_drafts c JOIN employees e ON e.rut=c.employee_rut', id: 'c.id', dateSql: calendar('c.created_at'), stateSql: "CASE WHEN c.deleted_at IS NOT NULL THEN 'archived' ELSE 'draft' END",
    columns: [employeeRut, employeeName, column('type', 'Tipo', labelSql('c.contract_type', contractTypes)), column('template', 'Versión de plantilla', 'c.template_version'), column('state', 'Estado', "CASE WHEN c.deleted_at IS NOT NULL THEN 'Archivado' ELSE 'Borrador sin firma' END"), createdColumn('c')] },
  { key: 'licenses', label: 'Licencias médicas registradas', group: 'Personal', permission: 'staff.read', states: licenseStates, dateLabel: 'Inicio de licencia',
    note: 'Referencia y período; no incluye notas clínicas o contenido de archivos ni autentica al emisor.', from: 'employee_licenses l JOIN employees e ON e.rut=l.employee_rut', id: 'l.id', dateSql: 'l.start_date', stateSql: "CASE WHEN l.deleted_at IS NOT NULL THEN 'archived' ELSE l.status END",
    columns: [employeeRut, employeeName, column('type', 'Referencia de licencia', 'l.license_type'), column('start', 'Inicio', 'l.start_date', 'date'), column('end', 'Término', 'l.end_date', 'date'), column('days', 'Días registrados', 'l.days_count', 'number'), stateColumn("CASE WHEN l.deleted_at IS NOT NULL THEN 'archived' ELSE l.status END", licenseStates)] },
  { key: 'vacations', label: 'Vacaciones y reemplazos', group: 'Personal', permission: 'staff.read', minVersion: 7, labor: true, states: choices(['scheduled', 'Programadas'], ['cancelled', 'Canceladas']), dateLabel: 'Inicio de vacaciones',
    note: 'Planificación registrada, no saldo legal de feriado ni cálculo de remuneraciones.', from: 'employee_vacations v JOIN employees e ON e.rut=v.employee_rut JOIN employees r ON r.rut=v.replacement_rut', id: 'v.id', dateSql: 'v.start_date', stateSql: 'v.status',
    columns: [employeeRut, employeeName, column('start', 'Desde', 'v.start_date', 'date'), column('end', 'Hasta', 'v.end_date', 'date'), column('replacement', 'Reemplazante', 'r.full_name'), column('replacement_rut', 'RUT del reemplazante', 'r.rut'), column('state', 'Estado', "CASE WHEN v.status='cancelled' THEN 'Canceladas' ELSE 'Programadas' END")] },
  { key: 'payslips', label: 'Liquidaciones registradas', group: 'Personal', permission: 'staff.read', states: choices(['registered', 'Registrada'], ['archived', 'Dada de baja']), dateLabel: 'Período de liquidación',
    note: 'Importes guardados de cada liquidación; no acredita pagos ni emite otros documentos.', from: 'payslips p LEFT JOIN employees e ON e.rut=p.employee_rut', id: 'p.id', dateSql: 'p.period', stateSql: "CASE WHEN p.deleted_at IS NOT NULL THEN 'archived' ELSE 'registered' END",
    columns: [column('employee_rut', 'RUT', 'p.employee_rut'), employeeName, column('period', 'Período', 'p.period', 'period'), column('base', 'Base', 'p.base_salary', 'money'), column('bonuses', 'Bonos', 'p.bonuses', 'money'), column('deductions', 'Descuentos', 'p.deductions', 'money'), column('total', 'Total guardado', 'p.total', 'money'), column('state', 'Registro', "CASE WHEN p.deleted_at IS NOT NULL THEN 'Dada de baja' ELSE 'Registrada' END")] },
  { key: 'providers', label: 'Proveedores y estados', group: 'Catálogos', permission: 'finance.read', states: lifecycle, note: 'Catálogo de proveedores de esta comunidad.', from: 'providers p', id: 'p.rut', dateSql: calendar('p.created_at'), stateSql: live('p'),
    columns: [column('rut', 'RUT', 'p.rut'), column('name', 'Nombre', 'p.name'), stateColumn(live('p')), column('email', 'Correo', 'p.email'), column('phone', 'Teléfono', 'p.phone'), createdColumn('p')] },
  { key: 'categories', label: 'Categorías de egresos', group: 'Catálogos', permission: 'finance.read', note: 'Categorías existentes, sin crear otras por esta consulta.', from: 'expense_categories c', id: 'c.id', dateSql: calendar('c.created_at'), stateSql: "'registered'",
    columns: [column('name', 'Categoría', 'c.name'), column('description', 'Descripción', 'c.description'), createdColumn('c')] },
  { key: 'certificates', label: 'Certificados y estados', group: 'Documentos', permission: 'certificates.read', states: choices(['issued', 'Publicado'], ['revoked', 'Revocado']), note: 'Metadatos de tipos permitidos; no descarga ni genera certificados firmados.', from: 'certificates c JOIN properties p ON p.id=c.property_id', where: user => `c.deleted_at IS NULL${can(user, 'certificates.financial') ? '' : " AND c.certificate_type<>'debt_status'"}`, id: 'c.id', dateSql: calendar('c.created_at'), stateSql: 'c.status',
    columns: [column('unit', 'Unidad', 'p.unit_number'), column('type', 'Tipo', labelSql('c.certificate_type', certificateTypes, "'Otro certificado'")), column('title', 'Título', 'c.title'), column('state', 'Estado', "CASE WHEN c.status='revoked' THEN 'Revocado' ELSE 'Publicado' END"), createdColumn('c'), column('revoked_at', 'Fecha de revocación', 'c.revoked_at', 'datetime')] },
  { key: 'configuration', label: 'Configuración de la comunidad', group: 'Administración', permission: 'properties.read', minVersion: 5, dateMode: 'none', scopeBound: true,
    note: 'Solo la comunidad seleccionada; cantidades manuales guardadas, sin agregar inventario ni copiar otras configuraciones.', from: 'public.communities c', where: 'c.id=$7::uuid OR ($7::uuid IS NULL AND c.is_current)', id: 'c.id', dateSql: calendar('c.created_at'), stateSql: "'configured'",
    columns: [column('name', 'Comunidad', 'c.name'), column('type', 'Tipo', labelSql('c.type', choices(['houses', 'Casas'], ['building', 'Edificio']), "'Tipo de comunidad sin informar'")), column('building', 'Edificio', 'c.building_name'), column('count', 'Capacidad guardada', 'c.unit_count', 'number'), column('floors', 'Cantidades por piso', floorDistributionSql), createdColumn('c')] },
  { key: 'accounts', label: 'Usuarios y autorizaciones', group: 'Seguridad', permission: 'users.manage', manager: true, minVersion: 6, scopeBound: true, states: choices(['active', 'Activa con acceso'], ['inactive', 'Cuenta inactiva'], ['revoked', 'Asignación revocada']),
    note: 'Cuentas relacionadas con esta comunidad. No muestra asignaciones ajenas, contraseñas, hashes o tokens.', from: 'public.profiles u JOIN public.roles r ON r.code=u.role', where: "u.role='super_admin' OR EXISTS(SELECT 1 FROM public.profile_communities g WHERE g.profile_id=u.id AND g.community_id=$7::uuid)", id: 'u.id', dateSql: calendar('u.created_at'), stateSql: "CASE WHEN NOT u.active OR u.disabled_at IS NOT NULL THEN 'inactive' WHEN u.role='super_admin' OR EXISTS(SELECT 1 FROM public.profile_communities g WHERE g.profile_id=u.id AND g.community_id=$7::uuid AND g.active) THEN 'active' ELSE 'revoked' END",
    columns: [column('name', 'Cuenta', 'u.full_name'), column('email', 'Correo', 'u.email'), column('role', 'Rol', labelSql('u.role', roleNames, "'Rol sin descripción'")), column('active', 'Estado de cuenta', "CASE WHEN u.active AND u.disabled_at IS NULL THEN 'Activa' ELSE 'Inactiva' END"), column('grant', 'Acceso de comunidad', "CASE WHEN u.role='super_admin' THEN 'Global de superadministrador' WHEN EXISTS(SELECT 1 FROM public.profile_communities g WHERE g.profile_id=u.id AND g.community_id=$7::uuid AND g.active) THEN 'Asignado' ELSE 'Revocado' END"), column('change_required', 'Cambio de contraseña requerido', "CASE WHEN u.must_change_password THEN 'Sí' ELSE 'No' END"), column('last_login', 'Último ingreso', 'u.last_login_at', 'datetime')] },
  { key: 'roles', label: 'Roles y permisos', group: 'Seguridad', permission: 'users.manage', manager: true, dateMode: 'none', note: 'Definiciones de permisos, no credenciales ni autorizaciones nuevas.', from: 'public.roles r', id: 'r.code', dateSql: 'NULL::date', stateSql: "'registered'",
    columns: [column('name', 'Rol', labelSql('r.code', roleNames, "'Rol sin descripción'")), column('description', 'Responsabilidad', 'r.description'), column('permissions', 'Permisos definidos', "(SELECT string_agg(d.description,'; ' ORDER BY d.description) FROM public.role_permissions p JOIN public.permissions d ON d.code=p.permission_code WHERE p.role_code=r.code)")] },
  { key: 'access_grants', label: 'Asignaciones de unidades', group: 'Seguridad', permission: 'users.manage', manager: true, minVersion: 6, scopeBound: true, states: choices(['active', 'Vigente'], ['inactive', 'Inhabilitada']),
    note: 'Asignaciones conservadas de esta comunidad. El ingreso sigue sujeto a todos los permisos vigentes.', from: 'profile_properties g JOIN properties p ON p.id=g.property_id JOIN public.profiles u ON u.id=g.profile_id', id: "u.id::text||':'||p.id::text", dateSql: calendar('g.created_at'), stateSql: "CASE WHEN u.active AND u.disabled_at IS NULL AND p.active AND p.deleted_at IS NULL AND (u.role='super_admin' OR EXISTS(SELECT 1 FROM public.profile_communities c WHERE c.profile_id=u.id AND c.community_id=$7::uuid AND c.active)) THEN 'active' ELSE 'inactive' END",
    columns: [column('unit', 'Unidad', 'p.unit_number'), column('account', 'Cuenta asignada', 'u.full_name'), column('email', 'Correo', 'u.email'), column('role', 'Rol', labelSql('u.role', roleNames, "'Rol sin descripción'")), column('state', 'Asignación habilitada', "CASE WHEN u.active AND u.disabled_at IS NULL AND p.active AND p.deleted_at IS NULL AND (u.role='super_admin' OR EXISTS(SELECT 1 FROM public.profile_communities c WHERE c.profile_id=u.id AND c.community_id=$7::uuid AND c.active)) THEN 'Vigente' ELSE 'Inhabilitada' END"), column('assigned_at', 'Fecha de asignación', 'g.created_at', 'datetime')] },
  { key: 'audit', label: 'Auditoría de operaciones', group: 'Seguridad', permission: 'audit.read', states: auditActions,
    note: 'Operaciones permitidas de esta comunidad. Las referencias internas se muestran abreviadas; la auditoría original se conserva sin cambios ni contenido privado.', from: 'audit_logs a LEFT JOIN public.profiles u ON u.id=a.user_id', where: user => { const tables = auditableTables(user); return tables.length ? `a.table_name IN (${tables.map(quoted).join(',')})` : 'false'; }, id: 'a.id', dateSql: calendar('a.created_at'), stateSql: 'a.action',
    columns: [column('date', 'Fecha', 'a.created_at', 'datetime'), column('action', 'Acción', labelSql('a.action', auditActions, "'Operación registrada'")), column('resource', 'Recurso', labelSql('a.table_name', auditResourceChoices(0), "'Registros de la comunidad'")), column('record', 'Referencia', `CASE WHEN nullif(btrim(a.record_id),'') IS NULL THEN 'Sin referencia informada' ELSE ${labelSql('a.table_name', auditResourceChoices(1), "'Registro'")}||' · referencia '||a.record_id END`), column('actor', 'Cuenta responsable', 'u.full_name')] },
  { key: 'documents', label: 'Documentos registrados', group: 'Documentos', permission: 'users.manage', manager: true, states: choices(['application/pdf', 'PDF'], ['image/png', 'PNG'], ['image/jpeg', 'JPEG']),
    note: 'Inventario local para superadmin: solo metadatos de esta comunidad, sin rutas de almacenamiento ni contenido binario.', from: 'files f LEFT JOIN public.profiles u ON u.id=f.uploaded_by', where: "f.bucket='local'", id: 'f.id', dateSql: calendar('f.created_at'), stateSql: 'f.mime_type',
    columns: [column('name', 'Nombre informado', 'f.filename'), column('folder', 'Área', labelSql("split_part(f.path,'/',1)", documentAreas, "'Otros documentos'")), column('mime', 'Formato', labelSql('f.mime_type', documentFormats, "'Otro formato de documento'")), column('size', 'Tamaño (octetos)', 'f.size_bytes', 'number'), column('account', 'Cuenta de carga', 'u.full_name'), createdColumn('f')] },
  { key: 'dashboard', label: 'Indicadores actuales', group: 'Indicadores', permission: 'finance.read', dateMode: 'none', special: 'dashboard', note: 'Indicadores canónicos actuales de esta comunidad; no combina otras comunidades ni inventa un corte histórico.' },
  { key: 'monthly_summary', label: 'Resumen mensual', group: 'Indicadores', permission: 'finance.read', dateRequired: true, special: 'monthly', dateLabel: 'Meses completos del rango, dentro de un mismo año', note: 'Serie mensual canónica: ingresos aprobados y egresos pagados. Incluye los meses completos seleccionados, no fracciones de mes.' }
];

async function capabilities() {
  const version = Number((await controlDb.query('SELECT max(version) AS version FROM public.schema_migrations'))[0]?.version || 0);
  return { version, labor: version >= 7 && await laborReady() };
}
function permitted(definition: Definition, user: AuthUser) { return can(user, definition.permission) && (!definition.manager || user.role === 'super_admin'); }
export async function getReportCatalog() {
  const user = demand('finance.read'); const ready = await capabilities();
  return { maxRows: MAX_ROWS, types: definitions.filter(def => permitted(def, user) && ready.version >= (def.minVersion || 3) && (!def.labor || ready.labor)).map(def => ({
    key: def.key, label: def.label, group: def.group, title: def.label, note: def.note, mode: def.mode || 'records',
    endpoint: def.mode === 'financial' ? null : '/reports/records/' + def.key,
    states: def.states || [], dateRequired: def.dateRequired === true, dateMode: def.dateMode || 'range', dateLabel: def.dateLabel || 'Fecha de registro',
    unitStates: def.unitStates === true, occupancyStates: def.unitStates ? occupancy : [], commercialStates: def.unitStates ? commercial : []
  })) };
}
function optionalString(query: Row, key: string, maximum = 300): string | null {
  const value = query[key]; if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || value.length > maximum) throw new HttpError(400, 'Filtro no válido: ' + key);
  return value.trim() || null;
}
const normalized = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
function filters(def: Definition, query: Row) {
  for (const key of Object.keys(query)) if (!['from', 'to', 'status', 'search', 'occupancy', 'commercial', 'community_id'].includes(key)) throw new HttpError(400, 'Filtro no admitido: ' + key);
  const from = optionalString(query, 'from'); const to = optionalString(query, 'to');
  if (from) date(from, 'Desde'); if (to) date(to, 'Hasta');
  if (from?.startsWith('0000') || to?.startsWith('0000')) throw new HttpError(400, 'El año de las fechas debe ser mayor que cero');
  if (def.dateRequired && (!from || !to) || from && to && from > to) throw new HttpError(400, 'Seleccione un rango de fechas válido');
  if (def.dateMode === 'none' && (from || to)) throw new HttpError(400, 'Este reporte consulta el estado actual, sin rango de fechas');
  const status = optionalString(query, 'status', 80); const occupied = optionalString(query, 'occupancy', 40); const market = optionalString(query, 'commercial', 40);
  if (status && !def.states?.some(state => state.value === status)) throw new HttpError(400, 'Estado no permitido para este reporte');
  if (occupied && (!def.unitStates || !occupancy.some(state => state.value === occupied))) throw new HttpError(400, 'Ocupación no válida');
  if (market && (!def.unitStates || !commercial.some(state => state.value === market))) throw new HttpError(400, 'Situación comercial no válida');
  return { from, to, status, occupancy: occupied, commercial: market, search: normalized(reportText(optionalString(query, 'search') || '')) };
}
function result(def: Definition, columns: Array<Omit<Column, 'sql'>>, rows: unknown[][]) {
  if (rows.length > MAX_ROWS) throw new HttpError(413, 'El reporte supera 10.000 filas. Acote fechas, estado o búsqueda; no se exportó un resultado parcial.');
  const presentedRows = rows.map(row => row.map(value => typeof value === 'string' ? reportText(value) : value));
  return { type: def.key, title: def.label, note: def.note, columns, rows: presentedRows, count: rows.length, totalKind: 'count', total: rows.length };
}
export async function getRecordReport(key: string, query: Row = {}) {
  const user = demand('finance.read'); const def = definitions.find(candidate => candidate.key === key && candidate.mode !== 'financial');
  if (!def) throw new HttpError(404, 'Tipo de reporte de registros no encontrado');
  if (!permitted(def, user)) throw new HttpError(403, 'No tiene permiso para este reporte');
  const ready = await capabilities();
  if (ready.version < (def.minVersion || 3) || def.labor && !ready.labor) throw new HttpError(503, 'La estructura de este reporte no está disponible en esta comunidad');
  const selected = filters(def, query);
  if (def.special === 'dashboard') {
    const values: Row = await getKPIs();
    const rows = [['Mes', values.month, 'período'], ['Ingresos aprobados del mes', String(values.totalIncome), 'Pesos chilenos'], ['Egresos pagados del mes', String(values.totalExpenses), 'Pesos chilenos'], ['Diferencia informada', String(values.balance), 'Pesos chilenos'], ['Saldo pendiente total (incluye futuros)', String(values.totalDebt), 'Pesos chilenos'], ['Unidades activas', String(values.totalProperties), 'unidades'], ['Unidades con morosidad', String(values.totalDebtors), 'unidades'], ['Pagos pendientes', String(values.pendingPayments), 'registros'], ['Cobros vencidos', String(values.overdueCharges), 'registros']];
    return result(def, [{ key: 'indicator', label: 'Indicador', format: 'text' }, { key: 'value', label: 'Valor', format: 'text' }, { key: 'unit', label: 'Unidad de medida', format: 'text' }], rows.filter(row => !selected.search || normalized(row.join(' ')).includes(selected.search)));
  }
  if (def.special === 'monthly') {
    if (selected.from!.slice(0, 4) !== selected.to!.slice(0, 4)) throw new HttpError(400, 'El resumen mensual admite un mismo año por consulta');
    const year = selected.from!.slice(0, 4); const series = await getMonthlyData(year);
    const rows = series.income.map((income, index) => [`${year}-${String(index + 1).padStart(2, '0')}-01`, income, series.expense[index]])
      .filter(row => String(row[0]).slice(0, 7) >= selected.from!.slice(0, 7) && String(row[0]).slice(0, 7) <= selected.to!.slice(0, 7) && (!selected.search || normalized(row.join(' ')).includes(selected.search)));
    return result(def, [{ key: 'period', label: 'Período', format: 'period' }, { key: 'income', label: 'Ingresos aprobados', format: 'money' }, { key: 'expenses', label: 'Egresos pagados', format: 'money' }], rows);
  }
  const columns = def.columns!;
  const where = typeof def.where === 'function' ? def.where(user) : def.where || 'true';
  const sql = `SELECT ${columns.map(field => `(${field.sql}) AS "${field.key}"`).join(',')}, (${def.id})::text AS record_key,
    (${def.stateSql || "'registered'"})::text AS state_code, (${def.dateSql || 'NULL::date'})::date AS date_value,
    (${def.occupancySql || "''"})::text AS occupancy_code, (${def.commercialSql || "''"})::text AS commercial_code,
    ${maskedTextSql(`concat_ws(' ',${columns.map(field => `(${field.sql})::text`).join(',')})`)} AS search_value FROM ${def.from} WHERE (${where})`;
  const search = selected.search ? '%' + selected.search.replace(/[\\%_]/g, '\\$&') + '%' : null;
  const values: unknown[] = [selected.status, selected.from, selected.to, search, selected.occupancy, selected.commercial];
  if (def.scopeBound) values.push(communityScope()?.id || null);
  const rows = await db.query(`SELECT r.* FROM (${sql}) r WHERE ($1::text IS NULL OR r.state_code=$1)
    AND ($2::date IS NULL OR r.date_value >= $2::date) AND ($3::date IS NULL OR r.date_value <= $3::date)
    AND ($4::text IS NULL OR translate(lower(regexp_replace(r.search_value,'\\s+',' ','g')),'áéíóúüñ','aeiouun') LIKE $4 ESCAPE '\\')
    AND ($5::text IS NULL OR r.occupancy_code=$5) AND ($6::text IS NULL OR r.commercial_code=$6)
    ORDER BY r.date_value DESC NULLS LAST,r.record_key LIMIT ${MAX_ROWS + 1}`, values);
  return result(def, columns.map(({ sql: _sql, ...field }) => field), rows.map(row => columns.map(field => row[field.key] ?? null)));
}
