import test from 'node:test';
import assert from 'node:assert/strict';
import { build, capturedCommercial, syntheticCommercialInput, attachPlanningScenarioCommercial, prior as f, sourceBytes,
  commercial, simulations, session, point, run, reject, margin } from './planning-scenario-commercial.fixtures.mjs';
const original = (await build()).original;
const real = await capturedCommercial();
const sales = f.action;
const gross = (s, scope=f.type(), month=12)=>point(s,scope,month);
const core = await import('./planning-scenario-operations.ts');
const { inventoryUnits, inventoryMoney } = await import('./inventory-distribution-money.ts');
const units=s=>inventoryUnits(s,9),money=n=>inventoryMoney(n,9);

test('captured opt-in base preserves every original sales/cost/margin cell and every original period exactly',()=>{
  const s=real.original;
  for(const m of s.commerce.months){
    const coreMonth=s.months.find(x=>x.month===m.month);
    for(const p of [...m.groups,...m.genders]){
      const c=[...coreMonth.groups,...coreMonth.genders].find(x=>x.id===p.id);
      assert.equal(p.sales,c.original);assert.equal(p.operationId,null);assert.equal(p.manualMargin,false);
      if(p.gender!==null&&p.type!==null){
        const scope={...real.input.context,collection:'__GTC_ALL__',gender:JSON.stringify(p.gender),type:JSON.stringify(p.type)};
        const view=real.input.readScope(scope);
        assert.equal(p.cost,view.indicator('cost',{kind:'month',year:2026,month:m.month}).value);
        assert.equal(p.marginPercent,view.indicator('margin',{kind:'month',year:2026,month:m.month}).value);
      }
    }
  }
  for(const p of s.commerce.originals.periods){
    const scope=p.id==='general'?f.general:(()=>{const[g,t]=JSON.parse(p.id);return t===null?f.gender(g):f.type(t,g);})();
    assert.equal(commercial.scenarioCommercialResult(s,scope,{kind:'period',period:p.period}).effective,p);
  }
  assert.equal(s.derived.inventory,null);assert.equal(s.derived.businesses,null);
});
test('captured BOTIN sale 100 preserves its compatible margin basis, calculates original helper cost and consolidates exact deltas',()=>{
  const s=run(real.original,sales(f.type('BOTIN'),'100')), a=gross(real.original,f.type('BOTIN')), b=gross(s,f.type('BOTIN'));
  assert.equal(b.sales,100);assert.equal(b.costLedger,'44.830726516');assert.equal(b.marginBasis,a.marginBasis);
  assert.equal(b.marginAmount,55.169273484);assert.equal(b.costBoundary.value,b.costLedger);
  assert.equal(gross(s,f.gender('MUJER')).salesLedger,'697.052218021');assert.equal(gross(s,f.general).salesLedger,'2051.520989761');
  for(const scope of[f.gender('MUJER'),f.general]){
    const before=gross(real.original,scope),after=gross(s,scope);
    assert.equal(units(after.costLedger)-units(before.costLedger),units(b.costLedger)-units(a.costLedger));
    assert.equal(after.marginPercent,(1-after.cost/after.sales)*100);
  }
  for(const p of s.commerce.months[11].groups.filter(p=>p.type!=='BOTIN'||p.gender!=='MUJER'))
    assert.deepEqual(p,real.original.commerce.months[11].groups.find(q=>q.id===p.id));
  assert.deepEqual(s.commerce.months[11].unassignedCost,real.original.commerce.months[11].unassignedCost);
  assert.equal(s.derived.state,'pending-recalculation');
});
test('captured sale then explicit margin conserves effective sales and consolidates the cost movement',()=>{
  let s=run(real.original,sales(f.type('BOTIN'),'100'));const saleState=s;
  s=run(s,margin(f.type('BOTIN'),'50'));
  assert.equal(gross(s,f.type('BOTIN')).sales,100);assert.equal(gross(s,f.type('BOTIN')).cost,50);
  assert.equal(gross(s,f.type('BOTIN')).marginAmount,50);assert.equal(gross(s,f.type('BOTIN')).marginPercent,50);
  assert.equal(gross(s,f.type('BOTIN')).manualMargin,true);
  assert.deepEqual(s.months,saleState.months);
  assert.equal(units(gross(s,f.general).costLedger)-units(gross(saleState,f.general).costLedger),
    units('50')-units(gross(saleState,f.type('BOTIN')).costLedger));
});
for(const policy of['original-shares','effective-shares','protect-specific'])
test('macro sales reuse one original distribution operator and preserve each GT margin basis: '+policy,()=>{
  const s=run(original,sales(f.general,'200',12,policy));
  assert.equal(gross(s,f.general).sales,200);assert.equal(gross(s,f.general).cost,80);
  for(const p of s.commerce.months[11].groups){assert.equal(p.marginBasis,60);assert.equal(p.cost,p.sales*0.4);}
});
test('captured general -> MUJER -> BOTIN does not duplicate commercial deltas',()=>{
  let s=run(real.original,sales(f.general,'2200',12,'original-shares'));
  s=run(s,sales(f.gender('MUJER'),'800',12,'effective-shares'));
  const hombre=gross(s,f.gender('HOMBRE'));
  s=run(s,sales(f.type('BOTIN'),'120'));
  assert.equal(gross(s,f.type('BOTIN')).sales,120);assert.deepEqual(gross(s,f.gender('HOMBRE')),hombre);
  const repeated=core.applyPlanningScenario(s,s.operations.at(-1).command);
  assert.equal(repeated.scenario,s);
});
test('macro protection applies to sale, not a silent margin or MUJER subtotal lock',()=>{
  let s=run(real.original,sales(f.type('BOTIN'),'100'));
  s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'BOTIN',value:true});
  s=run(s,sales(f.general,'2400',12,'protect-specific'));
  assert.equal(gross(s,f.type('BOTIN')).sales,100);
  assert.equal(gross(s,f.type('BOTIN')).costLedger,'44.830726516');
  assert.notEqual(gross(s,f.gender('MUJER')).sales,697.052218021);
});
for(const scope of[f.general,f.gender('MUJER')])test('higher-level margin remains blocked without approved policy: '+scope.kind,()=>{
  reject(original,margin(scope,'65'),'aggregate-margin-policy');
});
for(const value of['-1','NaN','Infinity','101','', '1e2'])
test('unsupported manual margin is atomically rejected: '+JSON.stringify(value),()=>{
  reject(original,margin(f.type(),value),'manual-margin-policy');
});
for(const value of['0','100'])test('manual margin endpoint '+value+' keeps sales and yields compatible cost',()=>{
  const s=run(original,margin(f.type(),value)),p=gross(s);
  assert.equal(p.sales,30);assert.equal(p.cost,value==='0'?30:0);assert.equal(p.marginPercent,Number(value));
});
test('confirmed sale zero has backed cost zero and noncalculable percentage, retaining basis for later editing',()=>{
  let s=run(original,sales(f.type(),'0'));const p=gross(s);
  assert.equal(p.sales,0);assert.equal(p.cost,0);assert.equal(p.marginAmount,0);assert.equal(p.marginPercent,null);assert.equal(p.marginBasis,60);
  s=run(s,sales(f.type(),'50'));assert.equal(gross(s).cost,20);
});
test('original sale zero has no invented margin; explicit margin assumption enables a later positive sale',async()=>{
  const s=(await build(syntheticCommercialInput({rows:[['MUJER','A','0','0']]}))).original;
  assert.equal(gross(s).marginBasis,null);
  reject(s,sales(f.type(),'100'),'margin-basis-pending');
  const b=run(run(s,margin(f.type(),'50')),sales(f.type(),'100'));
  assert.equal(gross(b).cost,50);assert.equal(gross(b).marginPercent,50);
});
test('backed negative original margin is preserved when sales change; manual negative margins stay blocked',async()=>{
  const s=(await build(syntheticCommercialInput({rows:[['MUJER','A','100','120']]}))).original;
  assert.ok(gross(s).marginPercent<0);
  const b=run(s,sales(f.type(),'200'));
  assert.equal(gross(b).cost,240);assert.ok(gross(b).marginPercent<0);
  reject(b,margin(f.type(),'-20'),'manual-margin-policy');
});
test('negative original cost remains original; a new cost with unsupported sign is not fabricated',async()=>{
  const s=(await build(syntheticCommercialInput({rows:[['MUJER','A','100','-10'],['MUJER','B','100','110']]}))).original;
  assert.equal(gross(s).cost,-10);
  reject(s,sales(f.type(),'200'),'margin-basis');
});
test('restoring one margin operation reuses the existing log and preserves independent sales/margin edits',()=>{
  let s=run(original,sales(f.type(),'50'),'sale-A');
  s=run(s,margin(f.type(),'50'),'margin-A');
  s=run(s,sales(f.type('B'),'90'),'sale-B');
  s=run(s,{kind:'restore-operation',operationId:'margin-A'},'restore-margin-A');
  assert.equal(gross(s).sales,50);assert.equal(gross(s).cost,20);
  assert.equal(gross(s,f.type('B')).sales,90);assert.equal(gross(s,f.type('B')).cost,36);
});
test('dependent restoration needs explicit replay and recalculates cost deterministically from source',()=>{
  let s=run(original,margin(f.type(),'50'),'margin-A');
  s=run(s,sales(f.type(),'100'),'sale-A');
  reject(s,{kind:'restore-operation',operationId:'margin-A'},'restore-dependency');
  const b=run(s,{kind:'restore-operation',operationId:'margin-A',replayDependents:true});
  assert.equal(gross(b).sales,100);assert.equal(gross(b).cost,40);
});
for(const restore of[
  {kind:'restore-cell',month:12,gender:'MUJER',type:'A'},
  {kind:'restore-month',month:12},{kind:'restore-all'}
])test('existing restore '+restore.kind+' restores sales/cost/margin together without double deltas',()=>{
  let s=run(run(original,sales(f.type(),'50')),margin(f.type(),'50'));
  s=run(s,restore);assert.equal(gross(s).sales,30);assert.equal(gross(s).cost,12);assert.equal(gross(s).marginBasis,60);
  assert.equal(gross(s,f.general).cost,40);assert.deepEqual(s.commerce.dirtyMonths,[]);
});
test('H1 remains exact; H2 and annual margins derive from compatible monetary totals, not averages',()=>{
  const s=run(real.original,sales(f.type('BOTIN'),'100'));
  for(const scope of[f.type('BOTIN'),f.gender('MUJER'),f.general]){
    const before=commercial.scenarioCommercialResult(real.original,scope,{kind:'period',period:1});
    const after=commercial.scenarioCommercialResult(s,scope,{kind:'period',period:1});
    assert.equal(after.effective,after.original);assert.deepEqual(after.effective,before.effective);
    for(const period of[2,'year']){
      const value=commercial.scenarioCommercialResult(s,scope,{kind:'period',period});
      if (value.effective.sales !== null && value.effective.cost !== null)
        assert.equal(value.effective.marginPercent,(1-value.effective.cost/value.effective.sales)*100);
      else assert.equal(value.effective.marginPercent,null);
      assert.equal(value.financialComplete,false);
    }
  }
});
test('ZAPATO annual remains pending, GUILLERMINA stays unknown, and SLIP ON December is commercial independently of inventory',()=>{
  reject(real.original,sales(f.type('GUILLERMINA'),'100'),'pending-scope');
  reject(real.original,margin(f.type('GUILLERMINA'),'50'),'pending-margin-group');
  const before=commercial.scenarioCommercialResult(real.original,f.type('ZAPATO'),{kind:'period',period:'year'});
  const s=run(real.original,sales(f.type('ZAPATO'),'1'));
  const after=commercial.scenarioCommercialResult(s,f.type('ZAPATO'),{kind:'period',period:'year'});
  assert.equal(before.effective.sales,null);assert.equal(after.effective.sales,null);assert.equal(after.effective.marginPercent,null);
  const slip=run(real.original,sales(f.type('SLIP ON'),'0.02'));
  assert.ok(gross(slip,f.type('SLIP ON')).cost>0);assert.equal(slip.derived.inventory,null);
});
test('unassigned official balances remain fixed rather than redistributed into known groups',async()=>{
  const s=(await build(syntheticCommercialInput({unassigned:'50'}))).original;
  const b=run(s,sales(f.type(),'50'));
  assert.equal(b.commerce.months[11].unassignedSales,'50');assert.equal(b.commerce.months[11].unassignedCost,'0');
  assert.equal(gross(b,f.general).sales,170);assert.equal(gross(b,f.general).cost,48);
});
test('pending cost does not become zero or admit a sales/cost pair without a margin basis',async()=>{
  const s=(await build(syntheticCommercialInput({rows:[['MUJER','A','30',null],['MUJER','B','70','28']]}))).original;
  assert.equal(gross(s).sales,30);assert.equal(gross(s).cost,null);
  reject(s,sales(f.type(),'50'),'commercial-input-pending');
});
test('new commercial sources bind dataset content and reject wrong cost/reference revisions',async()=>{
  const input=syntheticCommercialInput(), coreOriginal=await f.original(input);
  const wrong=structuredClone(input.context);wrong.brand='OTHER';
  await assert.rejects(()=>attachPlanningScenarioCommercial(coreOriginal,input,{context:wrong,toolboxRevision:input.revisions.toolbox,original:{amount:1},provenance:'Synthetic reference'}));
  const s=await attachPlanningScenarioCommercial(coreOriginal,input);
  assert.notEqual(s.identity.key,coreOriginal.identity.key);
  assert.throws(()=>f.sessions.createPlanningScenarioSession(s,f.sources(s)));
});
test('accounting stays a lossless original reference, never an effective commercial substitute',async()=>{
  const input=syntheticCommercialInput(), accounting={context:input.context,toolboxRevision:input.revisions.toolbox,
    original:{amount:30,percent:50},provenance:'Synthetic external accounting reference only'};
  const {original:s}=await build(input,accounting);
  const b=run(s,sales(f.type(),'100'));
  const general=commercial.scenarioCommercialResult(b,f.general,{kind:'month',month:12});
  assert.deepEqual(general.accountingReference,accounting);assert.equal(general.effectiveAccountingMargin,null);
  assert.equal(commercial.scenarioCommercialResult(b,f.type(),{kind:'month',month:12}).accountingReference,null);
});
test('sales + margins remain blocked for real publication and no modified stocks/receipts/Businesses are calculated',()=>{
  let s=f.draft(session(real.original),f.type('BOTIN'));
  s=f.op(s,sales(f.type('BOTIN'),'100'));s=f.op(s,margin(f.type('BOTIN'),'50'));
  const validation=f.publication.validatePlanningScenarioPublication(s,{id:'not-ready',token:f.token(s)});
  assert.equal(validation.canPublish,false);assert.ok(validation.issues.some(i=>i.code==='financial-pipeline-pending'));
  assert.equal(s.draft.candidate.derived.inventory,null);assert.equal(s.draft.candidate.derived.businesses,null);
  assert.ok(f.sessions.inspectPlanningScenarioSession(s).affected.some(p=>p.id===JSON.stringify(['MUJER','BOTIN'])));
});
test('controlled applied commercial state survives a later ZAPATILLA draft and discard by exact reference',()=>{
  let s=f.draft(session(real.original,'controlled-test'),f.type('BOTIN'));
  s=f.op(s,sales(f.type('BOTIN'),'100'));s=f.op(s,margin(f.type('BOTIN'),'50'));
  s=f.checkpoint(s);
  const applied=s.applied;
  s=f.op(f.draft(s,f.type('ZAPATILLA'),'second'),sales(f.type('ZAPATILLA'),'600'));
  s=f.success(f.sessions.discardPlanningDraft(s,f.token(s)));
  assert.equal(s.applied,applied);assert.equal(gross(s.applied.commercial,f.type('BOTIN')).cost,50);
  assert.equal(gross(s.applied.commercial,f.type('ZAPATILLA')).salesLedger,'550.884578783');
});
test('historical January/September and October REAL do not admit either sales or margin edits',()=>{
  for(const month of[1,9,10])for(const action of[sales(f.type(),'50',month),margin(f.type(),'50',month)])reject(original,action,'historical');
});
test('commercial calculations and replay do not mutate original inputs or source periods',()=>{
  const before=sourceBytes(real.input), frozen=JSON.stringify(real.original);
  let s=run(real.original,sales(f.type('BOTIN'),'100'));s=run(s,margin(f.type('BOTIN'),'50'));
  s=run(s,{kind:'restore-all'});
  assert.equal(sourceBytes(real.input),before);assert.equal(JSON.stringify(real.original),frozen);
  assert.deepEqual(s.commerce.originals,real.original.commerce.originals);
});
test('margin preview and confirmation use one cell checkpoint; empty input is never accepted',()=>{
  function path(values){
    let s=f.draft(session(original),f.type());
    s=f.success(f.editing.beginPlanningScenarioCellEdit(s,f.token(s),{id:'margin-cell',operationId:'margin-value',field:'margin',month:12,scope:f.type()}));
    const checkpoint=s.draft.edit.checkpoint;
    for(const text of values){s=f.success(f.editing.updatePlanningScenarioCellText(s,f.token(s),text));assert.equal(s.draft.edit.checkpoint,checkpoint);assert.equal(s.draft.operations.length,0);}
    return f.success(f.editing.confirmPlanningScenarioCellEdit(s,f.token(s))).draft.candidate;
  }
  const a=path(['50']),b=path(['','5','50']);
  assert.deepEqual(a,b);assert.equal(gross(a).sales,30);assert.equal(gross(a).cost,15);
});
test('sales text paths also yield identical effective costs and margin bases',()=>{
  const results=[];
  for(const values of[['100'],['','1','10','100']]){
    let s=f.draft(session(original),f.type());
    s=f.success(f.editing.beginPlanningScenarioCellEdit(s,f.token(s),{id:'sale-cell',operationId:'sale-value',month:12,scope:f.type()}));
    for(const text of values)s=f.success(f.editing.updatePlanningScenarioCellText(s,f.token(s),text));
    s=f.success(f.editing.confirmPlanningScenarioCellEdit(s,f.token(s)));results.push(s.draft.candidate);
  }
  assert.deepEqual(results[0],results[1]);assert.equal(gross(results[0]).cost,40);
});

