import { validateFinancialScenarioCandidate } from './planning-scenario-financial-validation';
import { scenarioCanonical } from './planning-scenario-model';
import { checkScenarioDraftToken, discardPlanningDraft, inspectPlanningScenarioSession } from './planning-scenario-session';
import { SCENARIO_FINANCIAL_DEPENDENCIES, rejectScenarioSession, scenarioCandidateSignature, sessionFreeze } from './planning-scenario-session-model';
import type { PlanningScenarioSession, ScenarioIssue, ScenarioNavigationIntent, ScenarioPublicationRequest,
  ScenarioPublicationValidation, ScenarioSessionResult, ScenarioValidationState } from './planning-scenario-session-model';

/** Controlled checkpoints remain separate. Financial application requires a computed replay and explicit policies. */
export function validatePlanningScenarioPublication(session: PlanningScenarioSession,
  request: ScenarioPublicationRequest): ScenarioPublicationValidation {
  if(request.policies){
    const result=validateFinancialScenarioCandidate(session,request);
    return Object.freeze({states:Object.freeze(result.canApply?['changes-pending','commercial-calculated','publishable'] as const:['incompatible'] as const),
      issues:result.issues,canPublish:result.canApply,...(result.snapshot?{financial:result.snapshot}:{})});
  }
  const summary = inspectPlanningScenarioSession(session, request.token.sources);
  const issues: ScenarioIssue[] = [...checkScenarioDraftToken(session, request.token)];
  const states: ScenarioValidationState[] = summary.hasChanges ? ['changes-pending', 'commercial-calculated'] : ['unmodified'];
  if (!request.id.trim()) issues.push({ code: 'publication-id', reason: 'Identificador de publicación requerido.' });
  if (!summary.hasChanges) issues.push({ code: 'no-changes', reason: 'No hay operaciones pendientes que publicar.' });
  if (session.draft?.edit) issues.push({ code: 'unconfirmed-input', reason: 'Confirmar o cancelar la edición de celda antes de aplicar.' });
  const evidence = request.evidence;
  if (session.domain === 'shadow') {
    // In particular, even a caller-supplied list claiming evaluated dependencies cannot bypass this gate.
    issues.push({ code: 'financial-pipeline-pending', reason: 'Costos, márgenes, Negocios, inventario e indicadores efectivos aún no tienen una canalización financiera integrada. No se publica el candidato de ventas.' });
    if (summary.hasChanges) states.push('financial-pending');
    if (evidence?.kind === 'controlled-test')
      issues.push({ code: 'test-evidence', reason: 'Un checkpoint controlado de prueba no autoriza una publicación financiera.' });
  } else if (!evidence || evidence.kind !== 'controlled-test') {
    issues.push({ code: 'controlled-evidence-required', reason: 'La sesión de prueba requiere un contrato explícito controlled-test; nunca representa una evaluación financiera real.' });
  }
  if (evidence) {
    if (scenarioCanonical(evidence.token) !== scenarioCanonical(request.token)
      || !session.draft || evidence.candidateSignature !== scenarioCandidateSignature(session.draft.candidate))
      issues.push({ code: 'evidence-binding', reason: 'La evaluación no corresponde al candidato y versión solicitados.' });
    const dependencies = evidence.dependencies;
    const names = dependencies.map(d => d.name);
    if (dependencies.length !== SCENARIO_FINANCIAL_DEPENDENCIES.length || new Set(names).size !== names.length
      || SCENARIO_FINANCIAL_DEPENDENCIES.some(name => !names.includes(name)))
      issues.push({ code: 'dependency-contract', reason: 'El contrato de dependencias está incompleto o contiene duplicados.' });
    for (const d of dependencies) {
      if (d.state !== 'evaluated')
        issues.push({ code: 'dependency-' + d.name, reason: d.reason || 'Dependencia no evaluada: ' + d.name });
      if (!['available', 'partial', 'pending'].includes(d.availability) || typeof d.partial !== 'boolean'
        || (d.availability === 'partial' && !d.partial) || (d.partial && d.availability === 'available')
        || !d.provenance?.trim() || (d.availability !== 'available' && !d.reason?.trim()))
        issues.push({ code: 'representation-' + d.name, reason: 'Faltan procedencia, disponibilidad, parcialidad o motivo compatible de ' + d.name });
    }
  }
  const incompatibility = issues.some(i => !['financial-pipeline-pending', 'no-changes', 'controlled-evidence-required', 'unconfirmed-input'].includes(i.code));
  if (incompatibility) states.push('incompatible');
  const canPublish = session.domain === 'controlled-test' && !!evidence && issues.length === 0;
  if (canPublish) states.push('publishable');
  return sessionFreeze({ states, issues, canPublish });
}
export function publishPlanningScenarioDraft(session: PlanningScenarioSession,
  request: ScenarioPublicationRequest): ScenarioSessionResult {
  if (!session.draft && session.applied.publicationId === request.id) {
    return scenarioCanonical(request) === scenarioCanonical(session.applied.publicationRequest)
      ? { ok: true, session } : rejectScenarioSession(session, 'publication-id-reused', 'El identificador aplicado ya pertenece a otro contenido.');
  }
  if(session.draft&&session.applied.publicationId===request.id)return rejectScenarioSession(session,'publication-id-reused','El identificador ya pertenece a otra aplicación.');
  const validation = validatePlanningScenarioPublication(session, request);
  if (!validation.canPublish) return rejectScenarioSession(session, validation.issues[0]?.code ?? 'publication-blocked',
    validation.issues.map(i => i.reason).join(' '));
  if(validation.financial)return {ok:true,session:Object.freeze({...session,generation:session.generation+1,draft:null,
    applied:Object.freeze({commercial:session.draft!.candidate,financial:validation.financial,version:session.applied.version+1,
      publicationId:request.id,publicationRequest:sessionFreeze(structuredClone(request)),publicationDomain:'financial-memory' as const})})};
  // The legacy path remains a conceptual test checkpoint, never relabelled as finance.
  return { ok: true, session: sessionFreeze({ ...session, generation: session.generation + 1, draft: null,
    applied: { commercial: session.draft!.candidate, version: session.applied.version + 1, publicationId: request.id,
      publicationRequest: structuredClone(request), publicationDomain: 'controlled-test' } }) };
}
export function resolvePlanningScenarioNavigation(session: PlanningScenarioSession, intent: ScenarioNavigationIntent,
  decision: 'apply-and-continue' | 'discard-and-continue' | 'keep-editing', request?: ScenarioPublicationRequest) {
  const issues = checkScenarioDraftToken(session, intent.token);
  if (issues.length || !intent.id.trim() || !intent.destination.trim())
    return { ok: false as const, session, continue: false, intent: null,
      reason: issues[0]?.reason ?? 'Intención de navegación incompleta.' };
  if (decision === 'keep-editing') return { ok: true as const, session, continue: false, intent: null };
  if (!['apply-and-continue', 'discard-and-continue'].includes(decision))
    return { ok: false as const, session, continue: false, intent: null, reason: 'Decisión de navegación no reconocida.' };
  if (decision === 'apply-and-continue' && (!request || scenarioCanonical(request.token) !== scenarioCanonical(intent.token)))
    return { ok: false as const, session, continue: false, intent: null, reason: 'La aplicación debe validar el mismo borrador que la navegación.' };
  const result = decision === 'discard-and-continue' ? discardPlanningDraft(session, intent.token)
    : publishPlanningScenarioDraft(session, request!);
  return result.ok ? { ok: true as const, session: result.session, continue: true, intent: sessionFreeze(structuredClone(intent)) }
    : { ok: false as const, session, continue: false, intent: null, reason: result.reason };
}
