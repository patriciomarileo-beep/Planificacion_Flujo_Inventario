import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';
import{capturedIndicators,flow}from'./planning-scenario-indicators.fixtures.mjs';
const runtime=await import('./planning-scenario-runtime.ts');
const{capturedScenarioInput}=await import('./planning-scenario.fixtures.mjs');
const{createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
let sourcePromise;
const source=()=>sourcePromise??=(async()=>{const c=await capturedIndicators(),x=c.c,prior=await capturedScenarioInput();
 const viewInput={...x.context.input,commercial:{distribution:prior.commercial,loading:false,error:null},
  replenishment:x.original.inventory.distribution,coverageHorizon:c.original.indicators.source.horizon};
 const adapter=createIntermediatePlanningAdapter(viewInput);
 return {input:{...prior,readScope:s=>adapter.read(s)},adapter,viewInput,inventory:{...x.input},
 indicators:{...c.input},generalMonths:x.original.inventory.general.map(r=>({month:r.month,sales:r.sales,cost:r.cost}))};})();
let preparedPromise;const prepared=()=>preparedPromise??=source().then(runtime.preparePlanningRuntime);
test('real captured original initializes without draft or applied financial policy',async()=>{
 const p=await prepared();assert.equal(p.session.applied.version,0);assert.equal(p.session.draft,null);
 assert.equal(p.session.original,p.session.applied.commercial);assert.equal(p.session.original.operations.length,0);
 assert.equal(p.session.applied.publicationDomain,'original');assert.equal(p.session.applied.financial,undefined);
});
test('captured commercial and financial originals are not rewritten',async()=>{
 const s=await source(),before=JSON.stringify([s.input,s.inventory,s.indicators]);await prepared();
 assert.equal(JSON.stringify([s.input,s.inventory,s.indicators]),before);
});
for(const scope of [{gender:'MUJER',type:null},{gender:'HOMBRE',type:null},...['BOTIN','ZAPATILLA','BOTA','GUILLERMINA','SLIP ON'].map(type=>({gender:'MUJER',type}))]){
 test('registered original rows, periods and provenance remain exact: '+JSON.stringify(scope),async()=>{
 const s=await source(),p=await prepared(),registry=runtime.createPlanningRuntimeRegistry(async()=>p),e=await registry.prepare('capture',s);
 const filters={...s.input.context,collection:'__GTC_ALL__',gender:JSON.stringify(scope.gender),type:scope.type===null?'__GTC_ALL__':JSON.stringify(scope.type)};
 assert.equal(registry.read(e,filters),s.adapter.read(filters));
 for(const id of['sales','margin','cost','closing','financial-days','coverage-days','gmroi'])for(const period of[...Array.from({length:12},(_,i)=>({kind:'month',year:2026,month:i+1})),...[1,2,'year'].map(period=>({kind:'period',year:2026,period}))])
 assert.deepEqual(registry.read(e,filters).indicator(id,period),s.adapter.read(filters).indicator(id,period));
 });}
test('same source preparation is coalesced across concurrent consumers',async()=>{
 const p=await prepared(),s=await source();let calls=0;
 const r=runtime.createPlanningRuntimeRegistry(async()=>{calls++;return p;});
 const all=await Promise.all(Array.from({length:5},()=>r.prepare('same',s)));
 assert(all.every(x=>x===all[0]));assert.equal(calls,1);assert.equal(r.stats().completed,1);assert.equal(r.get('same'),all[0]);
});
test('session survives leaf unmount/revisit without recalculation',async()=>{
 const p=await prepared(),s=await source(),r=runtime.createPlanningRuntimeRegistry(async()=>p);
 const first=await r.prepare('revisit',s);await r.prepare('other',s);const last=await r.prepare('revisit',s);
 assert.equal(first,last);assert.equal(first.session,last.session);assert.equal(r.stats().completed,2);
});
test('failed preparation can be retried and never exposes a partial session',async()=>{
 const p=await prepared(),s=await source();let calls=0;
 const r=runtime.createPlanningRuntimeRegistry(async()=>{if(++calls===1)throw Error('incompatible');return p;});
 await assert.rejects(r.prepare('failed',s),/incompatible/);assert.equal(r.stats().entries,0);
 assert.equal((await r.prepare('failed',s)).session,p.session);
});
test('foreign Brand/Class/year cannot read another scenario',async()=>{
 const s=await source(),p=await prepared(),r=runtime.createPlanningRuntimeRegistry(async()=>p),e=await r.prepare('a',s);
 assert.throws(()=>r.read(e,{...s.input.context,brand:'OTHER',collection:'__GTC_ALL__',gender:'"MUJER"',type:'__GTC_ALL__'}),/otro contexto/);
});
test('revisions inconsistent with original data are rejected',async()=>{
 const s=await source();await assert.rejects(runtime.preparePlanningRuntime({...s,input:{...s.input,expectedRevisions:{...s.input.expectedRevisions,toolbox:'foreign'}}}),/Revisiones/);
});
test('visual original adapter refuses an expired source revision',async()=>{
 const s=await source(),clock={now:s.inventory.now},adapter=createIntermediatePlanningAdapter({...s.viewInput,now:()=>clock.now});
 const filter={...s.input.context,collection:'__GTC_ALL__',gender:'"MUJER"',type:'__GTC_ALL__'};adapter.read(filter);
 clock.now=Date.parse(s.inventory.snapshot.expiresAt)+1;assert.throws(()=>adapter.read(filter),/venció/);
});
test('manual pending data remains null in original shadow model',async()=>{
 const p=await prepared();const q=p.session.original.months.find(m=>m.month===12).groups.find(g=>g.type==='GUILLERMINA');assert.equal(q.effective,null);
});
test('commercial SLIP ON is not promoted into a complete financial trajectory',async()=>{
 const p=await prepared(),s=p.session.original;const c=s.commerce.months.find(m=>m.month===12).groups.find(g=>g.type==='SLIP ON');
 assert.notEqual(c.sales,null);const inv=s.inventory.scopes.find(g=>g.scope.kind==='type'&&g.scope.type==='SLIP ON').months.find(m=>m.month===12);
 assert.equal(inv.closing,(await capturedIndicators()).original.inventory.scopes.find(g=>g.scope.kind==='type'&&g.scope.type==='SLIP ON').months.find(m=>m.month===12).closing);
 assert(s.inventory.distribution.months.every(m=>!m.rows.some(r=>r.id===JSON.stringify(['MUJER','SLIP ON'])&&r.state==='provisional')));
});
test('read conversion keeps exact original zero and null',()=>{
 const zero={kind:'editable',props:{value:'',exactValue:0,origin:'source',unit:'money',onChange(){throw Error('must not call');}}};
 const missing={kind:'editable',props:{value:'',exactValue:null,origin:'pending',unit:'money',onChange(){}}};
 assert.equal(runtime.readOnlyPlanningCell(zero).value,0);assert.equal(runtime.readOnlyPlanningCell(missing).value,null);
});
test('read conversion cannot retain editing/restoration handlers',()=>{
 const c=runtime.readOnlyPlanningCell({kind:'editable',props:{value:'1',exactValue:1.23456789012345,origin:'original',onChange(){},onRestore(){}}});
 assert.equal(c.kind,'value');assert.equal(c.value,1.23456789012345);assert.equal(c.props,undefined);
});
test('disclosures are visual copies and preserve financial cell identities',()=>{
 const cells=[{kind:'value',value:12,provenance:'original'}],rows=[{id:'sales',label:'Venta',unit:'MMCLP',kind:'calculated',cells,breakdown:[]}];
 let calls=0;const read=runtime.planningRuntimeDisclosureRows(rows,{sales:true,margin:false,cost:false,toggle:()=>calls++});
 assert.equal(read[0].cells,cells);assert.equal(rows[0].disclosure,undefined);read[0].disclosure.onToggle();assert.equal(calls,1);
});
for(const [mode,allow,search,expected]of [
 ['production',undefined,'?escenarioV2=lectura',false],['development',undefined,'',false],
 ['development',undefined,'?escenarioV2=lectura',true],['production','true','?escenarioV2=lectura',true],
 ['production','true','?escenarioV2=edicion',true],['development',undefined,'?escenarioV2=0',false],
])test('experimental switch is explicit '+JSON.stringify([mode,allow,search]),()=>assert.equal(runtime.planningScenarioReadEnabled(mode,allow,search),expected));
test('profile preserves explicit provisional policies without initializing a draft',async()=>{
 const{validateScenarioPlanningPolicies}=await import('./planning-scenario-policies.ts');validateScenarioPlanningPolicies(runtime.EXPERIMENTAL_PLANNING_POLICIES);
 assert.deepEqual(runtime.EXPERIMENTAL_PLANNING_POLICIES.commercial.distribution,['protect-specific']);
 assert.equal((await prepared()).session.draft,null);
});
test('stable shell contains one provider outside conditionally mounted main views',()=>{
 const shell=readFileSync(new URL('../../../compartido/dashboard-shell.tsx',import.meta.url),'utf8');
 assert(shell.indexOf('<PlanningScenarioRuntimeProvider')<shell.indexOf('<main'));
 assert(shell.indexOf('</PlanningScenarioRuntimeProvider>')>shell.indexOf('</main>'));
 assert.equal((shell.match(/<PlanningScenarioRuntimeProvider/g)||[]).length,1);
});
test('runtime code has no query, fixture, persistence or write fallback',()=>{
 const source=readFileSync(new URL('./planning-scenario-runtime.ts',import.meta.url),'utf8');
 assert(!/fetch\(|localStorage|readFileSync|fixture|BigQuery\(/.test(source));
});

test('source expiry prevents presenting a retained session as current',async()=>{
 const p=await prepared(),s=await source(),r=runtime.createPlanningRuntimeRegistry(async()=>p),entry=await r.prepare('expiry',s);
 assert(runtime.planningRuntimeEntryCurrent(entry,s.inventory.now));
 assert.equal(runtime.planningRuntimeEntryCurrent(entry,Math.min(Date.parse(s.inventory.snapshot.expiresAt),Date.parse(s.indicators.catalog.expiresAt))+1),false);
 assert.equal(runtime.planningRuntimeEntryCurrent(null,s.inventory.now),false);
});
