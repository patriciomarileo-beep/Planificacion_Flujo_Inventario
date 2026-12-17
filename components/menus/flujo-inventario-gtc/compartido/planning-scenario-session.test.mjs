import test from 'node:test';
import assert from 'node:assert/strict';
import { syntheticScenarioInput, sourceBytes } from './planning-scenario.fixtures.mjs';
import { sessions as api, publication as pub, contracts, original, sources, session, draft, action, command, op,
  point, token, success, unchanged, controlledRequest, checkpoint, general, gender, type, captured } from './planning-scenario-session.fixtures.mjs';
const baseline = await original();
const real = await captured();

test('session initializes original/applied by exact immutable reference; no draft or financial recalculation', () => {
  const s = session(baseline);
  assert.equal(s.original, baseline); assert.equal(s.applied.commercial, baseline); assert.equal(s.draft, null);
  assert.equal(s.applied.version, 0); assert.equal(s.domain, 'shadow');
  const read = api.inspectPlanningScenarioSession(s);
  assert.equal(read.hasChanges, false); assert.equal(read.operationCount, 0);
  assert.deepEqual(read.validationStates, ['unmodified']); assert.equal(api.effectivePlanningCandidate(s), baseline);
});
test('session owns source metadata without freezing or mutating caller metadata', () => {
  const source = sources(baseline), before = JSON.stringify(source);
  const s = api.createPlanningScenarioSession(baseline, source);
  assert.equal(JSON.stringify(source), before); assert.equal(Object.isFrozen(source), false);
  source.catalogRevision = 'new'; assert.notEqual(s.sources.catalogRevision, source.catalogRevision);
  assert.throws(() => { s.sources.catalogRevision = 'x'; }, TypeError);
});
for (const [name, change] of [
  ['original-key', s => { s.scenarioKey = 'x'; }], ['content', s => { s.sourceIdentity = 'x'; }],
  ['toolbox', s => { s.revisions.toolbox = 'x'; }], ['history', s => { s.revisions.snapshot = 'x'; }],
  ['catalog-empty', s => { s.catalogRevision = ''; }], ['finance-empty', s => { s.financialSourceIdentity = ''; }]
]) test('initialization rejects incompatible ' + name, () => {
  const source = sources(baseline); change(source);
  assert.throws(() => api.createPlanningScenarioSession(baseline, source));
});
test('a modified core checkpoint cannot be initialized as a new immutable original or promoted from test to finance', () => {
  let s = op(draft(session(baseline, 'controlled-test')));
  const modified = s.draft.candidate;
  assert.throws(() => session(modified));
  s = checkpoint(s);
  assert.equal(s.applied.publicationDomain, 'controlled-test');
  assert.throws(() => session(s.applied.commercial, 'shadow'));
});
test('draft creation preserves applied and records owner, base revision and monotonic version', () => {
  const a = session(baseline), s = draft(a);
  assert.equal(s.applied, a.applied); assert.equal(s.draft.candidate, a.applied.commercial);
  assert.equal(s.draft.baseAppliedVersion, 0); assert.equal(s.draft.version, 1);
  unchanged(api.createPlanningDraft(s, 'other', type()), s, 'draft-exists');
});
test('multiple operations reuse the core, preserve originals and distinguish direct/derived changes', () => {
  const a = session(baseline), s = op(op(draft(a), action(type(), '50', 11)), action(type(), '60', 12));
  assert.equal(s.original, a.original); assert.equal(s.applied, a.applied);
  assert.equal(point(s.draft.candidate, type(), 11).effectiveLedger, '50');
  assert.equal(point(s.draft.candidate).effectiveLedger, '60');
  const read = api.inspectPlanningScenarioSession(s);
  assert.equal(read.operationCount, 2); assert.equal(read.hasChanges, true);
  assert.equal(read.hasNumericChanges, true); assert.equal(read.financialDependenciesPending, true);
  assert.ok(read.affected.some(p => p.type === 'A' && p.direct));
  assert.ok(read.affected.some(p => p.id === 'general' && p.derived));
  assert.deepEqual(read.origin, type());
});
test('captured BOTIN -> conceptual applied -> ZAPATILLA draft -> discard retains exact checkpoint and all unknowns', () => {
  const base = session(real.original, 'controlled-test');
  let s = op(draft(base, type('BOTIN')), action(type('BOTIN'), '100'));
  assert.equal(point(s.draft.candidate, type('BOTIN')).effectiveLedger, '100');
  assert.equal(point(s.draft.candidate, gender('MUJER')).effectiveLedger, '697.052218021');
  assert.equal(point(s.draft.candidate, general).effectiveLedger, '2051.520989761');
  s = checkpoint(s, 'BOTIN-conceptual');
  const applied = s.applied, prior = s;
  s = op(draft(s, type('ZAPATILLA'), 'second'), action(type('ZAPATILLA'), '600'));
  assert.equal(point(s.draft.candidate, type('BOTIN')).effectiveLedger, '100');
  assert.equal(point(s.draft.candidate, type('ZAPATILLA')).effectiveLedger, '600');
  assert.equal(point(s.draft.candidate, gender('MUJER')).effectiveLedger, '746.167639238');
  assert.equal(point(s.draft.candidate, general).effectiveLedger, '2100.636410978');
  assert.equal(s.applied, applied); assert.equal(prior.draft, null);
  const discarded = success(api.discardPlanningDraft(s, token(s)));
  assert.equal(discarded.applied, applied); assert.equal(api.effectivePlanningCandidate(discarded), applied.commercial);
  assert.equal(point(discarded.applied.commercial, type('ZAPATILLA')).effectiveLedger, '550.884578783');
  assert.equal(point(discarded.original, type('BOTIN')).effectiveLedger, '74.86666799');
  assert.equal(api.inspectPlanningScenarioSession(discarded).hasChanges, false);
  assert.deepEqual(discarded.applied.commercial.months[11].pendingIds, real.original.months[11].pendingIds);
});
for (const restore of [
  { kind: 'restore-cell', month: 12, gender: 'MUJER', type: 'A' },
  { kind: 'restore-month', month: 12 }, { kind: 'restore-all' }, { kind: 'undo-last' }
]) test('restoration delegates existing action ' + restore.kind + ' without replacing applied', () => {
  const a = session(baseline), edited = op(draft(a)), s = op(edited, restore);
  assert.equal(point(s.draft.candidate).effectiveLedger, '30'); assert.equal(s.applied, a.applied);
  assert.equal(api.inspectPlanningScenarioSession(s).operationCount, 2);
});
test('restoring an original cell differs from discard of a draft over a conceptual checkpoint', () => {
  let s = checkpoint(op(draft(session(baseline, 'controlled-test'))));
  const applied = s.applied;
  s = op(draft(s), { kind: 'restore-cell', month: 12, gender: 'MUJER', type: 'A' });
  assert.equal(point(s.draft.candidate).effectiveLedger, '30');
  s = success(api.discardPlanningDraft(s, token(s)));
  assert.equal(s.applied, applied); assert.equal(point(s.applied.commercial).effectiveLedger, '50');
});
test('restore-operation preserves an independent pending edit and remains auditable', () => {
  let s = op(draft(session(baseline)), action(), 'first');
  s = op(s, action(type('B'), '90'), 'second');
  s = op(s, { kind: 'restore-operation', operationId: 'first' }, 'restore-first');
  assert.equal(point(s.draft.candidate).effectiveLedger, '30');
  assert.equal(point(s.draft.candidate, type('B')).effectiveLedger, '90');
  assert.equal(s.draft.candidate.operations.find(o => o.command.id === 'first').active, false);
});
test('no-effect operation retains audit/origin; protection-only change is not lost', () => {
  const s = op(draft(session(baseline)), action(type(), '30'));
  const read = api.inspectPlanningScenarioSession(s);
  assert.equal(read.hasNumericChanges, false); assert.equal(read.hasChanges, true); assert.equal(read.operationCount, 1);
  let a = op(draft(session(baseline, 'controlled-test')));
  a = checkpoint(a);
  a = op(draft(a), { kind: 'protect', month: 12, gender: 'MUJER', type: 'A', value: true });
  assert.equal(api.inspectPlanningScenarioSession(a).hasProtectionChanges, true);
  assert.equal(api.inspectPlanningScenarioSession(a).hasNumericChanges, false);
});
for (const policy of ['original-shares', 'effective-shares', 'protect-specific'])
  test('macro requires explicit existing policy: ' + policy, () => {
    const s = op(draft(session(baseline), general), action(general, '200', 12, policy));
    assert.equal(point(s.draft.candidate, general).effectiveLedger, '200');
    assert.equal(s.applied.commercial, baseline);
  });
