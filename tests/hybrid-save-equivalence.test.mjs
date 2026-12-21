import test from 'node:test';
import assert from 'node:assert/strict';
import { hybridFinancialContent } from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity.ts';
import { currentRuntimeOriginalsMatch, runtimeOriginalSources } from '../components/menus/flujo-inventario-gtc/compartido/planning-current-source-compatibility.ts';
import { createIntermediatePlanningAdapter } from '../components/menus/flujo-inventario-gtc/compartido/intermediate-planning-adapter.ts';
import { financialGraphEqual } from '../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts';
import { forbiddenCalls } from './fixtures/hybrid-normal-sources.mjs';
import { runtimeSource, f } from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-stocks.fixtures.mjs';
import { preparePlanningRuntime, EXPERIMENTAL_PLANNING_POLICIES as policies } from '../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime.ts';
import { createPlanningEditorEngine } from '../components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor-engine.ts';
import { hybridSaveOriginalsEquivalent, validateHybridSaveCheckpoint } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-coordinator.ts';

// Existing controlled unit evidence only. No live server, source reads or stored user plan is used.
const fixture = await runtimeSource();
const first = await preparePlanningRuntime(fixture.source);
const nextInput = { ...fixture.source, input: { ...fixture.source.input, datasetId: 'independent-server-instance', expectedDatasetId: 'independent-server-instance' } };
const second = await preparePlanningRuntime(nextInput);
const engine = createPlanningEditorEngine(first.session.original, first.session.sources, policies, () => f.now);
let reply = engine.run({ kind: 'commit', cell: { key: 'equivalence-sale', scope: { kind: 'type', gender: 'MUJER', type: 'BOTIN' }, field: 'sales', month: 12 }, text: '100' });
assert.equal(reply.error, null); reply = engine.run({ kind: 'apply', sources: first.session.sources }); assert.equal(reply.error, null);
const applied = reply.session;
function diagnostics(t) {
  const entries = [];
  t.mock.method(console, 'warn', (...args) => entries.push([args[0],typeof args[1]==='string'?JSON.parse(args[1]):args[1]]));
  return entries;
}
test.afterEach(() => assert.equal(forbiddenCalls(), 0));

test('independent verified instance labels preserve complete financial equivalence and the original operation bindings', t => {
  const logs = diagnostics(t), original = applied.original, sources = applied.sources, publication = applied.applied.publicationRequest;
  assert.notEqual(original.identity.datasetId, second.session.original.identity.datasetId);
  assert.notEqual(sources.scenarioKey, second.session.sources.scenarioKey);
  assert.equal(hybridSaveOriginalsEquivalent(applied, second.session), true);
  assert.doesNotThrow(() => validateHybridSaveCheckpoint(applied, second.session, policies));
  assert.equal(applied.original, original); assert.equal(applied.sources, sources);
  assert.equal(applied.applied.publicationRequest, publication);
  assert.equal(publication.currentSources.scenarioKey, original.identity.key);
  assert.equal(logs.length, 0);
});

test('the same-instance original and applied checkpoints retain their existing validation', t => {
  diagnostics(t);
  assert.doesNotThrow(() => validateHybridSaveCheckpoint(first.session, first.session, policies));
  assert.doesNotThrow(() => validateHybridSaveCheckpoint(applied, first.session, policies));
});

test('matching raw inputs cannot authenticate forged materialized financial originals', t => {
  const logs = diagnostics(t), forged = structuredClone(applied);
  const point = forged.original.inventory.originals.scopes[0].months[0];
  point.closing = (point.closing ?? 0) + 12345;
  assert.equal(hybridSaveOriginalsEquivalent(forged, second.session), false);
  assert.throws(() => validateHybridSaveCheckpoint(forged, second.session, policies), error => error.code === 'source-conflict');
  assert(logs.some(args => args[1].comparison === 'complete-originals'));
  assert(!JSON.stringify(logs).includes('12345'));
});

