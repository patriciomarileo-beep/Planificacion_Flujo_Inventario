import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
import{capturedIntermediateContext}from'./intermediate-planning-adapter.fixtures.mjs';
const {distributeBaseCommercial}=await import('./intermediate-base-planning.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {auxiliaryCoverageCosts}=await import('./coverage-cost-horizon.ts');
const {distributeIntermediateBusinesses,selectedIntermediateBusinesses}=await import('./intermediate-business-distribution.ts');
const {createIntermediateBusinessSession}=await import('./intermediate-business-session.ts');
const {createIntermediatePlanningAdapter,assembleIntermediatePlanningRows}=await import('./intermediate-planning-adapter.ts');
const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const {calculateAnnual,calculateSemester}=await import('./semester-totals.ts');
const {planningCellExplanation}=await import('./planning-cell-explanation.ts');
const raw=JSON.parse(readFileSync(new URL('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial-2026-11-30.fixture.json',import.meta.url),'utf8'));
let prepared;
async function fixture(){
 if(prepared)return prepared;
 const f=await capturedIntermediateContext(),c=distributeBaseCommercial(f.s,raw.totals,{recoverCoverage:true,alignOctoberActual:true});
 const d=simulateJointReplenishment(f.s,c,f.anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now});
 const h=auxiliaryCoverageCosts(f.s,c,f.f.budget,f.now);
 const input={context:f.context,totals:raw.totals,detail:raw.detail,commercial:c,revisions:{toolbox:raw.totals.cacheVersion,commercial:c.revision,snapshot:f.s.revision}};
 const matrix=distributeIntermediateBusinesses(input);assert.equal(matrix.state,'partial');
 const base={...f.input,commercial:{distribution:c,loading:false,error:null},replenishment:d,coverageHorizon:h};
 return prepared={f,c,input,matrix,base};
}
const controls={sales:true,cost:true,margin:true,toggle:()=>{}},serial=v=>JSON.parse(JSON.stringify(v));
const scope=(f,gender,type=null)=>({...f.context,collection:f.all,gender:JSON.stringify(gender),type:type===null?f.all:JSON.stringify(type)});
const row=(rows,id)=>rows.find(r=>r.id===id),value=(r,m)=>r.cells[m-1].value;
const render=(x,s,business)=>assembleIntermediatePlanningRows({...x.base,scope:s,data:observedPlanningHistory(x.f.s,s),disclosures:controls,business,now:x.f.now});
const business=x=>({matrix:x.matrix,loading:false,error:null,requested:true});
const actualName=n=>n==='BRICK & MORTAR'?'BRICK & LIFE':n;