test('no default macro policy; incompatible candidate is rejected atomically', () => {
  const s = draft(session(baseline), general), c = command(s, action(general, '200'));
  unchanged(api.appendPlanningDraftOperation(s, token(s), c, general), s, 'policy');
});
test('captured protected BOTIN is not protection of the MUJER subtotal', () => {
  let s = draft(session(real.original), general);
  s = op(s, action(type('BOTIN'), '100'));
  s = op(s, { kind: 'protect', month: 12, gender: 'MUJER', type: 'BOTIN', value: true });
  s = op(s, action(gender('MUJER'), '800', 12, 'protect-specific'));
  s = op(s, action(general, '2400', 12, 'protect-specific'));
  assert.equal(point(s.draft.candidate, type('BOTIN')).effectiveLedger, '100');
  assert.equal(point(s.draft.candidate, gender('MUJER')).effectiveLedger, '883.657567419');
});
for (const [name, mutate] of [
  ['Toolbox', s => { s.revisions.toolbox = 'other'; }],
  ['history', s => { s.revisions.snapshot = 'other'; }],
  ['commercial', s => { s.revisions.commercial = 'other'; }],
  ['catalog', s => { s.catalogRevision = 'other'; }],
  ['financial inputs', s => { s.financialSourceIdentity = 'other'; }]
]) test('source conflict preserves original/applied/draft on ' + name, () => {
  const s = op(draft(session(baseline))), t = structuredClone(token(s)); mutate(t.sources);
  const c = command(s, action(type(), '60'));
  unchanged(api.appendPlanningDraftOperation(s, t, c, type()), s, 'source-conflict');
  assert.equal(api.inspectPlanningScenarioSession(s, t.sources).candidateValid, false);
  assert.ok(pub.validatePlanningScenarioPublication(s, { id: 'x', token: t }).states.includes('incompatible'));
});
test('duplicate exact pending operation is idempotent; altered payload/origin is rejected', () => {
  const a = draft(session(baseline)), t = token(a), c = command(a, action(), 'once');
  const s = success(api.appendPlanningDraftOperation(a, t, c, type()));
  assert.equal(success(api.appendPlanningDraftOperation(s, t, c, type())), s);
  unchanged(api.appendPlanningDraftOperation(s, t, { ...c, action: action(type(), '60') }, type()), s, 'duplicate-operation');
});
test('old draft token cannot write, discard or publish a newer candidate', () => {
  const a = draft(session(baseline)), t = token(a), s = op(a);
  unchanged(api.appendPlanningDraftOperation(s, t, command(s, action(type(), '60')), type()), s, 'draft-version');
  unchanged(api.discardPlanningDraft(s, t), s, 'draft-version');
  unchanged(pub.publishPlanningScenarioDraft(s, { id: 'stale', token: t }), s, 'draft-version');
});
test('discard/recreate with same draft id cannot reuse an old version token', () => {
  const a = draft(session(baseline)), t = token(a);
  const b = draft(success(api.discardPlanningDraft(a, t)));
  assert.ok(b.draft.version > t.draftVersion);
  unchanged(api.appendPlanningDraftOperation(b, t, command(b, action()), type()), b, 'draft-version');
});
test('draft based on another applied revision cannot publish even into controlled-test', () => {
  const s = op(draft(session(baseline, 'controlled-test')));
  const stale = { ...s, applied: { ...s.applied, version: 1 } };
  unchanged(pub.publishPlanningScenarioDraft(stale, controlledRequest(stale)), stale, 'applied-version');
});
test('sales-only financial publication is explicitly blocked with exact prior references', () => {
  const s = op(draft(session(baseline))), before = JSON.stringify(s);
  const request = { id: 'real-not-ready', token: token(s) };
  const validation = pub.validatePlanningScenarioPublication(s, request);
  assert.equal(validation.canPublish, false); assert.ok(validation.states.includes('financial-pending'));
  unchanged(pub.publishPlanningScenarioDraft(s, request), s, 'financial-pipeline-pending');
  assert.equal(JSON.stringify(s), before);
});
test('test evidence cannot authorize financial publication, even with all test dependencies evaluated', () => {
  const s = op(draft(session(baseline)));
  const request = controlledRequest(s);
  assert.equal(pub.validatePlanningScenarioPublication(s, request).canPublish, false);
  request.evidence.kind = 'financial';
  unchanged(pub.publishPlanningScenarioDraft(s, request), s, 'financial-pipeline-pending');
});
test('controlled-test publication commits one version atomically and retries idempotently', () => {
  const s = op(draft(session(baseline, 'controlled-test'))), r = controlledRequest(s);
  assert.equal(pub.validatePlanningScenarioPublication(s, r).canPublish, true);
  const applied = success(pub.publishPlanningScenarioDraft(s, r));
  assert.equal(applied.applied.commercial, s.draft.candidate); assert.equal(applied.draft, null);
  assert.equal(applied.applied.version, 1); assert.equal(applied.applied.publicationDomain, 'controlled-test');
  assert.equal(applied.applied.commercial.derived.state, 'pending-recalculation');
  assert.equal(success(pub.publishPlanningScenarioDraft(applied, r)), applied);
  unchanged(pub.publishPlanningScenarioDraft(applied, { ...r, evidence: { ...r.evidence, candidateSignature: 'other' } }), applied, 'publication-id-reused');
});
for (const name of contracts.SCENARIO_FINANCIAL_DEPENDENCIES)
  test('unresolved controlled dependency blocks complete batch: ' + name, () => {
    const s = op(draft(session(baseline, 'controlled-test'))), r = controlledRequest(s);
    r.evidence.dependencies.find(d => d.name === name).state = 'pending';
    unchanged(pub.publishPlanningScenarioDraft(s, r), s, 'dependency-' + name);
  });