test('all discrepant branches are logged without original amounts, source strings or dynamic dimension names', t => {
  const logs = diagnostics(t), forged = structuredClone(applied), source = forged.original.inventory.source;
  source.snapshot.hybridStocks.source.table.rows[0].STOCK_COST = 'SENSITIVE_AMOUNT_123456';
  source.history[0].opening = 987654321.123456;
  forged.original.commerce.originals.generalReference.months[0].cost = 456789123.654321;
  source.snapshot.study.coverage.audit.periods[0].state = 'SENSITIVE_AUDIT_STATE';
  source.snapshot.study.coverage['PRIVATE-DIMENSION-NAME'] = 'PRIVATE-VALUE';
  assert.equal(hybridSaveOriginalsEquivalent(forged, second.session), false);
  const fields = logs.flatMap(args => args[1].fields);
  assert(fields.some(path => path.includes('.snapshot.')));
  assert(fields.some(path => path.includes('.history.')));
  assert(fields.some(path => path.includes('.generalReference.months.')));
  assert(fields.some(path => path.includes('.audit.')));
  const text = JSON.stringify(logs);
  for (const secret of ['SENSITIVE_AMOUNT_123456', '987654321', '456789123', 'SENSITIVE_AUDIT_STATE', 'PRIVATE-DIMENSION-NAME', 'PRIVATE-VALUE']) assert(!text.includes(secret));
  assert(logs.every(args => args[1].fields.length <= 64));
});

test('real revisions, context, permissions, coverage and invalid instance derivations still reject', t => {
  diagnostics(t);
  for (const change of [
    s => { s.sources.revisions.toolbox = 'changed'; },
    s => { s.original.identity.className = 'OTHER'; },
    s => { s.original.inventory.source.hybridFinancialPreparation.identity.permissionScope = 'different-corporate-scope'; },
    s => { s.original.inventory.source.snapshot.study.coverage.cells[0].records++; },
    s => { s.original.identity.key = 'unverified-instance-key'; s.sources.scenarioKey = 'unverified-instance-key'; },
    s => { s.original.indicators.sourceIdentity = 'a'.repeat(64); },
  ]) {
    const forged = structuredClone(applied); change(forged);
    assert.equal(hybridSaveOriginalsEquivalent(forged, second.session), false);
  }
});

test('equivalent originals do not bypass publication, operation or policy integrity', t => {
  diagnostics(t);
  for (const change of [
    s => { s.applied.publicationId = 'forged'; },
    s => { s.applied.financial.policies = { ...policies, id: 'weakened' }; },
    s => { s.applied.commercial.operations[0].command.scenarioKey = 'another-original'; },
  ]) {
    const forged = structuredClone(applied); change(forged);
    assert.throws(() => validateHybridSaveCheckpoint(forged, second.session, policies));
  }
});

test('an unregistered browser original cannot become the trusted server baseline', t => {
  diagnostics(t);
  assert.throws(() => validateHybridSaveCheckpoint(applied, structuredClone(second.session), policies), error => error.code === 'trusted-original');
});

 test('independent valid acquisition ordering is not a Hybrid financial source change', t => {
  const logs = diagnostics(t), renewed = structuredClone(applied);
  renewed.original.inventory.source.snapshot.checkedAt = new Date(Date.parse(second.session.original.inventory.source.snapshot.checkedAt) + 1000).toISOString();
  assert.equal(hybridSaveOriginalsEquivalent(renewed, second.session), true);
  assert.equal(logs.length,0);
});