test('general historical costs reuse the validated original Toolbox decisions even when observed GT frames leave aggregate costs empty',async()=>{
  const {selectV2CommercialMonths}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
  const decisions=selectV2CommercialMonths(real.input.totals,real.input.context);
  assert.ok(real.input.commercial.months.slice(0,9).every(m=>m.originalCost===null));
  for(const m of real.original.commerce.months.slice(0,9))assert.equal(m.general.cost,decisions.find(d=>d.month===m.month).cost);
  const s=run(real.original,sales(f.type('BOTIN'),'100'));
  const result=commercial.scenarioCommercialResult(s,f.general,{kind:'period',period:'year'});
  assert.ok(result.effective.cost!==null);assert.ok(result.effective.marginPercent!==null);
});
test('a supplied original general cell fills only a backed historical gap and is bound into the source identity',async()=>{
  const input=syntheticCommercialInput();input.commercial.months[0].originalCost=null;input.totals.scenarios[0].months[0].realCost=null;
  const raw=await f.original(input);
  const reference={context:input.context,sourceIdentity:raw.sourceIdentity,toolboxRevision:input.revisions.toolbox,
    snapshotRevision:input.revisions.snapshot,revision:'synthetic-original-grid-revision',
    months:[{month:1,sales:raw.months[0].general.original,cost:40,provenance:'Synthetic original general grid cell',partial:false}]};
  const s=await attachPlanningScenarioCommercial(raw,input,null,reference);
  assert.equal(s.commerce.months[0].general.cost,40);
  assert.equal(commercial.scenarioCommercialResult(s,f.general,{kind:'period',period:1}).effective.cost,240);
  await assert.rejects(()=>attachPlanningScenarioCommercial(raw,input,null,{...reference,toolboxRevision:'other'}));
  await assert.rejects(()=>attachPlanningScenarioCommercial(raw,input,null,{...reference,months:[...reference.months,...reference.months]}));
  await assert.rejects(()=>attachPlanningScenarioCommercial(raw,input,null,{...reference,months:[{...reference.months[0],sales:123}]}));
});

