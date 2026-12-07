import test from 'node:test';
import assert from 'node:assert/strict';
import { syntheticScenarioInput, capturedScenarioInput, sourceBytes } from './planning-scenario.fixtures.mjs';
const {createPlanningScenario,scenarioPoint,scenarioUnits,scenarioMoney}=await import('./planning-scenario-source.ts');
const {applyPlanningScenario}=await import('./planning-scenario-operations.ts');
const {distributeScenarioSales}=await import('./planning-scenario-distribution.ts');
const {quantizeInventorySource}=await import('./inventory-distribution-money.ts');
const build=async(input=syntheticScenarioInput())=>{const result=await createPlanningScenario(input);assert.equal(result.ok,true,result.ok?'':JSON.stringify(result));return result.scenario;};
const command=(s,action,id='op-'+s.version)=>({id,scenarioKey:s.identity.key,expectedVersion:s.version,action});
const run=(s,action,id)=>{const result=applyPlanningScenario(s,command(s,action,id));assert.equal(result.ok,true,JSON.stringify(result.ok?{}:{code:result.code,reason:result.reason}));return result.scenario;};
const leaf=(gender='MUJER',type='A')=>({kind:'type',gender,type}),gender=(gender='MUJER')=>({kind:'gender',gender}),general={kind:'general'};
const sale=(scope,value,month=12,policy)=>({kind:'set-sales',month,scope,value:String(value),...(policy?{policy}:{})});
const p=(s,scope=leaf(),month=12)=>scenarioPoint(s.months.find(m=>m.month===month),scope);
const reject=(s,action,code)=>{const prior=JSON.stringify(s),result=applyPlanningScenario(s,command(s,action));assert.equal(result.ok,false);if(code)assert.equal(result.code,code,result.reason);assert.equal(result.scenario,s);assert.equal(JSON.stringify(s),prior);return result;};
const capturedInput=await capturedScenarioInput(),captured=await build(capturedInput);

