// The source already records the selected ORIGEN_DATO filter. A historical date
// or a readonly cell alone is not evidence of REAL, and manual edits supersede it.
export function planningActualOrigin(value: number | string | null | undefined, origin: string, manual = false): 'REAL' | undefined {
  if (manual || value === null || value === undefined || String(value).trim() === '' || !Number.isFinite(Number(value))) return undefined;
  if (/\b(?:manual(?:es)?|editad[oa]s?|conservad[oa]s?|distribuci[oó]n|recalculad[oa]s?)\b/i.test(origin)) return undefined;
  if (/(?:^|·\s*)Venta(?:\s+neta\s+proyectada|\s+del\s+negocio)?\s*[×*]/i.test(origin)) return undefined;
  return /\bORIGEN_DATO\s*=\s*['"]?REAL(?:['"]|\b)/i.test(origin) ? 'REAL' : undefined;
}
