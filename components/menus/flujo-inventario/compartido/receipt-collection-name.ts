/** Unify the known season/year spelling variants without changing other collection names. */
export function receiptCollectionName(name: string | null): string | null {
  if (name === null) return null;
  const match = name.trim().match(/^(VERANO|INVIERNO|COLEGIO)\s*(\d{4})$/i);
  return match ? `${match[1].toUpperCase()} ${match[2]}` : name;
}
