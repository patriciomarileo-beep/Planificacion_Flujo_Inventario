import type { AnnualInventoryPlan } from '../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import type { InventoryReceiptsResponse } from '../../../../lib/menus/flujo-inventario/compartido/inventory-receipts';
import type { CollectionPurchasesResponse } from '../../../../lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';
import type { ScenarioMonth } from '../compartido/projection-model';

type ReceiptMonth = Pick<ScenarioMonth, 'year' | 'month' | 'receipts' | 'receiptsOrigin'>;

// Each receipt is the whole class/month amount, rather than an increment to
// the original purchase. Calendar semesters also apply to automatic receipts.
export function collectionPurchasesFromMonthlyPlan(response: CollectionPurchasesResponse | null, {
  brand, className, year, months, plans, sourcedReceipts = null, classMonths = [],
}: { brand: string; className: string; year: number; months: readonly ReceiptMonth[]; plans: readonly AnnualInventoryPlan[];
  sourcedReceipts?: InventoryReceiptsResponse | null; classMonths?: ReadonlyArray<{ className: string; months: readonly ReceiptMonth[] }> }) {
  if (!response || response.brand !== brand || response.className !== className || response.year !== year) return null;
  const overrides = new Map<string, Map<number, number | null>>();
  const add = (scope: string, rows: readonly ReceiptMonth[], manualOnly = true) => {
    if (!scope || scope.startsWith('__') || (className !== '__TOTAL_BRAND__' && scope !== className)) return;
    for (const row of rows) {
      if (row.year !== year || !Number.isInteger(row.month) || row.month < 1 || row.month > 12
        || (manualOnly && !row.receiptsOrigin.includes('Supuesto manual'))) continue;
      const values = overrides.get(scope) ?? new Map<number, number | null>();
      const manual = row.receiptsOrigin.includes('Supuesto manual');
      values.set(row.month, typeof row.receipts === 'number' && Number.isFinite(row.receipts) && (!manual || row.receipts >= 0) ? row.receipts : null);
      overrides.set(scope, values);
    }
  };
  const source = sourcedReceipts?.brand === brand && sourcedReceipts.className === className ? sourcedReceipts : null;
  const sourceMonths = (rows: NonNullable<typeof source>['months']) => rows.map(row => ({
    year: row.year, month: row.month, receipts: row.value, receiptsOrigin: row.origin,
  }));
  if (source) {
    if (className === '__TOTAL_BRAND__') {
      for (const group of source.classes ?? []) add(group.className, sourceMonths(group.months), false);
    } else add(className, sourceMonths(source.months), false);
  }
  for (const plan of plans) if (plan.brand === brand && plan.year === year) add(plan.className, plan.months);
  if (className === '__TOTAL_BRAND__') for (const group of classMonths) add(group.className, group.months, false);
  // Individual drafts already use the sheet's engine and take priority over storage.
  if (className !== '__TOTAL_BRAND__') add(className, months, false);
  if (!overrides.size) return response;
  const result = structuredClone(response);
  for (const [scope, values] of overrides) for (const [month, value] of values) {
    const season = month <= 6 ? 'INVIERNO' : 'VERANO';
    const normalized = `${season}${year}`;
    let collection = result.collections.find(item => item.collection.toUpperCase().replace(/\s+/g, '') === normalized);
    if (!collection) {
      collection = { collection: `${season} ${year}`, classes: [] };
      result.collections.push(collection);
    }
    // Move the complete receipt to its semester; do not duplicate the
    // original month's purchases in other collections (including older seasons).
    for (const item of result.collections) for (const group of item.classes) {
      if (group.className === scope) for (const point of group.months) if (point.month === month) point.value = 0;
    }
    let group = collection.classes.find(item => item.className === scope);
    if (!group) {
      group = { className: scope, months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, value: 0 })) };
      collection.classes.push(group);
    }
    const point = group.months.find(item => item.month === month);
    if (point) point.value = value;
    else group.months.push({ month, value });
  }
  return result;
}