// Independent acquisition and different descriptive presentation, with the same real inputs.
const reacquired=structuredClone(fixture.snapshot),acquiredAt=f.now+1000;
const renew=frame=>{frame.fetchedAt=new Date(f.now+500).toISOString();frame.checkedAt=new Date(acquiredAt).toISOString();frame.expiresAt=new Date(f.now+301000).toISOString();frame.study.coverage.snapshotTime=frame.fetchedAt;if(frame.hybridReceipts)renew(frame.hybridReceipts.base);if(frame.hybridStocks)renew(frame.hybridStocks.base);};
renew(reacquired);
const viewInput={...fixture.source.viewInput,finance:{...fixture.source.viewInput.finance,snapshot:reacquired},now:()=>acquiredAt};
const presentationAdapter=createIntermediatePlanningAdapter(viewInput);
const narrative=p=>p?{...p,provenance:'Nueva descripcion de la misma evidencia. '+p.provenance,cell:{...p.cell,provenance:'Nuevo tooltip, mismo contenido financiero. '+p.cell.provenance}}:p;
const described=await preparePlanningRuntime({...fixture.source,input:{...fixture.source.input,datasetId:'presentation-only-server',expectedDatasetId:'presentation-only-server',readScope:scope=>{
 const view=presentationAdapter.read(scope);return {...view,indicator:(...args)=>narrative(view.indicator(...args))};
}},inventory:{...fixture.source.inventory,snapshot:reacquired,now:acquiredAt},indicators:{...fixture.source.indicators,now:acquiredAt},adapter:presentationAdapter,viewInput});

test('different acquisition/tooltips may change derived hashes without changing browser or server financial equivalence',t=>{
 const logs=diagnostics(t),original=applied.original,key=original.identity.key,operation=applied.applied.commercial.operations[0];
 assert.notEqual(original.sourceIdentity,described.session.original.sourceIdentity);
 assert.notEqual(original.commerce.sourceIdentity,described.session.original.commerce.sourceIdentity);
 const incoming=runtimeOriginalSources(described.session.original,{model:'hybrid',permissionScope:original.inventory.source.hybridFinancialPreparation.identity.permissionScope});
 assert(currentRuntimeOriginalsMatch({session:applied,binding:{identity:incoming.identity}},incoming,acquiredAt));
 assert(hybridSaveOriginalsEquivalent(applied,described.session),JSON.stringify(logs));
 assert.doesNotThrow(()=>validateHybridSaveCheckpoint(applied,described.session,policies));
 assert.equal(applied.original,original);assert.equal(applied.original.identity.key,key);assert.equal(applied.applied.commercial.operations[0],operation);
 assert.equal(logs.length,0);
});

test('financial projection preserves pending versus zero, units, periods, coverage, classifications and relevant revisions',t=>{
 diagnostics(t);
 for(const change of [
  s=>{s.original.unit='CLP';},
  s=>{s.original.inventory.originals.distribution.months[0].rows[0].reason='NO VIABLE';},
  s=>{const d=s.original.inventory.originals.distribution,r=JSON.parse(d.revision);r[3]='real-financial-revision-change';d.revision=JSON.stringify(r);},
  s=>{s.original.inventory.originals.scopes[0].months[0].availability='forged-pending';},
  s=>{s.original.inventory.originals.scopes[0].months[0].receipts=null;},
  s=>{s.original.indicators.originals[0].value=0;},
  s=>{s.original.indicators.originals[0].period.month=12;},
  s=>{s.original.indicators.originals[0].classification='pending-policy';},
 ]){const altered=structuredClone(applied);change(altered);assert.equal(hybridSaveOriginalsEquivalent(altered,described.session),false);}
 assert(!financialGraphEqual(hybridFinancialContent({state:'provisional',reason:'engine rule a'}),hybridFinancialContent({state:'provisional',reason:'engine rule b'})));
 assert(!financialGraphEqual(hybridFinancialContent({executionDate:'revision-a'}),hybridFinancialContent({executionDate:'revision-b'})));
 assert(!financialGraphEqual(hybridFinancialContent({reason:{value:1}}),hybridFinancialContent({reason:{value:2}})));
 assert(!financialGraphEqual(hybridFinancialContent({provenance:1}),hybridFinancialContent({provenance:2})));
});

test('comparison keeps descriptive metadata and the original archive untouched',t=>{
 diagnostics(t);
 const before=JSON.stringify(applied),metadata=applied.original.hybridTexts;
 assert(hybridSaveOriginalsEquivalent(applied,described.session));
 assert.equal(JSON.stringify(applied),before);assert.equal(applied.original.hybridTexts,metadata);
 assert(!financialGraphEqual(applied.original,described.session.original));
});