test('captured unmodified scenario reproduces every original monthly GT and selected gender sales exactly',()=>{
  assert.equal(captured.mode,'shadow');assert.equal(captured.version,0);assert.equal(captured.derived.state,'original-only');
  for(const m of captured.months){assert.equal(m.general.effective,m.general.original);for(const g of[...m.groups,...m.genders]){
    assert.equal(g.effective,g.original);assert.equal(g.modification,'original');assert.equal(g.operationId,null);
    if(g.presentation?.value!==null&&g.presentation?.value!==undefined)assert.equal(g.original,g.presentation.value);
    if(g.original===null)assert.equal(g.delta,null);
  }}
  assert.equal(p(captured,leaf('MUJER','BOTIN')).effective,74.866667990);
  assert.equal(p(captured,gender('MUJER')).effective,671.918886011);
  assert.equal(p(captured,general).effective,2026.3876577512472);
});
test('captured Type edit consolidates only one exact ledger delta through MUJER and general',()=>{
  const before=sourceBytes(capturedInput),s=run(captured,sale(leaf('MUJER','BOTIN'),100));
  assert.equal(p(s,leaf('MUJER','BOTIN')).effectiveLedger,'100');
  assert.equal(p(s,gender()).effectiveLedger,'697.052218021');assert.equal(p(s,general).effectiveLedger,'2051.520989761');
  assert.equal(p(s,general).original,2026.3876577512472);assert.equal(p(s,general).effective,2051.520989761);
  assert.equal(p(s,general).sourceBoundary.original,'2026.3876577512472');
  assert.equal(p(s,gender()).modification,'consolidated');assert.equal(p(s,leaf('MUJER','BOTIN')).modification,'direct');
  for(const row of s.months[11].groups.filter(g=>g.type!=='BOTIN'||g.gender!=='MUJER'))assert.deepEqual(row,captured.months[11].groups.find(g=>g.id===row.id));
  assert.deepEqual(p(s,gender('HOMBRE')),p(captured,gender('HOMBRE')));
  assert.equal(sourceBytes(capturedInput),before);assert.deepEqual(s.originals,captured.originals);
  assert.equal(s.derived.state,'pending-recalculation');assert.deepEqual(s.derived.dirtyMonths,[12]);
  for(const field of['costs','margins','inventory','businesses'])assert.equal(s.derived[field],null);
});
for(const [policy,expected]of[['original-shares','83.374765066'],['effective-shares','110'],['protect-specific','100']])test('captured BOTIN 100 then general +10%, explicit policy '+policy,()=>{
  let s=run(captured,sale(leaf('MUJER','BOTIN'),100));
  if(policy==='protect-specific')s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'BOTIN',value:true});
  const target=quantizeInventorySource(p(s,general).effective*1.1,9).value;
  s=run(s,sale(general,target,12,policy));assert.equal(p(s,leaf('MUJER','BOTIN')).effectiveLedger,expected);
  assert.equal(p(s,general).effectiveLedger,target);assert.equal(s.months[11].unassignedSales,captured.months[11].unassignedSales);
  assert.deepEqual(s.months[11].pendingIds,captured.months[11].pendingIds);
});
for(const month of[11,12])test('captured full universe conserved after macro edit, month '+month,()=>{
  const original=captured.months.find(m=>m.month===month);let s=run(captured,sale(general,Number(original.general.effectiveLedger)*2,month,'effective-shares'));
  const m=s.months.find(m=>m.month===month),sum=m.groups.filter(g=>g.effectiveLedger!==null).reduce((n,g)=>n+scenarioUnits(g.effectiveLedger),scenarioUnits(m.unassignedSales));
  assert.equal(sum,scenarioUnits(m.general.effectiveLedger));
  for(const g of m.genders){const known=m.groups.filter(p=>p.gender===g.gender&&p.effectiveLedger!==null);if(g.original!==null)assert.equal(known.reduce((n,p)=>n+scenarioUnits(p.delta),0n),scenarioUnits(g.delta));}
});
test('captured historical and October REAL months are protected even with an estimated October GT',()=>{
  assert.equal(capturedInput.commercial.months[9].mode,'estimated');assert.equal(capturedInput.commercial.months[9].origin,'REAL');
  for(const month of[1,9,10])reject(captured,sale(leaf('MUJER','BOTIN'),100,month),'historical');
});
test('captured GUILLERMINA remains unknown; SLIP ON December is commercially available independently of finance',()=>{
  for(const month of[11,12]){assert.equal(p(captured,leaf('MUJER','GUILLERMINA'),month).effective,null);reject(captured,sale(leaf('MUJER','GUILLERMINA'),10,month),'pending-scope');}
  reject(captured,sale(leaf('MUJER','SLIP ON'),10,11),'pending-scope');
  const slip=p(captured,leaf('MUJER','SLIP ON'));assert.equal(slip.effectiveLedger,'0.012712583');
  const s=run(captured,sale(leaf('MUJER','SLIP ON'),'0.02'));assert.equal(p(s,leaf('MUJER','SLIP ON')).effectiveLedger,'0.02');assert.equal(s.derived.inventory,null);
});
test('captured immutable business originals retain names, costs, shares and official totals after edits',()=>{
  const s=run(captured,sale(leaf('MUJER','BOTIN'),100));assert.deepEqual(s.originals.businesses,capturedInput.businesses);
  assert.deepEqual(s.originals.commercial,capturedInput.commercial);assert.deepEqual(s.originals.totals,capturedInput.totals);
  assert.equal(s.derived.businesses,null);
});
test('captured General -> MUJER -> BOTIN uses one operator and preserves other genders during lower edits',()=>{
  const a=run(captured,sale(general,'2200',12,'original-shares')),b=run(a,sale(gender(),'800',12,'effective-shares')),s=run(b,sale(leaf('MUJER','BOTIN'),'120'));
  assert.equal(p(a,general).effectiveLedger,'2200');assert.equal(p(b,gender()).effectiveLedger,'800');
  assert.deepEqual(p(b,gender('HOMBRE')),p(a,gender('HOMBRE')));assert.deepEqual(p(s,gender('HOMBRE')),p(b,gender('HOMBRE')));
  assert.equal(p(s,leaf('MUJER','BOTIN')).effectiveLedger,'120');
});
test('restoring BOTIN original preserves independent ZAPATILLA and another month',()=>{
  let s=run(captured,sale(leaf('MUJER','BOTIN'),100));s=run(s,sale(leaf('MUJER','ZAPATILLA'),600));s=run(s,sale(leaf('MUJER','BOTIN'),80,11));
  s=run(s,{kind:'restore-cell',month:12,gender:'MUJER',type:'BOTIN'});
  assert.equal(p(s,leaf('MUJER','BOTIN')).effectiveLedger,p(captured,leaf('MUJER','BOTIN')).effectiveLedger);
  assert.equal(p(s,leaf('MUJER','ZAPATILLA')).effectiveLedger,'600');assert.equal(p(s,leaf('MUJER','BOTIN'),11).effectiveLedger,'80');
});

