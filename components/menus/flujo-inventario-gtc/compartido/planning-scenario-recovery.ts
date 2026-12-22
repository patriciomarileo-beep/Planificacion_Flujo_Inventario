import { registerVerifiedHybridRecoverySource } from './planning-scenario-recovery-working-copy';
import { deeplyImmutableFinancialData, financialGraphEqual } from './planning-scenario-financial-integrity';
import { createPlanningScenarioSession, createPlanningDraft } from './planning-scenario-session';
import { scenarioDraftToken, sessionFreeze } from './planning-scenario-session-model';
import { validateFinancialScenarioCandidate, bindRecoveredFinancialSnapshot } from './planning-scenario-financial-validation';
import { scenarioAssert } from './planning-scenario-model';
import type { FrozenPlanningScenario } from './planning-scenario-model';
import type { PlanningScenarioSession, ScenarioSessionSources } from './planning-scenario-session-model';
import type { ScenarioPlanningPolicies } from './planning-scenario-policies';

import { validateHybridRoyalty } from './hybrid-royalty-snapshot';

const resumed = new WeakSet<object>();
const verifiedPolicies=new WeakMap<object,ScenarioPlanningPolicies>();
/** Called only after coordinated storage, identity, context and archive validation. Never accepts a draft. */
export function recoverPlanningScenarioSession(saved: PlanningScenarioSession, policies: ScenarioPlanningPolicies, trusted?: PlanningScenarioSession): PlanningScenarioSession {
  scenarioAssert(saved.mode === 'shadow-session' && saved.domain === 'shadow' && saved.draft === null
    && deeplyImmutableFinancialData(saved,true) && saved.original.inventory?.source.hybridFinancialPreparation?.identity.model === 'hybrid',
    'recovery-session', 'Se requiere un aplicado H\u00edbrido inmutable y completo.');
  validateHybridRoyalty(saved);
  if(resumed.has(saved)&&financialGraphEqual(verifiedPolicies.get(saved),policies))return saved;
  const original = createPlanningScenarioSession(saved.original, saved.sources,'shadow',true);
  scenarioAssert(saved.key === original.key && Number.isSafeInteger(saved.generation) && saved.generation >= 0,
    'recovery-session', 'Clave de sesi\u00f3n archivada incompatible.');
  if (saved.applied.version === 0) {
    scenarioAssert(financialGraphEqual(saved.applied, original.applied), 'recovery-session', 'El aplicado original fue modificado.');
  } else {
    const proof = saved.applied.financial, publication = saved.applied.publicationRequest;
    scenarioAssert(saved.applied.publicationDomain === 'financial-memory' && proof && publication
      && Number.isSafeInteger(saved.applied.version) && saved.applied.version > 0
      && saved.applied.version === proof.baseAppliedVersion + 1 && publication.token.appliedVersion === proof.baseAppliedVersion
      && saved.applied.publicationId === publication.id && !publication.evidence
      && publication.token.sessionKey === saved.key && financialGraphEqual(publication.token.sources, saved.sources)
      && Number.isSafeInteger(publication.token.draftVersion) && publication.token.draftVersion <= saved.generation
      && financialGraphEqual(publication.currentSources, saved.sources)
      && financialGraphEqual(publication.policies, policies) && financialGraphEqual(proof.policies, policies),
    'recovery-session', 'La aplicaci\u00f3n archivada no conserva sus revisiones y pol\u00edticas.');
    // Preserve the reducer's verified history only when the immutable input is identical.
    // Each command and the final financial proof are still checked by the existing validator.
    const base = trusted?.applied.version === 0 && !trusted.draft && trusted.key === saved.key
      && financialGraphEqual(trusted.sources, saved.sources) && financialGraphEqual(trusted.original, saved.original)
      ? trusted : original;
    const opened = createPlanningDraft(base, 'recovery-verification', { kind: 'general' });
    scenarioAssert(opened.ok, 'recovery-session', 'No se pudo verificar la planificaci\u00f3n.');
    const candidate = saved.applied.commercial;
    const checking = sessionFreeze({ ...opened.session, draft: { ...opened.session.draft!, candidate,
      operations: candidate.operations.map(o => ({ command: o.command, origin: { kind: 'general' as const } })) } });
    const result = validateFinancialScenarioCandidate(checking, { id: 'recovery-verification',
      token: scenarioDraftToken(checking)!, currentSources: saved.sources, policies },true);
    scenarioAssert(result.canApply && result.snapshot, 'recovery-session', 'El aplicado no supera las protecciones financieras de V2.');
    bindRecoveredFinancialSnapshot(proof, result.snapshot, candidate,true);
  }
  registerVerifiedHybridRecoverySource(saved.original);
  registerVerifiedHybridRecoverySource(saved.applied.commercial);
  if(saved.applied.financial)registerVerifiedHybridRecoverySource(saved.applied.financial.scenario);
  resumed.add(saved);verifiedPolicies.set(saved,sessionFreeze(structuredClone(policies)));return saved;
}
/** Unregistered client objects, stale policies and another original cannot seed the existing editor. */
export function assertRecoveredPlanningSession(saved: PlanningScenarioSession, original: FrozenPlanningScenario,
  sources: ScenarioSessionSources, policies: ScenarioPlanningPolicies): PlanningScenarioSession {
  scenarioAssert(resumed.has(saved) && saved.original === original && financialGraphEqual(saved.sources, sources)
    && (!saved.applied.financial || financialGraphEqual(saved.applied.financial.policies, policies)),
  'recovery-session', 'La sesi\u00f3n no conserva una recuperaci\u00f3n financiera validada.');
  return saved;
}
