import { createHash } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { Database, Queryable, Row } from '../scr/config/database.js';
import { BUSINESS_TABLES } from '../scr/services/communityProvisioningService.js';
import { communityLayout } from '../scr/services/communityService.js';
import { normalizeContractDraft } from '../scr/services/employeeContractTemplates.js';
import { renderUnitAdministrativePdf,type UnitAdministrativeSnapshot } from '../scr/services/portalDocumentService.js';

const CONTROL_TABLES = ['auth_sessions','auth_tokens','communities','permissions','profile_communities','profiles','role_permissions','roles','schema_migrations'];
export const RESET_NAMES = ['las flores 3','prueba2'];
const VERSION = 'community-review-ten-20261125-v1';
const TEN_TABLES = ['owners','properties','profile_properties','tenants','tenant_history','charges','payments','payment_details','providers',
  'expense_categories','expenses','employees','employee_contracts','employee_contract_drafts','employee_licenses','employee_vacations','payslips','monthly_closures','certificates'];
export class ResetRefused extends Error {}
function requireReset(condition: unknown, message: string): asserts condition { if (!condition) throw new ResetRefused('Reset refused: ' + message); }
const ident = (name: string) => { requireReset(/^[a-z_][a-z0-9_]*$/.test(name),'unsafe SQL identifier'); return '"' + name + '"'; };
const table = (schema: string, name: string) => ident(schema) + '.' + ident(name);
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function uuid(value: unknown) { const h = digest(value); return `${h.slice(0,8)}-${h.slice(8,12)}-8${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`; }
function period(today: string, offset = 0) { const d = new Date(today + 'T00:00:00Z'); return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+offset,1)).toISOString().slice(0,10); }
function plusDays(value: string, count: number) { const d = new Date(value + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+count); return d.toISOString().slice(0,10); }
export function numericRut(seed: number) {
  for (let body = seed; ; body++) {
    let sum = 0; let factor = 2;
    for (const digit of String(body).split('').reverse()) { sum += Number(digit)*factor; factor = factor === 7 ? 2 : factor+1; }
    const dv = 11-sum%11; if (dv !== 10) return `${body}-${dv === 11 ? 0 : dv}`;
  }
}
function tenLayout(community: Row) {
  const floors: number[] = []; let remaining = 10;
  if (community.type === 'building') {
    for (const count of community.floor_counts) { const used = Math.min(Number(count),remaining); if (used > 0) floors.push(used); remaining -= used; if (!remaining) break; }
    requireReset(remaining === 0,'building layout cannot supply ten existing catalog positions');
  }
  return communityLayout({ ...community, unit_count:10, floor_counts:floors });
}
interface Inspection { root: Row; communities: Row[]; inventory: Row[]; today: string; token: string }
async function inspect(client: Queryable): Promise<Inspection> {
  const [{ version }] = await client.query('SELECT max(version)::integer AS version FROM public.schema_migrations');
  requireReset(version === 8,'expected the already installed schema 8');
  const communities = await client.query('SELECT id,name,type,building_name,unit_count,floor_counts,is_current,data_schema,isolation_ready FROM public.communities ORDER BY name,id');
  requireReset(communities.length === 2 && communities.every(c => RESET_NAMES.includes(c.name)),'only the two explicitly requested communities may exist');
  requireReset(communities[0].type === 'houses' && communities[1].type === 'building','preserve the confirmed house/building types');
  requireReset(communities.every(c => c.isolation_ready && (c.is_current ? c.data_schema === 'public' : c.data_schema === 'community_' + c.id.replaceAll('-',''))),'unexpected namespace mapping');
  const roots = await client.query("SELECT id,active,disabled_at,md5(row_to_json(p)::text) AS signature FROM public.profiles p WHERE role='super_admin' ORDER BY id");
  requireReset(roots.length === 1 && roots[0].active && !roots[0].disabled_at,'exactly one active superadministrator must be preserved');
  const expected = [...CONTROL_TABLES.map(t => table('public',t)),...communities.flatMap(c => BUSINESS_TABLES.map(t => table(c.data_schema,t)))].sort();
  const actual = (await client.query("SELECT schemaname,tablename FROM pg_catalog.pg_tables WHERE schemaname='public' OR schemaname LIKE 'community_%' ORDER BY schemaname,tablename")).map(t => table(t.schemaname,t.tablename)).sort();
  requireReset(JSON.stringify(actual) === JSON.stringify(expected),'unexpected tables or another community namespace; nothing may be skipped or cascaded');
  const inventory = await client.query(expected.map(t => `SELECT '${t}' AS name,count(*)::integer AS count,md5(coalesce(string_agg(to_jsonb(r)::text,E'\\n' ORDER BY to_jsonb(r)::text),'')) AS signature FROM ${t} r`).join(' UNION ALL '));
  // PostgreSQL may run UNION ALL branches in parallel and return any order.
  inventory.sort((a,b) => a.name.localeCompare(b.name));
  for (const c of communities) requireReset(inventory.find(t => t.name === table(c.data_schema,'files'))?.count === 0,'existing private files need a separately reviewed removal plan');
  const [{ today }] = await client.query('SELECT current_date::text AS today');
  return { root:roots[0],communities,inventory,today,token:digest({ version,communities,inventory,today }) };
}
export async function previewCommunityReset(database: Database) {
  return database.transaction(async client => {
    await client.query('SET TRANSACTION READ ONLY'); const state = await inspect(client);
    return { applied:false, backupCreated:false, confirmation:state.token, preservedSuperadmin:state.root.id,
      accountsBefore:state.inventory.find(t => t.name === table('public','profiles'))!.count,
      communities:state.communities.map(c => ({ id:c.id,name:c.name,type:c.type,oldUnitCount:c.unit_count,newUnitCount:10,floorCounts:tenLayout(c).floor_counts,
        recordsPerOperationalType:10,documents:60,verifiedLegalIdentitiesCreated:0 })),
      existingCounts:state.inventory.map(({ name,count }) => ({ name,count })) };
  });
}
async function insertRows(client: Queryable, schema: string, name: string, rows: Row[]) {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]).map(ident).join(','); const target = table(schema,name);
  await client.query(`INSERT INTO ${target} (${columns}) SELECT ${columns} FROM jsonb_populate_recordset(NULL::${target},$1::jsonb)`,[JSON.stringify(rows)]);
}
interface DocumentPlan { id: string; folder: string; filename: string; title: string; lines: string[]; bytes?: Buffer; unitSnapshot?:UnitAdministrativeSnapshot }
interface Dataset { community: Row; layout: ReturnType<typeof communityLayout>; rows: Record<string,Row[]>; documents: DocumentPlan[] }
function dataset(state: Inspection, community: Row, communityIndex: number): Dataset {
  const layout = tenLayout(community); const rows: Record<string,Row[]> = Object.fromEntries(BUSINESS_TABLES.map(t => [t,[]])); const documents: DocumentPlan[] = [];
  const id = (family: string, index: number) => uuid([VERSION,state.token,community.id,family,index]);
  const rut = (family: number, index: number) => numericRut(80000000+communityIndex*100000+family*1000+index*20);
  const label = communityIndex === 0 ? 'Flores' : 'Torre'; const actor = state.root.id;
  const categories = ['Mantenimiento','Servicios','Seguridad','Limpieza','Jardinería','Reparaciones','Administración','Otros','Seguros','Equipamiento'];
  const positions = ['Administrador','Conserje','Auxiliar','Guardia','Jardinero','Personal de aseo','Mayordomo','Contador','Técnico de mantenimiento','Supervisor'];
  const paymentStates = ['approved','pending','approved','rejected','approved','pending','approved','rejected','pending','approved'];
  const doc = (folder: string,index: number,title: string,lines: string[]) => {
    const document = { id:id('file-'+folder,index),folder,filename:`${folder}-${index+1}.pdf`,title,lines:[community.name,...lines] }; documents.push(document); return `/uploads/${folder}/${document.id}.pdf`;
  };
  for (let i=0;i<10;i++) {
    const propertyId = id('properties',i); const ownerRut = rut(1,i); const tenantRut = rut(2,i); const providerRut = rut(3,i); const employeeRut = rut(4,i);
    const slot = layout.units[i]; const number = String(i+1).padStart(2,'0'); const contact = (family: string) => ({ email:`${family}.${label.toLowerCase()}.${number}@example.invalid`,phone:'+56 9 0000 0000' });
    rows.owners.push({ rut:ownerRut,full_name:`Propietario ${label} ${number}`,...contact('propietario'),address:`Dirección de ejemplo ${i+1}`,active:true });
    rows.properties.push({ id:propertyId,community_id:community.id,unit_key:slot.key,unit_number:slot.label,catalog_order:i+1,owner_rut:ownerRut,coefficient:10,active:true,occupancy_status:'rented',commercial_status:i%3 === 0 ? 'for_sale' : 'not_listed' });
    rows.profile_properties.push({ profile_id:actor,property_id:propertyId,assigned_by:actor });
    rows.tenants.push({ rut:tenantRut,full_name:`Arrendatario ${label} ${number}`,...contact('arrendatario'),property_number:slot.label,family_group:1+i%4,status:'arrendada',active:true });
    rows.tenant_history.push({ id:id('tenant_history',i),property_id:propertyId,tenant_rut:tenantRut,start_date:period(state.today,-12),active:true });
    const chargePeriod = period(state.today,-(i+1)); const amount = 30000+communityIndex*10000+i*2500; const interest = i*100; const late_fee = i%2*1000; const total = amount+interest+late_fee;
    const allocated = Math.floor(total*0.4); const paymentAmount = allocated+(i === 0 ? 1000 : 0);
    rows.charges.push({ id:id('charges',i),property_id:propertyId,period:chargePeriod,concept:`Gasto común ${chargePeriod.slice(0,7)}`,amount,interest,late_fee,due_date:plusDays(chargePeriod,9),status:paymentStates[i] === 'approved' ? 'partial' : 'overdue' });
    const receipt = doc('receipts',i,'Antecedentes de pago',[`Unidad: ${slot.label}`,`Monto informado: $${paymentAmount.toLocaleString('es-CL')}`,`Estado: ${paymentStates[i]}`,`Referencia: ${label}-${number}`]);
    rows.payments.push({ id:id('payments',i),property_id:propertyId,amount:paymentAmount,payment_date:state.today,method:['transferencia','efectivo','deposito','cheque'][i%4],reference:`${label}-${number}`,receipt_url:receipt,status:paymentStates[i],rejection_reason:paymentStates[i] === 'rejected' ? 'El comprobante no coincide con el monto informado.' : null,created_by:actor });
    rows.payment_details.push({ id:id('payment_details',i),payment_id:id('payments',i),charge_id:id('charges',i),amount:allocated });
    rows.providers.push({ rut:providerRut,name:`Servicios ${label} ${number}`,...contact('proveedor'),address:`Dirección comercial de ejemplo ${i+1}`,active:true });
    rows.expense_categories.push({ id:id('expense_categories',i),name:categories[i],description:`Servicios de ${categories[i].toLowerCase()}` });
    const expenseAmount = 20000+communityIndex*5000+i*3000;
    rows.expenses.push({ id:id('expenses',i),provider_rut:providerRut,category_id:id('expense_categories',i),amount:expenseAmount,description:`Servicio de ${categories[i].toLowerCase()}`,expense_date:state.today,status:['pending','approved','paid'][i%3],receipt_url:doc('expenses',i,'Antecedentes de egreso',[`Proveedor: Servicios ${label} ${number}`,`Monto: $${expenseAmount.toLocaleString('es-CL')}`]),created_by:actor });
    const employee = { rut:employeeRut,full_name:`Empleado ${label} ${number}`,position:positions[i],salary:650000+communityIndex*20000+i*35000,...contact('empleado'),start_date:period(state.today,-12),status:'activo',active:true };
    rows.employees.push(employee); const contractType = ['indefinido','plazo_fijo','honorarios'][i%3]; const contractStart = period(state.today,-1); const contractEnd = contractType === 'plazo_fijo' ? plusDays(period(state.today,5),-1) : null;
    const contractPdf = doc('contracts',i,'Antecedentes de contrato laboral',[`Empleado: ${employee.full_name}`,`RUT: ${employeeRut}`,`Remuneración informada: $${employee.salary.toLocaleString('es-CL')}`,'Datos ficticios para revisión. No contiene firmas de las partes.']);
    rows.employee_contracts.push({ id:id('employee_contracts',i),employee_rut:employeeRut,contract_type:contractType,start_date:contractStart,end_date:contractEnd,salary:employee.salary,contract_url:contractPdf,file_url:contractPdf,file_name:`contracts-${i+1}.pdf`,file_type:'pdf',status:'active',active:true });
    const draft = normalizeContractDraft({ contract_type:contractType,terms:{ employer_name:`Empleador de ejemplo ${label}`,employer_rut:rut(5,0),employer_address:'Dirección de ejemplo 100',representative_name:`Representante ficticio ${label}`,representative_rut:rut(6,0),worker_nationality:'Chilena',worker_address:`Dirección de ejemplo ${i+1}`,city:'Ciudad de ejemplo',functions:positions[i],workplace:`Instalaciones de ${community.name}`,payment_terms:'Mensual, mediante transferencia informada',worker_birth_date:'1990-01-01',document_date:state.today,employment_start_date:employee.start_date,start_date:contractStart,end_date:contractEnd,amount:employee.salary,schedule_kind:'ordinary',weekly_hours:40,schedule_description:'Jornada distribuida de lunes a viernes, con colación separada.',independent_acknowledgement:true,additional_terms:'Datos ficticios para revisión del borrador; sin firma.' } },employee);
    rows.employee_contract_drafts.push({ id:id('employee_contract_drafts',i),employee_rut:employeeRut,...draft,created_by:actor });
    const licenseStart = plusDays(period(state.today,-1),i);
    rows.employee_licenses.push({ id:id('employee_licenses',i),employee_rut:employeeRut,license_type:'Licencia de ejemplo',start_date:licenseStart,end_date:plusDays(licenseStart,2),notes:'Antecedente ficticio, sin diagnóstico clínico.',file_url:doc('licenses',i,'Antecedente administrativo de licencia',[`Empleado: ${employee.full_name}`,`Período: ${licenseStart} a ${plusDays(licenseStart,2)}`,'Ejemplo ficticio; no reemplaza un documento emitido por un profesional de salud.']),file_name:`licenses-${i+1}.pdf`,file_type:'pdf',status:'expired' });
    const vacationStart = plusDays(period(state.today,1),i*7);
    rows.employee_vacations.push({ id:id('employee_vacations',i),employee_rut:employeeRut,replacement_rut:rut(4,(i+1)%10),start_date:vacationStart,end_date:plusDays(vacationStart,2),notes:'Período programado de ejemplo.',status:'scheduled',created_by:actor });
    const bonuses = 20000+i*1000; const deductions = 10000+i*500;
    rows.payslips.push({ id:id('payslips',i),employee_rut:employeeRut,period:period(state.today),base_salary:employee.salary,bonuses,deductions,notes:'Importes ficticios ingresados para revisar el módulo; no se calculan cotizaciones.',pdf_url:doc('payslips',i,'Resumen de liquidación',[`Empleado: ${employee.full_name}`,`Período: ${period(state.today).slice(0,7)}`,`Base: $${employee.salary.toLocaleString('es-CL')}`,`Bonos: $${bonuses.toLocaleString('es-CL')}`,`Descuentos: $${deductions.toLocaleString('es-CL')}`,`Total: $${(employee.salary+bonuses-deductions).toLocaleString('es-CL')}`]),created_by:actor });
    const certificateUrl = doc('certificates',i,'Antecedentes de unidad',[`Unidad: ${slot.label}`,`Propietario registrado: Propietario ${label} ${number}`,`Identificador registrado: ${ownerRut}`,'Documento administrativo interno basado en los registros de la aplicación.']);
    documents.at(-1)!.unitSnapshot={community:community.name,unit:slot.label,owner:`Propietario ${label} ${number}`,identifier:ownerRut,scope:'Documento administrativo interno basado en los registros de la aplicación.',registeredAt:state.today,reference:id('certificates',i)};
    rows.certificates.push({ id:id('certificates',i),property_id:propertyId,file_id:documents.at(-1)!.id,title:`Antecedentes de unidad ${i+1}`,certificate_type:'other',status:'issued',created_by:actor });
    requireReset(certificateUrl.includes(documents.at(-1)!.id),'document relationship mismatch');
  }
  for (let i=0;i<10;i++) {
    const p = period(state.today,-(i+1)); const end = plusDays(period(p,1),-1); const relevant = rows.charges.filter(c => c.period <= p);
    rows.monthly_closures.push({ id:id('monthly_closures',i),period:p,total_income:0,total_expenses:0,total_debt:relevant.reduce((sum,c) => sum+c.amount+c.interest+c.late_fee,0),snapshot:{ as_of:end,source:VERSION,charge_count:relevant.length },created_by:actor });
  }
  return { community,layout,rows,documents };
}
async function render(document: DocumentPlan) {
  if(document.unitSnapshot)return renderUnitAdministrativePdf(document.unitSnapshot);
  const pdf = new PDFDocument({ size:'A4',margin:50,info:{ Title:document.title,Author:'Administrador Condominio' } });
  const chunks: Buffer[] = []; const complete = new Promise<Buffer>((resolve,reject) => { pdf.on('data',chunk => chunks.push(Buffer.from(chunk))); pdf.on('end',() => resolve(Buffer.concat(chunks))); pdf.on('error',reject); });
  pdf.font(fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf',import.meta.url))).fontSize(18).text(document.title);
  pdf.moveDown().fontSize(11); for (const line of document.lines) pdf.text(line).moveDown(.5);
  pdf.end(); return complete;
}
export async function applyCommunityReset(database: Database, expectedToken: string, uploadRoot: string) {
  requireReset(/^[a-f0-9]{64}$/.test(expectedToken),'the exact fresh preview confirmation is required');
  const planned = await database.transaction(async client => { await client.query('SET TRANSACTION READ ONLY'); const s = await inspect(client); requireReset(s.token === expectedToken,'database changed since preview'); return s; });
  const sets = planned.communities.map((c,i) => dataset(planned,c,i));
  for (const set of sets) for (const document of set.documents) document.bytes = await render(document);
  const created: string[] = []; const outcome: { report: Row | null } = { report:null };
  try {
    return await database.transaction(async client => {
      await client.query("SET LOCAL lock_timeout='5s'");
      const locks = [...CONTROL_TABLES.map(t => table('public',t)),...planned.communities.flatMap(c => BUSINESS_TABLES.map(t => table(c.data_schema,t)))].sort();
      await client.query(`LOCK TABLE ${locks.join(',')} IN EXCLUSIVE MODE`);
      const state = await inspect(client); requireReset(state.token === expectedToken,'database changed before exclusive reset');
      await client.query("SELECT set_config('app.user_id',$1,true)",[state.root.id]);
      // Exact reviewed business tables only: never CASCADE, never the account,
      // policy, registry or migration tables. PostgreSQL rolls this back too.
      const business = sets.flatMap(set => BUSINESS_TABLES.map(name => table(set.community.data_schema,name)));
      await client.query(`TRUNCATE ${business.join(',')} RESTRICT`);
      await client.query('DELETE FROM public.profile_communities');
      await client.query('DELETE FROM public.auth_tokens WHERE profile_id<>$1',[state.root.id]);
      await client.query('DELETE FROM public.auth_sessions WHERE profile_id<>$1',[state.root.id]);
      await client.query('UPDATE public.communities SET created_by=$1 WHERE created_by<>$1',[state.root.id]);
      // Remove old identity/grant deletion snapshots as explicitly requested;
      // subsequent auditing records only the new fictional dataset.
      await client.query('DELETE FROM public.profiles WHERE id<>$1',[state.root.id]);
      await client.query('DELETE FROM public.audit_logs');
      for (const set of sets) {
        const schema = set.community.data_schema;
        await client.query('UPDATE public.communities SET unit_count=10,floor_counts=$1,updated_at=now() WHERE id=$2',[JSON.stringify(set.layout.floor_counts),set.community.id]);
        for (const document of set.documents) {
          const base = schema === 'public' ? uploadRoot : path.join(uploadRoot,'communities',set.community.id);
          const relative = `${document.folder}/${document.id}.pdf`; const filename = path.join(base,relative);
          await mkdir(path.dirname(filename),{ recursive:true }); await writeFile(filename,document.bytes!,{ flag:'wx' }); created.push(filename);
          set.rows.files.push({ id:document.id,bucket:'local',path:relative,filename:document.filename,mime_type:'application/pdf',size_bytes:document.bytes!.length,entity:VERSION,entity_id:document.id,uploaded_by:state.root.id });
        }
        for (const name of ['owners','properties','profile_properties','tenants','tenant_history','providers','expense_categories','employees','files',
          'charges','payments','payment_details','expenses','employee_contracts','employee_contract_drafts','employee_licenses','employee_vacations','payslips','certificates','monthly_closures']) await insertRows(client,schema,name,set.rows[name]);
        await client.query(`INSERT INTO ${table(schema,'audit_logs')}(user_id,action,table_name,new_data) VALUES($1,'RESET_SEED','review_dataset',$2)`,[state.root.id,JSON.stringify({ version:VERSION,confirmation:expectedToken,fictional:true,backup_created:false,units:10,records_per_operational_type:10 })]);
      }
      const report = [];
      for (const set of sets) {
        const schema = set.community.data_schema;
        const counts = await client.query(TEN_TABLES.map(t => `SELECT '${t}' AS name,count(*)::integer AS count FROM ${table(schema,t)}`).join(' UNION ALL '));
        requireReset(counts.every(c => c.count === 10),'an operational table does not contain exactly ten rows');
        const [money] = await client.query(`SELECT sum(total)::bigint AS total,sum(paid_amount)::bigint AS paid,sum(balance)::bigint AS balance,count(*) FILTER(WHERE balance>0 AND due_date<current_date)::integer AS debtors FROM ${table(schema,'charge_balances')}`);
        requireReset(money.debtors === 10 && money.total-money.paid === money.balance,'canonical debt validation failed');
        const [paid] = await client.query(`SELECT coalesce(sum(d.amount),0)::bigint AS total FROM ${table(schema,'payment_details')} d JOIN ${table(schema,'payments')} p ON p.id=d.payment_id WHERE p.status='approved'`);
        requireReset(paid.total === money.paid,'pending or rejected payments reduced debt');
        report.push({ id:set.community.id,name:set.community.name,units:10,rootUnitGrants:10,counts,debtors:money.debtors,totalCharges:money.total,approvedAllocations:money.paid,totalDebt:money.balance,documents:set.documents.length,floorCounts:set.layout.floor_counts });
      }
      const [root] = await client.query('SELECT md5(row_to_json(p)::text) AS signature FROM public.profiles p WHERE id=$1',[state.root.id]);
      requireReset(root?.signature === state.root.signature,'superadministrator account changed');
      for (const name of ['roles','permissions','role_permissions','schema_migrations']) {
        const [after] = await client.query(`SELECT md5(coalesce(string_agg(to_jsonb(r)::text,E'\\n' ORDER BY to_jsonb(r)::text),'')) AS signature FROM ${table('public',name)} r`);
        requireReset(after.signature === state.inventory.find(t => t.name === table('public',name))!.signature,'global policy or schema changed');
      }
      const [{ count }] = await client.query('SELECT count(*)::integer AS count FROM public.profiles'); requireReset(count === 1,'another login account remains');
      outcome.report = { applied:true,backupCreated:false,superadminUnchanged:true,globalPolicyUnchanged:true,remainingAccounts:1,removedAccounts:planned.inventory.find(t => t.name === table('public','profiles'))!.count-1,communities:report };
      return outcome.report;
    });
  } catch (error) {
    // A lost COMMIT acknowledgement must never delete documents belonging to a
    // successfully committed reset. Reconcile the transaction's own markers.
    if (outcome.report) {
      let markers: Row[];
      try {
        markers = await database.transaction(async client => {
          await client.query('SET TRANSACTION READ ONLY');
          return client.query(sets.map(set => `SELECT count(*)::integer AS count FROM ${table(set.community.data_schema,'audit_logs')} WHERE action='RESET_SEED' AND new_data->>'confirmation'=$1`).join(' UNION ALL '),[expectedToken]);
        });
      } catch { throw new ResetRefused('Reset refused: commit outcome is uncertain; new document files were retained. Inspect state before retrying.'); }
      requireReset(markers.length === sets.length,'incomplete commit confirmation; new documents retained');
      if (markers.every(row => row.count === 1)) return { ...outcome.report,commitAcknowledgementRecovered:true };
      requireReset(markers.every(row => row.count === 0),'partial or uncertain commit markers; new documents retained');
    }
    for (const filename of created) await unlink(filename).catch(() => {});
    throw error;
  }
}
