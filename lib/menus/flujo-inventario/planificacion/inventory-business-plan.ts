import { adjustSalesBusinessBreakdown, marginBusinessBreakdown } from '../compartido/flujo-inventario-sales';

export type BusinessField = 'sales' | 'margin' | 'cost';
export interface BusinessPlanEntry {
  name: string | null;
  sales: number | null;
  margin: number | null;
  cost: number | null;
  drafts?: Partial<Record<BusinessField, string>>;
}
export type BusinessMonthPlans = Record<string, BusinessPlanEntry[]>;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const calculated = (value: number | null) => finite(value) ? value === 0 ? 0 : value : null;
const parse = (raw: string, field: BusinessField) => raw.trim() === '' || !finite(Number(raw)) || Number(raw) < 0
  || (field === 'margin' && Number(raw) > 100) ? null : Number(raw);
const costFrom = (sale: number | null, margin: number | null) => sale === null || margin === null ? null : calculated(sale * (1 - margin / 100));
const marginFrom = (sale: number | null, cost: number | null) => sale === null || sale === 0 || cost === null ? null : calculated((1 - cost / sale) * 100);

export function businessPlanTotals(entries: readonly BusinessPlanEntry[]) {
  const sum = (field: 'sales' | 'cost') => entries.length && entries.every(entry => finite(entry[field]))
    ? calculated(entries.reduce((total, entry) => total + entry[field]!, 0)) : null;
  const sales = sum('sales'), cost = sum('cost');
  return { sales, cost, margin: marginFrom(sales, cost) };
}

export function editBusinessDetail(entries: readonly BusinessPlanEntry[], name: string | null, field: BusinessField, raw: string): BusinessPlanEntry[] {
  if (!entries.some(entry => entry.name === name)) throw new Error('El negocio seleccionado no está disponible.');
  return entries.map(entry => {
    if (entry.name !== name) return { ...entry, drafts: { ...entry.drafts } };
    const next = { ...entry, drafts: { ...entry.drafts, [field]: raw } };
    const value = parse(raw, field);
    if (field === 'sales') {
      next.sales = value; next.cost = costFrom(value, entry.margin); delete next.drafts.cost;
    } else if (field === 'margin') {
      next.margin = value; next.cost = costFrom(entry.sales, value); delete next.drafts.cost;
    } else {
      next.cost = value; next.margin = marginFrom(entry.sales, value); delete next.drafts.margin;
    }
    return next;
  });
}

// Editing an aggregate retains the existing proportional allocation and cent reconciliation rules.
export function editBusinessTotal(entries: readonly BusinessPlanEntry[], field: BusinessField, raw: string): BusinessPlanEntry[] {
  const value = parse(raw, field), key = 'month';
  const series = (column: 'sales' | 'cost') => entries.map(entry => ({ businessDetail: entry.name,
    months: { [key]: { value: entry[column], origin: 'Plan por negocio' } } }));
  const sales = series('sales'), costs = series('cost');
  const allocated = field === 'margin' ? null : adjustSalesBusinessBreakdown(field === 'sales' ? sales : costs, { [key]: value });
  const margins = field === 'margin' ? marginBusinessBreakdown(sales, costs, { [key]: value }) : null;
  return entries.map((entry, index) => {
    const next = { ...entry, drafts: { ...entry.drafts } };
    if (field === 'sales') {
      next.sales = allocated![index].months[key].value;
      next.cost = costFrom(next.sales, entry.margin); delete next.drafts.sales; delete next.drafts.cost;
    } else if (field === 'margin') {
      next.margin = margins![index].months[key].value; next.cost = margins![index].cost[key].value;
      delete next.drafts.margin; delete next.drafts.cost;
    } else {
      next.cost = allocated![index].months[key].value; next.margin = marginFrom(next.sales, next.cost);
      delete next.drafts.cost; delete next.drafts.margin;
    }
    return next;
  });
}

export function validateBusinessPlan(raw: unknown): BusinessPlanEntry[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || !raw.length || raw.length > 100) throw new Error('Detalle por negocio inválido.');
  const names = new Set<string | null>();
  return raw.map(entry => {
    if (!entry || (entry.name !== null && (typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 200))
      || names.has(entry.name)) throw new Error('Hay negocios inválidos o repetidos.');
    names.add(entry.name);
    for (const field of ['sales', 'margin', 'cost'] as const) {
      if (entry[field] !== null && !finite(entry[field])) throw new Error('Hay valores por negocio inválidos.');
    }
    const drafts: BusinessPlanEntry['drafts'] = {};
    if (entry.drafts !== undefined && (!entry.drafts || typeof entry.drafts !== 'object' || Array.isArray(entry.drafts))) throw new Error('Edición por negocio inválida.');
    for (const field of ['sales', 'margin', 'cost'] as const) {
      const draft = entry.drafts?.[field];
      if (draft === undefined) continue;
      if (typeof draft !== 'string' || draft.length > 80 || (draft.trim() !== '' && parse(draft, field) === null)) {
        throw new Error('Corrige los valores por negocio antes de guardar. Ventas y costos deben ser no negativos; margen entre 0% y 100%.');
      }
      if (entry[field] !== (draft.trim() === '' ? null : Number(draft))) throw new Error('La edición por negocio no coincide con su valor mensual.');
      drafts[field] = draft;
    }
    return { name: entry.name, sales: entry.sales, margin: entry.margin, cost: entry.cost,
      ...(Object.keys(drafts).length ? { drafts } : {}) };
  });
}
