import { commercialBusinessNames } from './commercial-distribution';
import type { MonthlyGridRow, MonthlyReferenceRow } from './monthly-planning-grid';

const BUSINESS_LABEL = 'BRICK & LIFE';

/** Labels and ordering only. Source identity, cells, handlers and reconciliation stay with their adapters. */
export function presentBusinessRows<T extends MonthlyReferenceRow>(rows: readonly T[]): T[] {
  const aliases = commercialBusinessNames(BUSINESS_LABEL);
  const originals = new Set(rows.flatMap(row => row.business ? [row.business.originalName] : []));
  const ambiguous = aliases.filter(name => originals.has(name)).length > 1;
  const presented = rows.map(row => {
    if (!row.business) return row;
    const original = row.business.originalName, equivalent = aliases.includes(original);
    const warning = ambiguous && equivalent ? 'Equivalencia de Negocio ambigua; se conserva el nombre original sin fusionar registros.' : undefined;
    return { ...row, label: equivalent && !ambiguous ? BUSINESS_LABEL : original ?? 'Sin negocio informado', hierarchy: true,
      business: { ...row.business, warning },
      ...(warning ? { note: row.business.warning === warning ? row.note : [row.note, warning].filter(Boolean).join(' · ') } : {}) };
  });
  return presented.sort((a, b) => a.label.localeCompare(b.label, 'es-CL')
    || (a.business?.originalName ?? '').localeCompare(b.business?.originalName ?? '', 'es-CL')
    || a.id.localeCompare(b.id, 'es-CL'));
}

/** Apply the same presentation after the existing financial assembly has finished. */
export function presentPlanningBusinessRows(rows: MonthlyGridRow[]): MonthlyGridRow[] {
  return rows.map(row => row.breakdown?.some(child => child.business)
    ? { ...row, breakdown: presentBusinessRows(row.breakdown) } : row);
}