test('mismatched commercial universes retain independent values and expose a partial aggregate with pending margin',async()=>{
  const s=(await build(syntheticCommercialInput({rows:[['MUJER','A','30','12'],['MUJER','B','70',null]]}))).original;
  const b=run(s,sales(f.type(),'50'));
  const result=commercial.scenarioCommercialResult(b,f.gender('MUJER'),{kind:'month',month:12});
  assert.equal(result.effective.sales,120);assert.equal(result.effective.cost,20);
  assert.equal(result.effective.marginPercent,null);assert.equal(result.effective.partial,true);
  assert.equal(result.availability.sales,'partial');assert.equal(result.availability.cost,'partial');
  assert.equal(result.availability.margin,'pending');assert.equal(result.availability.financial,'not-evaluated');
  assert.ok(result.effective.reason);
});
test('zero sale is available while its margin is not calculable, and an empty margin edit preserves prior operations',()=>{
  const zero=run(original,sales(f.type(),'0'));
  const result=commercial.scenarioCommercialResult(zero,f.type(),{kind:'month',month:12});
  assert.equal(result.availability.sales,'available');assert.equal(result.availability.margin,'not-calculable');
  let s=f.op(f.draft(session(original),f.type()),sales(f.type(),'50'));
  const before=s.draft.candidate;
  s=f.success(f.editing.beginPlanningScenarioCellEdit(s,f.token(s),{id:'margin-cell',operationId:'margin-cancel',field:'margin',month:12,scope:f.type()}));
  s=f.success(f.editing.updatePlanningScenarioCellText(s,f.token(s),''));
  assert.equal(s.draft.operations.length,1);
  f.unchanged(f.editing.confirmPlanningScenarioCellEdit(s,f.token(s)),s,'unconfirmed-input');
  s=f.success(f.editing.cancelPlanningScenarioCellEdit(s,f.token(s)));
  assert.equal(s.draft.candidate,before);
});