test('synthetic originals are deeply frozen copies, never freeze or mutate callers',async()=>{
  const input=syntheticScenarioInput(),before=sourceBytes(input),s=await build(input);run(s,sale(leaf(),40));
  assert.equal(sourceBytes(input),before);assert.equal(Object.isFrozen(input.commercial),false);assert.equal(Object.isFrozen(s.originals.commercial.months[0]),true);
  assert.throws(()=>s.months[11].groups[0].effective=123,TypeError);
});
for(const policy of['original-shares','effective-shares','protect-specific'])test('synthetic gender macro conserves target and other gender, '+policy,async()=>{
  const input=syntheticScenarioInput({rows:[['MUJER','A','30','12'],['MUJER','B','70','28'],['HOMBRE','A','50','20']]});
  const initial=await build(input),s=run(initial,sale(gender(),200,12,policy));
  assert.equal(p(s,gender()).effectiveLedger,'200');assert.equal(p(s,general).effectiveLedger,'250');assert.deepEqual(p(s,gender('HOMBRE')),p(initial,gender('HOMBRE')));
});
test('protected leaf stays at 100 and an impossible parent target is atomically rejected',async()=>{
  let s=run(await build(),sale(leaf(),100));s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'A',value:true});
  reject(s,sale(general,99,12,'protect-specific'),'protected-target');
  const updated=run(s,sale(general,200,12,'protect-specific'));assert.equal(p(updated).effectiveLedger,'100');
  reject(s,sale(leaf(),50),'protected-cell');
});
for(const policy of['original-shares','effective-shares'])test('no policy silently overwrites an explicitly protected edit: '+policy,async()=>{
  let s=run(await build(),sale(leaf(),50));s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'A',value:true});reject(s,sale(general,200,12,policy),'protected-policy');
});
test('unlock is explicit and permits later edits',async()=>{
  let s=run(await build(),sale(leaf(),50));for(const value of[true,false])s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'A',value});s=run(s,sale(leaf(),60));assert.equal(p(s).effectiveLedger,'60');
});
test('protection requires an identified direct modification',async()=>{reject(await build(),{kind:'protect',month:12,gender:'MUJER',type:'A',value:true},'protection');});
test('restoring one operation replays independent edits and preserves trace',async()=>{
  const a=run(await build(),sale(leaf(),50),'edit-A'),b=run(a,sale(leaf('MUJER','B'),90),'edit-B');
  const s=run(b,{kind:'restore-operation',operationId:'edit-A'});assert.equal(p(s).effectiveLedger,'30');assert.equal(p(s,leaf('MUJER','B')).effectiveLedger,'90');
  assert.equal(s.operations.find(o=>o.command.id==='edit-A').active,false);assert.equal(s.operations.find(o=>o.command.id==='edit-B').active,true);
});
test('restore of an operation before a dependent macro requires explicit deterministic replay',async()=>{
  const initial=await build(),a=run(initial,sale(leaf(),50),'micro'),b=run(a,sale(general,200,12,'effective-shares'),'macro');
  reject(b,{kind:'restore-operation',operationId:'micro'},'restore-dependency');
  const restored=run(b,{kind:'restore-operation',operationId:'micro',replayDependents:true}),expected=run(initial,sale(general,200,12,'effective-shares'));
  assert.equal(p(restored).effectiveLedger,p(expected).effectiveLedger);assert.equal(p(restored,general).effectiveLedger,'200');
});
test('dependent protection conflict during explicit replay rejects entire restore',async()=>{
  let s=run(await build(),sale(leaf(),50),'micro');s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'A',value:true});
  reject(s,{kind:'restore-operation',operationId:'micro',replayDependents:true},'protection');
});
test('undo last differs from restoring original cell after a macro',async()=>{
  let s=run(await build(),sale(general,200,12,'original-shares'));s=run(s,sale(leaf(),80));
  const undone=run(s,{kind:'undo-last'}),restored=run(s,{kind:'restore-cell',month:12,gender:'MUJER',type:'A'});
  assert.equal(p(undone).effectiveLedger,'60');assert.equal(p(restored).effectiveLedger,'30');assert.equal(p(restored,leaf('MUJER','B')).effectiveLedger,'140');
});
test('restore month retains other months; restore all retains immutable audit and increases version',async()=>{
  let s=run(await build(),sale(leaf(),50,11));s=run(s,sale(leaf(),60,12));
  const m=run(s,{kind:'restore-month',month:12});assert.equal(p(m).effectiveLedger,'30');assert.equal(p(m,leaf(),11).effectiveLedger,'50');
  const all=run(m,{kind:'restore-all'});assert.equal(all.version,4);assert.deepEqual(all.months,all.originals.months);assert.equal(all.derived.state,'original-only');assert.equal(all.operations.length,4);
});
test('multiple independent months and contexts can be retained and recovered without reapplying deltas',async()=>{
  let a=await build(),b=await build(syntheticScenarioInput({brand:'OTHER'}));a=run(a,sale(leaf(),50,11));a=run(a,sale(leaf(),60,12));b=run(b,sale(leaf(),80));
  const store=new Map([[a.identity.key,a],[b.identity.key,b]]);assert.equal(store.get(a.identity.key),a);assert.equal(p(store.get(a.identity.key),leaf(),11).effectiveLedger,'50');
  const wrong=applyPlanningScenario(b,command(a,sale(leaf(),500)));assert.equal(wrong.ok,false);assert.equal(wrong.code,'context');assert.equal(wrong.scenario,b);
});
test('same operation ID and payload is idempotent; reused ID with other amount is rejected',async()=>{
  const a=await build(),cmd=command(a,sale(leaf(),50),'once'),b=applyPlanningScenario(a,cmd).scenario;
  assert.equal(applyPlanningScenario(b,cmd).scenario,b);assert.equal(p(b,general).effectiveLedger,'120');
  const result=applyPlanningScenario(b,{...cmd,action:sale(leaf(),90)});assert.equal(result.ok,false);assert.equal(result.code,'duplicate-operation');assert.equal(result.scenario,b);
});
test('stale expected version is rejected even for compatible context',async()=>{
  const a=await build(),b=run(a,sale(leaf(),50)),result=applyPlanningScenario(b,command(a,sale(leaf(),60),'stale'));assert.equal(result.ok,false);assert.equal(result.code,'version');assert.equal(result.scenario,b);
});
test('dataset content and revision identities prevent cross-revision reuse',async()=>{
  const a=await build(),input=syntheticScenarioInput();input.commercial.months[11].provenance='Another verified source cut';const b=await build(input);
  assert.notEqual(a.identity.key,b.identity.key);assert.notEqual(a.sourceIdentity,b.sourceIdentity);
  const result=applyPlanningScenario(b,command(a,sale(leaf(),50)));assert.equal(result.ok,false);assert.equal(result.code,'context');
});
for(const [name,mutate,code]of[
  ['year',i=>i.context.year=2027,'context'],['brand',i=>i.context.brand='OTHER','context'],['class',i=>i.context.className='OTHER','context'],
  ['dataset',i=>i.expectedDatasetId='other','dataset'],['snapshot revision',i=>i.revisions.snapshot='other','revision'],
  ['expected revision',i=>i.expectedRevisions.toolbox='other','revision'],['commercial revision',i=>i.commercial.revision='[]','context'],
  ['Toolbox revision',i=>i.totals.cacheVersion='other','context'],['duplicate month',i=>i.commercial.months[0].month=12,'months'],
  ['duplicate GT',i=>i.commercial.months[11].allocations.push(i.commercial.months[11].allocations[0]),'duplicate'],
  ['wrong GT id',i=>i.commercial.months[0].allocations[0].id='bad','group'],
  ['material ledger mismatch',i=>i.commercial.months[11].sales='101','invalid-source'],
  ['presentation mismatch',i=>{const read=i.readScope;i.readScope=s=>({...read(s),scope:{...s,brand:'OTHER'}})},'presentation-context'],
  ['loading',i=>i.state='loading','loading'],['source error',i=>{i.state='error';i.error='Captured failure'},'error']
])test('source validation: '+name,async()=>{const input=syntheticScenarioInput();mutate(input);const result=await createPlanningScenario(input);assert.equal(result.ok,false);assert.equal(result.code,code,result.reason);});
test('mutable input during asynchronous fingerprinting cannot change the captured identity',async()=>{
  const input=syntheticScenarioInput(),pending=createPlanningScenario(input);input.context.brand='MUTATED';input.revisions.snapshot='MUTATED';const result=await pending;
  assert.equal(result.ok,true);assert.equal(result.scenario.identity.brand,'EXAMPLE');assert.equal(result.scenario.identity.revisions.snapshot,'synthetic-snapshot');
});
test('unknown original groups stay null across macro distribution and never receive shares',async()=>{
  const a=await build(syntheticScenarioInput({rows:[['MUJER','A','100','40'],['MUJER','UNKNOWN',null,null]]})),b=run(a,sale(general,200,12,'effective-shares'));
  assert.equal(p(b,leaf('MUJER','UNKNOWN')).effective,null);assert.equal(p(b,leaf('MUJER','UNKNOWN')).delta,null);assert.equal(p(b,gender()).partial,true);
});
test('unassigned balance is fixed, explicit and not redistributed',async()=>{
  const a=await build(syntheticScenarioInput({unassigned:'20'})),b=run(a,sale(general,200,12,'original-shares'));
  assert.equal(b.months[11].unassignedSales,'20');assert.equal(b.months[11].groups.reduce((n,g)=>n+Number(g.effectiveLedger),0),180);assert.equal(p(b,general).effectiveLedger,'200');
});
test('sales availability does not require inventing a missing cost or financial trajectory',async()=>{
  const a=await build(syntheticScenarioInput({rows:[['MUJER','A','100',null]]})),b=run(a,sale(leaf(),120));assert.equal(p(b).effectiveLedger,'120');assert.equal(b.originals.commercial.months[11].allocations[0].cost,null);assert.equal(b.derived.costs,null);
});
test('manual zero is a valid amount and is never promoted to certified financial zero',async()=>{
  const b=run(await build(),sale(leaf(),0));assert.equal(p(b).effectiveLedger,'0');assert.equal(p(b).availability,'available');assert.equal(p(b).delta,'-30');assert.equal(b.derived.inventory,null);
});
test('known original zero can be edited directly without a denominator',async()=>{
  const a=await build(syntheticScenarioInput({rows:[['MUJER','A','0','0']]}));assert.equal(p(a).effective,0);assert.equal(p(run(a,sale(leaf(),10))).effectiveLedger,'10');
});
test('zero-weight macro rejects positive target and accepts a backed zero target',async()=>{
  const a=await build(syntheticScenarioInput({rows:[['MUJER','A','0','0']]}));reject(a,sale(general,10,12,'original-shares'),'zero-denominator');assert.equal(p(run(a,sale(general,0,12,'original-shares')),general).effective,0);
});
test('empty compatible selection is not assigned an artificial zero',()=>{
  assert.throws(()=>distributeScenarioSales([],0n,'original-shares'),/No hay grupos/);
});
for(const value of['-1','NaN','Infinity','0.0000000001','9007199254740992',''])test('invalid manual monetary input is atomically rejected: '+JSON.stringify(value),async()=>{reject(await build(),sale(leaf(),value));});
test('macro policy must be selected explicitly',async()=>{reject(await build(),sale(general,200),'policy');});
test('signed historical input is preserved; no signed macro policy is invented',async()=>{
  const input=syntheticScenarioInput();const read=input.readScope;input.readScope=s=>{const view=read(s);return{...view,indicator:(id,period)=>{const p=view.indicator(id,period);if(period.month===1)return{...p,value:-10};return p}}};
  const a=await build(input);assert.equal(p(a,leaf(),1).original,-10);reject(a,sale(leaf(),20,1),'historical');
  const rows=structuredClone(a.months[11].groups);rows[0].originalLedger='-1';assert.throws(()=>distributeScenarioSales(rows,1n,'original-shares'),/firmadas/);
});
test('quantum allocation and deterministic tie-breaking preserve one nanounit',async()=>{
  const input=syntheticScenarioInput({rows:[['MUJER','B','1','0'],['MUJER','A','1','0']]}),a=await build(input),b=run(a,sale(general,'0.000000001',12,'original-shares'));
  assert.equal(p(b,leaf()).effectiveLedger,'0.000000001');assert.equal(p(b,leaf('MUJER','B')).effectiveLedger,'0');assert.equal(p(b,general).effectiveLedger,'0.000000001');
  const again=run(a,sale(general,'0.000000001',12,'original-shares'));assert.deepEqual(again,b);
});
test('consecutive leaf edits never duplicate deltas or lose precision',async()=>{
  let s=await build();for(let i=0;i<20;i++)s=run(s,sale(leaf(),i%2?'30.000000001':'50.000000001'));
  assert.equal(p(s).effectiveLedger,'30.000000001');assert.equal(p(s,general).effectiveLedger,'100.000000001');
});
test('captured general zero remains a valid zero despite the signed sub-quantum FLOAT64 source offset',()=>{
  for(const month of[11,12]){
    const s=run(captured,sale(general,0,month,'original-shares'));
    assert.equal(p(s,general,month).effective,0);assert.equal(p(s,general,month).effectiveLedger,'0');
    assert.notEqual(p(s,general,month).sourceBoundary.difference,'0');
    assert.deepEqual(s.originals,captured.originals);
  }
});
test('restoring an original cell after protected edit clears only its own protection',async()=>{
  let s=run(await build(),sale(leaf(),50));s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'A',value:true});s=run(s,{kind:'restore-cell',month:12,gender:'MUJER',type:'A'});
  assert.equal(p(s).protected,false);assert.equal(p(s).effectiveLedger,'30');assert.equal(s.derived.state,'original-only');
});
test('all-protected compatible target is valid; incompatible target is rejected',async()=>{
  let s=await build();for(const type of['A','B']){s=run(s,sale(leaf('MUJER',type),50));s=run(s,{kind:'protect',month:12,gender:'MUJER',type,value:true})}
  assert.equal(p(run(s,sale(general,100,12,'protect-specific')),general).effectiveLedger,'100');reject(s,sale(general,110,12,'protect-specific'),'no-free-groups');
});
test('unknown commands, missing IDs and invalid versions are controlled rejections',async()=>{
  const s=await build();reject(s,{kind:'unknown'},'action');for(const patch of[{id:''},{expectedVersion:-1},{expectedVersion:NaN}]){const r=applyPlanningScenario(s,{...command(s,sale(leaf(),50)),...patch});assert.equal(r.ok,false);assert.equal(r.scenario,s)}
});