for (const [name, change] of [
  ['candidate content', r => { r.evidence.candidateSignature = 'old'; }],
  ['evaluation version', r => { r.evidence.token = { ...r.evidence.token, draftVersion: -1 }; }],
  ['missing dependency', r => { r.evidence.dependencies.pop(); }],
  ['duplicate dependency', r => { r.evidence.dependencies[1] = r.evidence.dependencies[0]; }],
  ['availability', r => { r.evidence.dependencies[0].availability = 'partial'; }],
  ['provenance', r => { r.evidence.dependencies[0].provenance = ''; }],
  ['pending without reason', r => { r.evidence.dependencies[0].availability = 'pending'; }]
]) test('controlled publication rejects ' + name + ' without partial updates', () => {
  const s = op(draft(session(baseline, 'controlled-test'))), r = controlledRequest(s); change(r);
  unchanged(pub.publishPlanningScenarioDraft(s, r), s);
});
test('an evaluated partial or unknown data result differs from a missing computation, within controlled contracts only', () => {
  const s = op(draft(session(baseline, 'controlled-test'))), r = controlledRequest(s);
  r.evidence.dependencies[0] = { ...r.evidence.dependencies[0], availability: 'partial', partial: true, reason: 'Known partial fixture universe' };
  r.evidence.dependencies[1] = { ...r.evidence.dependencies[1], availability: 'pending', reason: 'Evaluated fixture has absent input' };
  assert.equal(pub.validatePlanningScenarioPublication(s, r).canPublish, true);
});
test('registry retains several contexts and revisions and rejects cross-context/stale replacement', async () => {
  const a = session(baseline), b = session(await original(syntheticScenarioInput({ brand: 'OTHER' })));
  const registry = api.createPlanningScenarioSessionRegistry();
  success(registry.register(a)); success(registry.register(b));
  const edited = op(draft(a)); success(registry.replace(a, edited));
  assert.equal(registry.get(a.key), edited); assert.equal(registry.get(b.key), b);
  unchanged(registry.replace(a, draft(a, type(), 'stale')), edited, 'registry-conflict');
  unchanged(registry.replace(edited, b), edited, 'registry-conflict');
  unchanged(registry.register(a), edited, 'session-exists');
  const changed = structuredClone(sources(baseline)); changed.catalogRevision = 'new';
  const revision = api.createPlanningScenarioSession(baseline, changed);
  success(registry.register(revision)); assert.equal(registry.keys().length, 3);
  const bDraft = draft(b); unchanged(api.appendPlanningDraftOperation(bDraft, token(edited), command(edited, action()), type()), bDraft, 'session-conflict');
});
for (const decision of ['apply-and-continue', 'discard-and-continue', 'keep-editing'])
  test('navigation contract: ' + decision, () => {
    const s = op(draft(session(baseline))), intent = { id: 'navigation', token: token(s), destination: 'dashboard' };
    const result = pub.resolvePlanningScenarioNavigation(s, intent, decision, { id: 'apply', token: token(s) });
    if (decision === 'discard-and-continue') {
      assert.equal(result.continue, true); assert.equal(result.session.draft, null); assert.equal(result.session.applied, s.applied);
    } else { assert.equal(result.continue, false); assert.equal(result.session, s); }
  });
