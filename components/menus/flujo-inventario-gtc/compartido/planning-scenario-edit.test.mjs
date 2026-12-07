import test from 'node:test';
import assert from 'node:assert/strict';
import { editing as edit, sessions as api, publication as pub, contracts, original, session, draft, action, op, point,
  token, success, unchanged, controlledRequest, type, general } from './planning-scenario-session.fixtures.mjs';
const baseline = await original();
const start = (scope = type(), policy, base = baseline) => {
  const s = draft(session(base), scope);
  return success(edit.beginPlanningScenarioCellEdit(s, token(s), { id: 'cell', operationId: 'cell-value', month: 12, scope, ...(policy ? { policy } : {}) }));
};
const text = (s, value) => success(edit.updatePlanningScenarioCellText(s, token(s), value));
const confirm = s => success(edit.confirmPlanningScenarioCellEdit(s, token(s)));

for (const [input, kind, value] of [
  ['', 'empty', null], [' ', 'empty', null], ['-', 'incomplete', null], ['1,', 'incomplete', null],
  ['1.', 'incomplete', null], ['100', 'valid', '100'], ['100,12', 'valid', '100.12'],
  ['100.12', 'valid', '100.12'], ['0', 'zero', '0'], ['0,000000000', 'zero', '0'],
  ['0.000000001', 'valid', '0.000000001'], ['-1', 'invalid', null], ['NaN', 'invalid', null],
  ['Infinity', 'invalid', null], ['1e2', 'invalid', null], ['1.000,00', 'invalid', null],
  ['1.1234567890', 'invalid', null], ['9007199254740992', 'invalid', null], ['12junk', 'invalid', null]
]) test('input contract ' + JSON.stringify(input) + ' -> ' + kind, () => {
  const result = edit.parsePlanningScenarioInput(input); assert.equal(result.kind, kind); assert.equal(result.value, value);
});
test('opening a cell creates a checkpoint without accepting an operation or changing applied', () => {
  const s = start(), read = api.inspectPlanningScenarioSession(s);
  assert.equal(s.draft.edit.checkpoint, baseline); assert.equal(s.draft.candidate, baseline);
  assert.equal(read.operationCount, 0); assert.equal(read.hasChanges, false); assert.equal(read.hasUnconfirmedInput, false);
});
test('temporary empty is not a financial edit, accepted zero or restoration', () => {
  const s = text(start(), ''), read = api.inspectPlanningScenarioSession(s);
  assert.equal(read.operationCount, 0); assert.equal(read.hasNumericChanges, false);
  assert.equal(read.hasChanges, false); assert.equal(read.hasUnconfirmedInput, true); assert.equal(read.needsNavigationProtection, true);
  assert.equal(s.draft.edit.input.kind, 'empty'); assert.equal(s.draft.edit.preview, null);
  assert.equal(s.draft.candidate, baseline); assert.equal(s.applied.commercial, baseline);
  unchanged(edit.confirmPlanningScenarioCellEdit(s, token(s)), s, 'unconfirmed-input');
});
test('explicit confirmed zero delegates exactly one sales operation and preserves financial publication block', () => {
  const buffered = text(start(), '0');
  assert.equal(buffered.draft.operations.length, 0);
  const s = confirm(buffered);
  assert.equal(s.draft.operations.length, 1); assert.equal(s.draft.edit, null);
  assert.equal(point(s.draft.candidate).effectiveLedger, '0');
  assert.equal(point(s.applied.commercial).effectiveLedger, '30');
  assert.equal(pub.validatePlanningScenarioPublication(s, { id: 'blocked', token: token(s) }).canPublish, false);
});
for (const policy of ['original-shares', 'effective-shares', 'protect-specific'])
  test('same final parent value from direct, erased or prefix typing uses one checkpoint: ' + policy, () => {
    const paths = [['200'], ['', '200'], ['1', '10', '200'], ['1', '10', '', '200']];
    const results = paths.map(path => {
      let s = start(general, policy);
      const checkpoint = s.draft.edit.checkpoint;
      for (const value of path) {
        s = text(s, value);
        assert.equal(s.draft.edit.checkpoint, checkpoint);
        assert.equal(s.draft.candidate, checkpoint); assert.equal(s.draft.operations.length, 0);
      }
      return confirm(s);
    });
    const expected = contracts.scenarioCandidateSignature(results[0].draft.candidate);
    for (const s of results) {
      assert.equal(contracts.scenarioCandidateSignature(s.draft.candidate), expected);
      assert.equal(point(s.draft.candidate, general).effectiveLedger, '200');
      assert.equal(s.draft.operations.length, 1);
    }
  });
