import assert from 'node:assert/strict';
import { syntheticScenarioInput, capturedScenarioInput } from './planning-scenario.fixtures.mjs';
export const { createPlanningScenario, scenarioPoint } = await import('./planning-scenario-source.ts');
export const sessions = await import('./planning-scenario-session.ts');
export const contracts = await import('./planning-scenario-session-model.ts');
export const publication = await import('./planning-scenario-publication.ts');
export const editing = await import('./planning-scenario-edit.ts');
export const general = { kind: 'general' };
export const gender = name => ({ kind: 'gender', gender: name });
export const type = (name = 'A', nameGender = 'MUJER') => ({ kind: 'type', gender: nameGender, type: name });
export const success = result => { assert.equal(result.ok, true, result.ok ? '' : result.code + ': ' + result.reason); return result.session; };
export const token = contracts.scenarioDraftToken;
export async function original(input = syntheticScenarioInput()) {
  const r = await createPlanningScenario(input); assert.equal(r.ok, true, r.ok ? '' : r.reason); return r.scenario;
}
export function sources(s) {
  return { scenarioKey: s.identity.key, sourceIdentity: s.sourceIdentity, revisions: { ...s.identity.revisions },
    catalogRevision: 'test-fixture-catalog:' + s.sourceIdentity,
    financialSourceIdentity: 'test-original-graph:' + s.sourceIdentity };
}
export function session(s, domain = 'shadow') { return sessions.createPlanningScenarioSession(s, sources(s), domain); }
export function draft(s, origin = type(), id = 'draft') { return success(sessions.createPlanningDraft(s, id, origin)); }
export function action(scope = type(), value = '50', month = 12, policy) {
  return { kind: 'set-sales', scope, value, month, ...(policy ? { policy } : {}) };
}
export function command(s, a, id = 'op-' + s.draft.candidate.version) {
  return { id, scenarioKey: s.draft.candidate.identity.key, expectedVersion: s.draft.candidate.version, action: a };
}
export function op(s, a = action(), id) {
  return success(sessions.appendPlanningDraftOperation(s, token(s), command(s, a, id), s.draft.origin));
}
export function point(s, scope = type(), month = 12) {
  return scenarioPoint(s.months.find(m => m.month === month), scope);
}
/** Explicit test-only evidence: no financial engine or authorization of a real publication. */
export function controlledRequest(s, id = 'controlled-' + s.applied.version) {
  const t = token(s);
  return { id, token: t, evidence: { kind: 'controlled-test', token: t,
    candidateSignature: contracts.scenarioCandidateSignature(s.draft.candidate),
    dependencies: contracts.SCENARIO_FINANCIAL_DEPENDENCIES.map(name => ({ name, state: 'evaluated',
      availability: 'available', partial: false, provenance: 'Controlled test contract; no financial engines executed.', reason: null })) } };
}
export function checkpoint(s, id) { return success(publication.publishPlanningScenarioDraft(s, controlledRequest(s, id))); }
export function unchanged(result, s, code) {
  assert.equal(result.ok, false); assert.equal(result.session, s);
  if (code) assert.equal(result.code, code); return result;
}
export async function captured() {
  const input = await capturedScenarioInput(); return { input, original: await original(input) };
}