test('controlled navigation returns a declarative intent only after an accepted checkpoint', () => {
  const s = op(draft(session(baseline, 'controlled-test'))), intent = { id: 'n', token: token(s), destination: 'MUJER' };
  const result = pub.resolvePlanningScenarioNavigation(s, intent, 'apply-and-continue', controlledRequest(s));
  assert.equal(result.continue, true); assert.equal(result.session.applied.version, 1); assert.deepEqual(result.intent, intent);
});
test('captured source inputs and all six original commercial contracts remain immutable', () => {
  const before = sourceBytes(real.input), snapshot = JSON.stringify(real.original);
  let s = op(draft(session(real.original)), action(type('BOTIN'), '100'));
  s = success(api.discardPlanningDraft(s, token(s)));
  assert.equal(sourceBytes(real.input), before); assert.equal(JSON.stringify(real.original), snapshot);
  assert.equal(s.original, real.original); assert.equal(s.applied.commercial, real.original);
});

test('undo-last never silently undoes a conceptual applied operation on an empty draft', () => {
  let s = checkpoint(op(draft(session(baseline, 'controlled-test'))));
  s = draft(s); const applied = s.applied;
  unchanged(api.appendPlanningDraftOperation(s, token(s), command(s, { kind: 'undo-last' }), s.draft.origin), s, 'no-pending-operation');
  assert.equal(s.applied, applied); assert.equal(point(s.draft.candidate).effectiveLedger, '50');
  s = op(s, action(type(), '60'));
  s = op(s, { kind: 'undo-last' });
  assert.equal(point(s.draft.candidate).effectiveLedger, '50');
  unchanged(api.appendPlanningDraftOperation(s, token(s), command(s, { kind: 'undo-last' }), s.draft.origin), s, 'no-pending-operation');
});
test('a duplicate operation already applied is not appended again as pending', () => {
  const before = draft(session(baseline, 'controlled-test'));
  const oldCommand = command(before, action(), 'applied-once');
  let s = success(api.appendPlanningDraftOperation(before, token(before), oldCommand, before.draft.origin));
  s = draft(checkpoint(s));
  unchanged(api.appendPlanningDraftOperation(s, token(s), oldCommand, s.draft.origin), s, 'applied-operation');
  assert.equal(s.draft.operations.length, 0);
});
test('manager operations perform no HTTP requests and no financial evaluation', () => {
  const oldFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = () => { calls++; throw new Error('Network forbidden in shadow manager'); };
  try {
    let s = op(draft(session(baseline)));
    assert.equal(s.draft.candidate.derived.costs, null); assert.equal(s.draft.candidate.derived.inventory, null);
    pub.validatePlanningScenarioPublication(s, { id: 'blocked', token: token(s) });
    s = success(api.discardPlanningDraft(s, token(s)));
    assert.equal(s.applied.commercial, baseline); assert.equal(calls, 0);
  } finally { globalThis.fetch = oldFetch; }
});
test('only the authorized runtime bridge imports shadow sessions; legacy readers stay isolated', async () => {
  const fs = await import('node:fs');
  const root = new URL('../../../../', import.meta.url);
  const names = ['planning-scenario-session', 'planning-scenario-session-model', 'planning-scenario-edit', 'planning-scenario-publication'];
  const own = new Set([...names, 'planning-scenario-runtime', 'planning-scenario-financial-model', 'planning-scenario-financial-validation', 'planning-scenario-financial',
    'planning-hybrid-saved-entry', 'planning-scenario-editor', 'planning-scenario-editor-engine', 'planning-scenario-editor.worker', 'planning-scenario-recovery']
    .map(n => new URL('./' + n + '.ts', import.meta.url).href));
  // Explicit persistence bridges approved in stages 2-6; legacy readers remain forbidden.
  for (const name of ['hybrid-plan-persistence', 'hybrid-plan-save-coordinator', 'hybrid-plan-recovery', 'hybrid-plan-browser'])
    own.add(new URL('lib/menus/flujo-inventario-gtc/compartido/' + name + '.ts', root).href);
  function inspect(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) inspect(file);
      else if (/\.tsx?$/.test(entry.name) && !own.has(file.href)) {
        const source = fs.readFileSync(file, 'utf8');
        assert.equal(names.some(n => source.includes("'" + './' + n + "'") || source.includes('/' + n + "'")), false, file.pathname);
      }
    }
  }
  for (const dir of ['components/', 'lib/', 'app/']) inspect(new URL(dir, root));
});
