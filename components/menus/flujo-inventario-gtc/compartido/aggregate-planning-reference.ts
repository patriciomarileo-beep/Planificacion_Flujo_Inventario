import { planningBusinessBreakdown } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { SalesMarginBases, ToolboxSalesBreakdown } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { BusinessMonthPlans, BusinessPlanEntry } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { CalendarScenarioMonth } from './scenario-year';

export interface AggregatePlanningReference {
  brand: string; className: string; year: number; ready: boolean; error: string | null;
  receiptReferences?: Record<number, { year: number; month: number; value: number }>;
  receiptScenarioId?: string;
  receiptHistoryVersion?: string;
  receiptSourceModifiedAt?: string;
  receiptsReady?: boolean;
  rows: CalendarScenarioMonth[]; businesses: BusinessMonthPlans;
  origin: string; sourceVersion: string | null; scenario: string; hasLocalEdits: boolean;
}
export function referenceBusinessMonths(rows: CalendarScenarioMonth[], saved: BusinessMonthPlans,
  sales: ToolboxSalesBreakdown[], costs: ToolboxSalesBreakdown[], overrides: {
    persisted: boolean; sales: Record<string, string>; margins: Record<string, string>; costs: Record<string, string>; marginBases: SalesMarginBases;
  }): BusinessMonthPlans {
  const edited = rows.filter(row => !row.readOnly && (overrides.persisted || overrides.sales[`${row.year}-${row.month}`] !== undefined));
  const adjusted = planningBusinessBreakdown(sales, costs, {
    salesTotals: Object.fromEntries(edited.map(row => [`${row.year}-${row.month}`, row.sales])),
    salesCosts: Object.fromEntries(edited.map(row => [`${row.year}-${row.month}`, row.cost])),
    marginTotals: Object.fromEntries(rows.filter(row => !row.readOnly && (overrides.margins[`${row.year}-${row.month}`] !== undefined || row.marginOrigin?.includes('manual general')))
      .map(row => [`${row.year}-${row.month}`, row.margin])),
    costTotals: Object.fromEntries(rows.filter(row => !row.readOnly && (overrides.persisted || overrides.costs[`${row.year}-${row.month}`] !== undefined))
      .map(row => [`${row.year}-${row.month}`, row.cost])), marginBases: overrides.marginBases,
  });
  const names = [...new Set([...adjusted.sales.map(row => row.businessDetail), ...Object.values(saved).flatMap(entries => entries.map(entry => entry.name))])];
  return Object.fromEntries(rows.map(row => {
    const key = `${row.year}-${row.month}`;
    const entries: BusinessPlanEntry[] = names.map(name => {
      const stored = saved[key]?.find(entry => entry.name === name);
      if (stored) return structuredClone(stored);
      if (saved[key]) return { name, sales: null, cost: null, margin: null };
      const sale = adjusted.sales.find(entry => entry.businessDetail === name)?.months[key]?.value ?? null;
      const cost = adjusted.costs.find(entry => entry.businessDetail === name)?.months[key]?.value ?? null;
      const margin = adjusted.margins.find(entry => entry.businessDetail === name)?.months[key]?.value ?? null;
      return { name, sales: sale, cost, margin };
    });
    return [key, entries];
  }));
}
