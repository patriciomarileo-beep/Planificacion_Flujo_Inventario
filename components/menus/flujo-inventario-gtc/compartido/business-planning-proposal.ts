import { businessPlanTotals, editBusinessDetail } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { BusinessPlanEntry } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { gtcHistoryKey } from './gtc-history-model';
import type { GtcAllocationResponse } from './gtc-allocation-model';
import type { DetailedScope } from './detailed-planning-model';
import type { AggregatePlanningReference } from './aggregate-planning-reference';

export interface BusinessProposalEntry extends BusinessPlanEntry {
  share: number | null; numerator: number | null; denominator: number | null;
  sourceBusiness: string | null; status: string; explanation: string;
}
export interface BusinessProposalMonth { month: number; entries: BusinessProposalEntry[]; warnings: string[]; unmapped: Array<string | null> }
export interface BusinessPlanningProposal {
  scope: DetailedScope; months: BusinessProposalMonth[]; referenceKey: string; sourceModifiedAt: string;
  sourceTable: string; snapshotTime: string; aggregateOrigin: string; aggregateVersion: string | null;
}
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export function buildBusinessProposal(scope: DetailedScope, baseline: AggregatePlanningReference | null, reference: GtcAllocationResponse | null): BusinessPlanningProposal | null {
  if (!baseline?.ready || !reference || baseline.brand !== scope.brand || baseline.className !== scope.className || baseline.year !== scope.year
    || reference.filters.brand !== scope.brand || reference.filters.className !== scope.className) return null;
  const names = [...new Set(Object.values(baseline.businesses).flatMap(entries => entries.map(entry => entry.name)))];
  const months = Array.from({ length: 12 }, (_, i): BusinessProposalMonth => {
    const month = i + 1, base = baseline.businesses[`${scope.year}-${month}`] ?? [];
    const points = reference.points.filter(point => point.month === month), normalized = (name: string | null) => name?.trim().toUpperCase() ?? null;
    const unmapped = [...new Set(points.filter(point => point.records > 0 && !names.some(name => normalized(name) === normalized(point.business))).map(point => point.business))];
    const warnings = [...new Set(points.flatMap(point => point.warnings))];
    const baseMonth = baseline.rows.find(row => row.month === month), totals = businessPlanTotals(base);
    const reconciled = baseMonth && finite(baseMonth.sales) && finite(totals.sales)
      && Math.abs(totals.sales - baseMonth.sales) <= Math.max(1e-8, Math.abs(baseMonth.sales) * 1e-10);
    const entries = names.map((name): BusinessProposalEntry => {
      // Only identical business identifiers are eligible. No automatic BRICK & MORTAR -> BRICK & LIFE alias.
      const candidates = points.filter(point => normalized(point.business) === normalized(name));
      const point = candidates.length === 1 ? candidates[0] : undefined, source = base.find(entry => entry.name === name);
      const hasShare = point?.status === 'available' && finite(point.share) && !point.warnings.length;
      const margin = finite(source?.margin) && source.margin >= 0 && source.margin <= 100 ? source.margin : null;
      const sales = reconciled && hasShare && finite(source?.sales) && source.sales >= 0 ? source.sales * point!.share! : null;
      const amount = finite(sales) ? sales : null;
      const priced = editBusinessDetail([{ name, sales: null, cost: null, margin }], name, 'sales', amount === null ? '' : String(amount))[0];
      const status = !reconciled ? 'Base agregada sin conciliar' : !point ? 'Correspondencia pendiente'
        : point.warnings.length ? 'Período advertido' : !hasShare ? 'Sin participación válida'
        : margin === null ? 'Margen pendiente' : amount === null ? 'Venta agregada pendiente' : 'Estimado';
      return { name, sales: amount, margin, cost: priced.cost, share: hasShare ? point!.share : null,
        numerator: point?.selectedSales ?? null, denominator: point?.totalSales ?? null, sourceBusiness: point?.business ?? null, status,
        explanation: `${status}. Venta propuesta = venta agregada del negocio × venta histórica seleccionada / venta histórica total de la misma Marca/Clase/mes/negocio. `
          + 'El denominador incluye todas las colecciones, géneros y tipos, incluso sin clasificación. Margen: hipótesis del mismo negocio en la base agregada. No es presupuesto detallado aprobado.' };
    });
    return { month, entries, warnings, unmapped };
  });
  return { scope: { ...scope }, months, referenceKey: gtcHistoryKey(reference.filters), sourceModifiedAt: reference.sourceModifiedAt,
    sourceTable: reference.table, snapshotTime: reference.snapshotTime, aggregateOrigin: baseline.origin, aggregateVersion: baseline.sourceVersion };
}
export function proposalEntryOrigin(proposal: BusinessPlanningProposal, month: number, entry: BusinessProposalEntry): string {
  return `${entry.explanation} Mes ${month}/${proposal.scope.year}. Participación ${entry.share === null ? 'pendiente' : entry.share * 100 + '%'}; `
    + `numerador ${entry.numerator ?? 'pendiente'} / denominador ${entry.denominator ?? 'pendiente'} MM CLP. Referencia ${proposal.referenceKey}. `
    + `Fuente ${proposal.sourceTable}; versión ${proposal.sourceModifiedAt}; consulta ${proposal.snapshotTime}. Base agregada: ${proposal.aggregateOrigin}.`;
}
