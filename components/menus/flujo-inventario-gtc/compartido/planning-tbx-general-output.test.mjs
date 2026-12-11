import test from 'node:test';
import assert from 'node:assert/strict';
import {bundle,all,now,identity} from './planning-tbx-editor.fixtures.mjs';
const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
const {prepareTbxGeneralFinancialOutput,adaptTbxGeneralFinancialView,tbxGeneralFinancialOutput}=await import('./planning-tbx-general-output.ts');
const general={brand:'CATERPILLAR',className:'CALZADO',year:2026,collection:all,gender:all,type:all};
const woman={...general,gender:'"MUJER"'},botin={...woman,type:'"BOTIN"'};
async function setup(b=bundle(),days=30){const registry=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:identity.permissionScope},undefined,()=>now);
 const originals=await registry.prepareTbxOriginals(b),source=originals.read(general,days),plan=originals.futurePlan(days);
 return {registry,originals,source,plan,days};}
function unfunded(){const b=bundle();for(const r of b.tables.stock.rows)r.STOCK_COST=r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN'?'1000000':'9999999999';return b;}
const values=rows=>rows.map(r=>({id:r.id,months:r.cells.map(c=>c.value??null),periods:Object.fromEntries(Object.entries(r.periodCells??{}).map(([p,c])=>[p,c.value??null]))}));

test('General output uses V2 scope and indicator contracts without a fabricated legacy source',async()=>{
 const x=await setup(),o=prepareTbxGeneralFinancialOutput(x.source,x.plan);
 assert.deepEqual(o.inventory.scopes.map(p=>p.scope),[{kind:'general'}]);assert.equal(o.inventory.scopes[0].months.length,12);
 assert.equal(o.indicators.points.length,90);assert.equal(o.sourceIdentity,x.source.sourceIdentity);
 assert.equal(o.inventory.source,undefined);assert.equal(o.indicators.source,undefined);assert.equal(o.conditional,true);
 assert(Object.isFrozen(o));assert(Object.isFrozen(o.inventory.scopes[0]));x.registry.dispose();
});
for(const days of [30,60,90,120])test('General financial values and totals remain identical to existing calculations: '+days+' days',async()=>{
 const x=await setup(bundle(),days),o=prepareTbxGeneralFinancialOutput(x.source,x.plan);
 assert.deepEqual(values(o.rows),values(x.source.rows));assert.deepEqual(o.projection,x.source.inventoryProjection);assert.deepEqual(o.horizon,x.source.commercialHorizon);
 for(const p of o.indicators.points){const id=p.id==='stock-gap'?'gap':p.id,r=x.source.rows.find(r=>r.id===id),c=p.period.kind==='month'?r.cells[p.period.month-1]:r.periodCells[p.period.period];assert.equal(p.value,c.value??null);assert.equal(p.provisional,true);}
 x.registry.dispose();
});
test('an unfunded plan retains independent compatible General projections and reports the conflict',async()=>{
 const x=await setup(unfunded()),o=prepareTbxGeneralFinancialOutput(x.source,x.plan);assert.equal(x.plan.publishable,false);
 assert.equal(o.basis,'independent-reference');assert.equal(o.funding.publishable,false);assert.equal(o.funding.reason,x.plan.reason);
 for(const id of ['opening','receipts','adjustments','closing','financial-days','coverage-days','variation']){
  const c=o.rows.find(r=>r.id===id).cells[11];assert.notEqual(c.value,null,id);assert.equal(c.futureBudget.basis,'independent-reference');
 }
 const c=o.rows.find(r=>r.id==='receipts').cells[11];assert.equal(c.status,'Neces.');assert.match(c.provenance,/no asignaciones financiadas/);x.registry.dispose();
});
test('a funded General control remains a provisional budget rather than a Type assignment',async()=>{
 const x=await setup(bundle(),90),o=prepareTbxGeneralFinancialOutput(x.source,x.plan);assert(x.plan.publishable);
 assert.equal(o.basis,'general-control');assert.equal(o.rows.find(r=>r.id==='receipts').cells[11].status,'Presup.');
 assert(Math.abs(o.rows.find(r=>r.id==='receipts').cells[11].value-x.plan.months.find(m=>m.month===12).budget)<1e-9); // Existing 9-decimal budget boundary; retain full source precision.x.registry.dispose();
});
test('General can recover its immutable original result from a retained legacy view containing future nulls',async()=>{
 const x=await setup(unfunded()),entry=x.registry.prepareTbxEditor(x.originals,30),view=x.registry.read(entry,general,true,x.originals.source.identity);
 const stale={...view,rows:structuredClone(view.rows)};for(const r of stale.rows)for(let i=8;i<12;i++)r.cells[i].value=null;
 const session=entry.session,funding=JSON.stringify(entry.session.original.tbx.funding);
 const effective=adaptTbxGeneralFinancialView(stale,x.originals,30,entry.session.original),o=tbxGeneralFinancialOutput(effective);
 assert(o);assert.deepEqual(values(effective.rows),values(x.source.rows));assert.equal(entry.session,session);assert.equal(JSON.stringify(entry.session.original.tbx.funding),funding);
 assert.equal(effective.indicator('financial-days',{kind:'month',year:2026,month:12}).value,o.indicators.points.find(p=>p.id==='financial-days'&&p.period.kind==='month'&&p.period.month===12).value);
 assert.equal(adaptTbxGeneralFinancialView(stale,x.originals,30,entry.session.original),effective);x.registry.dispose();
});
test('scale-incompatible receipts remain visible as original cells but unusable as compatible financial inputs',async()=>{
 const x=await setup(),o=prepareTbxGeneralFinancialOutput(x.source,x.plan);
 for(const month of [7,8]){const p=o.inventory.scopes[0].months[month-1];assert.equal(p.receipts,null);assert.equal(p.identity.state,'pending');assert.equal(p.originalCells.receipts.status,'Escala');}
 assert.equal(o.rows.find(r=>r.id==='accounting-margin').cells[11].value,null);assert.equal(o.rows.find(r=>r.id==='gmroi').cells[11].value,null);x.registry.dispose();
});
test('missing August stock cannot be filled by the common output adapter',async()=>{
 const b=bundle();b.tables.stock.rows=b.tables.stock.rows.filter(r=>r.ANO!==2026||r.MES!==8);
 const x=await setup(b),o=prepareTbxGeneralFinancialOutput(x.source,x.plan);
 for(let i=8;i<12;i++)assert.equal(o.rows.find(r=>r.id==='closing').cells[i].value,null);x.registry.dispose();
});
test('General conversion cannot change Gender or Type views',async()=>{
 const x=await setup(),entry=x.registry.prepareTbxEditor(x.originals,30);
 for(const scope of [woman,botin]){const v=x.registry.read(entry,scope,true,x.originals.source.identity),before=JSON.stringify(v.rows);assert.equal(adaptTbxGeneralFinancialView(v,x.originals,30,entry.session.original),v);assert.equal(JSON.stringify(v.rows),before);assert.equal(tbxGeneralFinancialOutput(v),null);}x.registry.dispose();
});
test('the first-step adapter leaves existing manual candidates and applied scenarios on their current path',async()=>{
 const x=await setup(),entry=x.registry.prepareTbxEditor(x.originals,30),v=x.registry.read(entry,general,true,x.originals.source.identity);
 assert.equal(adaptTbxGeneralFinancialView(v,x.originals,30,{...entry.session.original,version:1}),v);
 assert.equal(tbxGeneralFinancialOutput(v),null);x.registry.dispose();
});
test('mismatched source, context or inventory target cannot be merged into the common result',async()=>{
 const x=await setup();assert.throws(()=>prepareTbxGeneralFinancialOutput(x.source,{...x.plan,sourceIdentity:'other'}),/incompatible/);
 assert.throws(()=>prepareTbxGeneralFinancialOutput(x.source,{...x.plan,targetDays:90}),/incompatible/);
 assert.throws(()=>prepareTbxGeneralFinancialOutput({...x.source,selection:woman},x.plan),/solamente/);
 const e=x.registry.prepareTbxEditor(x.originals,30),v=x.registry.read(e,general,true,x.originals.source.identity);
 assert.throws(()=>adaptTbxGeneralFinancialView(v,x.originals,30,{...e.session.original,sourceIdentity:'other'}),/otros originales/);x.registry.dispose();
});
test('the common view keeps the original cells and source rows unchanged',async()=>{
 const b=unfunded(),before=JSON.stringify(b),x=await setup(b),raw=JSON.stringify(x.source);
 const o=prepareTbxGeneralFinancialOutput(x.source,x.plan);assert.equal(JSON.stringify(x.source),raw);assert.equal(JSON.stringify(b),before);
 assert.equal(prepareTbxGeneralFinancialOutput(x.source,x.plan),o);x.registry.dispose();
});
