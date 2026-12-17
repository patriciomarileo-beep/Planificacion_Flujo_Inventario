/** Explicit development-only test context; production defaults never depend on it. */
export const HYBRID_LOCAL_CONTEXT = Object.freeze({ brand: 'MERRELL', className: 'CALZADO', year: 2026 });
export function hybridLocalMode(mode = process.env.NODE_ENV, flag = process.env.NEXT_PUBLIC_HYBRID_LOCAL_MERRELL): boolean {
  return mode === 'development' && flag === 'true';
}

export const HYBRID_FROZEN_LABEL = 'Prueba local \u2014 captura MERRELL del 15/12/2026, no vigente';
/** A separate development-only contract: source freshness remains mandatory outside frozen tests. */
export function hybridFrozenMode(mode = process.env.NODE_ENV, localFlag = process.env.NEXT_PUBLIC_HYBRID_LOCAL_MERRELL,
  frozenFlag = process.env.HYBRID_LOCAL_MERRELL_FROZEN): boolean {
  return hybridLocalMode(mode, localFlag) && frozenFlag === 'true';
}

export function hybridLocalScope(permissionScope: string, captureIdentity: string | null): string {
  return permissionScope + (captureIdentity ? ':' + captureIdentity : '');
}

export interface HybridLocalContext { readonly brand: string; readonly className: string; readonly year: number }
/** Keep the existing controlled launch context, but use normal readers only after an explicit opt-in. */
export function hybridLocalNormalReads(mode=process.env.NODE_ENV,flag=process.env.NEXT_PUBLIC_HYBRID_LOCAL_NORMAL_READS):boolean {
  return mode==='development'&&flag==='true';
}
export const HYBRID_LOCAL_ROCKFORD_CONTEXT = Object.freeze({ brand: 'ROCKFORD', className: 'CALZADO', year: 2026 });
export const HYBRID_ROCKFORD_PREPARATION_LABEL = 'Preparación local — ROCKFORD/CALZADO/2026; lecturas financieras y guardado real bloqueados.';
export const HYBRID_ROCKFORD_PREPARATION_ERROR = 'Preparación ROCKFORD/CALZADO/2026: falta un paquete financiero vigente y verificado. Se requiere autorización para las lecturas pendientes; no se ejecutaron consultas financieras.';
/** A context switch only: preparation never authorizes source reads or substitutes another capture. */
export function hybridLocalStartup(mode = process.env.NODE_ENV,
  rockford = process.env.NEXT_PUBLIC_HYBRID_LOCAL_ROCKFORD_PREPARATION,
  merrell = process.env.NEXT_PUBLIC_HYBRID_LOCAL_MERRELL): {
    kind: 'rockford-preparation' | 'merrell'; context: HybridLocalContext;
  } | null {
  if (mode !== 'development') return null;
  if (rockford === 'true') return { kind: 'rockford-preparation', context: HYBRID_LOCAL_ROCKFORD_CONTEXT };
  return hybridLocalMode(mode, merrell) ? { kind: 'merrell', context: HYBRID_LOCAL_CONTEXT } : null;
}
