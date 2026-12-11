import test from 'node:test';import assert from 'node:assert/strict';
import {bundle,all,now,identity} from './planning-tbx-editor.fixtures.mjs';
const {createPlanningRuntimeRegistry,EXPERIMENTAL_PLANNING_POLICIES}=await import('./planning-scenario-runtime.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {tbxFinancialSheetRows}=await import('./planning-tbx-scenario-presentation.ts');
const base={brand:'CATERPILLAR',className:'CALZADO',year:2026,collection:all,gender:all,type:all},woman={...base,gender:'"MUJER"'},botin={...woman,type:'"BOTIN"'};
const make=async(b)=>{const registry=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:identity.permissionScope},undefined,()=>now);return {registry,originals:await registry.prepareTbxOriginals(b)};};
function unfunded(){
 const b=bundle();
 for(const row of b.tables.stock.rows)row.STOCK_COST=row.GENERO_NAME==='MUJER'&&row.TIPO_NAME==='BOTIN'?'1000000':'9999999999';
 const rows=b.tables.commercial.rows.filter(r=>r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN').map(r=>({...r,TIPO_NAME:'SANDALIA'}));
 b.tables.commercial.rows.push(...rows);
 return b;
}
const view=(s,scope)=>s.tbx.views.find(v=>JSON.stringify(v.scope)===JSON.stringify(scope));
const near=(a,b)=>a===b||a!==null&&b!==null&&Math.abs(a-b)<1e-7;
const compare=(a,b)=>{for(const row of a.rows){const other=b.rows.find(r=>r.id===row.id);
 for(let i=0;i<12;i++)assert(near(row.cells[i].value??null,other.cells[i].value??null),row.id+'/'+(i+1));
 for(const p of [1,2,'year'])assert(near(row.periodCells[p].value??null,other.periodCells[p].value??null),row.id+'/'+p);
}};
test('editor initialization preserves all independently calculable projections at 30 and 60 days despite failed funding',async()=>{
 const b=unfunded(),raw=JSON.stringify(b),{registry,originals}=await make(b);
 for(const days of [30,60]){
  const entry=registry.prepareTbxEditor(originals,days),s=entry.session.original;assert.equal(s.tbx.funding.publishable,false);
  for(const scope of [base,woman,botin]){
   compare(originals.workingPresentation().read(scope,days),view(s,scope));
   for(const id of ['opening','receipts','adjustments','closing','variation','financial-days','coverage-days',...(scope.gender===all?[]:['gmroi'])]){
    const cell=view(s,scope).rows.find(r=>r.id===id).cells[11];assert.notEqual(cell.value,null,id);assert.equal(cell.futureBudget.basis,'independent-reference');
   }
  }
 }
 assert.equal(JSON.stringify(b),raw);registry.dispose();
});
test('commercial candidates recalculate independent references without inventing financed receipts',async()=>{
 const {registry,originals}=await make(unfunded()),entry=registry.prepareTbxEditor(originals,30);
 const e=createPlanningEditorEngine(entry.session.original,entry.session.sources,EXPERIMENTAL_PLANNING_POLICIES,()=>now);
 const cell={key:'botin-sale',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},field:'sales',month:12};
 const r=e.run({kind:'commit',cell,text:'100'});assert.equal(r.error,null);assert.equal(r.canApply,true);assert.equal(r.candidate.tbx.funding.publishable,false);
 const c=view(r.candidate,botin).rows.find(r=>r.id==='receipts').cells[11];assert.equal(c.futureBudget.basis,'independent-reference');assert.equal(c.status,'Neces.');
 assert.match(c.provenance,/no asignación financiada/);assert.notEqual(view(r.candidate,botin).rows.find(r=>r.id==='gmroi').cells[11].value,null);
 const applied=e.run({kind:'apply',sources:entry.session.sources});assert.equal(applied.error,null);assert.equal(applied.session.applied.publicationDomain,'financial-memory');
 e.run({kind:'commit',cell,text:'110'});const d=e.run({kind:'discard'});assert.equal(d.candidate.commerce.months[11].groups.find(g=>g.gender==='MUJER'&&g.type==='BOTIN').sales,100);
 registry.dispose();
});
test('funded projections retain their values and actual assignment labels when the editor connects',async()=>{
 const {registry,originals}=await make(bundle()),entry=registry.prepareTbxEditor(originals,90);assert(entry.session.original.tbx.funding.publishable);
 for(const scope of [base,woman,botin])compare(originals.workingPresentation().read(scope,90),view(entry.session.original,scope));
 assert.equal(view(entry.session.original,botin).rows.find(r=>r.id==='receipts').cells[11].status,'Asign.');
 registry.dispose();
});
test('financial sheet retains the V2 row order and labels while target/gap remain internal',async()=>{
 const {registry,originals}=await make(bundle());
 for(const scope of [base,woman,botin]){
  const raw=originals.presentation.read(scope,30).rows,rows=tbxFinancialSheetRows(scope,raw);
  assert.deepEqual(rows.map(r=>r.id),['sales','variation','margin',...(scope.gender===all?['accounting-margin']:[]),'opening','receipts','adjustments','cost','closing','financial-days','coverage-days','gmroi']);
  assert(raw.some(r=>r.id==='stock-target'));assert(raw.some(r=>r.id==='gap'));
  assert.equal(rows.find(r=>r.id==='adjustments').displayLabel,undefined);
  assert.equal(rows.find(r=>r.id==='closing').label,'Stock final proyectado');
  for(const row of rows){const source=raw.find(r=>r.id===row.id);assert.deepEqual(row.cells.map(c=>c.value),source.cells.map(c=>c.value));assert.deepEqual(Object.values(row.periodCells).map(c=>c.value),Object.values(source.periodCells).map(c=>c.value));}
 }registry.dispose();
});
test('scope-specific projections never reuse General values for Gender or Type',async()=>{
 const {registry,originals}=await make(unfunded()),entry=registry.prepareTbxEditor(originals,30);
 const cells=[base,woman,botin].map(scope=>registry.read(entry,scope,true,originals.source.identity).rows.find(r=>r.id==='closing').cells[11].value);
 assert.equal(new Set(cells).size,3);assert(cells.every(v=>v!==null));
 assert.throws(()=>registry.read(entry,{...botin,brand:'KEDS'},true,originals.source.identity),/contexto/);registry.dispose();
});
test('failed income operations cannot publish independent needs as assigned income',async()=>{
 const {registry,originals}=await make(unfunded()),entry=registry.prepareTbxEditor(originals,30),e=createPlanningEditorEngine(entry.session.original,entry.session.sources,EXPERIMENTAL_PLANNING_POLICIES,()=>now);
 const previous=e.getSession().applied,r=e.run({kind:'commit',cell:{key:'invalid-income',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},field:'receipt-assignment',month:12},text:'999999'});
 assert(r.error);assert.equal(r.canApply,false);assert.equal(r.session.applied,previous);assert.equal(r.candidate.tbx.funding.publishable,false);registry.dispose();
});

