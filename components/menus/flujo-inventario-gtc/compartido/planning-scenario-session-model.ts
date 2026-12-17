import type { ScenarioPlanningPolicies } from './planning-scenario-policies';
import type { ScenarioFinancialSnapshot } from './planning-scenario-financial-model';
import type { ScenarioReceiptPolicy } from './planning-scenario-receipts-model';
import type { ScenarioMarginPolicy } from './planning-scenario-commercial-operations-model';
import { freezeScenario, scenarioCanonical } from './planning-scenario-model';
import type { FrozenPlanningScenario, ScenarioCommand, ScenarioRevisions, ScenarioScope } from './planning-scenario-model';

/** All managers remain detached from productive sheets. controlled-test never represents finance. */
export type ScenarioSessionDomain = 'shadow' | 'controlled-test';
export interface ScenarioSessionSources {
  scenarioKey: string;
  sourceIdentity: string;
  revisions: ScenarioRevisions;
  catalogRevision: string;
  financialSourceIdentity: string;
}
export type FrozenScenarioSources = Readonly<Omit<ScenarioSessionSources, 'revisions'>> & {
  readonly revisions: Readonly<ScenarioRevisions>;
};
export interface ScenarioDraftOperation { readonly command: Readonly<ScenarioCommand>; readonly origin: Readonly<ScenarioScope> }
export interface ScenarioInputValue {
  readonly kind: 'empty' | 'incomplete' | 'invalid' | 'valid' | 'zero';
  readonly value: string | null;
  readonly reason: string | null;
}
export interface ScenarioCellEdit {
  readonly id: string;
  readonly operationId: string;
  readonly field?: 'sales' | 'cost' | 'margin' | 'receipt-budget' | 'receipt-assignment' | 'financial-days-target';
  readonly receiptPolicy?: ScenarioReceiptPolicy;
  readonly businessId?: string;
  readonly marginPolicy?: ScenarioMarginPolicy;
  readonly costPolicy?: ScenarioMarginPolicy;
  readonly month: number;
  readonly scope: Readonly<ScenarioScope>;
  readonly policy?: 'original-shares' | 'effective-shares' | 'protect-specific';
  readonly checkpoint: FrozenPlanningScenario;
  readonly initialText: string;
  readonly text: string;
  readonly input: ScenarioInputValue;
  readonly preview: FrozenPlanningScenario | null;
  readonly error: string | null;
}
export interface ScenarioWorkDraft {
  readonly id: string;
  readonly origin: Readonly<ScenarioScope>;
  readonly baseAppliedVersion: number;
  readonly version: number;
  readonly candidate: FrozenPlanningScenario;
  readonly operations: readonly ScenarioDraftOperation[];
  readonly edit: ScenarioCellEdit | null;
}
export interface PlanningScenarioSession {
  /** Optional v1 extension; missing in legacy plans means Royalty remains pending. */
  readonly hybridRoyalty?: import('./hybrid-royalty-snapshot').HybridRoyaltySnapshot;
  readonly mode: 'shadow-session';
  readonly domain: ScenarioSessionDomain;
  readonly key: string;
  readonly sources: FrozenScenarioSources;
  readonly original: FrozenPlanningScenario;
  readonly applied: {
    readonly commercial: FrozenPlanningScenario;
    readonly version: number;
    readonly publicationId: string | null;
    readonly publicationRequest: ScenarioPublicationRequest | null;
    readonly publicationDomain: 'original' | 'controlled-test' | 'financial-memory';
    readonly financial?: import('./planning-scenario-model').ScenarioReadonly<ScenarioFinancialSnapshot>;
  };
  /** Monotonic across discard/recreate, preventing reuse of an old draft token. */
  readonly generation: number;
  readonly draft: ScenarioWorkDraft | null;
}
export interface ScenarioDraftToken {
  readonly sessionKey: string;
  readonly sources: FrozenScenarioSources;
  readonly appliedVersion: number;
  readonly draftId: string;
  readonly draftVersion: number;
}
export type ScenarioSessionResult =
  | { readonly ok: true; readonly session: PlanningScenarioSession }
  | { readonly ok: false; readonly session: PlanningScenarioSession; readonly code: string; readonly reason: string };
export type ScenarioValidationState = 'unmodified' | 'changes-pending' | 'commercial-calculated'
  | 'financial-pending' | 'incompatible' | 'publishable';
export interface ScenarioIssue { readonly code: string; readonly reason: string }
export const SCENARIO_FINANCIAL_DEPENDENCIES = ['costs', 'margins', 'businesses', 'inventory', 'indicators', 'representation'] as const;
export type ScenarioFinancialDependency = typeof SCENARIO_FINANCIAL_DEPENDENCIES[number];
export interface ScenarioDependencyEvidence {
  readonly name: ScenarioFinancialDependency;
  readonly state: 'evaluated' | 'pending' | 'incompatible';
  readonly availability: 'available' | 'partial' | 'pending';
  readonly partial: boolean;
  readonly provenance: string;
  readonly reason: string | null;
}
export interface ScenarioPublicationEvidence {
  readonly kind: 'financial' | 'controlled-test';
  readonly token: ScenarioDraftToken;
  readonly candidateSignature: string;
  readonly dependencies: readonly ScenarioDependencyEvidence[];
}
export interface ScenarioPublicationRequest {
  readonly id: string;
  readonly token: ScenarioDraftToken;
  readonly evidence?: ScenarioPublicationEvidence;
  readonly policies?: ScenarioPlanningPolicies;
  /** Actual currently loaded source identities, independently of the draft token. Required for finance. */
  readonly currentSources?: ScenarioSessionSources;
}
export interface ScenarioPublicationValidation {
  readonly states: readonly ScenarioValidationState[];
  readonly canPublish: boolean;
  readonly issues: readonly ScenarioIssue[];
  readonly financial?: import('./planning-scenario-model').ScenarioReadonly<ScenarioFinancialSnapshot>;
}
export interface ScenarioNavigationIntent {
  readonly id: string;
  readonly token: ScenarioDraftToken;
  /** Declarative destination only; the future UI executes it after an accepted outcome. */
  readonly destination: string;
}
export function sessionFreeze<T>(value: T): T { return freezeScenario(value) as T; }
export function rejectScenarioSession(session: PlanningScenarioSession, code: string, reason: string): ScenarioSessionResult {
  return { ok: false, session, code, reason };
}
export function scenarioDraftToken(session: PlanningScenarioSession): ScenarioDraftToken | null {
  const d = session.draft;
  return d ? sessionFreeze({ sessionKey: session.key, sources: session.sources, appliedVersion: session.applied.version,
    draftId: d.id, draftVersion: d.version }) : null;
}
export function scenarioCandidateSignature(candidate: FrozenPlanningScenario): string {
  // Full content, including provenance/protection: equal totals alone do not bind a candidate.
  return scenarioCanonical(candidate);
}