test('ten real scopes preserve all main cells, H1 and January-September business cells; future values match the original matrix',async()=>{
 const x=await fixture();const all=[['MUJER',null],['HOMBRE',null],...['BOTIN','ZAPATILLA','ZAPATILLA C/CANA','BOTA','SANDALIA','ZAPATO','GUILLERMINA','SLIP ON'].map(t=>['MUJER',t])];
 for(const[g,t]of all){const s=scope(x.f,g,t),before=render(x,s),after=render(x,s,business(x));
  for(const r of before){const a=row(after,r.id);assert.deepEqual(serial(a.cells),serial(r.cells));assert.deepEqual(serial(a.periodCells),serial(r.periodCells));
   if(!['sales','cost','margin'].includes(r.id)){assert.deepEqual(serial(a),serial(r));continue;}
   for(const child of r.breakdown){const b=a.breakdown.find(b=>b.id===child.id);assert.ok(b);assert.deepEqual(serial(b.cells.slice(0,9)),serial(child.cells.slice(0,9)));assert.deepEqual(serial(b.periodCells[1]),serial(child.periodCells[1]));}
   for(const child of a.breakdown)for(const month of[10,11,12]){const selected=selectedIntermediateBusinesses(x.matrix,s,month).businesses.find(b=>b.business===actualName(child.label));assert.ok(selected);assert.equal(value(child,month),selected[r.id]);}
   assert.equal(new Set(a.breakdown.map(b=>actualName(b.label))).size,a.breakdown.length);
  }
 }
});
test('H2/year reuse sum and monetary margin rules; a closed sibling disclosure does not change margin periods',async()=>{
 const x=await fixture(),s=scope(x.f,'MUJER','BOTIN'),rows=render(x,s,business(x));
 for(const child of row(rows,'sales').breakdown){
  const by=id=>row(rows,id).breakdown.find(b=>actualName(b.label)===actualName(child.label));
  const series=id=>by(id).cells.map((c,i)=>({month:i+1,value:c.value}));
  for(const p of[2,'year'])for(const id of['sales','cost','margin']){const spec=id==='margin'?{rule:'margin',sales:series('sales'),cost:series('cost')}:{rule:'sum',values:series(id)};const expected=p==='year'?calculateAnnual(spec):calculateSemester(spec,p);assert.equal(by(id).periodCells[p].value,expected.value);assert.match(by(id).periodCells[p].provenance,/observados y atribuciones/);}
 }
 const only=assembleIntermediatePlanningRows({...x.base,scope:s,data:observedPlanningHistory(x.f.s,s),disclosures:{...controls,sales:false,cost:false},business:business(x),now:x.f.now});
 assert.deepEqual(serial(row(only,'margin').breakdown),serial(row(rows,'margin').breakdown));
});
test('only newly attributed cells opt into detailed explanations; historical and H1 tooltip text is unchanged',async()=>{
 const x=await fixture(),s=scope(x.f,'MUJER','BOTIN'),before=render(x,s),after=render(x,s,business(x));
 for(const id of['sales','cost','margin'])for(const child of row(before,id).breakdown){const next=row(after,id).breakdown.find(c=>c.id===child.id);
  for(let i=0;i<9;i++)assert.equal(planningCellExplanation(next.cells[i],''),planningCellExplanation(child.cells[i],''));
  assert.equal(planningCellExplanation(next.periodCells[1],''),planningCellExplanation(child.periodCells[1],''));
  for(const month of[10,11,12]){const text=planningCellExplanation(next.cells[month-1],'');assert.match(text,/Importe GT original/);assert.match(text,/Participación mensual/);assert.match(text,/Revisión Toolbox/);assert.match(text,/estimada y provisional/);}
 }
});
test('partial, unknown and zero remain separate; SLIP ON only gains its compatible December commercial values',async()=>{
 const x=await fixture(),woman=render(x,scope(x.f,'MUJER'),business(x));assert.ok(row(woman,'sales').breakdown.every(r=>r.periodCells.year.availability==='partial'&&r.periodCells.year.value!==null));
 for(const type of['GUILLERMINA','SLIP ON']){const r=render(x,scope(x.f,'MUJER',type),business(x));assert.equal(row(r,'sales').breakdown.length,4);for(const child of row(r,'sales').breakdown){assert.equal(value(child,10),null);assert.equal(value(child,11),null);assert.equal(child.periodCells.year.value,null);if(type==='SLIP ON')assert.ok(value(child,12)>0);else assert.equal(value(child,12),null);}}
});
test('errors, loading and incompatible or late-context matrices never publish retained projected values',async()=>{
 const x=await fixture(),s=scope(x.f,'MUJER','BOTIN');
 for(const state of[{...business(x),loading:true},{...business(x),error:'Detalle rechazado'},{...business(x),matrix:{...x.matrix,context:{...x.matrix.context,brand:'OTHER'}}},{...business(x),matrix:{...x.matrix,revisions:{...x.matrix.revisions,snapshot:'other'}}}]){
  const rows=render(x,s,state);for(const id of['sales','margin','cost'])for(const child of row(rows,id).breakdown)for(const m of[10,11,12])assert.equal(value(child,m),null);
 }
});
test('session reuses one matrix for equivalent original payloads and rebuilds only for changed relevant inputs',async()=>{
 const x=await fixture();let calls=0;const session=createIntermediateBusinessSession(input=>{calls++;return distributeIntermediateBusinesses(input)}),first=session.read(x.input);
 assert.equal(session.read(structuredClone(x.input)),first);
 for(const type of['BOTIN','BOTA','ZAPATILLA'])selectedIntermediateBusinesses(first,scope(x.f,'MUJER',type),12);
 assert.equal(calls,1);
 const changed=structuredClone(x.input);changed.revisions.toolbox='invalidated';assert.equal(session.read(changed).state,'incompatible');assert.equal(calls,2);
});
test('session never treats a nonfinite GT amount as the same cached input as a pending null',async()=>{
 const x=await fixture(),input=structuredClone(x.input),m=input.commercial.months.find(m=>m.month===11),g=m.allocations.find(g=>g.cost!==null);
 m.unassignedCost=g.cost;g.cost=null;
 const session=createIntermediateBusinessSession(),known=session.read(input);assert.ok(known.months.find(m=>m.month===11).rows.some(r=>r.cost!==null));
 const bad=structuredClone(input);bad.commercial.months.find(m=>m.month===11).allocations.find(a=>a.id===g.id).cost=NaN;
 const invalid=session.read(bad);assert.notEqual(invalid,known);assert.ok(invalid.months.find(m=>m.month===11).rows.every(r=>r.cost===null));
});
test('shared adapter consumes the same presentation without altering dashboard indicators or their explanations',async()=>{
 const x=await fixture(),before=createIntermediatePlanningAdapter(x.base),after=createIntermediatePlanningAdapter({...x.base,business:business(x)});
 for(const type of['BOTIN','ZAPATILLA','BOTA','GUILLERMINA','SLIP ON']){
  const s=scope(x.f,'MUJER',type),a=before.read(s),b=after.read(s);
  for(const id of['sales','variation','margin','closing','gmroi','coverage-days','financial-days'])for(const period of[{kind:'month',year:2026,month:12},{kind:'period',year:2026,period:'year'}])assert.deepEqual(serial(b.indicator(id,period)),serial(a.indicator(id,period)));
 }
});
