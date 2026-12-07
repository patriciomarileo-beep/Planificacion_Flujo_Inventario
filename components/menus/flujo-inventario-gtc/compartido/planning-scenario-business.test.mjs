import test from 'node:test';
import assert from 'node:assert/strict';
import {capturedBusiness,commerce,f,businesses,selected,byName,allChecks}from'./planning-scenario-business.fixtures.mjs';
const real=await capturedBusiness(),base=real.original;
const run=commerce.run,sale=f.action,margin=commerce.margin;
const sum=(s,scope,field,month=12)=>selected(s,scope,month).businesses.filter(r=>r.projectionMapped).reduce((n,r)=>n+(r.effective[field]??0),0);
const close=(a,b)=>assert.ok(Math.abs(a-b)<=Math.max(1,Math.abs(a),Math.abs(b))*Number.EPSILON*1000,a+' vs '+b);
const scopes=[f.general,f.gender('MUJER'),f.gender('HOMBRE'),...['BOTIN','ZAPATILLA','ZAPATILLA C/CANA','BOTA','SANDALIA','ZAPATO','GUILLERMINA','SLIP ON'].map(n=>f.type(n))];

test('captured BOTIN 100 attributes sales and costs independently and conserves all three commercial totals',()=>{
  const s=run(base,sale(f.type('BOTIN'),'100'));
  const before=byName(base),after=byName(s);
  assert.deepEqual(Object.keys(after),['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE']);
  assert.equal(s.businessDistribution.lastUpdatedGT.length,1);
  assert.equal(s.businessDistribution.lastUpdatedGT[0],JSON.stringify(['MUJER','BOTIN']));
  for(const name of Object.keys(after)){
    const row=after[name],shares=before[name].originalShares;
    assert.equal(row.effective.sales,100*shares.sales);assert.equal(row.effective.cost,44.830726516*shares.cost);
    assert.notEqual(shares.sales,shares.cost);assert.equal(row.effective.margin,(1-row.effective.cost/row.effective.sales)*100);
  }
  close(sum(s,f.type('BOTIN'),'sales'),100);close(sum(s,f.type('BOTIN'),'cost'),44.830726516);
  close(sum(s,f.gender('MUJER'),'sales'),697.052218021);close(sum(s,f.gender('MUJER'),'cost'),304.971641867);
  const general=selected(s,f.general);
  assert.ok(general.checks.every(c=>c.check.state!=='pending'));
  allChecks(s);
  assert.equal(s.derived.inventory,null);assert.equal(s.derived.businesses,null);
});
test('business deltas consolidate to MUJER and general; other genders and Types stay exactly unchanged',()=>{
  const s=run(base,sale(f.type('BOTIN'),'100'));
  for(const scope of[f.gender('MUJER'),f.general]){
    const a=byName(base,scope),b=byName(s,scope),leafA=byName(base),leafB=byName(s);
    for(const name of Object.keys(b)){
      close(b[name].effective.sales-a[name].effective.sales,leafB[name].effective.sales-leafA[name].effective.sales);
      close(b[name].effective.cost-a[name].effective.cost,leafB[name].effective.cost-leafA[name].effective.cost);
    }
  }
  for(const scope of[f.gender('HOMBRE'),f.type('ZAPATILLA'),f.type('BOTA')])
    assert.deepEqual(selected(s,scope).businesses.map(b=>b.effective),selected(base,scope).businesses.map(b=>b.effective));
});
test('official Toolbox/detail and original matrix stay immutable; effective differences are metadata, not forged responses',()=>{
  const before=JSON.stringify(base.originals),matrix=JSON.stringify(base.businessDistribution.originalMatrix);
  const s=run(base,sale(f.type('BOTIN'),'100'));
  assert.equal(JSON.stringify(s.originals),before);assert.equal(JSON.stringify(s.businessDistribution.originalMatrix),matrix);
  const general=selected(s,f.general);assert.ok(general.businesses.every(b=>b.differenceFromToolbox.sales!==0));
  assert.ok(selected(s).businesses.every(b=>b.differenceFromToolbox===null));
  assert.ok(general.businesses.every(b=>b.effective.source==='effective'));
});
test('BOTIN November reduction changes only the selected month and reconciles all channels',()=>{
  const s=run(base,sale(f.type('BOTIN'),'30',11));
  allChecks(s,11);close(sum(s,f.type('BOTIN'),'sales',11),30);
  assert.deepEqual(selected(s,f.type('BOTIN'),12).businesses,selected(base,f.type('BOTIN'),12).businesses);
  assert.deepEqual(selected(s,f.type('BOTIN'),9).businesses,selected(base,f.type('BOTIN'),9).businesses);
});
test('margin edit keeps business sales fixed, recalculates costs and monetary margins',()=>{
  const a=run(base,sale(f.type('BOTIN'),'100')),s=run(a,margin(f.type('BOTIN'),'50'));
  const before=byName(a),after=byName(s);
  for(const name of Object.keys(after)){assert.equal(after[name].effective.sales,before[name].effective.sales);
    assert.equal(after[name].effective.cost,50*after[name].originalShares.cost);
    close(after[name].effective.marginAmount,after[name].effective.sales-after[name].effective.cost);}
  close(sum(s,f.type('BOTIN'),'cost'),50);allChecks(s);
});
for(const policy of['original-shares','effective-shares','protect-specific'])for(const scope of[f.general,f.gender('MUJER')])
test('effective business matrix follows explicit macro sales policy '+policy+' / '+scope.kind,()=>{
  let s=run(base,sale(f.type('BOTIN'),'100'));
  if(policy==='protect-specific')s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'BOTIN',value:true});
  const target=scope.kind==='general'?'2400':'800';
  s=run(s,sale(scope,target,12,policy));allChecks(s);
  if(policy==='protect-specific')assert.equal(commerce.point(s,f.type('BOTIN')).sales,100);
  for(const p of s.commerce.months[11].groups.filter(p=>p.sales!==null&&p.cost!==null)){
    const summary=selected(s,f.type(p.type,p.gender));
    const shares=summary.businesses.filter(b=>b.projectionMapped);
    if(shares.every(b=>b.effective.sales!==null&&b.effective.cost!==null)){
      close(shares.reduce((n,b)=>n+b.effective.sales,0),p.sales);
      close(shares.reduce((n,b)=>n+b.effective.cost,0),p.cost);
    }
  }
});
test('consecutive general, gender, Type and margin edits remain deterministic without duplicate deltas',()=>{
  function sequence(){
    let s=run(base,sale(f.general,'2200',12,'original-shares'),'general');
    s=run(s,sale(f.gender('MUJER'),'800',12,'effective-shares'),'gender');
    s=run(s,sale(f.type('BOTIN'),'120'),'type');
    return run(s,margin(f.type('BOTIN'),'50'),'margin');
  }
  const a=sequence(),b=sequence();assert.deepEqual(a,b);allChecks(a);
});
test('controlled applied business snapshot survives ZAPATILLA draft and exact discard',()=>{
  let s=f.draft(commerce.session(base,'controlled-test'),f.type('BOTIN'));
  s=f.op(s,sale(f.type('BOTIN'),'100'));s=f.checkpoint(s);
  const applied=s.applied,originalBusinesses=selected(s.applied.commercial).businesses;
  s=f.op(f.draft(s,f.type('ZAPATILLA'),'second'),sale(f.type('ZAPATILLA'),'600'));
  s=f.success(f.sessions.discardPlanningDraft(s,f.token(s)));
  assert.equal(s.applied,applied);assert.deepEqual(selected(s.applied.commercial).businesses,originalBusinesses);
  assert.equal(f.sessions.inspectPlanningScenarioSession(s).hasChanges,false);
});
test('partial restore reuses core replay and preserves an independent ZAPATILLA edit',()=>{
  let s=run(base,sale(f.type('BOTIN'),'100'),'BOTIN');
  s=run(s,sale(f.type('ZAPATILLA'),'600'),'ZAPATILLA');
  s=run(s,{kind:'restore-operation',operationId:'BOTIN'},'restore-BOTIN');
  assert.deepEqual(selected(s).businesses.map(b=>b.effective),selected(base).businesses.map(b=>b.effective));
  close(sum(s,f.type('ZAPATILLA'),'sales'),600);allChecks(s);
});
for(const action of[{kind:'restore-cell',month:12,gender:'MUJER',type:'BOTIN'},{kind:'restore-month',month:12},{kind:'restore-all'}])
test('full business restoration via '+action.kind+' recovers original amounts and provenance',()=>{
  let s=run(base,sale(f.type('BOTIN'),'100'));s=run(s,margin(f.type('BOTIN'),'50'));s=run(s,action);
  for(const scope of scopes)assert.deepEqual(selected(s,scope).businesses.map(b=>b.effective),selected(base,scope).businesses.map(b=>b.effective));
});
test('restoring a margin before dependent sales needs explicit replay and recalculates compatible business costs',()=>{
  let s=run(base,margin(f.type('BOTIN'),'50'),'margin');
  s=run(s,sale(f.type('BOTIN'),'100'),'sale');
  commerce.reject(s,{kind:'restore-operation',operationId:'margin'},'restore-dependency');
  s=run(s,{kind:'restore-operation',operationId:'margin',replayDependents:true});
  close(sum(s,f.type('BOTIN'),'cost'),44.830726516);allChecks(s);
});
for(const value of['0','100'])test('margin '+value+' has backed costs and no averaged percentages',()=>{
  const s=run(base,margin(f.type('BOTIN'),value));allChecks(s);
  const result=selected(s);
  for(const b of result.businesses){assert.equal(b.effective.sales,b.original.sales);
    if(value==='100'){assert.equal(b.effective.cost,0);assert.equal(b.effective.margin,100);}}
  close(sum(s,f.type('BOTIN'),'cost'),value==='100'?0:commerce.point(base,f.type('BOTIN')).sales);
});
test('manual zero sale yields backed zero sales/cost channels and noncalculable margin',()=>{
  const s=run(base,sale(f.type('BOTIN'),'0'));allChecks(s);
  for(const b of selected(s).businesses){assert.equal(b.effective.sales,0);assert.equal(b.effective.cost,0);
    assert.equal(b.effective.margin,null);assert.equal(b.availability.margin,'not-calculable');}
});
test('GUILLERMINA stays unknown; SLIP ON December remains commercial while finance remains unevaluated',()=>{
  commerce.reject(base,sale(f.type('GUILLERMINA'),'100'),'pending-scope');
  assert.ok(selected(base,f.type('GUILLERMINA')).businesses.every(b=>b.effective.sales===null));
  const s=run(base,sale(f.type('SLIP ON'),'0.02'));
  close(sum(s,f.type('SLIP ON'),'sales'),0.02);allChecks(s);
  assert.equal(selected(s,f.type('SLIP ON')).financialComplete,false);
});
test('historical months and October remain protected for sales and margin',()=>{
  for(const month of[1,9,10])for(const a of[sale(f.type('BOTIN'),'100',month),margin(f.type('BOTIN'),'50',month)])
    commerce.reject(base,a,'historical');
});
test('aggregate margins and direct business edit commands remain blocked',()=>{
  commerce.reject(base,margin(f.gender('MUJER'),'60'),'aggregate-margin-policy');
  commerce.reject(base,{kind:'set-business-sales',month:12,business:'ECOMMERCE',value:'100'},'action');
});
test('all reads are allocation-free, immutable and share the scenario version',()=>{
  const before=JSON.stringify(base),dist=base.businessDistribution;
  for(const scope of scopes)for(const month of[1,9,10,11,12]){const result=selected(base,scope,month);assert.equal(result.scenarioVersion,base.version);}
  assert.equal(JSON.stringify(base),before);assert.equal(base.businessDistribution,dist);
});
test('commercial cost feed identifies reevaluation without producing inventories or allocating income',()=>{
  const s=run(base,sale(f.type('BOTIN'),'100')),feed=businesses.scenarioInventoryCommercialInput(s);
  const p=feed.groups.find(p=>p.type==='BOTIN'&&p.gender==='MUJER'&&p.month===12);
  assert.equal(p.cost,44.830726516);assert.equal(p.requiresNeedsReevaluation,true);
  assert.equal(p.financialAvailability,'not-evaluated');assert.equal(feed.financialComplete,false);
  assert.ok(feed.warning.includes('presupuesto original'));
  assert.equal(s.derived.inventory,null);assert.equal(s.derived.businesses,null);
});
test('all commercial Businesses calculated still cannot authorize financial publication',()=>{
  let s=f.draft(commerce.session(base),f.type('BOTIN'));s=f.op(s,sale(f.type('BOTIN'),'100'));
  const request=f.controlledRequest(s);request.evidence.kind='financial';
  const result=f.publication.publishPlanningScenarioDraft(s,request);
  assert.equal(result.ok,false);assert.equal(result.session,s);assert.equal(result.code,'financial-pipeline-pending');
});
test('stale draft/source tokens preserve the applied and Business snapshots',()=>{
  const initial=f.draft(commerce.session(base),f.type('BOTIN')),token=f.token(initial);
  const s=f.op(initial,sale(f.type('BOTIN'),'100'));
  const result=f.sessions.appendPlanningDraftOperation(s,token,f.command(s,sale(f.type('BOTIN'),'110')),s.draft.origin);
  assert.equal(result.ok,false);assert.equal(result.session,s);
  const foreign=structuredClone(f.token(s));foreign.sources.financialSourceIdentity='other';
  assert.equal(f.sessions.appendPlanningDraftOperation(s,foreign,f.command(s,sale(f.type('BOTIN'),'110')),s.draft.origin).ok,false);
});
test('business derivation during text previews uses the fixed checkpoint and cancels without losing accepted edits',()=>{
  const results=[];
  for(const values of[['100'],['','1','10','100']]){
    let s=f.draft(commerce.session(base),f.type('BOTIN'));
    s=f.success(f.editing.beginPlanningScenarioCellEdit(s,f.token(s),{id:'sale',operationId:'sale-value',scope:f.type('BOTIN'),month:12}));
    for(const value of values)s=f.success(f.editing.updatePlanningScenarioCellText(s,f.token(s),value));
    s=f.success(f.editing.confirmPlanningScenarioCellEdit(s,f.token(s)));results.push(s.draft.candidate);
  }
  assert.deepEqual(results[0],results[1]);allChecks(results[0]);
});
