import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { renderFinanceRecord } from '../scr/services/financeDocumentService.js';
import { portalDocument } from '../scr/services/portalDocumentService.js';
import { withDatabase, type Database } from '../scr/config/database.js';
import { withIdentity, type Identity } from '../scr/auth/context.js';
import { withCommunityScope } from '../scr/config/communityScope.js';

async function text(bytes:Buffer){const{getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:false});try{const pdf=await task.promise;const pages=[];for(let n=1;n<=pdf.numPages;n++)pages.push((await(await pdf.getPage(n)).getTextContent()).items.map((item:any)=>item.str||'').join(' '));return pages.join(' ');}finally{await task.destroy();}}
test('historical finance method names cannot resolve inherited JavaScript functions in a payment document',async()=>{
  for(const method of ['constructor','toString']){
    const file=await renderFinanceRecord('payment_confirmation',{id:randomUUID(),property_id:randomUUID(),amount:1000,status:'approved',as_of:'2026-11-27',payment_date:'2026-11-27',method,properties:{unit_number:'Unidad de revisión'},payment_details:[],available_charges:[]},{community:'Comunidad de revisión',account:'Cuenta de revisión'});
    const content=await text(file.bytes);assert.ok(content.includes('Medio declarado: '+method));assert.doesNotMatch(content,/function |native code/);
  }
});
test('portal payment records preserve literal historical method names without real database access',async()=>{
  const id=randomUUID();const identity={user:{id:randomUUID(),full_name:'Cuenta de revisión',role:'super_admin',permissions:[]},sessionId:randomUUID(),csrfToken:'fixture'} as unknown as Identity;
  let writes=0;
  const database:Database={query:async(sql:string)=>{
    if(sql.includes('FROM public.profiles p JOIN public.auth_sessions'))return [{role:'super_admin'}] as any;
    if(sql.includes('set_config('))return [];
    if(sql.startsWith('WITH own AS'))return [{as_of:'2026-11-27',community:'Comunidad de revisión',rows:[{id,amount:1000,status:'approved',payment_date:'2026-11-27',unit_number:'Unidad de revisión',method:'constructor',details:[],invalid_allocations:false}]}] as any;
    writes++;throw new Error('Unexpected document-only query');
  },transaction:async work=>work(database),close:async()=>{}};
  const result=await withDatabase(database,()=>withCommunityScope({mode:'isolated',community:{id:randomUUID(),name:'Comunidad de revisión',schema:'public'}},()=>withIdentity(identity,()=>portalDocument('confirmation',id))));
  const content=await text(result.bytes);assert.match(content,/Medio: constructor/);assert.doesNotMatch(content,/function |native code/);assert.equal(writes,0);
});
