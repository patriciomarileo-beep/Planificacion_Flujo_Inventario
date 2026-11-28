import { GTC_ALL, gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { businessPlanTotals, editBusinessDetail } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { BusinessPlanEntry } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { collectionSeason } from './historical-planning-base';
import { allocationWarnings } from './gtc-allocation-model';
import { financialCollection } from './collection-receipts';
import { gtcHistoryKey } from './gtc-history-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { AggregatePlanningReference } from './aggregate-planning-reference';
import type { CollectionPlanningDrafts } from './collection-planning-state';
import type { ExplicitPlanningAmount } from './planning-source-adapter';

export const commercialBusinessNames = (name: string | null): Array<string | null> => name === 'BRICK & LIFE' ? ['BRICK & MORTAR', 'BRICK & LIFE'] : [name];

export type CommercialDistributionMode = 'conservative' | 'signed';
export function collectionCommercialMode(drafts: CollectionPlanningDrafts, scope: {brand:string;className:string;year:number}): CommercialDistributionMode {
  const setting = drafts[gtcHistoryKey({...scope,collection:GTC_ALL,gender:GTC_ALL,type:GTC_ALL})]?.commercialDistributionMode;
  return setting === 'signed' ? 'signed' : 'conservative';
}
export const COMMERCIAL_SHARE_TOLERANCE = 1e-10;
export const COMMERCIAL_TOLERANCE = 0.000001; // One CLP in MM CLP; compare before display rounding.
export const COMMERCIAL_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL';
export interface CommercialCompositionRow {
  year: number; month: number; business: string | null; collection: string | null;
  sales: number | null; records: number; invalidSales: number;
}
export interface CommercialComposition {
  source: 'bigquery'; kind: 'commercial-composition'; table: string; filters: GtcHistoryFilters;
  rows: CommercialCompositionRow[]; sourceModifiedAt: string; expiresAt: string;
  snapshotTime: string; fetchedAt: string; estimatedBytes: number; billedBytes: number;
}
export function isCommercialComposition(raw: unknown, filters: GtcHistoryFilters): raw is CommercialComposition {
  if (!raw || typeof raw !== 'object') return false;
  const body = raw as CommercialComposition;
  return body.source === 'bigquery' && body.kind === 'commercial-composition' && body.table === COMMERCIAL_TABLE
    && Boolean(body.filters) && gtcHistoryKey(body.filters) === gtcHistoryKey(filters)
    && [filters.collection, filters.gender, filters.type].every(value => value === GTC_ALL)
    && Number.isFinite(Date.parse(body.sourceModifiedAt)) && Number.isFinite(Date.parse(body.expiresAt))
    && Array.isArray(body.rows) && body.rows.every(row => row.year === filters.year
      && Number.isInteger(row.month) && row.month >= 1 && row.month <= 12
      && (row.business === null || typeof row.business === 'string') && (row.collection === null || typeof row.collection === 'string')
      && (row.sales === null || finite(row.sales)) && Number.isInteger(row.records) && row.records > 0
      && Number.isInteger(row.invalidSales) && row.invalidSales >= 0 && row.invalidSales <= row.records);
}
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const canonical = (value: string) => {
  const normalized = financialCollection(value);
  const match = /^(INVIERNO|VERANO|COLEGIO)(\d{4})$/.exec(normalized ?? '');
  return match ? match[1] + '-' + match[2] : normalized;
};
/** Same month and movement-year offset preserve anticipatory/residual age, including summer crossing. */
export function commercialTargetCollection(raw: string | null, movementYear: number, planYear: number) {
  const value = canonical(gtcValue(raw));
  const season = value ? collectionSeason(gtcValue(value)) : null;
  return season && !(season.family === 'COLEGIO' && season.year === 2006)
    ? season.family + '-' + (season.year + planYear - movementYear) : null;
}
export interface CommercialAllocation extends BusinessPlanEntry {
  collection: string; share: number | null; origin: string; manual: boolean;
}
export interface CommercialDistributionPoint {
  month: number; name: string | null; sales: number | null; cost: number | null;
  hasNegativeMovements: boolean; shareTotal: number | null;
  allocations: CommercialAllocation[]; residualSales: number | null; residualCost: number | null;
  salesDifference: number | null; costDifference: number | null;
  referenceYear: number | null; referenceVersion: string | null; completeBasis: boolean;
  pendingCollections: string[]; warnings: string[]; status: 'distributed' | 'residual' | 'pending' | 'discrepant';
}
export interface CommercialDistribution {
  mode: CommercialDistributionMode;
  id: string; overridesToken: string; points: CommercialDistributionPoint[];
  monthly: Array<{month: number; sales: number | null; cost: number | null; salesDifference: number | null; costDifference: number | null}>;
}
type ExplicitBusiness = { sales?: ExplicitPlanningAmount; margin?: ExplicitPlanningAmount; cost?: ExplicitPlanningAmount };
/** The original business edit helper is the authority for edited costs and derived margins. */
export function effectiveCommercialEntry(base: BusinessPlanEntry, explicit: ExplicitBusiness): BusinessPlanEntry {
  let result = { ...base };
  for (const field of ['sales', 'margin', 'cost'] as const) {
    const value = explicit[field];
    if (!value || !['manual', 'adoptado'].includes(value.status)) continue;
    // A cost edit already carries its derived margin; do not replay that derived margin as a new edit.
    if (field === 'margin' && value.origin.includes('Margen derivado del costo editado')) continue;
    result = editBusinessDetail([result], result.name, field, value.value === null ? '' : String(value.value))[0];
  }
  return { ...result, margin: businessPlanTotals([result]).margin };
}
function overrides(drafts: CollectionPlanningDrafts, scope: {brand: string; className: string; year: number}) {
  return Object.entries(drafts).flatMap(([key, draft]) => {
    let f: unknown; try { f = JSON.parse(key); } catch { return []; }
    if (!Array.isArray(f) || f.length !== 6 || f[0] !== scope.brand || f[1] !== scope.className || f[5] !== scope.year
      || f[3] !== GTC_ALL || f[4] !== GTC_ALL) return [];
    const collection = canonical(f[2]); if (!collection) return [];
    return Object.entries(draft.months).flatMap(([period, month]) => {
      if (!period.startsWith(scope.year + '-')) return [];
      const state = month.edited ?? month.base;
      return (state?.entries ?? []).flatMap(entry => {
        const origin = state!.origins[JSON.stringify(entry.name)] ?? {};
        const fields: ExplicitBusiness = {};
        for (const field of ['sales', 'margin', 'cost'] as const) if (origin[field])
          fields[field] = { value: entry[field], ...origin[field]! };
        return Object.keys(fields).length ? [{ collection, month: Number(period.split('-')[1]), name: entry.name, fields }] : [];
      });
    });
  }).sort((a,b) => a.month-b.month || String(a.name).localeCompare(String(b.name)) || a.collection.localeCompare(b.collection));
}
export const commercialOverridesToken = (drafts: CollectionPlanningDrafts, scope: {brand: string; className: string; year: number}) => JSON.stringify([collectionCommercialMode(drafts, scope),overrides(drafts, scope)]);

/** Joint ledger. No forecast totals, cost ratios, or stock formulas are calculated here. */
export function distributeCollectionCommercial(aggregate: AggregatePlanningReference, sources: readonly CommercialComposition[], drafts: CollectionPlanningDrafts, mode: CommercialDistributionMode = 'conservative'): CommercialDistribution {
  const decisions = overrides(drafts, aggregate), token = JSON.stringify([mode,decisions]);
  const frames = sources.filter(source => isCommercialComposition(source, source.filters)
    && source.filters.brand === aggregate.brand && source.filters.className === aggregate.className
    && source.filters.year < aggregate.year).sort((a,b) => b.filters.year-a.filters.year);
  const versionsMatch = new Set(frames.map(source => source.sourceModifiedAt)).size <= 1;
  const points: CommercialDistributionPoint[] = [];
  for (let month=1; month<=12; month++) {
    const period = aggregate.year + '-' + month, entries = aggregate.businesses[period] ?? [];
    const rows = aggregate.rows.filter(row => row.year === aggregate.year && row.month === month), totals = businessPlanTotals(entries);
    const validBase = aggregate.ready && !aggregate.error && rows.length === 1 && new Set(entries.map(e => e.name)).size === entries.length;
    for (const entry of entries) {
      const sales = validBase && finite(entry.sales) && finite(totals.sales) && finite(rows[0].sales)
        && Math.abs(totals.sales-rows[0].sales) <= COMMERCIAL_TOLERANCE ? entry.sales : null;
      const cost = validBase && finite(entry.cost) && finite(totals.cost) && finite(rows[0].cost)
        && Math.abs(totals.cost-rows[0].cost) <= COMMERCIAL_TOLERANCE ? entry.cost : null;
      const warnings: string[] = [], allocations: CommercialAllocation[] = [], pendingCollections: string[] = [];
      let hasNegativeMovements = false, shareTotal: number | null = null, invalidReconciliation = false;
      let sourceResidualSales = sales, sourceResidualCost = cost;
      let referenceYear: number | null = null, referenceVersion: string | null = null, completeBasis = false;
      if (!versionsMatch) warnings.push('Versiones históricas incompatibles; actualiza la composición completa.');
      if (sales === null || cost === null) warnings.push('Detalle financiero efectivo V1 pendiente o discrepante frente al total mensual.');
      if (versionsMatch && sales !== null && cost !== null) for (const source of frames) {
        const rawNames = commercialBusinessNames(entry.name);
        const raw = source.rows.filter(row => row.month === month && rawNames.includes(row.business));
        const warned = allocationWarnings(source.filters.year, month);
        if (warned.length) { warnings.push(...warned.map(w => source.filters.year + '/' + month + ': ' + w)); continue; }
        if (!raw.length) { warnings.push(source.filters.year + '/' + month + ': sin filas; se busca otra referencia del mismo mes.'); continue; }
        referenceYear = source.filters.year; referenceVersion = source.sourceModifiedAt;
        const keys = raw.map(r => JSON.stringify([r.business, canonical(gtcValue(r.collection)) ?? r.collection]));
        const ambiguous = entry.name === 'BRICK & LIFE' && (new Set(raw.map(r => r.business)).size > 1
          || entries.some(e => e.name === 'BRICK & MORTAR') && raw.some(r => r.business === 'BRICK & MORTAR'));
        // Integrity failures must not be hidden by choosing another historical year.
        if (ambiguous || new Set(keys).size !== keys.length || raw.some(r => r.invalidSales || !finite(r.sales))) {
          warnings.push(source.filters.year + '/' + month + ': composición ambigua, repetida o inválida; requiere revisar integridad. Importe en residual.'); break;
        }
        // Reject the whole composition, keeping returns and its denominator intact.
        // An older complete frame may still be eligible for this business/month.
        if (mode !== 'signed' && raw.some(r => r.sales! < 0)) {
          warnings.push(source.filters.year + '/' + month + ': referencia no elegible por ventas netas negativas (movimientos comerciales negativos); no se recortan ni promedian. Se busca otro año.'); continue;
        }
        const denominator = raw.reduce((sum,r) => sum + r.sales!,0);
        if (!finite(denominator)) { warnings.push('Denominador histórico inválido; requiere revisar integridad. Importe en residual.'); break; }
        if (denominator <= 0) { warnings.push(source.filters.year + '/' + month + ': denominador histórico no positivo; se busca otro año sin inventar participaciones.'); continue; }
        const referenceSelection = warnings.length
          ? 'Referencia alternativa elegible. Motivo: ' + warnings.join(' ')
          : 'Referencia principal elegible.';
        const shares = raw.map(row => row.sales! / denominator);
        const signedSales = shares.map(share => sales * share), signedCosts = shares.map(share => cost * share);
        shareTotal = shares.reduce((sum,share) => sum + share,0);
        if (shares.some(share => !finite(share)) || signedSales.some(value => !finite(value)) || signedCosts.some(value => !finite(value))
          || Math.abs(shareTotal-1)>COMMERCIAL_SHARE_TOLERANCE
          || Math.abs(signedSales.reduce((sum,value)=>sum+value,0)-sales)>COMMERCIAL_TOLERANCE
          || Math.abs(signedCosts.reduce((sum,value)=>sum+value,0)-cost)>COMMERCIAL_TOLERANCE) {
          invalidReconciliation = true; warnings.push('La composición no concilia algebraicamente; distribución bloqueada.'); break;
        }
        hasNegativeMovements = raw.some(row=>row.sales!<0);
        sourceResidualSales = 0; sourceResidualCost = 0;
        completeBasis = true;
        for (const row of raw) {
          const collection = commercialTargetCollection(row.collection, source.filters.year, aggregate.year);
          if (!collection) { sourceResidualSales += sales * row.sales! / denominator; sourceResidualCost += cost * row.sales! / denominator; completeBasis = false; warnings.push('Sin correspondencia: ' + (row.collection ?? 'Sin clasificar') + '; conserva residual.'); continue; }
          const share = row.sales! / denominator;
          allocations.push({collection,name:entry.name,sales:sales*share,cost:cost*share,margin:businessPlanTotals([{...entry,sales:sales*share,cost:cost*share}]).margin,share,manual:false,
            origin:(mode==='signed'?'Distribución experimental con signos desde V1. Movimientos comerciales negativos históricos: '+(hasNegativeMovements?'sí':'no')+'. '+(share>1?'Participación superior al 100%, conservada con su contrapartida negativa. ':share<0?'Asignación negativa derivada, no es una devolución confirmada. ':''):'Distribuido desde V1. ')+'Total efectivo ' + aggregate.origin + '; escenario ' + aggregate.scenario
              + '; versión ' + aggregate.sourceVersion + '. Origen venta: ' + (rows[0].salesOrigin??aggregate.origin)
              + '; origen costo: ' + (rows[0].costOrigin??aggregate.origin) + '. Referencia ' + month + '/' + source.filters.year
              + '. ' + referenceSelection + ' ' + row.collection + ' → ' + collection + '; NEGOCIO ' + row.business + '; participación ' + share*100
              + '%. Hipótesis: ventas y costo efectivo comparten ponderación; no es margen observado por Colección.'});
        }
        break;
      }
      // Keep explicit edits, with the same original business rules used by the worksheet.
      const ownDecisions = decisions.filter(d => d.month === month && d.name === entry.name);
      for (const decision of ownDecisions) {
        const matching = ownDecisions.filter(d => d.collection === decision.collection);
        const index = allocations.findIndex(a => a.collection === decision.collection), original = allocations[index];
        if (index >= 0) allocations.splice(index,1);
        if (matching.length !== 1) { pendingCollections.push(decision.collection); warnings.push('Ediciones de alias de Colección incompatibles; no se duplican.'); continue; }
        const actual = effectiveCommercialEntry(original ?? {name:entry.name,sales:completeBasis?0:null,cost:completeBasis?0:null,margin:entry.margin},decision.fields);
        if (!finite(actual.sales) || !finite(actual.cost)) pendingCollections.push(decision.collection);
        allocations.push({...actual,collection:decision.collection,share:original?.share??null,manual:true,
          origin:'Edición o adopción de Colección conservada con prioridad. No modifica las demás asignaciones.'});
      }
      const balance = (field: 'sales'|'cost', total: number|null) => {
        if (total === null || allocations.some(a=>!finite(a[field]))) return {residual:null,difference:null};
        const assigned = allocations.reduce((sum,a) => sum + a[field]!,0), remaining = total-assigned;
        if (mode === 'signed') {
          // Only unmapped source components may establish a negative residual.
          // Manual excesses cannot create a new compensating negative residual.
          const expected = (field === 'sales' ? sourceResidualSales : sourceResidualCost) ?? 0, sign = total < 0 ? -1 : 1;
          const fits = remaining * sign >= Math.min(0,expected * sign)-COMMERCIAL_TOLERANCE;
          const residual = fits ? remaining : expected * sign < 0 ? expected : 0;
          return {residual,difference:total-assigned-residual};
        }
        // Negative source conventions remain negative. An excess never becomes a compensating residual.
        const fits = total >= 0 ? assigned >= -COMMERCIAL_TOLERANCE && remaining >= -COMMERCIAL_TOLERANCE
          : assigned <= COMMERCIAL_TOLERANCE && remaining <= COMMERCIAL_TOLERANCE;
        const residual = fits ? total >= 0 ? Math.max(0, remaining) : Math.min(0, remaining) : 0;
        return {residual,difference:total-assigned-residual};
      };
      const s = balance('sales',sales), c = balance('cost',cost);
      const discrepancy = invalidReconciliation || s.difference !== null && Math.abs(s.difference)>COMMERCIAL_TOLERANCE
        || c.difference !== null && Math.abs(c.difference)>COMMERCIAL_TOLERANCE;
      if (discrepancy) warnings.push('Asignaciones discrepantes frente a V1; no se alteran otras colecciones ni se compensa con residual artificial.');
      points.push({month,name:entry.name,sales,cost,hasNegativeMovements,shareTotal,allocations,residualSales:s.residual,residualCost:c.residual,
        salesDifference:s.difference,costDifference:c.difference,referenceYear,referenceVersion,completeBasis,pendingCollections,
        warnings:[...new Set(warnings)],status:discrepancy?'discrepant':sales===null||cost===null||pendingCollections.length?'pending':completeBasis?'distributed':'residual'});
    }
  }
  const monthly = Array.from({length:12},(_,i) => {
    const month = i+1, rows = points.filter(p => p.month===month);
    const sum = (field:'sales'|'cost'|'salesDifference'|'costDifference') => rows.length && rows.every(r=>finite(r[field]))?rows.reduce((s,r)=>s+r[field]!,0):null;
    return {month,sales:sum('sales'),cost:sum('cost'),salesDifference:sum('salesDifference'),costDifference:sum('costDifference')};
  });
  return {mode,id:JSON.stringify([mode,aggregate.brand,aggregate.className,aggregate.year,aggregate.scenario,aggregate.sourceVersion,aggregate.origin,
    aggregate.businesses,aggregate.rows.map(r=>[r.month,r.sales,r.cost]),frames.map(f=>[f.filters.year,f.sourceModifiedAt,f.rows]),token]),overridesToken:token,points,monthly};
}
export function selectedCommercialAllocation(distribution: CommercialDistribution, collection: string, month: number, name: string|null) {
  const key = canonical(collection), point = distribution.points.find(p=>p.month===month&&p.name===name);
  const item = point?.allocations.find(a=>a.collection===key);
  if (!point || !key) return {point,item:undefined,sales:null,cost:null};
  if(point.pendingCollections.includes(key))return {point,item,sales:item?.sales??null,cost:item?.cost??null};
  const zero = point.completeBasis && collectionSeason(collection) !== null;
  return {point,item,sales:item?.sales??(zero?0:null),cost:item?.cost??(zero?0:null)};
}
