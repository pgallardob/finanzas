import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import PDFKit from 'pdfkit';
import {PDFDocument} from 'pdf-lib';
import type {Database} from '../scr/config/database.js';
import {TestDatabase,startTestApp} from './helpers.js';
import {previewUnitBackgroundFormat,applyUnitBackgroundFormat,atomicUnitPdfWrite,unitPdfText} from '../scripts/format-unit-background-fixture.js';
import {UNIT_ADMINISTRATIVE_FORMAT} from '../scr/services/portalDocumentService.js';

const scope='Documento administrativo interno basado en los registros de la aplicación.';
async function original(community:string,unit:string,owner:string,rut:string){return new Promise<Buffer>(resolve=>{const doc=new PDFKit({size:'A4',margin:50,info:{Title:'Antecedentes de unidad',Author:'Administrador Condominio'}});const chunks:Buffer[]=[];doc.on('data',b=>chunks.push(Buffer.from(b)));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.font(fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf',import.meta.url))).fontSize(18).text('Antecedentes de unidad');doc.moveDown().fontSize(11);for(const line of[community,`Unidad: ${unit}`,`Propietario registrado: ${owner}`,`Identificador registrado: ${rut}`,scope])doc.text(line).moveDown(.5);doc.end();});}
async function fixture(){
 const previous=process.env.UPLOAD_DIR;const directory=await mkdtemp(path.join(process.platform==='win32'?path.join(os.tmpdir(),'opencode'):os.tmpdir(),'unit-format-isolated-'));process.env.UPLOAD_DIR=directory;
 const database=new TestDatabase();await database.setup();const app=await startTestApp(database,{admin:true});
 try{
 const first=await app.request('/api/community','PUT',{name:'las flores 3',type:'houses',unit_count:10});assert.equal(first.status,200);const a=first.body.data.community.id;
 const next=await app.request('/api/communities','POST',{name:'prueba2',type:'building',building_name:'torre unica',floor_counts:[10]});assert.equal(next.status,201);const b=next.body.data.community.id;assert.equal((await app.request('/api/communities/'+b+'/prepare','POST')).status,200);const schema='community_'+b.replaceAll('-','');
 const rows: {schema:string;filename:string;old:Buffer;id:string;fileId:string;unit:string;propertyId:string;community:string}[]=[];
 for(const [schemaName,community,name]of[['public',a,'las flores 3'],[schema,b,'prueba2']]){
  const [unit]=await database.query(`SELECT id,unit_number FROM ${schemaName}.properties WHERE catalog_order=8`);const old=await original(name,unit.unit_number,'Propietario Torre 08','80101140-3');const fileId=randomUUID();const relative='certificates/'+fileId+'.pdf';const filename=schemaName==='public'?path.join(directory,relative):path.join(directory,'communities',community,relative);await mkdir(path.dirname(filename),{recursive:true});await writeFile(filename,old);
  await database.query(`INSERT INTO ${schemaName}.files(id,path,filename,mime_type,size_bytes,entity,entity_id,uploaded_by) VALUES($1::uuid,$2,'certificates-8.pdf','application/pdf',$3,'community-review-ten-20261125-v1',$1::uuid::text,$4)`,[fileId,relative,old.length,app.adminId]);
  const [certificate]=await database.query(`INSERT INTO ${schemaName}.certificates(property_id,file_id,title,certificate_type,created_by) VALUES($1,$2,'Antecedentes de unidad 8','other',$3) RETURNING id`,[unit.id,fileId,app.adminId]);await database.query(`INSERT INTO ${schemaName}.profile_properties(profile_id,property_id,assigned_by) VALUES($1,$2,$1)`,[app.adminId,unit.id]);
  rows.push({schema:schemaName,filename,old,id:certificate.id,fileId,unit:unit.unit_number,propertyId:unit.id,community});
 }
 const extId=randomUUID();const external=path.join(directory,'certificates',extId+'.pdf');const externalBytes=Buffer.concat([rows[0].old,Buffer.from('\n/ByteRange [0 10 20 30]')]);await writeFile(external,externalBytes);
 await database.query("INSERT INTO files(id,path,filename,mime_type,size_bytes) VALUES($1,$2,'external.pdf','application/pdf',$3)",[extId,'certificates/'+extId+'.pdf',externalBytes.length]);
 await database.query("INSERT INTO certificates(property_id,file_id,title,certificate_type,created_by) VALUES($1,$2,'Antecedentes de unidad 8','other',$3)",[rows[0].propertyId,extId,app.adminId]);
 return{database,app,directory,rows,external,externalBytes,close:async()=>{await app.close();await database.close();await rm(directory,{recursive:true,force:true});if(previous===undefined)delete process.env.UPLOAD_DIR;else process.env.UPLOAD_DIR=previous;}};
 }catch(error){await app.close();await database.close();await rm(directory,{recursive:true,force:true});if(previous===undefined)delete process.env.UPLOAD_DIR;else process.env.UPLOAD_DIR=previous;throw error;}
}
async function protectedRows(f:Awaited<ReturnType<typeof fixture>>){return Promise.all(['profiles','auth_sessions','role_permissions','properties','profile_properties','owners','charges','payments','payment_details','certificates'].map(name=>f.database.query(`SELECT to_jsonb(r) AS row FROM public.${name} r ORDER BY to_jsonb(r)::text`)));}

test('preview selects only unsigned system-origin unit documents and writes no file or metadata',async()=>{const f=await fixture();try{const before=await protectedRows(f);const p=await previewUnitBackgroundFormat(f.database,f.directory);assert.equal(p.wouldUpdate,2);assert.equal(p.backupCreated,false);assert.deepEqual(await protectedRows(f),before);for(const r of f.rows)assert.deepEqual(await readFile(r.filename),r.old);assert.deepEqual(await readFile(f.external),f.externalBytes);}finally{await f.close();}});

test('professional formatting preserves original facts, identifiers and dates rather than refreshing from changed live owners',async()=>{
 const f=await fixture();try{
  await f.database.query("INSERT INTO owners(rut,full_name) VALUES('different-owner','Nuevo nombre actual')");await f.database.query('UPDATE properties SET owner_rut=$1 WHERE id=$2',['different-owner',f.rows[0].propertyId]);const before=await protectedRows(f);const p=await previewUnitBackgroundFormat(f.database,f.directory);const result=await applyUnitBackgroundFormat(f.database,f.directory,p.confirmation);assert.equal(result.updated,2);assert.equal(result.originalFactsPreserved,true);assert.equal(result.backupCreated,false);assert.deepEqual(await protectedRows(f),before);
  for(const row of f.rows){const bytes=await readFile(row.filename);assert.notDeepEqual(bytes,row.old);const pdf=await PDFDocument.load(bytes,{updateMetadata:false});assert.equal(pdf.getSubject(),UNIT_ADMINISTRATIVE_FORMAT);const text=(await unitPdfText(bytes)).join(' ');assert.match(text,/Propietario Torre 08/);assert.match(text,/80101140-3/);assert.ok(text.includes(row.unit));assert.ok(text.includes(scope));assert.doesNotMatch(text,/Nuevo nombre actual|Identidad verificada|FIRMA/);assert.equal(pdf.getPageCount(),1);const [metadata]=await f.database.query(`SELECT size_bytes FROM ${row.schema}.files WHERE id=$1`,[row.fileId]);assert.equal(metadata.size_bytes,bytes.length);
   const response=await f.app.fetch('/api/portal/certificates/'+row.id+'/download',{headers:{'X-Community-ID':row.community}});assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  }
  assert.deepEqual(await readFile(f.external),f.externalBytes);const again=await previewUnitBackgroundFormat(f.database,f.directory);assert.equal(again.wouldUpdate,0);assert.equal(again.alreadyFormatted,2);assert.equal((await applyUnitBackgroundFormat(f.database,f.directory,again.confirmation)).applied,false);
 }finally{await f.close();}
});
test('stale confirmations and a signature indication stop before replacing any document',async()=>{const f=await fixture();try{const p=await previewUnitBackgroundFormat(f.database,f.directory);await f.database.query('UPDATE certificates SET title=$1 WHERE id=$2',['Antecedentes de unidad 88',f.rows[0].id]);await assert.rejects(()=>applyUnitBackgroundFormat(f.database,f.directory,p.confirmation),/changed since preview/);assert.deepEqual(await readFile(f.rows[0].filename),f.rows[0].old);const signed=Buffer.concat([f.rows[0].old,Buffer.from('\n/ByteRange [0 10 20 30]')]);await writeFile(f.rows[0].filename,signed);await f.database.query('UPDATE files SET size_bytes=$1 WHERE id=$2',[signed.length,f.rows[0].fileId]);await assert.rejects(()=>previewUnitBackgroundFormat(f.database,f.directory),/signed document/);assert.deepEqual(await readFile(f.rows[1].filename),f.rows[1].old);}finally{await f.close();}});
test('a late metadata audit failure rolls SQL back and restores the previous bytes without backup files',async()=>{const f=await fixture();try{
 await f.database.engine.exec("CREATE FUNCTION fail_unit_format() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.new_data->>'format_operation' IS NOT NULL THEN RAISE EXCEPTION 'Isolated metadata failure';END IF;RETURN NEW;END$$;CREATE TRIGGER fail_unit_format BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_unit_format()");const p=await previewUnitBackgroundFormat(f.database,f.directory);const before=await protectedRows(f);await assert.rejects(()=>applyUnitBackgroundFormat(f.database,f.directory,p.confirmation),/Isolated metadata failure/);assert.deepEqual(await protectedRows(f),before);for(const r of f.rows)assert.deepEqual(await readFile(r.filename),r.old);assert.ok((await readdir(path.dirname(f.rows[0].filename))).every(name=>name.endsWith('.pdf')));
 }finally{await f.close();}});
test('filesystem failure restores earlier files and a lost commit reply reconciles the completed format',async()=>{const f=await fixture();try{
 const p=await previewUnitBackgroundFormat(f.database,f.directory);let calls=0;await assert.rejects(()=>applyUnitBackgroundFormat(f.database,f.directory,p.confirmation,async(filename,bytes)=>{calls++;if(calls===2)throw Error('Isolated file replacement failure');await atomicUnitPdfWrite(filename,bytes);}),/Isolated file replacement failure/);for(const r of f.rows)assert.deepEqual(await readFile(r.filename),r.old);
 let lost=false;const flaky:Database={query:f.database.query.bind(f.database),close:async()=>{},transaction:async work=>{const value=await f.database.transaction(work);if((value as any)?.applied&&!lost){lost=true;throw Error('Isolated lost format commit reply');}return value;}};const result=await applyUnitBackgroundFormat(flaky,f.directory,p.confirmation);assert.equal(result.updated,2);assert.equal(result.commitAcknowledgementRecovered,true);for(const r of f.rows)assert.equal((await PDFDocument.load(await readFile(r.filename),{updateMetadata:false})).getSubject(),UNIT_ADMINISTRATIVE_FORMAT);
 }finally{await f.close();}});
