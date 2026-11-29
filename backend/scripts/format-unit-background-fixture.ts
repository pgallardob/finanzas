import { createHash,randomUUID } from 'node:crypto';
import { readFile,writeFile,rename,unlink } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument,PDFDict,PDFName } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Database,Queryable,Row } from '../scr/config/database.js';
import { renderUnitAdministrativePdf,UNIT_ADMINISTRATIVE_FORMAT,type UnitAdministrativeSnapshot } from '../scr/services/portalDocumentService.js';

const ORIGIN='community-review-ten-20261125-v1';
const SCOPE='Documento administrativo interno basado en los registros de la aplicación.';
const hash=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
export class UnitFormatRefused extends Error {}
function check(condition:unknown,message:string):asserts condition {if(!condition)throw new UnitFormatRefused('Unit format refused: '+message);}
const quote=(name:string)=>{check(/^[a-z_][a-z0-9_]*$/.test(name),'unsafe identifier');return '"'+name+'"';};
interface Target extends Row {schema:string;community_id:string;filename:string;old:Buffer;digest:string;snapshot:UnitAdministrativeSnapshot;fresh?:Buffer}

export async function unitPdfText(bytes:Buffer){
  const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:false,disableFontFace:true,useWorkerFetch:false});
  try{const doc=await task.promise;check(doc.numPages===1,'unit document must remain one complete page');const content=await(await doc.getPage(1)).getTextContent();
    const lines:string[]=[];let line='';for(const item of content.items){if(!('str'in item))continue;line+=item.str;if(item.hasEOL){if(line.trim())lines.push(line.trim());line='';}}if(line.trim())lines.push(line.trim());return lines;
  }finally{await task.destroy();}
}
async function unsigned(bytes:Buffer){
  check(!/\/ByteRange\s*\[/.test(bytes.toString('latin1')),'a signed document must not be rewritten');
  const doc=await PDFDocument.load(bytes,{updateMetadata:false});
  check(!doc.catalog.has(PDFName.of('Perms'))&&!doc.getForm().getFields().length,'forms or certified documents must not be rewritten');
  for(const[,object]of doc.context.enumerateIndirectObjects())if(object instanceof PDFDict)check(!object.has(PDFName.of('ByteRange'))&&object.get(PDFName.of('Type'))?.toString()!=='/Sig'&&object.get(PDFName.of('FT'))?.toString()!=='/Sig','a signature dictionary must not be rewritten');
  check(doc.getTitle()==='Antecedentes de unidad'&&doc.getProducer()?.startsWith('PDFKit'),'unexpected document producer or title');return doc;
}
async function plan(client:Queryable,uploadRoot:string,lock=false){
  const communities=await client.query("SELECT id,name,data_schema FROM public.communities WHERE name IN ('las flores 3','prueba2') ORDER BY name");
  check(communities.length===2,'both explicitly requested communities are required');const targets:Target[]=[];const already:Row[]=[];
  for(const community of communities){
    check(community.data_schema==='public'||community.data_schema==='community_'+community.id.replaceAll('-',''),'unexpected community namespace');const schema=quote(community.data_schema);
    const rows=await client.query(`SELECT c.id,c.title,c.status,c.created_by,c.created_at::date::text AS registered_at,c.file_id,f.path,f.filename AS original_filename,f.mime_type,f.size_bytes,f.entity,f.entity_id
      FROM ${schema}.certificates c JOIN ${schema}.files f ON f.id=c.file_id
      WHERE c.deleted_at IS NULL AND c.status='issued' AND c.certificate_type='other' AND c.title ~ '^Antecedentes de unidad [0-9]+$' AND f.entity=$1 ORDER BY c.id ${lock?'FOR UPDATE OF c,f':''}`,[ORIGIN]);
    for(const row of rows){
      check(row.entity_id===row.file_id&&row.path===`certificates/${row.file_id}.pdf`&&row.mime_type==='application/pdf','unexpected original file binding');
      const filename=community.data_schema==='public'?path.join(uploadRoot,row.path):path.join(uploadRoot,'communities',community.id,row.path);
      const old=await readFile(filename);check(old.length===row.size_bytes,'stored file changed without its metadata');const pdf=await unsigned(old);
      if(pdf.getSubject()===UNIT_ADMINISTRATIVE_FORMAT){already.push({community:community.name,id:row.id,digest:hash(old)});continue;}
      check(!pdf.getSubject()&&pdf.getAuthor()==='Administrador Condominio','only the original basic system-generated files may be reformatted');
      const lines=await unitPdfText(old);
      check(lines.length===6&&lines[0]==='Antecedentes de unidad'&&lines[2].startsWith('Unidad: ')
        &&lines[3].startsWith('Propietario registrado: ')&&lines[4].startsWith('Identificador registrado: ')&&lines[5]===SCOPE,'original content does not match the generated administrative snapshot');
      const snapshot={community:lines[1],unit:lines[2].slice(8),owner:lines[3].slice('Propietario registrado: '.length),identifier:lines[4].slice('Identificador registrado: '.length),scope:lines[5],registeredAt:row.registered_at,reference:row.id};
      targets.push({...row,schema:community.data_schema,community_id:community.id,filename,old,digest:hash(old),snapshot});
    }
  }
  const token=hash(JSON.stringify({version:UNIT_ADMINISTRATIVE_FORMAT,targets:targets.map(({schema,id,title,status,created_by,file_id,path,original_filename,mime_type,entity,entity_id,size_bytes,digest,snapshot})=>({schema,id,title,status,created_by,file_id,path,original_filename,mime_type,entity,entity_id,size_bytes,digest,snapshot})),already}));
  return{targets,already,token};
}
export async function previewUnitBackgroundFormat(database:Database,uploadRoot:string){
  return database.transaction(async client=>{await client.query('SET TRANSACTION READ ONLY');const p=await plan(client,uploadRoot);return{applied:false,backupCreated:false,confirmation:p.token,wouldUpdate:p.targets.length,alreadyFormatted:p.already.length,
    documents:p.targets.map(t=>({id:t.id,community:t.snapshot.community,unit:t.snapshot.unit,owner:t.snapshot.owner,identifier:t.snapshot.identifier,registeredAt:t.snapshot.registeredAt}))};});
}
export async function atomicUnitPdfWrite(filename:string,bytes:Buffer){
  const temporary=filename+'.format-'+randomUUID()+'.tmp';
  try{await writeFile(temporary,bytes,{flag:'wx'});await rename(temporary,filename);}finally{await unlink(temporary).catch(()=>{});}
}
export async function applyUnitBackgroundFormat(database:Database,uploadRoot:string,expected:string,writer=atomicUnitPdfWrite){
  check(/^[a-f0-9]{64}$/.test(expected),'a fresh preview confirmation is required');
  const prepared=await database.transaction(async c=>{await c.query('SET TRANSACTION READ ONLY');const p=await plan(c,uploadRoot);check(p.token===expected,'documents changed since preview');return p;});
  if(!prepared.targets.length)return{applied:false,updated:0,alreadyFormatted:prepared.already.length,backupCreated:false};
  for(const target of prepared.targets){
    target.fresh=await renderUnitAdministrativePdf(target.snapshot);const text=(await unitPdfText(target.fresh)).join(' ');
    for(const value of [target.snapshot.community,target.snapshot.unit,target.snapshot.owner,target.snapshot.identifier,target.snapshot.scope])check(text.includes(value),'professional output would omit or change original facts');
  }
  const replaced:Target[]=[];const operation=randomUUID();const outcome:{report:Row|null}={report:null};
  try{return await database.transaction(async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');await c.query("SET LOCAL lock_timeout='5s'");
    const current=await plan(c,uploadRoot,true);check(current.token===expected,'documents changed before file replacement');
    for(const target of prepared.targets){
      check(hash(await readFile(target.filename))===target.digest,'an original changed on disk');
      await writer(target.filename,target.fresh!);replaced.push(target);
      const schema=quote(target.schema);const updated=await c.query(`UPDATE ${schema}.files SET size_bytes=$1 WHERE id=$2 AND size_bytes=$3 RETURNING id`,[target.fresh!.length,target.file_id,target.size_bytes]);check(updated.length===1,'file metadata changed concurrently');
      await c.query(`INSERT INTO ${schema}.audit_logs(user_id,action,table_name,record_id,old_data,new_data) VALUES($1,'UPDATE','files',$2,$3,$4)`,[target.created_by,target.file_id,
        JSON.stringify({size_bytes:target.size_bytes,sha256:target.digest}),JSON.stringify({size_bytes:target.fresh!.length,sha256:hash(target.fresh!),format:UNIT_ADMINISTRATIVE_FORMAT,format_operation:operation})]);
    }
    outcome.report={applied:true,updated:replaced.length,alreadyFormatted:prepared.already.length,backupCreated:false,originalFactsPreserved:true,documentIdsPreserved:true,format:UNIT_ADMINISTRATIVE_FORMAT};return outcome.report;
  });}catch(error){
    if(outcome.report){
      let committed:number;
      try{committed=await database.transaction(async c=>{await c.query('SET TRANSACTION READ ONLY');let count=0;for(const schema of new Set(prepared.targets.map(t=>t.schema))){const[row]=await c.query(`SELECT count(*)::integer AS count FROM ${quote(schema)}.audit_logs WHERE new_data->>'format_operation'=$1`,[operation]);count+=row.count;}return count;});}
      catch{throw new UnitFormatRefused('Unit format refused: commit outcome uncertain; new document bytes retained for inspection.');}
      if(committed===prepared.targets.length)return{...outcome.report,commitAcknowledgementRecovered:true};
      check(committed===0,'partial or uncertain metadata outcome; new document bytes retained');
    }
    const failures:string[]=[];for(const target of replaced)try{await atomicUnitPdfWrite(target.filename,target.old);}catch{failures.push(target.file_id);}
    if(failures.length)throw new UnitFormatRefused('Unit format refused: SQL was not confirmed and '+failures.length+' file restorations require inspection.');
    throw error;
  }
}