// Controlled contract gaps: parent Toolbox data remain available while GT projection is pending.
function pendingGtWithKnownParent(month) {
  const input=syntheticCommercialInput(),frame=input.commercial.months.find(m=>m.month===month);
  Object.assign(frame,{mode:'unavailable',status:'pending',sales:null,cost:null,originalSales:null,originalCost:null,
    unassignedSales:null,unassignedCost:null,reason:'Controlled missing prospective GT reference'});
  frame.allocations=frame.allocations.map(g=>({...g,sales:null,cost:null}));
  const read=input.readScope;
  input.readScope=scope=>{
    const view=read(scope);
    return {...view,indicator(id,period){
      const original=view.indicator(id,period);
      const includes=period.kind==='month'?period.month===month:period.period==='year'||(period.period===1?month<=6:month>=7);
      if(!includes||!['sales','cost','margin'].includes(id))return original;
      return {...original,value:null,partial:true,availability:'unavailable',cell:{...original.cell,value:null},
        universe:{...original.universe,includedIds:[],membersByMonth:original.universe.membersByMonth.map(m=>({...m,ids:[]}))}};
    }};
  };
  return input;
}
function generalCellReference(raw,input,month,cost) {
  return {context:input.context,sourceIdentity:raw.sourceIdentity,toolboxRevision:input.revisions.toolbox,
    snapshotRevision:input.revisions.snapshot,revision:'controlled-same-source-general-cell',
    months:[{month,sales:raw.months.find(m=>m.month===month).general.original,cost,partial:true,
      provenance:'General cell from the same selected monthly Toolbox pair; never a historical cost proxy'}]};
}
for(const month of [10,11,12])test('Step 4.2: validated parent cost survives a pending GT projection in month '+month,async()=>{
  const {selectV2CommercialMonths}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
  const input=pendingGtWithKnownParent(month),before=sourceBytes(input),choice=selectV2CommercialMonths(input.totals,input.context).find(m=>m.month===month);
  assert.equal(choice.status,'available');assert.notEqual(choice.cost,null);
  const raw=await f.original(input),ref=generalCellReference(raw,input,month,choice.cost);
  const s=await attachPlanningScenarioCommercial(raw,input,null,ref),m=s.commerce.months.find(m=>m.month===month);
  assert.equal(m.general.cost,choice.cost);assert.equal(m.general.sales,choice.sales);
  assert(m.groups.every(g=>g.cost===null&&g.sales===null));assert.equal(s.months.find(m=>m.month===month).editable,false);
  assert.equal(sourceBytes(input),before);assert.equal(s.version,0);assert.equal(s.operations.length,0);
});

