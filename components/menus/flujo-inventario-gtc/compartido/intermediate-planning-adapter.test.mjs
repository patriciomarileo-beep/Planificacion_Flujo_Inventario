import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capturedIntermediateContext, legacyIntermediateRows } from './intermediate-planning-adapter.fixtures.mjs';
const {createIntermediatePlanningAdapter,assembleIntermediatePlanningRows}=await import('./intermediate-planning-adapter.ts');
const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const {planningCellExplanation}=await import('./planning-cell-explanation.ts');
const serial=v=>JSON.parse(JSON.stringify(v)),cell=(v,id,month)=>v.rows.find(r=>r.id===id).cells[month-1];
const scope=(f,gender,type=f.all)=>({...f.context,collection:f.all,gender:JSON.stringify(gender),type:type===f.all?type:JSON.stringify(type)});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);

test('original reader retains Collection + Gender + Type granularity and compatible audit',async()=>{
 const f=await capturedIntermediateContext();
 assert.equal(f.s.commercial.length,583);assert.equal(f.s.commercialBusinesses.length,1452);
 assert.equal(f.s.commercialReference.rows.filter(r=>r.year===2024&&r.month===4).length,90);
 assert.equal(f.s.commercialReference.rows.filter(r=>r.year===2025&&r.month===4).length,76);
 assert.deepEqual(f.s.study.coverage.audit,f.e.audit);
});
test('all cells, period cells, provenance, warnings and tooltip text equal the original pipeline for every captured GT and Gender',async()=>{
 const f=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(f.input);
 const genders=[...new Set(f.catalog.combinations.map(r=>r.gender))].filter(g=>g!==null);
 const before=JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h});
 let selections=0;
 for(const gender of genders){
   const views=[adapter.read(scope(f,gender)),...adapter.types(JSON.stringify(gender))];
   for(const v of views){
     const old=await legacyIntermediateRows(f,v.scope);assert.deepEqual(serial(v.rows),serial(old));
     for(let i=0;i<old.length;i++){
       for(const p of [1,2,'year'])assert.deepEqual(v.rows[i].periodCells[p],old[i].periodCells[p]);
       for(let m=0;m<12;m++)if(old[i].cells[m].kind==='value')assert.equal(planningCellExplanation(v.rows[i].cells[m],old[i].id),planningCellExplanation(old[i].cells[m],old[i].id));
     }
     selections++;
   }
 }
 assert.ok(genders.includes('HOMBRE'));assert.ok(selections>=30);
 assert.equal(JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),before);
});
test('eight dynamic MUJER Types preserve the December financial controls and zero versus unknown',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),types=a.types(JSON.stringify('MUJER'));
 assert.equal(types.length,8);
 const expected={BOTA:0,BOTIN:506.759980796,GUILLERMINA:null,SANDALIA:0,'SLIP ON':null,ZAPATILLA:224.969465605,'ZAPATILLA C/CANA':123.311046903,ZAPATO:12.618752637};
 for(const v of types){const name=JSON.parse(v.scope.type),p=v.indicator('closing',{kind:'month',year:2026,month:12});
   if(expected[name]===null){assert.equal(p.value,null);assert.ok(p.pendingReason)}else{near(p.value,expected[name]);assert.equal(p.pendingReason,null)}
   for(const id of ['sales','variation','margin','receipts','adjustments','cost','financial-days','coverage-days','gmroi']){
     const r=v.indicator(id,{kind:'month',year:2026,month:12});assert.equal(r.value,cell(v,id,12).value??null);assert.equal(r.provenance,cell(v,id,12).provenance);
   }
 }
});
test('monthly, H1, H2 and annual indicators reuse the exact original cells and fixed universes',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),woman=a.read(scope(f,'MUJER'));
 const before=await legacyIntermediateRows(f,woman.scope);
 for(const r of before)for(const period of[1,2,'year'])assert.deepEqual(woman.indicator(r.id,{kind:'period',year:2026,period}).cell,r.periodCells[period]);
 const gmroi=woman.indicator('gmroi',{kind:'period',year:2026,period:'year'});
 assert.equal(gmroi.universe.includedIds.length,6);assert.equal(gmroi.universe.selectedIds.length,8);assert.equal(gmroi.partial,true);near(gmroi.value,2.273130263435077);
 const coverage=woman.indicator('coverage-days',{kind:'month',year:2026,month:12});
 assert.equal(coverage.universe.membersByMonth.length,13);assert.deepEqual(coverage.universe.membersByMonth.at(-1),{year:2027,month:12,ids:coverage.universe.includedIds});
 const zapato=a.read(scope(f,'MUJER','ZAPATO'));
 assert.equal(zapato.indicator('sales',{kind:'period',year:2026,period:'year'}).value,null);
 assert.ok(zapato.indicator('gmroi',{kind:'period',year:2026,period:'year'}).value>0);
 const bota=a.read(scope(f,'MUJER','BOTA'));assert.equal(bota.indicator('variation',{kind:'period',year:2026,period:'year'}).value,null);
});
test('catalog-only Type stays present with pending financial indicators; no hardcoded universe',async()=>{
 const f=await capturedIntermediateContext();
 f.catalog.combinations.push({...f.catalog.combinations[0],gender:'MUJER',type:'SOLO CATALOGO'});
 const a=createIntermediatePlanningAdapter(f.input),types=a.types(JSON.stringify('MUJER'));
 assert.equal(types.length,9);const extra=types.find(r=>JSON.parse(r.scope.type)==='SOLO CATALOGO');
 assert.ok(extra);assert.equal(extra.indicator('closing',{kind:'month',year:2026,month:12}).value,null);
 assert.ok(extra.indicator('closing',{kind:'month',year:2026,month:12}).pendingReason);
});
test('reading all Types has no network, distribution imports or mutation; cache hits reuse presentations',async()=>{
 const f=await capturedIntermediateContext(),oldFetch=globalThis.fetch;
 globalThis.fetch=()=>{throw Error('Unexpected request')};
 try{
   const a=createIntermediatePlanningAdapter(f.input),before=JSON.stringify(f.d);
   for(const v of a.types(JSON.stringify('MUJER')))assert.equal(a.read(v.scope),v);
   a.types(JSON.stringify('HOMBRE'));assert.equal(JSON.stringify(f.d),before);
 }finally{globalThis.fetch=oldFetch}
 const code=readFileSync(new URL('./intermediate-planning-adapter.ts',import.meta.url),'utf8');
 assert.doesNotMatch(code,/simulateJointReplenishment|distributeIntermediateReceipts|distributeBaseCommercial|use[A-Z]|fetch\(/);
});
test('foreign contexts, incompatible revisions and expired cached results cannot be read',async()=>{
 for(const mutate of[
   f=>{f.c.revision=JSON.stringify(['foreign'])},
   f=>{f.d.revision=JSON.stringify(['foreign'])},
   f=>{f.h.revision=JSON.stringify(['foreign'])},
   f=>{f.input.projectedReceipts={...f.input.projectedReceipts,revision:JSON.stringify(['foreign'])}},
 ]){
   const f=await capturedIntermediateContext();mutate(f);assert.throws(()=>createIntermediatePlanningAdapter(f.input).types(JSON.stringify('MUJER')));
 }
 const f=await capturedIntermediateContext();let time=f.now;const a=createIntermediatePlanningAdapter({...f.input,now:()=>time}),v=a.read(scope(f,'MUJER','BOTIN'));
 assert.throws(()=>a.read({...v.scope,brand:'OTRA'}));assert.throws(()=>a.read({...v.scope,collection:JSON.stringify('VERANO 2026')}));
 assert.throws(()=>v.indicator('sales',{kind:'month',year:2025,month:12}));
 time=Date.parse(f.s.expiresAt)+1;assert.throws(()=>a.read(v.scope));assert.throws(()=>v.indicator('sales',{kind:'month',year:2026,month:12}));
});
test('business disclosures preserve financial content by original ID with shared visual labels and supplied toggle',async()=>{
 const f=await capturedIntermediateContext(),s=scope(f,'MUJER','BOTIN'),calls=[],controls={sales:true,cost:true,margin:true,toggle:id=>calls.push(id)};
 const rows=assembleIntermediatePlanningRows({...f.input,scope:s,data:observedPlanningHistory(f.s,s),disclosures:controls,now:f.now});
 const old=await legacyIntermediateRows(f,s,controls);
 const financial=values=>serial(values.map(r=>({...r,breakdown:r.breakdown?.map(({label,hierarchy,business,...data})=>data).sort((a,b)=>a.id.localeCompare(b.id))})));
 assert.deepEqual(financial(rows),financial(old));
 for(const parent of rows)for(const child of parent.breakdown??[]){assert.equal(child.hierarchy,true);assert.equal(child.label,child.business.originalName==='BRICK & MORTAR'?'BRICK & LIFE':child.business.originalName??'Sin negocio informado');}
 rows.find(r=>r.id==='sales').disclosure.onToggle();assert.deepEqual(calls,['sales']);
});
test('missing reconstruction never becomes zero and original loading/error states remain intact',async()=>{
 const f=await capturedIntermediateContext(),input={...f.input,finance:{snapshot:null,active:true,loading:true,error:null},commercial:{distribution:null,loading:true,error:null},replenishment:null,projectedReceipts:null,coverageHorizon:null,state:'loading'};
 const v=createIntermediatePlanningAdapter(input).types(JSON.stringify('MUJER'))[0];
 assert.equal(v.indicator('sales',{kind:'month',year:2026,month:1}).value,null);
 assert.equal(v.indicator('sales',{kind:'month',year:2026,month:1}).availability,'loading');
});