test('decimal comma and dot paths confirm identical high-precision result', () => {
  let a = start(), b = start();
  for (const value of ['1', '100', '100,', '100,12', '100,123456789']) a = text(a, value);
  b = text(b, '100.123456789');
  a = confirm(a); b = confirm(b);
  assert.equal(contracts.scenarioCandidateSignature(a.draft.candidate), contracts.scenarioCandidateSignature(b.draft.candidate));
  assert.equal(point(a.draft.candidate).effectiveLedger, '100.123456789');
});
test('invalid or incomplete buffer does not publish or silently confirm the prior valid prefix', () => {
  let s = text(start(), '100'); const preview = s.draft.edit.preview;
  assert.equal(point(preview).effectiveLedger, '100');
  s = text(s, '100,');
  assert.equal(s.draft.edit.preview, null); assert.equal(s.draft.candidate, baseline);
  unchanged(edit.confirmPlanningScenarioCellEdit(s, token(s)), s, 'unconfirmed-input');
  s = text(s, '-99');
  assert.ok(s.draft.edit.error); assert.equal(s.applied.commercial, baseline);
  unchanged(edit.confirmPlanningScenarioCellEdit(s, token(s)), s, 'unconfirmed-input');
});
test('cancelling an edit retains prior independent accepted operations and applied reference', () => {
  let s = op(draft(session(baseline)), action(type(), '45', 11));
  const accepted = s.draft.candidate, applied = s.applied;
  s = success(edit.beginPlanningScenarioCellEdit(s, token(s), { id: 'december', operationId: 'new-value', month: 12, scope: type() }));
  s = text(s, '100');
  s = success(edit.cancelPlanningScenarioCellEdit(s, token(s)));
  assert.equal(s.draft.candidate, accepted); assert.equal(s.applied, applied); assert.equal(s.draft.operations.length, 1);
  assert.equal(point(s.draft.candidate, type(), 11).effectiveLedger, '45');
  assert.equal(point(s.draft.candidate).effectiveLedger, '30');
});
test('cell checkpoint and text cannot be reused after discard/recreate', () => {
  const a = text(start(), '100'), old = token(a);
  const b = draft(success(api.discardPlanningDraft(a, old)));
  unchanged(edit.updatePlanningScenarioCellText(b, old, '200'), b, 'draft-version');
  unchanged(edit.confirmPlanningScenarioCellEdit(b, old), b, 'draft-version');
});
test('an open cell blocks other operations and controlled publication until confirmation', () => {
  const source = session(baseline, 'controlled-test');
  let s = op(draft(source));
  s = success(edit.beginPlanningScenarioCellEdit(s, token(s), { id: 'cell', operationId: 'edit2', month: 12, scope: type() }));
  const command = { id: 'other', scenarioKey: baseline.identity.key, expectedVersion: s.draft.candidate.version, action: action(type(), '60') };
  unchanged(api.appendPlanningDraftOperation(s, token(s), command, type()), s, 'cell-edit-open');
  const validation = pub.validatePlanningScenarioPublication(s, controlledRequest(s));
  assert.equal(validation.canPublish, false); assert.ok(validation.issues.some(i => i.code === 'unconfirmed-input'));
});
test('historical and October REAL cells remain protected; owner mismatch and default macro policy rejected', () => {
  const s = draft(session(baseline));
  for (const month of [1, 9, 10])
    unchanged(edit.beginPlanningScenarioCellEdit(s, token(s), { id: 'x', operationId: 'x', month, scope: type() }), s, 'cell-unavailable');
  unchanged(edit.beginPlanningScenarioCellEdit(s, token(s), { id: 'x', operationId: 'x', month: 12, scope: type('B') }), s, 'draft-origin');
  const g = draft(session(baseline), general);
  unchanged(edit.beginPlanningScenarioCellEdit(g, token(g), { id: 'x', operationId: 'x', month: 12, scope: general }), g, 'policy');
});
test('typing does not mutate or freeze caller input specifications', () => {
  const s = draft(session(baseline)), spec = { id: 'x', operationId: 'value', month: 12, scope: type() };
  const before = JSON.stringify(spec);
  const e = success(edit.beginPlanningScenarioCellEdit(s, token(s), spec));
  confirm(text(e, '100')); assert.equal(JSON.stringify(spec), before); assert.equal(Object.isFrozen(spec), false);
});
