import { saveAssert } from './hybrid-plan-save-transport';

export type HybridPersistenceMode = 'blocked' | 'local-simulation' | 'bigquery';
export type HybridStorageKind = 'local-simulation' | 'bigquery';
export interface HybridExecutionGate { mode: HybridPersistenceMode; realEnabled?: () => boolean }

/** A configured adapter never grants permission to execute. Every boundary checks the live gate. */
export function hybridExecutionAllowed(gate: HybridExecutionGate, kind: HybridStorageKind): boolean {
  return gate.mode === 'local-simulation' && kind === 'local-simulation'
    || gate.mode === 'bigquery' && kind === 'bigquery' && gate.realEnabled?.() === true;
}
export function assertHybridExecution(gate: HybridExecutionGate, kind: HybridStorageKind): void {
  saveAssert(hybridExecutionAllowed(gate, kind), 423, 'real-hybrid-storage-disabled',
    'Lecturas y escrituras reales del Híbrido deshabilitadas. Se requiere autorización explícita.');
}