test('Step 4.2: available monthly Toolbox cost is usable without any supplied historical reference',async()=>{
  const input=pendingGtWithKnownParent(12),raw=await f.original(input);
  const {selectV2CommercialMonths}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
  const expected=selectV2CommercialMonths(input.totals,input.context).find(m=>m.month===12).cost;
  const s=await attachPlanningScenarioCommercial(raw,input);
  assert.equal(s.commerce.months.find(m=>m.month===12).general.cost,expected);
});

test('Step 4.2: an actually missing future cost cannot be replaced by a historical/general amount',async()=>{
  const input=pendingGtWithKnownParent(12),sourceCost=-input.totals.scenarios.find(s=>s.scenario==='2026FR').months.find(m=>m.month===12).cost;
  for(const scenario of input.totals.scenarios)for(const m of scenario.months.filter(m=>m.month===12))Object.assign(m,{cost:null,realCost:null,nullCostRecords:1});
  const raw=await f.original(input),reference=generalCellReference(raw,input,12,sourceCost);
  await assert.rejects(()=>attachPlanningScenarioCommercial(raw,input,null,reference),e=>e.code==='general-horizon-reference');
});

test('Step 4.2: a supplied future amount differing from the selected source still rejects atomically',async()=>{
  const input=pendingGtWithKnownParent(12),raw=await f.original(input),cost=-input.totals.scenarios.find(s=>s.scenario==='2026FR').months.find(m=>m.month===12).cost;
  const ref=generalCellReference(raw,input,12,cost+0.000000001);
  await assert.rejects(()=>attachPlanningScenarioCommercial(raw,input,null,ref),e=>e.code==='general-cost-reference');
  assert.equal(raw.commerce,undefined);assert.equal(raw.version,0);
});

test('Step 4.2: context, source revision and parent sales remain mandatory with pending GT',async()=>{
  const input=pendingGtWithKnownParent(12),raw=await f.original(input),cost=-input.totals.scenarios.find(s=>s.scenario==='2026FR').months.find(m=>m.month===12).cost;
  const ref=generalCellReference(raw,input,12,cost);
  for(const mutation of [r=>r.toolboxRevision='foreign-cut',r=>r.snapshotRevision='foreign-snapshot',r=>r.context={...r.context,brand:'OTHER'},r=>r.months[0].sales+=1]){
    const changed=structuredClone(ref);mutation(changed);await assert.rejects(()=>attachPlanningScenarioCommercial(raw,input,null,changed));
  }
});
