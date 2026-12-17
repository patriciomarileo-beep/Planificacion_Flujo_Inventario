import { deeplyImmutableFinancialData, financialGraphEqual } from './planning-scenario-financial-integrity';
import { applyPlanningScenario } from './planning-scenario-operations';
import { scenarioCanonical } from './planning-scenario-model';
import { rejectScenarioSession, sessionFreeze } from './planning-scenario-session-model';
import type { FrozenPlanningScenario, ScenarioCommand, ScenarioScope } from './planning-scenario-model';
import type { PlanningScenarioSession, ScenarioDraftToken, ScenarioIssue, ScenarioSessionDomain,
  ScenarioSessionResult, ScenarioSessionSources } from './planning-scenario-session-model';

const originalBindings=new WeakSet<object>();
/** Runtime source binding; a reconstructed or manipulated original is never a registered session source. */
export function planningSessionOriginalIntact(session:PlanningScenarioSession) {
  return originalBindings.has(session.original)
    &&session.sources.scenarioKey===session.original.identity.key&&session.sources.sourceIdentity===session.original.sourceIdentity
    &&scenarioCanonical(session.sources.revisions)===scenarioCanonical(session.original.identity.revisions);
}

/** The caller supplies actual catalog/financial source identities, never the current UI selection alone. */
export function createPlanningScenarioSession(original: FrozenPlanningScenario, sources: ScenarioSessionSources,
  domain: ScenarioSessionDomain = 'shadow',recovery=false): PlanningScenarioSession {
  if(recovery&&(!deeplyImmutableFinancialData(original,true)||!deeplyImmutableFinancialData(sources,true)
    ||original.inventory?.source.hybridFinancialPreparation?.identity.model!=='hybrid'))throw Error('La recuperación requiere originales Híbridos inmutables.');
  if (domain !== 'shadow' && domain !== 'controlled-test') throw new Error('Dominio de sesión no reconocido.');
  if (original.mode !== 'shadow' || original.version !== 0 || original.operations.length
    || !Object.isFrozen(original) || (recovery?!financialGraphEqual(original.months,original.originals.months):scenarioCanonical(original.months) !== scenarioCanonical(original.originals.months)))
    throw new Error('La sesión requiere el escenario original inmutable, sin operaciones.');
  if (sources.scenarioKey !== original.identity.key || sources.sourceIdentity !== original.sourceIdentity
    || scenarioCanonical(sources.revisions) !== scenarioCanonical(original.identity.revisions)
    || !sources.catalogRevision?.trim() || !sources.financialSourceIdentity?.trim())
    throw new Error('Identidad o revisiones originales incompatibles.');
  if (original.commerce && sources.financialSourceIdentity !== original.commerce.sourceIdentity)
    throw new Error('La sesión no identifica la revisión comercial efectiva preparada.');
  const captured = recovery?sources:sessionFreeze(structuredClone(sources));
  if(deeplyImmutableFinancialData(original,recovery))originalBindings.add(original);
  return sessionFreeze({ mode: 'shadow-session', domain, key: scenarioCanonical([domain, captured]), sources: captured,
    original, applied: { commercial: original, version: 0, publicationId: null, publicationRequest: null, publicationDomain: 'original' },
    generation: 0, draft: null });
}
export function checkScenarioSessionSources(session: PlanningScenarioSession, current: ScenarioSessionSources | ScenarioDraftToken['sources']): readonly ScenarioIssue[] {
  if (scenarioCanonical(current) === scenarioCanonical(session.sources)) return [];
  return [{ code: 'source-conflict', reason: session.original.tbx?'Cambiaron el modelo, los permisos, el contexto o las revisiones TBX. Se conservan el escenario y el borrador; no se trasladan automáticamente.':'Cambiaron el contexto, los originales, Toolbox, histórico, catálogo o las dependencias financieras. No se reaplican operaciones automáticamente.' }];
}
export function checkScenarioDraftToken(session: PlanningScenarioSession, token: ScenarioDraftToken,
  includeDraftVersion = true): readonly ScenarioIssue[] {
  if (token.sessionKey !== session.key) return [{ code: 'session-conflict', reason: 'La solicitud corresponde a otra sesión o dominio.' }];
  const sourceIssues = checkScenarioSessionSources(session, token.sources);
  if (sourceIssues.length) return sourceIssues;
  if (token.appliedVersion !== session.applied.version || session.draft?.baseAppliedVersion !== session.applied.version)
    return [{ code: 'applied-version', reason: 'El borrador no parte de la versión aplicada vigente.' }];
  if (!session.draft || token.draftId !== session.draft.id)
    return [{ code: 'draft-conflict', reason: 'El borrador ya no existe o fue reemplazado.' }];
  if (includeDraftVersion && token.draftVersion !== session.draft.version)
    return [{ code: 'draft-version', reason: 'La solicitud usa una versión obsoleta del borrador.' }];
  return [];
}
export function createPlanningDraft(session: PlanningScenarioSession, id: string, origin: ScenarioScope): ScenarioSessionResult {
  if (session.draft) return rejectScenarioSession(session, 'draft-exists', 'Resolver primero el borrador actual.');
  if (!id.trim() || !['general', 'gender', 'type'].includes(origin.kind))
    return rejectScenarioSession(session, 'draft-identity', 'Identidad y origen del borrador requeridos.');
  if ((origin.kind === 'gender' && !origin.gender) || (origin.kind === 'type' && (!origin.gender || !origin.type)))
    return rejectScenarioSession(session, 'draft-origin', 'Alcance de origen incompleto.');
  const generation = session.generation + 1;
  return { ok: true, session: sessionFreeze({ ...session, generation, draft: {
    id, origin: structuredClone(origin), baseAppliedVersion: session.applied.version, version: generation,
    candidate: session.applied.commercial, operations: [], edit: null } }) };
}
export function appendPlanningDraftOperation(session: PlanningScenarioSession, token: ScenarioDraftToken,
  command: ScenarioCommand, origin: ScenarioScope): ScenarioSessionResult {
  const binding = checkScenarioDraftToken(session, token, false);
  if (binding.length) return rejectScenarioSession(session, binding[0].code, binding[0].reason);
  const d = session.draft!;
  if (d.edit) return rejectScenarioSession(session, 'cell-edit-open', 'Confirmar o cancelar el texto temporal antes de otra operación.');
  const existing = d.operations.find(o => o.command.id === command.id);
  if (existing) return scenarioCanonical(existing) === scenarioCanonical({ command, origin })
    ? { ok: true, session } : rejectScenarioSession(session, 'duplicate-operation', 'El identificador pendiente ya tiene otro contenido u origen.');
  const stale = checkScenarioDraftToken(session, token);
  if (stale.length) return rejectScenarioSession(session, stale[0].code, stale[0].reason);
  if (scenarioCanonical(origin) !== scenarioCanonical(d.origin))
    return rejectScenarioSession(session, 'draft-origin', 'La operación no pertenece a la hoja propietaria del borrador.');
  if (command.action.kind === 'undo-last') {
    const lastActive = d.candidate.operations.filter(o => o.active).at(-1);
    if (!lastActive || !d.operations.some(o => o.command.id === lastActive.command.id))
      return rejectScenarioSession(session, 'no-pending-operation', 'No hay una operación pendiente que deshacer; restaurar una operación aplicada requiere una acción explícita.');
  }
  // Core command identities/versions and all commercial policies remain the responsibility of F.9.2A.
  const result = applyPlanningScenario(d.candidate, command);
  if (!result.ok) return rejectScenarioSession(session, result.code, result.reason);
  if (result.scenario === d.candidate)
    return rejectScenarioSession(session, 'applied-operation', 'La operación ya pertenece al escenario aplicado; no vuelve a agregarse al borrador.');
  const generation = session.generation + 1;
  return { ok: true, session: sessionFreeze({ ...session, generation, draft: { ...d, version: generation,
    candidate: result.scenario, operations: [...d.operations, structuredClone({ command, origin })] } }) };
}
export function discardPlanningDraft(session: PlanningScenarioSession, token: ScenarioDraftToken): ScenarioSessionResult {
  const issues = checkScenarioDraftToken(session, token);
  if (issues.length) return rejectScenarioSession(session, issues[0].code, issues[0].reason);
  return { ok: true, session: sessionFreeze({ ...session, generation: session.generation + 1, draft: null }) };
}
export function effectivePlanningCandidate(session: PlanningScenarioSession): FrozenPlanningScenario {
  return session.draft?.edit?.preview ?? session.draft?.candidate ?? session.applied.commercial;
}
export function inspectPlanningScenarioSession(session: PlanningScenarioSession,
  current: ScenarioDraftToken['sources'] = session.sources) {
  const d = session.draft, candidate = effectivePlanningCandidate(session);
  const affected = candidate.months.flatMap(m => {
    const old = session.applied.commercial.months.find(p => p.month === m.month)!;
    return [...m.groups, ...m.genders, m.general].filter(p => {
      const before = [...old.groups, ...old.genders, old.general].find(q => q.id === p.id);
      return scenarioCanonical(before) !== scenarioCanonical(p);
    }).map(p => ({ month: m.month, id: p.id, gender: p.gender, type: p.type, modification: p.modification,
      direct: p.modification === 'direct' || p.modification === 'restored', derived: p.modification === 'distributed' || p.modification === 'consolidated' }));
  });
  const salesNumericChanges = candidate.months.some((m, i) =>
    [...m.groups, ...m.genders, m.general].some((p, j) => {
      const old = session.applied.commercial.months[i];
      return p.effectiveLedger !== [...old.groups, ...old.genders, old.general][j].effectiveLedger;
    }));
  const commercialChanges = candidate.commerce?.months.flatMap((m, i) => {
    const before = session.applied.commercial.commerce?.months[i];
    return [...m.groups, ...m.genders, m.general].filter(p => {
      const old = before && [...before.groups, ...before.genders, before.general].find(q => q.id === p.id);
      return old && (old.costLedger !== p.costLedger || old.marginBasis !== p.marginBasis || old.manualMargin !== p.manualMargin);
    }).map(p => ({ month: m.month, id: p.id, gender: p.gender, type: p.type, modification: p.manualMargin ? 'direct' as const : 'consolidated' as const,
      direct: p.manualMargin, derived: !p.manualMargin }));
  }) ?? [];
  for (const change of commercialChanges) if (!affected.some(p => p.id === change.id && p.month === change.month)) affected.push(change);
  const affectedBusinesses = candidate.businessDistribution?.scopes.flatMap(scope => scope.lines.flatMap(line => line.months.filter(point => {
    const before = session.applied.commercial.businessDistribution?.scopes.find(p => p.id === scope.id)?.lines.find(p => p.id === line.id)?.months.find(p => p.month === point.month)?.value;
    return before && (before.sales !== point.value.sales || before.cost !== point.value.cost || before.marginBasis !== point.value.marginBasis);
  }).map(point => ({ scope: scope.id, businessId: line.id, month: point.month, operationId: point.value.operationId ?? null })))) ?? [];
  const affectedReceipts = candidate.inventory?.scopes.flatMap(scope=>scope.months.filter(point=>{
    const old=session.applied.commercial.inventory?.scopes.find(p=>p.id===scope.id)?.months.find(p=>p.month===point.month);
    return old&&(['receipts','opening','closing'] as const).some(field=>old[field]!==point[field]);
  }).map(point=>({scope:scope.id,month:point.month,receipts:point.receipts,partial:point.partial})))??[];
  const hasNumericChanges = salesNumericChanges || commercialChanges.length > 0 || affectedBusinesses.length > 0 || affectedReceipts.length>0;
  const hasProtectionChanges = scenarioCanonical(candidate.inventory?.receiptPlan?.protections)!==scenarioCanonical(session.applied.commercial.inventory?.receiptPlan?.protections) || scenarioCanonical(candidate.commercialProtections) !== scenarioCanonical(session.applied.commercial.commercialProtections) || candidate.months.some((m, i) =>
    m.groups.some((p, j) => p.protected !== session.applied.commercial.months[i].groups[j].protected));
  const operationCount = d?.operations.length ?? 0;
  const hasUnconfirmedInput = !!d?.edit && d.edit.text !== d.edit.initialText;
  const issues = [...checkScenarioSessionSources(session, current)];
  if (d && d.baseAppliedVersion !== session.applied.version)
    issues.push({ code: 'applied-version', reason: 'Borrador basado en otra versión aplicada.' });
  const hasChanges = operationCount > 0 || hasNumericChanges || hasProtectionChanges;
  return sessionFreeze({ origin: d?.origin ?? null, operationCount, affected, affectedBusinesses, affectedReceipts, hasChanges, hasNumericChanges,
    hasProtectionChanges, hasUnconfirmedInput, needsNavigationProtection: hasChanges || hasUnconfirmedInput,
    candidateValid: !issues.length && !d?.edit?.error, issues,
    validationStates: issues.length ? ['incompatible'] : hasChanges
      ? ['changes-pending', 'commercial-calculated', 'financial-pending'] : ['unmodified'],
    financialDependenciesPending: hasChanges && candidate.derived.state === 'pending-recalculation' });
}

/** Session-owned registry; instantiate later in the stable shell, never as a module singleton. */
export function createPlanningScenarioSessionRegistry() {
  const entries = new Map<string, PlanningScenarioSession>();
  return {
    register(session: PlanningScenarioSession): ScenarioSessionResult {
      const existing = entries.get(session.key);
      if (existing && existing !== session) return rejectScenarioSession(existing, 'session-exists', 'La sesión existente no se sobrescribe.');
      entries.set(session.key, session); return { ok: true, session };
    },
    get(key: string): PlanningScenarioSession | undefined { return entries.get(key); },
    keys(): readonly string[] { return Object.freeze([...entries.keys()]); },
    replace(expected: PlanningScenarioSession, next: PlanningScenarioSession): ScenarioSessionResult {
      const existing = entries.get(expected.key);
      if (existing !== expected) return rejectScenarioSession(existing ?? expected, 'registry-conflict', 'Otra versión ya ocupa esta sesión.');
      if (next.key !== expected.key || next.original !== expected.original || next.domain !== expected.domain
        || next.generation <= expected.generation)
        return rejectScenarioSession(expected, 'registry-conflict', 'Reemplazo incompatible o antiguo.');
      entries.set(next.key, next); return { ok: true, session: next };
    }
  };
}