test('a funded pool cannot relabel an independent Gender C reference as an applied A assignment',async()=>{
 const b=unfunded();for(const row of b.tables.stock.rows)if(row.GENERO_NAME==='MUJER'&&row.TIPO_NAME==='BOTIN')row.STOCK_COST='190000000';
 const {registry,originals}=await make(b),entry=registry.prepareTbxEditor(originals,30),e=createPlanningEditorEngine(entry.session.original,entry.session.sources,EXPERIMENTAL_PLANNING_POLICIES,()=>now);
 assert.equal(entry.session.original.tbx.funding.publishable,false);
 const r=e.run({kind:'commit',cell:{key:'raise',scope:{kind:'general'},field:'receipt-budget',month:12},text:'1000'});
 assert.equal(r.error,null);assert.equal(r.candidate.tbx.funding.publishable,true);assert(r.canApply);
 const gender=view(r.candidate,woman).rows.find(r=>r.id==='receipts').cells[11];
 assert.equal(gender.futureBudget.basis,'independent-reference');assert.equal(gender.status,'Neces.');
 assert.equal(view(r.candidate,botin).rows.find(r=>r.id==='receipts').cells[11].status,'Asign.');
 const candidatePoint=r.candidate.commerce.months[11].genders.find(g=>g.gender==='MUJER');
 assert.equal(view(r.candidate,woman).rows.find(r=>r.id==='sales').cells[11].value,candidatePoint.sales);
 registry.dispose();
});

test('equivalent contexts with a different property order resolve the same scope-specific financial view',async()=>{
 const {registry,originals}=await make(unfunded()),entry=registry.prepareTbxEditor(originals,30);
 const reordered={type:botin.type,gender:botin.gender,collection:botin.collection,year:botin.year,className:botin.className,brand:botin.brand};
 compare(registry.read(entry,botin,true,originals.source.identity),registry.read(entry,reordered,true,originals.source.identity));registry.dispose();
});

test('TBX sheet reuses V2 coverage/GMROI formatting without changing internal precision or totals',async()=>{
 const {registry,originals}=await make(bundle()),raw=originals.presentation.read(botin,30).rows,rows=tbxFinancialSheetRows(botin,raw);
 assert.equal(rows.find(r=>r.id==='coverage-days').cells[0].dayDecimals,0);assert.equal(rows.find(r=>r.id==='gmroi').cells[0].ratioDecimals,undefined);
 assert.equal(raw.find(r=>r.id==='coverage-days').cells[0].dayDecimals,2);
 for(const id of ['coverage-days','gmroi']){assert.deepEqual(rows.find(r=>r.id===id).cells.map(c=>c.value),raw.find(r=>r.id===id).cells.map(c=>c.value));}
 registry.dispose();
});
