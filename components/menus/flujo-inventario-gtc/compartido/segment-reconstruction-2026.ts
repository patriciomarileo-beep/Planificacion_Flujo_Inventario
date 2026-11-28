import { commercialBusinessNames } from './commercial-distribution';
import { allocationWarnings } from './gtc-allocation-model';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcHistoryFilters } from './gtc-history-model';
import { calculatePlanningFinancialDays } from './planning-financial-days';

export type ReconstructionScope = GtcHistoryFilters;
export interface SegmentCommercial {
  business?: string | null;
  year: number; month: number; collection: string | null; gender: string | null; type: string | null;
  sales: number | null; cost: number | null; units: number | null; records: number;
  invalidSales: number; invalidCost: number; invalidUnits: number;
}
export interface SegmentFinancial {
  year: number; month: number; collection: string | null; opening: number | null; closing: number | null;
  receipts: number | null; cost: number | null; adjustments: number | null; sales: number | null;
}
export interface SegmentOriginal {
  year: number; month: number; collection: string | null; closing: number | null; records: number; invalid: number; invalidDates: number; dates: string[];
}
export interface SegmentReceipt {
  /** Older in-memory extracts omit year and contain current-year receipts only. */
  coverage?: 'complete' | 'partial' | 'unknown';
  year?: number; month: number; collection: string | null; total: number | null; candidate: Record<string, number>;
  pending: number | null; records: number; eligibleRecords: number; conversionRows: number;
}
export interface SegmentToolbox {
  business?: string | null;
  scenario: string; month: number; origin: string; execution: string; latestExecution: string;
  sales: number | null; cost: number | null; records: number; invalid: number;
}
export interface SegmentSaved {
  month: number; opening: number | null; closing: number | null; sales: number | null; cost: number | null;
  receipts: number | null; adjustments: number | null; id: string; version: string;
}
export interface SegmentSource {
  table: string; version: string; detailEstimatedBytes?: number; estimatedBytes?: number; processedBytes?: number; billedBytes?: number; jobId?: string;
}
export interface SegmentReconstructionData {
  /** Set only by an explicit, isolated Collection recovery request. */
  savedPlanRequested?: boolean;
  schemaVersion?: 2; source: 'bigquery'; kind: 'reconstruction-2026'; brand: string; className: string; year: 2026;
  fetchedAt: string; expiresAt: string; sources: Record<string, SegmentSource>; errors: Record<string, string>;
  notices?: Record<string, string>; commercialBusinesses?: SegmentCommercial[];
  commercial: SegmentCommercial[]; financial: SegmentFinancial[]; original: SegmentOriginal[];
  receipts: SegmentReceipt[]; toolbox: SegmentToolbox[]; plan: SegmentSaved[];
}
export interface SegmentLocalOverride { sales?: number | null; cost?: number | null; receipts?: number | null; adjustments?: number | null }
export type ReconstructionScenario = 'base' | 'retrospective-2026';
export interface ReconstructionOptions {
  scenarioMode?: ReconstructionScenario;
  futurePlanMode?: 'automatic' | 'saved';
  seasonalReceiptZero?: boolean;
  futureAdjustmentMethod?: 'zero' | 'pending';
  adjustmentMethod?: 'pending' | 'opening';
  futureWeightMethod?: 'net' | 'positive';
  recoverContinuity?: boolean;
  local?: { opening?: number | null; openingMonth?: number; openings?: Record<number, number | null>; months?: Record<number, SegmentLocalOverride> };
  firstMonth: number; lastMonth: number; retrospective: boolean;
  receiptMethod: 'reference' | 'candidate' | 'pending'; allowFinancialZero: boolean; signedFlows: boolean; acceptZeroAdjustment: boolean;
}
export const DEFAULT_RECONSTRUCTION_OPTIONS: ReconstructionOptions = {
  firstMonth: 3, lastMonth: 8, retrospective: false, receiptMethod: 'reference', allowFinancialZero: false, signedFlows: false, acceptZeroAdjustment: false,
};
/** Explicit planning defaults; legacy operational-only options remain available for comparison. */
export const COMPLETE_RECONSTRUCTION_OPTIONS: ReconstructionOptions = {
  ...DEFAULT_RECONSTRUCTION_OPTIONS, seasonalReceiptZero: true, futurePlanMode: 'automatic', futureAdjustmentMethod: 'zero', adjustmentMethod: 'opening', futureWeightMethod: 'positive', allowFinancialZero: true,
};
export const SEGMENT_TOLERANCE = 0.000001; // MM CLP: one peso.
export const finiteSegmentAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const collectionIdentity = (value: string | null) => value === null ? null : value.trim().toUpperCase().replace(/[-\s]/g, '');
const decode = (value: string): string | null => JSON.parse(value) as string | null;
const identity = (collection: string | null, gender: string | null, type: string | null) => JSON.stringify([collectionIdentity(collection), gender, type]);
const sum = (values: readonly (number | null | undefined)[]): number | null =>
  values.length && values.every(finiteSegmentAmount) ? values.reduce<number>((s, v) => s + v!, 0) : null;
const season = (value: string | null) => /^(INVIERNO|VERANO|COLEGIO)(\d{4})$/.exec(collectionIdentity(value) ?? '');
export function is2026SegmentReconstruction(scope: ReconstructionScope): boolean {
  return scope.year === 2026 && Boolean(scope.brand && scope.className) && !scope.className.startsWith('__')
    && [scope.collection, scope.gender, scope.type].every(v => v !== GTC_ALL);
}
/** A saved scenario is optional and only used after explicit selection. */
export function hasCompatibleSegmentPlan(data: SegmentReconstructionData): boolean {
  return !data.errors.plan && data.plan.length === 12
    && data.plan.every(r => Number.isInteger(r.month) && r.month >= 1 && r.month <= 12 && r.id && Number.isFinite(Date.parse(r.version))
      && [r.receipts,r.adjustments].every(v => v === null || finiteSegmentAmount(v)))
    && new Set(data.plan.map(r => r.month)).size === 12
    && new Set(data.plan.map(r => JSON.stringify([r.id,r.version]))).size === 1;
}
export interface SegmentReceiptDecision {
  value: number | null; kind: 'observed' | 'observed-partial' | 'historical' | 'seasonal-zero' | 'pending'; origin: string;
  seasonal?: {
    policy: 'two-completed-receipt-cycles-v1'; sourceVersion: string; financialVersion: string;
    coverage: 'historical-period-activity-not-certified-complete'; provisionalReconstruction: boolean;
    seasons: Array<{ year: number; collection: string; activeMonths: number[]; lastReceiptMonth: number; periodRecords: number }>;
  };
}
/** One receipt decision for the local 2026 simulation. A seasonal zero is a
 * prototype assumption, never certification of absent physical movements.
 * Two closed homologous cycles must have positive receipts in multiple months,
 * no same-cohort receipt at/after the target month, and source activity in that
 * calendar month. Other cohorts establish period availability only.
 */
export function automaticSegmentReceipt(data: SegmentReconstructionData, scope: ReconstructionScope, month: number,
  allowSeasonalZero = false): SegmentReceiptDecision {
  const target=season(decode(scope.collection));
  const unavailable=(reason:string):SegmentReceiptDecision=>({value:null,kind:'pending',origin:'PENDIENTE · '+reason});
  const source=data.sources.receipts;
  if(!is2026SegmentReconstruction(scope)||data.brand!==scope.brand||data.className!==scope.className||data.year!==2026
    ||!Number.isInteger(month)||month<10||month>12)return unavailable('Identidad o período incompatible para proyectar recepciones.');
  if(data.errors.receipts||source?.table!=='forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_REPORTE_ACUMULATIVO'
    ||!Number.isFinite(Date.parse(source?.version??'')))return unavailable('Fuente de recepciones no disponible o versión no verificable.');
  const current=data.receipts.filter(r=>(r.year??2026)===2026&&r.month===month
    &&collectionIdentity(r.collection)===collectionIdentity(decode(scope.collection)));
  if(current.length) {
    const value=sum(current.map(r=>r.total));
    if(!finiteSegmentAmount(value)||current.some(r=>!Number.isInteger(r.records)||r.records<=0))
      return unavailable('Recepción observada inválida o incompleta; no se sustituye por referencia ni cero supuesto.');
    const complete=current.every(r=>r.coverage==='complete');
    return {value,kind:complete?'observed':'observed-partial',origin:'INGRESO HISTÓRICO · Colección completa en el conjunto consultado. '
      +(value===0?'Cero registrado en la fuente; no implica ausencia de transacciones. ':'Importe observado en la fuente. ')
      +(complete?'Cobertura mensual respaldada. ':'Observado parcial: cobertura mensual no certificada; no se supone cero para movimientos no recuperados. ')
      +'TB_REPORTE_ACUMULATIVO · versión '+source.version};
  }
  if(!target||!['INVIERNO','VERANO'].includes(target[1]))return unavailable('Colección sin equivalencia de recepciones definida.');
  const reviewed:string[]=[];
  let hasRejectedReference=false;
  for(const year of [2025,2024]) {
    const collection=target[1]+(Number(target[2])-(2026-year));
    const rows=data.receipts.filter(r=>r.year===year&&r.month===month&&collectionIdentity(r.collection)===collection);
    if(!rows.length){reviewed.push(collection+' / '+month+'/'+year+': sin registros');continue;}
    const value=sum(rows.map(r=>r.total));
    const warnings=allocationWarnings(year,month);
    if(warnings.length||rows.some(r=>!Number.isInteger(r.records)||r.records<=0)||!finiteSegmentAmount(value)||value<0) {
      hasRejectedReference=true;
      reviewed.push(collection+' / '+month+'/'+year+': referencia no elegible'+(warnings.length?' por advertencias de calidad':' por importes o evidencia inválidos'));continue;
    }
    return {value,kind:'historical',origin:'ESTIMADO · Referencia histórica mensual de ingresos: '+collection+' · '+month+'/'+year
      +' → '+month+'/2026; último mes homólogo elegible, sin factor de crecimiento. TB_REPORTE_ACUMULATIVO · versión '+source.version
      +'. Total de Colección '+value+' MM$. No es recepción futura observada.'+(reviewed.length?' Candidatos anteriores: '+reviewed.join('; '):'')};
  }
  const noReference='Sin referencia histórica mensual compatible de recepciones. '+reviewed.join('; ')+'. Ausencia no equivale a cero.';
  if(!allowSeasonalZero)return unavailable(noReference);
  if(hasRejectedReference)return unavailable(noReference+' Una referencia rechazada no se convierte en cero estacional.');
  const financialSource=data.sources.financial;
  if(['financial','original','commercial'].some(k=>Boolean(data.errors[k]))
    ||financialSource?.table!=='forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO'
    ||!Number.isFinite(Date.parse(financialSource?.version??'')))
    return unavailable(noReference+' Fuentes necesarias no disponibles para evaluar contradicciones del supuesto.');
  const financial=data.financial.filter(r=>r.year===2026&&r.month===month
    &&collectionIdentity(r.collection)===collectionIdentity(decode(scope.collection)));
  if(financial.length>1||financial.some(r=>!finiteSegmentAmount(r.receipts)||r.receipts!==0))
    return unavailable(noReference+' Hay un ingreso financiero específico distinto de cero, ambiguo o no verificable; no se sustituye por un supuesto.');
  const availableAt=Math.min(Date.parse(source.version),Date.parse(data.fetchedAt));
  if(!Number.isFinite(availableAt)||Date.parse(source.version)>Date.parse(data.fetchedAt))
    return unavailable(noReference+' Fecha de extracción o versión histórica incompatible.');
  const seasons:NonNullable<SegmentReceiptDecision['seasonal']>['seasons']=[];
  const validRow=(r:SegmentReceipt)=>Number.isInteger(r.month)&&r.month>=1&&r.month<=12
    &&Number.isInteger(r.records)&&r.records>0&&finiteSegmentAmount(r.total)&&r.total>=0;
  for(const year of [2025,2024]) {
    if(availableAt<Date.UTC(year+1,0,1))
      return unavailable(noReference+' La versión no respalda un ciclo histórico cerrado de '+year+'.');
    const collection=target[1]+(Number(target[2])-(2026-year));
    const cycle=data.receipts.filter(r=>r.year===year&&collectionIdentity(r.collection)===collection);
    const activeMonths=[...new Set(cycle.filter(r=>finiteSegmentAmount(r.total)&&r.total>0).map(r=>r.month))].sort((a,b)=>a-b);
    const period=data.receipts.filter(r=>r.year===year&&r.month===month);
    if(!cycle.length||cycle.some(r=>!validRow(r))||new Set(cycle.map(r=>r.month)).size!==cycle.length||activeMonths.length<2)
      return unavailable(noReference+' Actividad histórica insuficiente o no verificable en '+collection+' / '+year+'.');
    const lastReceiptMonth=activeMonths[activeMonths.length-1];
    if(cycle.some(r=>r.month>=month)||lastReceiptMonth>=month)
      return unavailable(noReference+' El mes no está después del tramo de recepciones de '+collection+' / '+year+'.');
    if(!period.length||period.some(r=>!validRow(r))||!period.some(r=>r.total!>0))
      return unavailable(noReference+' Sin evidencia de disponibilidad del período '+month+'/'+year+' en la fuente de recepciones.');
    seasons.push({year,collection,activeMonths,lastReceiptMonth,periodRecords:period.reduce((s,r)=>s+r.records,0)});
  }
  const provisionalReconstruction=Date.UTC(2026,month,1)<=Date.parse(data.fetchedAt);
  return {value:0,kind:'seasonal-zero',seasonal:{policy:'two-completed-receipt-cycles-v1',sourceVersion:source.version,
    financialVersion:financialSource.version,coverage:'historical-period-activity-not-certified-complete',provisionalReconstruction,seasons},
    origin:'0 MM$ de Colección · Supuesto estacional de planificación'+(provisionalReconstruction?' y supuesto provisional de reconstrucción de un mes pasado':'')
      +'. Las temporadas comparables no presentan recepciones registradas para este mes, posterior a su tramo de recepciones. '
      +seasons.map(s=>s.collection+' / '+s.year+': actividad en meses '+s.activeMonths.join(', ')+', última recepción en '+s.lastReceiptMonth
        +'; disponibilidad del período '+month+'/'+s.year+' respaldada por '+s.periodRecords+' registros de otras Colecciones').join('. ')
      +'. Evidencia de disponibilidad histórica, no de cobertura completa ni de cero real certificado. Fuente actualizada '+source.version
      +'; no acredita ausencia de recepciones reales posteriores. Control financiero '+financialSource.version
      +'. Supuesto inicial editable de la simulación local del prototipo; no es una regla financiera oficial. Puedes modificarlo.'};
}


export interface SegmentWeights {
  collectionReference?: { collection: string | null; year: number; treatment?: SegmentWeights['treatment'] };
  treatment?: { positiveCost: number; negativeCost: number; netCost: number; negativeSegments: number };
  year?: number; valid: boolean; reference: string; retrospective: boolean; reason: string;
  weights: Array<{ collection: string | null; gender: string | null; type: string | null; share: number }>;
}
function weights(rows: SegmentCommercial[], reference: string, retrospective = false, signed = false, positive = false): SegmentWeights {
  const grouped = new Map<string, { collection: string | null; gender: string | null; type: string | null; cost: number }>();
  const fail = (reason: string): SegmentWeights => ({ valid: false, reference, retrospective, reason, weights: [] });
  if (!rows.length) return fail('Sin movimientos comparables.');
  if (rows.some(r => r.invalidCost || !finiteSegmentAmount(r.cost))) return fail('Referencia con costos inválidos.');
  for (const row of rows) {
    const key = identity(row.collection, row.gender, row.type);
    const previous = grouped.get(key) ?? { collection: row.collection, gender: row.gender, type: row.type, cost: 0 };
    previous.cost += row.cost!; grouped.set(key, previous);
  }
  const values = [...grouped.values()];
  const netCost = values.reduce((s, r) => s + r.cost, 0);
  const positiveCost = values.filter(r => r.cost > 0).reduce((s, r) => s + r.cost, 0);
  const negativeCost = values.filter(r => r.cost < 0).reduce((s, r) => s + r.cost, 0);
  const denominator = positive ? positiveCost : netCost;
  if (positive && (!Number.isFinite(netCost) || netCost <= SEGMENT_TOLERANCE)) return fail('Mix positivo rechazado: costo neto total no positivo; devoluciones dominantes.');
  if (!Number.isFinite(denominator) || denominator <= SEGMENT_TOLERANCE) return fail('Denominador neto no positivo o insuficiente.');
  if (!positive && !signed && [...grouped.values()].some(r => r.cost < 0)) return fail('Participaciones negativas: referencia conservadora rechazada.');
  const result = [...grouped.values()].map(({ cost, ...row }) => ({ ...row, share: positive && cost <= 0 ? 0 : cost / denominator }));
  if (result.some(r => !Number.isFinite(r.share)) || Math.abs(result.reduce((s, r) => s + r.share, 0) - 1) > 1e-10) return fail('La composición no conserva el total.');
  return { valid: true, reference, retrospective,
    ...(positive ? { treatment: { positiveCost, negativeCost, netCost, negativeSegments: values.filter(r => r.cost < 0).length } } : {}),
    reason: positive ? 'Mix de costos netos positivos por segmento. Componentes negativos conservados en el detalle, excluidos solo del ponderador; no modifica movimientos reales.' : signed ? 'Ponderaciones netas con signo; hipótesis experimental.' : 'Participación por costo neto; no representa stock observado.', weights: result };
}
const warned = (year: number, month: number) => year === 2025 && month === 12 || year === 2026 && month === 9;
export function openingSegmentWeights(data: SegmentReconstructionData, scope: ReconstructionScope, options: ReconstructionOptions): SegmentWeights {
  if (options.scenarioMode === 'retrospective-2026') return retrospectiveOpeningWeights(data, scope);
  const target = decode(scope.collection), targetSeason = season(target);
  let last: SegmentWeights = { valid: false, reference: '', retrospective: false, reason: 'Identidad o período de referencia insuficiente.', weights: [] };
  if (!targetSeason || !Number.isInteger(options.firstMonth) || !Number.isInteger(options.lastMonth)
    || options.firstMonth < 1 || options.lastMonth > 12 || options.firstMonth > options.lastMonth) return last;
  for (const year of [2025, 2024]) {
    const donor = targetSeason[1] + (Number(targetSeason[2]) - (2026 - year));
    const candidates = Number(targetSeason[2]) < 2026 ? [target, donor] : [donor];
    for (const collection of [...new Set(candidates)]) {
      const rows = data.commercial.filter(r => r.year === year && r.month >= options.firstMonth && r.month <= options.lastMonth
        && collectionIdentity(r.collection) === collectionIdentity(collection));
      if (rows.some(r => warned(year, r.month))) { last = { ...last, reason: 'Período de referencia advertido; no se utiliza automáticamente.' }; continue; }
      last = weights(rows, String(collection) + ' · ' + options.firstMonth + '–' + options.lastMonth + '/' + year);
      if (last.valid) return last;
    }
  }
  if (options.retrospective) {
    const rows = data.commercial.filter(r => r.year === 2026 && r.month >= options.firstMonth && r.month <= options.lastMonth
      && collectionIdentity(r.collection) === collectionIdentity(target));
    if (!rows.some(r => warned(2026, r.month))) return weights(rows, 'Reconstrucción retrospectiva · ' + options.firstMonth + '–' + options.lastMonth + '/2026', true);
  }
  return last;
}
export function forecastSegmentWeights(data: SegmentReconstructionData, month: number, signed: boolean, positive = false): SegmentWeights {
  let last: SegmentWeights = { valid: false, reference: '', retrospective: false, reason: 'Sin referencia mensual elegible.', weights: [] };
  for (const year of [2025, 2024]) {
    if (warned(year, month)) continue;
    const rows = data.commercial.filter(r => r.year === year && r.month === month).map(r => {
      const s = season(r.collection);
      return { ...r, collection: s ? s[1] + (Number(s[2]) + 2026 - year) : r.collection };
    });
    // Unknown collection identities remain pending; the denominator includes them.
    last = weights(rows, 'Composición completa · ' + month + '/' + year + ' → ' + month + '/2026', false, signed, positive);
    if (last.valid) return { ...last, year };
  }
  return last;
}
/** Validate the whole queried Collection window, retaining unclassified costs in its denominator. */
function retrospectiveOpeningWeights(data: SegmentReconstructionData, scope: ReconstructionScope): SegmentWeights {
  const reference = 'EXPERIMENTAL · Composición observada conjunta · 1–9/2026';
  const fail = (reason: string): SegmentWeights => ({valid:false, reference, retrospective:true, year:2026, reason, weights:[]});
  const source = data.sources.commercial, version = Date.parse(source?.version ?? '');
  if (!is2026SegmentReconstruction(scope) || data.brand !== scope.brand || data.className !== scope.className || data.year !== 2026)
    return fail('Identidad incompatible con la alternativa retrospectiva 2026.');
  if (data.errors.commercial || source?.table !== COMMERCIAL_REFERENCE_TABLE || !Number.isFinite(version)
    || version < Date.UTC(2026,9,1) || !Number.isFinite(Date.parse(data.fetchedAt)) || Date.parse(data.fetchedAt) < version)
    return fail('Fuente comercial no verificable o anterior al cierre de la ventana enero–septiembre.');
  const collection = collectionIdentity(decode(scope.collection));
  const rows = data.commercial.filter(r => r.year === 2026 && r.month >= 1 && r.month <= 9 && collectionIdentity(r.collection) === collection);
  const missingMonths = Array.from({length:9},(_,i)=>i+1).filter(month => !rows.some(r => r.month === month));
  if (missingMonths.length) return fail('Ventana de Colección incompleta; sin registros consultados en meses '+missingMonths.join(', ')+'. No se suponen costos cero.');
  const rowKey = (r:SegmentCommercial) => JSON.stringify([r.month,collectionIdentity(r.collection),r.gender,r.type]);
  if (rows.some(r => !Number.isInteger(r.records) || r.records <= 0) || new Set(rows.map(rowKey)).size !== rows.length)
    return fail('Agregados comerciales repetidos o cobertura de registros inválida.');
  if (data.errors.commercialBusiness) return fail('Detalle comercial por negocio informa un error; no se certifica la composición alternativa.');
  const businesses = data.commercialBusinesses?.filter(r => r.year === 2026 && r.month >= 1 && r.month <= 9 && collectionIdentity(r.collection) === collection);
  if (businesses?.length) {
    if (data.sources.commercialBusiness?.version !== source.version) return fail('Detalle por negocio de otra versión comercial.');
    const keys = businesses.map(r => JSON.stringify([rowKey(r),r.business]));
    if (new Set(keys).size !== keys.length || businesses.some(r => r.business === undefined || r.invalidCost || !finiteSegmentAmount(r.cost) || !Number.isInteger(r.records) || r.records <= 0))
      return fail('Detalle comercial por negocio repetido o inválido.');
    if (businesses.some(r => !rows.some(a => rowKey(a) === rowKey(r))) || rows.some(r => {
      const detail = businesses.filter(b => rowKey(b) === rowKey(r)), cost = sum(detail.map(b => b.cost));
      return cost === null || !finiteSegmentAmount(r.cost) || Math.abs(cost-r.cost)>SEGMENT_TOLERANCE || detail.reduce((n,b)=>n+b.records,0)!==r.records;
    })) return fail('El detalle por negocio no conserva costos o registros del conjunto comparable.');
  }
  const result = weights(rows, reference, true);
  const warnings = [...new Set(rows.flatMap(r => allocationWarnings(r.year,r.month)))];
  return {...result,year:2026,reason:result.reason+' Estimación retrospectiva experimental: utiliza información posterior a enero, no stock observado. '
    +'Los nueve meses tienen registros de Colección en el conjunto consultado; no se certifican ceros de segmentos ausentes. '
    +(businesses?.length?'Costos y registros contrastados con el detalle por negocio. ':'Sin contraste independiente por negocio disponible. ')
    + (warnings.length?'Advertencia general conservada: '+warnings.join(' ')+' Su uso aquí es experimental y explícito; no modifica la propuesta automática base ni certifica inventario físico.':'')};
}

/** Same policy for the engine and provenance. Base calls keep the original forecast unchanged. */
export function scenarioForecastSegmentWeights(data: SegmentReconstructionData, scope: ReconstructionScope, options: ReconstructionOptions, month: number): SegmentWeights {
  const positive = options.futureWeightMethod === 'positive' && !options.signedFlows;
  const preferred = forecastSegmentWeights(data,month,options.signedFlows,positive);
  if (options.scenarioMode !== 'retrospective-2026' || !is2026SegmentReconstruction(scope) || month < 10 || month > 12) return preferred;
  if (data.errors.commercial || data.sources.commercial?.table !== COMMERCIAL_REFERENCE_TABLE || !Number.isFinite(Date.parse(data.sources.commercial?.version ?? '')))
    return {...preferred,valid:false,weights:[],reason:'Fuente comercial no verificable para el respaldo experimental.'};
  const key = collectionIdentity(decode(scope.collection));
  // Observed Collection movements never receive an alternative forecast allocation.
  if (data.commercial.some(r => r.year === 2026 && r.month === month && collectionIdentity(r.collection) === key)) return preferred;
  if (!preferred.valid) return preferred;
  const own = preferred.weights.filter(w => collectionIdentity(w.collection) === key);
  const collectionShare = own.reduce((n,w)=>n+w.share,0);
  const segmentKey = (r:{gender:string|null;type:string|null}) => JSON.stringify([r.gender,r.type]);
  const current = [...new Set(data.commercial.filter(r => r.year === 2026 && r.month <= 9 && collectionIdentity(r.collection) === key
    && r.gender !== null && r.type !== null).map(segmentKey))];
  const covered = current.filter(id => own.some(w => segmentKey(w) === id));
  if (!current.length || covered.length === current.length || collectionShare <= 0 || own.some(w => w.share < 0)) return preferred;
  for (const year of [2025,2024].filter(year => year < (preferred.year ?? 2025) && !warned(year,month))) {
    const sourceRows = data.commercial.filter(r=>r.year===year&&r.month===month);
    const signatures = sourceRows.map(r=>JSON.stringify([collectionIdentity(r.collection),r.gender,r.type]));
    if (sourceRows.some(r=>!Number.isInteger(r.records)||r.records<=0) || new Set(signatures).size!==signatures.length) continue;
    const ownRows = sourceRows.filter(r=>{
      const parsed=season(r.collection);
      const mapped=parsed?parsed[1]+(Number(parsed[2])+2026-year):r.collection;
      return collectionIdentity(mapped)===key;
    });
    const ownCost=sum(ownRows.map(r=>r.cost));
    if (ownCost===null||ownCost<=SEGMENT_TOLERANCE) continue;
    const candidate = forecastSegmentWeights({...data,commercial:data.commercial.filter(r=>r.year===year)},month,options.signedFlows,positive);
    const linked = candidate.weights.filter(w => collectionIdentity(w.collection) === key), denominator = linked.reduce((n,w)=>n+w.share,0);
    const nextCovered = current.filter(id => linked.some(w => segmentKey(w) === id));
    if (!candidate.valid || denominator <= 0 || linked.some(w => w.share < 0)
      || nextCovered.length <= covered.length || covered.some(id => !nextCovered.includes(id))) continue;
    const nextWeights = [...preferred.weights.filter(w => collectionIdentity(w.collection) !== key),
      ...linked.map(w => ({...w,share:collectionShare*w.share/denominator}))];
    if (Math.abs(nextWeights.reduce((n,w)=>n+w.share,0)-1)>1e-10) continue;
    return {...preferred,weights:nextWeights,collectionReference:{collection:key,year,treatment:weights(ownRows,candidate.reference,false,options.signedFlows,positive).treatment},
      reference:preferred.reference+' · EXPERIMENTAL · Respaldo conjunto de Colección '+decode(scope.collection)+' desde '+candidate.reference
        +'; agregado de Colección conservado; '+nextCovered.length+'/'+current.length+' segmentos actuales con referencia.',
      reason:'Composición mensual completa de Colección reemplazada conjuntamente, sin añadir porcentajes. Se conserva el agregado y el resto de Colecciones. '
        +'Las identidades históricas sin representación actual conservan su peso; los segmentos sin referencia siguen pendientes. '+candidate.reason};
  }
  return preferred;
}

/** The approved equivalence applies only to the planned year's winter/summer collection. */
export function equivalentCollectionReference(collection: string | null, plannedYear: number): string | null {
  const parsed = season(collection);
  if (!parsed || !['INVIERNO', 'VERANO'].includes(parsed[1]) || Number(parsed[2]) !== plannedYear) return null;
  return parsed[1] + '-' + (plannedYear - 1);
}

export interface EquivalentReferenceQuality {
  status: 'usable' | 'usable-with-warning' | 'inconsistent' | 'indeterminate';
  warnings: string[];
  reason: string;
  sourceVersion: string | null;
  evidence: string | null;
}
const COMMERCIAL_REFERENCE_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL';
// H15.9: scope/version-bound review of published aggregates. No monetary value or percentage is whitelisted.
// Distinct operating signatures prove no identical complete rows in these two scopes; they do not certify transactions.
const REVIEWED_EQUIVALENT_REFERENCES = [
  { brand:'CATERPILLAR', className:'CALZADO', year:2025, month:12, collection:'INVIERNO2025', gender:'MUJER', type:'BOTIN', records:123,
    version:'2026-11-11T18:09:58.575Z' },
  { brand:'CATERPILLAR', className:'CALZADO', year:2025, month:12, collection:'INVIERNO2025', gender:'HOMBRE', type:'BOTIN', records:91,
    version:'2026-11-11T18:09:58.575Z' },
] as const;

function evaluateEquivalentReference(data: SegmentReconstructionData, scope: ReconstructionScope, month: number,
  equivalent: string | null, rows: SegmentCommercial[], observedSales: number | null): EquivalentReferenceQuality {
  const year = scope.year - 1, gender = decode(scope.gender), type = decode(scope.type);
  const warnings = allocationWarnings(year, month), source = data.sources.commercial;
  const version = source?.version && Number.isFinite(Date.parse(source.version)) ? source.version : null;
  const result = (status: EquivalentReferenceQuality['status'], reason: string, evidence: string | null = null): EquivalentReferenceQuality =>
    ({ status, warnings, reason, sourceVersion:version, evidence });
  if (!Number.isInteger(month) || month < 1 || month > 12 || !equivalent) return result('indeterminate','Sin mes o Colección equivalente identificable.');
  if (!rows.length) return result('indeterminate','Sin registros del segmento; no se supone venta cero ni cobertura completa.');
  if (data.errors.commercial) return result('indeterminate','La lectura comercial informa un error; referencia pendiente.');
  if (!source || source.table !== COMMERCIAL_REFERENCE_TABLE || !version)
    return result('indeterminate','Fuente o versión comercial no verificable; referencia pendiente.');
  const key = (r:SegmentCommercial) => JSON.stringify([r.year,r.month,r.collection,r.gender,r.type]);
  if (rows.some(r=>!Number.isInteger(r.records)||r.records<=0||r.invalidSales!==0||!finiteSegmentAmount(r.sales))
    || new Set(rows.map(key)).size !== rows.length)
    return result('inconsistent','Agregados comerciales repetidos o inválidos en el lector; no se deduplican ni se corrigen sus importes.');
  if (observedSales === null) return result('inconsistent','Referencia con importes de venta ausentes o inválidos.');
  if (observedSales === 0) return result('indeterminate','Referencia comercial observada igual a cero; división no calculable.');
  if (observedSales < 0) return result('indeterminate','Referencia neta negativa conservada; interpretación de negocio pendiente de validación.');
  // Optional independent business aggregates are checked, never joined or substituted for the commercial total.
  const businesses = data.commercialBusinesses?.filter(r=>r.year===year&&r.month===month
    && collectionIdentity(r.collection)===collectionIdentity(equivalent)&&r.gender===gender&&r.type===type) ?? [];
  if (businesses.length) {
    if (data.sources.commercialBusiness?.version !== version)
      return result('indeterminate','Detalle por negocio de otra versión; no se mezclan referencias.');
    const businessKeys = businesses.map(r=>JSON.stringify([key(r),r.business]));
    const detailSales = sum(businesses.map(r=>r.sales)), records = rows.reduce((n,r)=>n+r.records,0);
    if (businesses.some(r=>r.business===undefined||r.invalidSales!==0||!Number.isInteger(r.records)||r.records<=0)
      || new Set(businessKeys).size!==businesses.length || detailSales===null
      || Math.abs(detailSales-observedSales)>SEGMENT_TOLERANCE || businesses.reduce((n,r)=>n+r.records,0)!==records)
      return result('inconsistent','El detalle por negocio no conserva registros o ventas del segmento; referencia bloqueada sin reescalar.');
  }
  if (!warnings.length) return result('usable','Referencia comercial positiva y consistente con los controles disponibles; sin certificación transaccional.');
  const review = REVIEWED_EQUIVALENT_REFERENCES.find(r=>r.brand===scope.brand&&r.className===scope.className
    && r.year===year&&r.month===month&&r.collection===collectionIdentity(equivalent)&&r.gender===gender&&r.type===type);
  if (!review) return result('indeterminate','Advertencia general de calidad: falta evidencia específica para este segmento y versión.');
  if (review.version!==version) return result('indeterminate','La versión comercial cambió; repetir la comprobación específica H15.9 antes de utilizar la referencia.');
  if (rows.reduce((n,r)=>n+r.records,0)!==review.records)
    return result('inconsistent','La cobertura de registros no coincide con el alcance verificado H15.9 para esta versión.');
  return result('usable-with-warning','Referencia utilizable para comparación financiera con advertencia general revisada. No implica fuente transaccional completamente certificada.',
    'H15.9, 18-11-2026: ' + review.brand + '/' + review.className + '/' + equivalent + '/' + gender + '/' + type
    + ', ' + month + '/' + year + ', versión ' + version + ', ' + review.records + ' registros.'
    + ' Clave operativa mes/género/centro de costo/canal/venta/costo sin repeticiones; importes coincidentes en centros diferentes.'
    + ' Jobs BigQuery: f8f096c4-4e7c-482f-ba8e-fcacf24b441d (totales), 1c240327-556c-4261-ae69-864750d3d148 (integridad),'
    + ' 3c556e21-4f1b-4f3c-b70e-12e1688535f9 (negocios), 6b1a94b0-8042-49e7-94ce-6f2e0d24552c (coincidencias).'
    + ' La revisión no acredita completitud diaria ni identidad transaccional.');
}

/** Independent commercial comparison: never enters inventory weights or movement amounts. */
export function equivalentSegmentVariation(data: SegmentReconstructionData, scope: ReconstructionScope, month: number,
  currentSales: number | null, currentOrigin: string) {
  const collection = decode(scope.collection), gender = decode(scope.gender), type = decode(scope.type);
  const equivalent = equivalentCollectionReference(collection, scope.year), referenceYear = scope.year - 1;
  const validScope = is2026SegmentReconstruction(scope) && data.year === scope.year && data.brand === scope.brand && data.className === scope.className;
  const rows = validScope && equivalent ? data.commercial.filter(r => r.year === referenceYear && r.month === month
    && collectionIdentity(r.collection) === collectionIdentity(equivalent) && r.gender === gender && r.type === type) : [];
  const observedSales = rows.length && rows.every(r => !r.invalidSales && finiteSegmentAmount(r.sales))
    ? sum(rows.map(r => r.sales)) : null;
  const quality = evaluateEquivalentReference(data,scope,month,equivalent,rows,observedSales);
  const issue = !validScope ? 'Contexto fuera de la reconstrucción 2026; referencia no utilizada.'
    : !equivalent ? 'Sin equivalencia aprobada: solo INVIERNO o VERANO de 2026. No se trasladan remanentes ni colecciones especiales.'
    : quality.status==='usable'||quality.status==='usable-with-warning' ? null : quality.reason;
  const referenceSales = issue === null ? observedSales : null;
  const candidate = referenceSales !== null && finiteSegmentAmount(currentSales) ? (currentSales / referenceSales - 1) * 100 : null;
  const variation = finiteSegmentAmount(candidate) ? candidate : null;
  const currentIssue = !finiteSegmentAmount(currentSales) ? 'Venta actual pendiente o inválida.' : candidate !== null && !finiteSegmentAmount(candidate) ? 'Resultado no finito.' : '';
  const provenance = 'Comparación entre colecciones equivalentes. Marca: ' + scope.brand + '; Clase: ' + scope.className
    + '; Colección actual: ' + (collection ?? 'Sin Colección') + '; equivalente: ' + (equivalent ?? 'No definida')
    + '; Género: ' + (gender ?? 'Sin Género') + '; Tipo: ' + (type ?? 'Sin Tipo')
    + '; período actual: ' + month + '/' + scope.year + '; referencia: ' + month + '/' + referenceYear
    + '; venta actual sin redondear: ' + String(currentSales) + ' MM CLP; venta histórica observada sin redondear: ' + String(observedSales)
    + ' MM CLP; ((actual / referencia) - 1) × 100 = ' + String(variation) + '%. Numerador: ' + currentOrigin
    + '. Referencia: COLECCION_ACTUAL + GENERO + TIPO + ANO + MES; ' + rows.reduce((n,r) => n+r.records,0)
    + ' registros. Versión comercial: ' + (data.sources.commercial?.version ?? 'No disponible')
    + '. Calidad de referencia: ' + quality.status + '. ' + quality.reason
    + (quality.warnings.length ? ' Advertencia general conservada: ' + quality.warnings.join(' ') : '')
    + (quality.evidence ? ' Alcance de la revisión: ' + quality.evidence : '')
    + (issue && issue!==quality.reason ? ' ' + issue : '')
    + (currentIssue ? ' ' + currentIssue : '');
  return { quality, collection: equivalent, observedSales, referenceSales, variation, records: rows.reduce((n,r) => n+r.records,0), provenance };
}

export function classifyReceiptCandidate(pesos: number | null, other: number | null, tc: number | null, components: Record<string, number | null>) {
  const values = Object.values(components), total = sum(values);
  const valid = values.length === 6 && values.every(v => finiteSegmentAmount(v) && v >= 0);
  const direct = valid && finiteSegmentAmount(pesos) && total !== null && Math.abs(total - pesos) <= 1; // input CLP
  const converted = !direct && valid && finiteSegmentAmount(pesos) && finiteSegmentAmount(other) && finiteSegmentAmount(tc) && tc > 0
    && total !== null && Math.abs(total - other) <= 0.000001 && Math.abs(other * tc - pesos) <= 1;
  const factor = converted ? tc! : 1;
  return { eligible: direct || converted, converted, values: direct || converted
    ? Object.fromEntries(Object.entries(components).map(([key, value]) => [key, value! * factor / 1_000_000])) : {},
    pending: finiteSegmentAmount(pesos) ? (direct || converted ? 0 : pesos / 1_000_000) : null };
}
export interface SegmentBusinessMonth {
  name: string | null; label: string; sales: number | null; cost: number | null; units: number | null; margin: number | null;
  origin: string; classificationPending: boolean;
}
export interface InventoryAnchorCandidate {
  month: number; opening: number | null; previousClosing: number | null; originalClosing: number | null;
  eligible: boolean; reasons: string[]; checks: string[];
}
export type SegmentVariable = 'sales' | 'variation' | 'margin' | 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing' | 'financial-days' | 'coverage-days' | 'gmroi';
export type SegmentEvidence = 'observed' | 'validated-zero' | 'calculated' | 'estimated' | 'missing' | 'partial' | 'not-applicable';
export interface SegmentVariableState {
  evidence: SegmentEvidence; months: number[]; missingMonths: number[]; method: string;
  sources: string[]; anchorMonth: number | null; share: number | null; warnings: string[]; reason: string | null;
  reconciliation: 'not-checked' | 'unreconciled' | 'arithmetic-match';
}
export interface SegmentStockAnchor {
  month: number; collectionOpening: number; baseOpening: number; opening: number | null; localDelta: number | null;
  kind: 'initial' | 'recovery'; interruptionMonth: number | null; previousPartial: number | null; basisChange: number | null;
}
export type SegmentDrafts = Record<number, Partial<Record<'opening' | 'sales' | 'margin' | 'cost' | 'receipts' | 'adjustments', string>>>;
export const parseSegmentLocalAmount = (raw: string): number | null =>
  raw.trim() !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0 ? Number(raw) : null;
export const parseSegmentLocalAdjustment = (raw: string): number | null =>
  raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null;
export function reconstructionSourceRevision(data: SegmentReconstructionData | null): string {
  return data ? JSON.stringify(['automatic-2026-seasonal-receipts-v1',Object.keys(data.sources).filter(k=>k!=='plan'||data.savedPlanRequested).sort().map(k => [k, data.sources[k].table, data.sources[k].version]),
    Object.entries(data.errors).filter(([k])=>k!=='plan'||data.savedPlanRequested).sort(([a],[b]) => a.localeCompare(b))]) : 'loading';
}
export function reconstructionLocalOptions(options: ReconstructionOptions, drafts: SegmentDrafts): ReconstructionOptions {
  return { ...options, local: {
    openings: Object.fromEntries(Object.entries(drafts).filter(([,v]) => v.opening !== undefined).map(([m,v]) => [m,parseSegmentLocalAmount(v.opening!)])),
    months: Object.fromEntries(Object.entries(drafts).map(([m,fields]) => [m,Object.fromEntries(Object.entries(fields)
      .filter(([f]) => ['sales','cost','receipts','adjustments'].includes(f)).map(([f,v]) => [f,f==='adjustments'?parseSegmentLocalAdjustment(v!):parseSegmentLocalAmount(v!)]))])),
  }};
}
export interface ReconstructionMonth {
  receiptDecision?: SegmentReceiptDecision;
  /** Inverse scenario estimate; a referential endpoint is never a complete closing. */
  retroactive?: {
    status: 'recovered' | 'referential' | 'blocked'; anchorMonth: number; sourceRevision: string;
    closingReference: number | null; reason: string | null; missing: string[]; warnings: string[];
  };
  stockAnchor: SegmentStockAnchor | null; stockFrameMonth: number | null;
  interruption: string[]; reanchorEvaluation: { accepted: boolean; reasons: string[] } | null;
  states?: Record<SegmentVariable, SegmentVariableState>;
  baselineCost: number | null;
  adjustmentTotal: number | null; adjustmentAssignedTotal: number | null; adjustmentPending: number | null; adjustmentDifference: number | null;
  adjustmentShare: number | null; adjustmentOrigin: string; diagnostics: string[]; forecastTreatment: SegmentWeights['treatment'];
  modelledCollectionClosing: number | null; modelledCollectionDifference: number | null; collectionCostGapCumulative: number | null;
  knownSegmentClosings: number | null; residualClosing: number | null;
  openingState: 'estimated' | 'anchor-estimated' | 'retro-estimated' | 'operational-carry' | 'partial-carry' | 'pending';
  variationReferenceSales: number | null; variationReferenceObservedSales: number | null;
  variationReferenceCollection: string | null; variationReferenceRecords: number; variationOrigin: string;
  variationQuality: EquivalentReferenceQuality;
  adjustmentsAttributed: number | null; referenceSales: number | null; variation: number | null; referenceOrigin: string;
  businesses: SegmentBusinessMonth[]; businessComplete: boolean; businessSalesDifference: number | null; businessCostDifference: number | null;
  editable: { sales: boolean; cost: boolean; receipts: boolean; adjustments: boolean }; manual: SegmentLocalOverride;
  month: number; sales: number | null; cost: number | null; units: number | null; margin: number | null;
  opening: number | null; assignedReceipts: number | null; receiptTotal: number | null; candidateGender: number | null;
  receiptPending: number | null; receiptDifference: number | null; openingPending: number | null;
  operational: number | null; partial: number | null; closing: number | null; days: number | null;
  financial: SegmentFinancial | null; publishedValid: boolean; commercialCollectionCost: number | null;
  futureCollectionCost: number | null; completeSegmentsTotal: number | null; partialSegmentsTotal: number | null;
  financialDifference: number | null; beforeAdjustmentDifference: number | null;
  financialCostDifference: number | null; aggregateSales: number | null; aggregateCost: number | null;
  reference: string; origin: string; missing: string[]; receiptsOrigin: string;
}
export function reconstruct2026Segment(data: SegmentReconstructionData, scope: ReconstructionScope, options = DEFAULT_RECONSTRUCTION_OPTIONS) {
  if (options.futurePlanMode !== 'saved') data = { ...data, plan: [],
    sources: Object.fromEntries(Object.entries(data.sources).filter(([k]) => k !== 'plan')),
    errors: Object.fromEntries(Object.entries(data.errors).filter(([k]) => k !== 'plan')), savedPlanRequested: false };
  if (!is2026SegmentReconstruction(scope) || data.brand !== scope.brand || data.className !== scope.className || data.year !== 2026) throw new Error('Reconstrucción fuera del alcance solicitado.');
  const fullScenario = options.adjustmentMethod === 'opening';
  const positiveForecast = options.futureWeightMethod === 'positive' && !options.signedFlows;
  const frames = new Map([10, 11, 12].map(month => [month, scenarioForecastSegmentWeights(data, scope, options, month)]));
  const collection = decode(scope.collection), gender = decode(scope.gender), type = decode(scope.type), key = collectionIdentity(collection);
  const reference = openingSegmentWeights(data, scope, options);
  const financialAt = (month: number) => {
    const found = data.financial.filter(r => r.year === 2026 && r.month === month && collectionIdentity(r.collection) === key);
    return found.length === 1 ? found[0] : null;
  };
  const publishedValid = (month: number) => {
    const f = financialAt(month), raw = data.original.filter(r => r.year === 2026 && r.month === month && collectionIdentity(r.collection) === key);
    const value = sum(raw.map(r => r.closing));
    return Boolean(f && finiteSegmentAmount(f.closing) && raw.length && raw.every(r => !r.invalid && !r.invalidDates)
      && value !== null && Math.abs(value - f.closing) <= SEGMENT_TOLERANCE);
  };
  const identified = (r: { gender: string | null; type: string | null }) => r.gender !== null && r.type !== null;
  const donorShares = new Map(reference.weights.filter(identified).map(r => [JSON.stringify([r.gender, r.type]), r.share]));
  const selectedShare = reference.valid ? donorShares.get(JSON.stringify([gender, type])) ?? null : null;
  const prior = data.financial.filter(r => r.year === 2025 && r.month === 12 && collectionIdentity(r.collection) === key);
  const originalPrior = data.original.filter(r => r.year === 2025 && r.month === 12 && collectionIdentity(r.collection) === key);
  const priorValue = sum(originalPrior.map(r => r.closing));
  const candidateOpening = financialAt(1)?.opening ?? null;
  const januaryOpening = prior.length === 1 && finiteSegmentAmount(prior[0].closing) && candidateOpening !== null
    && originalPrior.length > 0 && originalPrior.every(r => !r.invalid && !r.invalidDates) && priorValue !== null
    && Math.abs(priorValue - prior[0].closing) <= SEGMENT_TOLERANCE && Math.abs(candidateOpening - prior[0].closing) <= SEGMENT_TOLERANCE ? candidateOpening : null;
  // Preserve the accepted January path. Later anchors require a positive,
  // independently published balance; net zero cannot exclude offsetting stocks.
  const anchorCandidates: InventoryAnchorCandidate[] = [{
    month: 1, opening: januaryOpening, previousClosing: prior.length === 1 ? prior[0].closing : null, originalClosing: priorValue,
    eligible: januaryOpening !== null,
    reasons: januaryOpening !== null ? [] : ['Sin apertura financiera de enero respaldada por diciembre en original y consolidado.'],
    checks: januaryOpening !== null ? ['Cierre anterior contrastado con original; continuidad diciembre-enero.'] : [],
  }];
  { // Evaluate later evidence even when January is valid, for interrupted tranches.
    const validSource = (name: string, table: string) => !data.errors[name] && data.sources[name]?.table ===
      'forus-analitica-test-datalake.silver.ft_cl_planificacion_' + table
      && Number.isFinite(Date.parse(data.sources[name]?.version ?? ''));
    for (let month = 2; month <= 10; month++) {
      const previous = financialAt(month - 1), current = financialAt(month);
      const raw = data.original.filter(r => r.year === 2026 && r.month === month - 1 && collectionIdentity(r.collection) === key);
      const originalClosing = sum(raw.map(r => r.closing)), reasons: string[] = [], checks: string[] = [];
      const opening = current?.opening ?? null, previousClosing = previous?.closing ?? null;
      if (!validSource('financial', 'TB_PLAN_FLUJO_INVENTARIO') || !validSource('original', 'TB_INVENTARIO_HISTORICO'))
        reasons.push('Fuentes o versiones del anclaje no verificables.');
      else checks.push('Fuentes originales y versiones verificables; misma Marca/Clase/Colección.');
      if (!publishedValid(month - 1) || raw.some(r => !Number.isInteger(r.records) || r.records <= 0)) reasons.push('Cierre anterior sin respaldo coincidente en inventario original y consolidado.');
      else checks.push('Cierre anterior coincide con inventario original dentro de un peso.');
      if (!finiteSegmentAmount(opening) || !finiteSegmentAmount(previousClosing) || Math.abs(opening - previousClosing) > SEGMENT_TOLERANCE)
        reasons.push('Apertura mensual ausente o sin continuidad con el cierre anterior.');
      else checks.push('Apertura publicada igual al cierre del mes anterior.');
      if (finiteSegmentAmount(previousClosing) && previousClosing === 0)
        reasons.push('Saldo neto cero: no descarta stocks positivos y negativos compensados; no se acepta automáticamente como apertura segmentada.');
      else if (finiteSegmentAmount(previousClosing) && previousClosing < 0)
        reasons.push('Saldo de anclaje negativo sin metodología de apertura atribuible.');
      anchorCandidates.push({ month, opening, previousClosing, originalClosing, eligible: reasons.length === 0, reasons, checks });
    }
  }
  const anchor = anchorCandidates.find(a => a.eligible) ?? null;
  const openingTotal = anchor?.opening ?? null;
  const anchorOrigin = anchor ? 'Anclaje financiero de Colección seleccionado en ' + anchor.month + '/2026; apertura ESTIMADA desde cierre financiero de Colección de '
    + (anchor.month === 1 ? '12/2025' : (anchor.month - 1) + '/2026') + ': ' + openingTotal
    + ' MM$. Referencia: ' + reference.reference + '. Fuentes: original ' + (data.sources.original?.version ?? 'versión no informada')
    + '; financial ' + (data.sources.financial?.version ?? 'versión no informada')
    + '. Los movimientos previos al anclaje no se reaplican. No certifica stock físico por Género/Tipo.'
    : 'Sin apertura financiera respaldada ni anclaje posterior válido.';
  const openingAssigned = reference.valid && finiteSegmentAmount(openingTotal) ? reference.weights.filter(identified).reduce((s, r) => s + openingTotal * r.share, 0) : 0;
  const openingPending = finiteSegmentAmount(openingTotal) ? reference.valid
    ? reference.weights.filter(r => !identified(r)).reduce((s, r) => s + openingTotal * r.share, 0) : openingTotal : null;
  const baseInitial = finiteSegmentAmount(openingTotal) && selectedShare !== null ? openingTotal * selectedShare : null;
  const localOpeningAt = (month: number, fallback: number | null) => {
    if (fallback === null) return null;
    if (options.local?.openings && Object.prototype.hasOwnProperty.call(options.local.openings,month)) return options.local.openings[month];
    return options.local && 'opening' in options.local && (options.local.openingMonth ?? 1) === month ? options.local.opening! : fallback;
  };
  const localOpening = anchor ? localOpeningAt(anchor.month,baseInitial) : baseInitial;
  const initial = finiteSegmentAmount(localOpening) && localOpening >= 0 ? localOpening : null;
  const openingDelta = initial !== null && baseInitial !== null ? initial - baseInitial : null;
  const universe = new Map<string, { gender: string | null; type: string | null }>();
  reference.weights.forEach(r => universe.set(JSON.stringify([r.gender, r.type]), { gender: r.gender, type: r.type }));
  data.commercial.filter(r => r.year === 2026 && collectionIdentity(r.collection) === key)
    .forEach(r => universe.set(JSON.stringify([r.gender, r.type]), { gender: r.gender, type: r.type }));
  for (const month of [10, 11, 12]) frames.get(month)!.weights
    .filter(r => collectionIdentity(r.collection) === key).forEach(r => universe.set(JSON.stringify([r.gender, r.type]), { gender: r.gender, type: r.type }));
  universe.set(JSON.stringify([gender, type]), { gender, type });
  const currentSegments = new Map<string, { gender: string | null; type: string | null; rows: SegmentCommercial[] }>();
  data.commercial.filter(r => r.year === 2026 && collectionIdentity(r.collection) === key).forEach(r => {
    const id = JSON.stringify([r.gender, r.type]), item = currentSegments.get(id) ?? { gender: r.gender, type: r.type, rows: [] };
    item.rows.push(r); currentSegments.set(id, item);
  });
  const uncoveredSegments = [...currentSegments.values()].filter(s => !donorShares.has(JSON.stringify([s.gender, s.type])))
    .map(s => ({ gender: s.gender, type: s.type, cost: s.rows.every(r => !r.invalidCost) ? sum(s.rows.map(r => r.cost)) : null,
      records: s.rows.reduce((n,r) => n + r.records, 0) }));
  const coverage = { currentSegments: currentSegments.size, coveredSegments: currentSegments.size - uncoveredSegments.length,
    uncoveredSegments, complete: reference.valid && uncoveredSegments.length === 0,
    unattributedOpening: uncoveredSegments.length ? null : openingPending };
  function run(segmentGender: string | null, segmentType: string | null): ReconstructionMonth[] {
    const share = reference.valid ? donorShares.get(JSON.stringify([segmentGender, segmentType])) ?? null : null;
    const financialOutstanding: string[] = [];
    const isSelected = segmentGender === gender && segmentType === type;
    const assignedOpening = isSelected ? initial : finiteSegmentAmount(openingTotal) && share !== null ? openingTotal * share : null;
    const openingIssue = !reference.valid ? 'Referencia histórica rechazada: ' + reference.reason
      : share === null ? 'Sin participación histórica del segmento; no se supone participación cero.'
      : anchor === null ? anchorOrigin : assignedOpening === null ? 'Apertura local pendiente o inválida.'
      : 'Mes anterior al anclaje ' + anchor.month + '/2026; sin apertura financiera respaldada en enero.';
    let balance = anchor?.month === 1 ? assignedOpening : null;
    const outstanding: string[] = balance === null ? [openingIssue] : [];
    let frameMonth: number | null = null, interruptedAt: number | null = null, recoveryLocked = false;
    const makeAnchor = (candidate: InventoryAnchorCandidate, kind: SegmentStockAnchor['kind']): SegmentStockAnchor | null => {
      if (!finiteSegmentAmount(candidate.opening) || share === null || !Number.isFinite(share) || share < 0) return null;
      const base = candidate.opening * share;
      const chosen = isSelected ? localOpeningAt(candidate.month,base) : base;
      const opening = finiteSegmentAmount(chosen) && chosen >= 0 ? chosen : null;
      return { month:candidate.month,collectionOpening:candidate.opening,baseOpening:base,opening,
        localDelta:opening !== null ? opening-base : null,kind,interruptionMonth:kind==='recovery'?interruptedAt:null,
        previousPartial:kind==='recovery'?balance:null,basisChange:kind==='recovery'&&opening!==null&&balance!==null?opening-balance:null };
    };
    const months: ReconstructionMonth[] = Array.from({ length: 12 }, (_, index) => {
      const month = index + 1;
      let stockAnchor: SegmentStockAnchor | null = null;
      let reanchorEvaluation: ReconstructionMonth['reanchorEvaluation'] = null;
      if (anchor && month === anchor.month) { stockAnchor=makeAnchor(anchor,'initial'); frameMonth=stockAnchor?.month??null; }
      if (anchor && month === anchor.month && month > 1) {
        balance = assignedOpening;
        outstanding.length = 0; financialOutstanding.length = 0;
        if (balance === null) outstanding.push(openingIssue);
      }
      let openingState: ReconstructionMonth['openingState'] = balance === null ? 'pending'
        : month === anchor?.month ? month === 1 ? 'estimated' : 'anchor-estimated'
        : (outstanding.length || fullScenario && financialOutstanding.length) ? 'partial-carry' : 'operational-carry';
      const fin = financialAt(month), historical = data.commercial.filter(r => r.year === 2026 && r.month === month && collectionIdentity(r.collection) === key);
      const actual = historical.filter(r => r.gender === segmentGender && r.type === segmentType);
      const actualAmount = (field: 'sales' | 'cost' | 'units', invalid: 'invalidSales' | 'invalidCost' | 'invalidUnits') =>
        actual.length && actual.every(r => r[invalid] === 0) ? sum(actual.map(r => r[field])) : null;
      let sales = actualAmount('sales', 'invalidSales'), cost = actualAmount('cost', 'invalidCost'), units = actualAmount('units', 'invalidUnits');
      let origin = actual.length ? 'REAL COMERCIAL · ' + month + '/2026' : 'PENDIENTE · Sin movimientos identificados';
      let aggregateSales: number | null = null, aggregateCost: number | null = null, frame: SegmentWeights | null = null, futureCollectionCost: number | null = null;
      if (month >= 10 && !actual.length) {
        const wanted = month === 10 ? '2026E' : '2026FR', source = data.toolbox.filter(r => r.month === month && r.scenario === wanted
          && r.execution === r.latestExecution && (month !== 10 || r.origin === 'REAL'));
        aggregateSales = source.length && source.every(r => !r.invalid) ? sum(source.map(r => r.sales)) : null;
        aggregateCost = source.length && source.every(r => !r.invalid) ? sum(source.map(r => r.cost)) : null;
        frame = frames.get(month)!;
        const match = frame.weights.find(r => identity(r.collection, r.gender, r.type) === identity(collection, segmentGender, segmentType));
        const collectionWeights = frame.weights.filter(r => collectionIdentity(r.collection) === key);
        const collectionShares = collectionWeights.reduce((s, r) => s + r.share, 0);
        futureCollectionCost = frame.valid && aggregateCost !== null && collectionWeights.length ? aggregateCost * collectionShares : null;
        sales = frame.valid && match && aggregateSales !== null ? aggregateSales * match.share : null;
        cost = frame.valid && match && aggregateCost !== null ? aggregateCost * match.share : null;
        origin = (month === 10 ? 'REAL TOOLBOX AGREGADO' : 'FORECAST 2026FR') + ' · Desglose ESTIMADO · ' + (source[0]?.execution ?? 'Sin ejecución') + ' · ' + frame.reference + (frame.valid ? '' : ' · Referencia no elegible: ' + frame.reason);
      }
      const receiptRows = data.receipts.filter(r => (r.year ?? 2026) === 2026 && r.month === month && collectionIdentity(r.collection) === key);
      const rawTotal = sum(receiptRows.map(r => r.total));
      let receiptTotal = rawTotal, assignedReceipts: number | null = null, receiptPending: number | null = null, receiptDifference: number | null = null;
      let candidateGender = receiptRows.length ? sum(receiptRows.map(r => r.candidate[JSON.stringify(segmentGender)] ?? 0)) : null;
      let receiptsOrigin = receiptRows.length ? 'INGRESO HISTÓRICO · Colección completa' : 'PENDIENTE · Sin recepción identificada';
      const fZero = month <= 9 && publishedValid(month) && fin?.receipts === 0;
      if (!receiptRows.length && fZero && options.allowFinancialZero) { receiptTotal = 0; receiptsOrigin = 'ESTIMADO · Cero financiero aceptado como supuesto; no certifica ausencia de recepción física.'; }
      if (month >= 10 && options.futurePlanMode === 'saved' && !receiptRows.length) {
        const saved = hasCompatibleSegmentPlan(data) ? data.plan.filter(r => r.month === month) : [];
        const total = saved.length === 1 ? saved[0].receipts : null;
        frame ??= frames.get(month)!;
        const linked = frame.weights.filter(r => collectionIdentity(r.collection) === key);
        receiptTotal = frame.valid && total !== null && linked.length ? total * linked.reduce((s, r) => s + r.share, 0) : null;
        receiptsOrigin = 'ESTIMADO · Ingreso manual agregado del plan ' + (saved[0]?.id ?? 'pendiente') + ' · ' + (saved[0]?.version ?? '') + ' · ' + frame.reference;
      }
      let receiptDecision:SegmentReceiptDecision|undefined;
      if (month >= 10 && (options.futurePlanMode !== 'saved' || receiptRows.length>0)) {
        receiptDecision=automaticSegmentReceipt(data,scope,month,options.seasonalReceiptZero===true);
        receiptTotal=receiptDecision.value;receiptsOrigin=receiptDecision.origin;
      }
      // An explicit Collection-wide no-receipt assumption does not require a GT weight.
      if (receiptDecision?.kind === 'seasonal-zero' && receiptTotal === 0 && options.receiptMethod !== 'pending') {
        assignedReceipts = 0; receiptPending = 0; receiptDifference = 0;
      } else if (receiptTotal === 0 && fZero && options.allowFinancialZero && options.receiptMethod !== 'pending') {
        assignedReceipts = 0; receiptPending = 0; receiptDifference = 0;
      } else if (receiptTotal !== null && (options.receiptMethod === 'reference' || month >= 10 && options.receiptMethod === 'candidate') && reference.valid) {
        assignedReceipts = share === null ? null : receiptTotal * share;
        receiptPending = reference.weights.filter(r => !identified(r)).reduce((s, r) => s + receiptTotal! * r.share, 0);
        const assignedTotal = reference.weights.filter(identified).reduce((s, r) => s + receiptTotal! * r.share, 0);
        receiptDifference = receiptTotal - assignedTotal - receiptPending;
        receiptsOrigin += ' · Mix de costo: ' + reference.reference + '; supuesto de recepciones.';
      } else if (receiptTotal !== null && options.receiptMethod === 'candidate' && month <= 9 && receiptRows.length && reference.valid) {
        const jointGender = reference.weights.filter(r => r.gender === segmentGender);
        const denominator = jointGender.reduce((s, r) => s + r.share, 0);
        assignedReceipts = candidateGender !== null && share !== null && denominator > 0 ? candidateGender * share / denominator : null;
        const allCandidate = receiptRows.reduce((s, r) => s + Object.values(r.candidate).reduce((a, v) => a + v, 0), 0);
        const attributable = receiptRows.reduce((s, r) => s + Object.entries(r.candidate).reduce((a, [g, v]) => {
          const genre = reference.weights.filter(w => JSON.stringify(w.gender) === g);
          const all = genre.reduce((n, w) => n + w.share, 0);
          const known = genre.filter(identified).reduce((n, w) => n + w.share, 0);
          return a + (all > 0 ? v * known / all : 0);
        }, 0), 0);
        const pendingSource = sum(receiptRows.map(r => r.pending));
        receiptPending = pendingSource === null ? null : pendingSource + allCandidate - attributable;
        receiptDifference = receiptPending === null ? null : receiptTotal - attributable - receiptPending;
        receiptsOrigin += ' · CANDIDATO NO CERTIFICADO por Género; Tipo ESTIMADO por costo histórico. ' + reference.reference;
      }
      if(month >= 10 && receiptTotal !== null && receiptTotal < 0) {
        assignedReceipts = null; receiptPending = receiptTotal; receiptDifference = 0;
        receiptsOrigin += ' · Reparto negativo sin interpretación válida como recepción: pendiente, sin recorte ni valor absoluto.';
      }
      const baselineCost = cost;
      const editable = { sales: month >= 10 && !actual.length && sales !== null && sales >= 0,
        cost: month >= 10 && !actual.length && cost !== null && cost >= 0, receipts: assignedReceipts !== null && assignedReceipts >= 0 || month >= 10 && !receiptRows.length,
        adjustments: month >= 10 && fullScenario };
      const manual = isSelected ? options.local?.months?.[month] ?? {} : {};
      const validLocal = (n: number | null | undefined) => finiteSegmentAmount(n) && n >= 0 ? n : null;
      if ('sales' in manual && editable.sales) { sales = validLocal(manual.sales); origin += ' ? Venta manual local del segmento'; }
      if ('cost' in manual && editable.cost) { cost = validLocal(manual.cost); origin += ' ? Costo manual local del segmento'; }
      if ('receipts' in manual && editable.receipts) {
        const previous = assignedReceipts;
        assignedReceipts = validLocal(manual.receipts);
        receiptDifference = assignedReceipts !== null && previous !== null && receiptDifference !== null ? receiptDifference - (assignedReceipts - previous) : null;
        receiptsOrigin = 'SUPUESTO MANUAL LOCAL · Ingreso del segmento: '+String(assignedReceipts)+' MM$. Sin redistribuir otras categorías ni volver a multiplicar por GT. Base automática: '+receiptsOrigin;
      }
      const adjustmentKnownZero = options.acceptZeroAdjustment && month <= 9 && publishedValid(month) && fin?.adjustments === 0;
      const savedAdjustment = options.futurePlanMode === 'saved' && hasCompatibleSegmentPlan(data) ? data.plan.filter(r => r.month === month) : [];
      const linkedShares = frame?.valid ? frame.weights.filter(r => collectionIdentity(r.collection) === key) : [];
      const adjustmentTotal = month <= 9 || publishedValid(month) ? publishedValid(month) ? fin?.adjustments ?? null : null
        : options.futurePlanMode !== 'saved' && options.futureAdjustmentMethod !== 'pending' ? 0
        : savedAdjustment.length === 1 && linkedShares.length && finiteSegmentAmount(savedAdjustment[0].adjustments)
          ? savedAdjustment[0].adjustments! * linkedShares.reduce((s,r) => s + r.share, 0) : null;
      const assignedShare = reference.weights.filter(identified).reduce((s,r) => s + r.share, 0);
      const pendingShare = reference.weights.filter(r => !identified(r)).reduce((s,r) => s + r.share, 0);
      let adjustmentAssignedTotal = fullScenario && reference.valid && adjustmentTotal !== null ? adjustmentTotal * assignedShare : adjustmentKnownZero ? 0 : null;
      const adjustmentPending = adjustmentTotal === null ? null : fullScenario && reference.valid ? adjustmentTotal * pendingShare : adjustmentTotal;
      let adjustmentDifference = adjustmentTotal !== null && adjustmentAssignedTotal !== null && adjustmentPending !== null
        ? adjustmentTotal - adjustmentAssignedTotal - adjustmentPending : null;
      let adjustmentsAttributed = fullScenario && reference.valid && share !== null && share >= 0 && adjustmentTotal !== null
        ? adjustmentTotal * share : adjustmentKnownZero ? 0 : null;
      let adjustmentOrigin = fullScenario ? 'AJUSTE FINANCIERO ESTIMADO — NO MOVIMIENTO FÍSICO OBSERVADO. Participación de apertura: '
        + (share === null ? 'pendiente' : String(share * 100) + '%') + '. ' + reference.reference + '. '
        + (month <= 9 || publishedValid(month) ? 'Ajuste publicado de Colección, contrastado con inventario original.' :
          options.futurePlanMode !== 'saved' ? (options.futureAdjustmentMethod === 'pending' ? 'Sin supuesto de ajuste futuro autorizado.' : 'Cero utilizado como supuesto explícito del escenario inicial, según la política original de proyección. No es ajuste observado ni residual futuro; no fuerza un cierre.') :
          'Ajuste del plan agregado ' + (savedAdjustment[0]?.id ?? 'pendiente') + ' / ' + (savedAdjustment[0]?.version ?? '') + ', repartido a Colección con la referencia futura; no utiliza el cero no verificado del consolidado.')
        : 'Ajuste financiero pendiente de atribución.';
      if ('adjustments' in manual && editable.adjustments) {
        const previous=adjustmentsAttributed;
        adjustmentsAttributed=finiteSegmentAmount(manual.adjustments)?manual.adjustments:null;
        const delta=previous!==null&&adjustmentsAttributed!==null?adjustmentsAttributed-previous:null;
        adjustmentAssignedTotal=delta!==null&&adjustmentAssignedTotal!==null?adjustmentAssignedTotal+delta:null;
        adjustmentDifference=delta!==null&&adjustmentDifference!==null?adjustmentDifference-delta:null;
        adjustmentOrigin = 'SUPUESTO MANUAL LOCAL · Ajuste del segmento: '+String(adjustmentsAttributed)+' MM$. No se multiplica por participación ni altera el ajuste publicado de Colección; diferencia de escenario separada. Base automática: '+adjustmentOrigin;
      }
      const currentIssues: string[] = [];
      const partialReceipt=receiptDecision?.kind==='observed-partial'&&manual.receipts===undefined;
      if(partialReceipt)currentIssues.push('Recepción observada parcial; cobertura mensual no certificada en mes '+month);
      if (assignedReceipts === null) currentIssues.push('Ingreso del segmento pendiente en mes ' + month);
      if (cost === null) currentIssues.push('Movimiento comercial ausente o inválido; cobertura de costo no confirmada en mes ' + month);
      if (adjustmentsAttributed === null) currentIssues.push('Componentes financieros insuficientes: ajuste del segmento pendiente en mes ' + month);
      if (receiptPending !== null && Math.abs(receiptPending)>SEGMENT_TOLERANCE && options.receiptMethod==='candidate')
        currentIssues.push('Recepción candidata incompleta; quedan importes sin atribuir.');
      if (rawTotal !== null && month<=9 && finiteSegmentAmount(fin?.receipts) && Math.abs(rawTotal-fin!.receipts!)>SEGMENT_TOLERANCE)
        currentIssues.push('Ingresos fuente/financiero incompatibles en mes ' + month);
      if (fullScenario && options.recoverContinuity !== false && interruptedAt !== null && month>interruptedAt) {
        const candidate=anchorCandidates.find(a=>a.month===month);
        const reasons=[...(candidate?.reasons??['Sin anclaje histórico verificable para este mes.']),...currentIssues];
        if (!reference.valid || share===null || !Number.isFinite(share) || share<0) reasons.push('Sin participación histórica respaldada.');
        if (recoveryLocked) reasons.push('Edición local incompleta: no se sustituye automáticamente mediante reanclaje.');
        const accepted=Boolean(candidate?.eligible && reasons.length===0);
        reanchorEvaluation={accepted,reasons};
        if (accepted) {
          stockAnchor=makeAnchor(candidate!,'recovery');
          if (stockAnchor) {
            balance=stockAnchor.opening;frameMonth=month;outstanding.length=0;financialOutstanding.length=0;interruptedAt=null;
            openingState=balance===null?'pending':'anchor-estimated';
          }
        }
      }
      if (stockAnchor && stockAnchor.opening===null) { recoveryLocked=true;outstanding.push('Apertura local pendiente o rechazada; no se aplica un importe inválido.'); }
      if (rawTotal !== null && month <= 9 && fin?.receipts !== null && fin?.receipts !== undefined && Math.abs(rawTotal - fin.receipts) > SEGMENT_TOLERANCE) {
        outstanding.push('Ingresos fuente/financiero incompatibles en mes ' + month);
      }
      const opening = balance;
      if(partialReceipt)outstanding.push('Recepción observada parcial; cobertura mensual no certificada en mes '+month);
      if (assignedReceipts === null) outstanding.push('Ingreso del segmento pendiente en mes ' + month);
      if ((!fullScenario || options.receiptMethod === 'candidate') && receiptPending !== null && Math.abs(receiptPending) > SEGMENT_TOLERANCE) outstanding.push('Ingreso de Colección sin atribuir en mes ' + month);
      if (cost === null) outstanding.push('Costo del segmento pendiente en mes ' + month);
      // A partial subtotal uses only identified components; omissions remain an explicit cumulative ledger.
      if (balance !== null) {
        if (assignedReceipts !== null) balance += assignedReceipts;
        if (cost !== null) balance -= cost;
      }
      const operational = outstanding.length === 0 && (!fullScenario || !financialOutstanding.length) ? balance : null;
      const missing = [...outstanding, ...financialOutstanding, ...(adjustmentsAttributed === null ? ['Ajustes de Colección pendientes de atribución en mes ' + month] : [])];
      if (adjustmentsAttributed === null) financialOutstanding.push('Ajustes no atribuidos del mes ' + month);
      // Carry modeled adjustments explicitly; no cost reconciliation difference enters this amount.
      if (balance !== null && adjustmentsAttributed !== null) balance += adjustmentsAttributed;
      const closing = missing.length === 0 ? balance : null;
      const interruption = frameMonth !== null && fullScenario && closing === null && interruptedAt === null
        ? [...new Set([...currentIssues,...missing])] : [];
      if (interruption.length) interruptedAt=month;
      if ((manual.cost===null&&editable.cost)||(manual.receipts===null&&editable.receipts)||(manual.adjustments===null&&editable.adjustments)) recoveryLocked=true;
      const diagnostics: string[] = [];
      if (closing !== null && closing < 0) diagnostics.push('Stock estimado negativo; no se trunca ni se compensa.');
      if (adjustmentsAttributed !== null && operational !== null && Math.abs(adjustmentsAttributed) > Math.abs(operational))
        diagnostics.push('Ajuste extraordinario: su magnitud supera el saldo antes de ajustes.');
      if (adjustmentsAttributed !== null && opening !== null && Math.abs(adjustmentsAttributed) > Math.abs(opening))
        diagnostics.push('Cambio abrupto: el ajuste supera en magnitud la apertura del segmento.');
      if (adjustmentTotal !== null && adjustmentTotal !== 0 && share !== null && share > 0.5)
        diagnostics.push('Concentración: un segmento recibe más del 50% del ajuste por su participación de apertura; revisar comercialmente.');
      if (receiptPending !== null && Math.abs(receiptPending) > SEGMENT_TOLERANCE)
        diagnostics.push('Existen ingresos pendientes en otros segmentos o en el residual de Colección; se informan separadamente.');
      const previousRows = data.commercial.filter(r => r.year === 2025 && r.month === month && collectionIdentity(r.collection) === key && r.gender === segmentGender && r.type === segmentType);
      const referenceSales = !allocationWarnings(2025, month).length && previousRows.length && previousRows.every(r => !r.invalidSales) ? sum(previousRows.map(r => r.sales)) : null;
      const referenceOrigin = 'Misma Colección/Género/Tipo ? ' + month + '/2025; sin traslado automático entre temporadas. ' +
        (allocationWarnings(2025, month).length ? 'Período advertido, no comparable.' : referenceSales === null ? 'Sin registros comparables.' : referenceSales <= 0 ? 'Referencia no positiva: variación no calculable.' : 'Referencia comercial directa.');
      const equivalentComparison = equivalentSegmentVariation(data, { ...scope, gender:JSON.stringify(segmentGender), type:JSON.stringify(segmentType) }, month, sales, origin);
      const businessSource = data.commercialBusinesses ?? data.commercial;
      const businessYear = frame?.collectionReference?.collection === key ? frame.collectionReference.year : frame?.year;
      const businessRows = actual.length ? businessSource.filter(r => r.year === 2026 && r.month === month && collectionIdentity(r.collection) === key && r.gender === segmentGender && r.type === segmentType) : frame?.valid && businessYear ? businessSource.filter(r => {
        const s = season(r.collection), mapped = s ? s[1] + (Number(s[2]) + 2026 - businessYear) : r.collection;
        return r.year === businessYear && r.month === month && collectionIdentity(mapped) === key && r.gender === segmentGender && r.type === segmentType;
      }) : [];
      const businesses = segmentBusinessRows(businessRows, sales, cost, actual.length ? 'observed' : 'estimated', origin, options.signedFlows, positiveForecast);
      const businessComplete = businesses.length > 0 && businesses.every(b => b.sales !== null && b.cost !== null);
      return { month, receiptDecision, stockAnchor, stockFrameMonth:frameMonth, interruption, reanchorEvaluation, openingState, baselineCost, adjustmentsAttributed, referenceSales,
        adjustmentTotal, adjustmentAssignedTotal, adjustmentPending, adjustmentDifference, adjustmentShare:share, adjustmentOrigin, diagnostics,
        forecastTreatment:frame?.collectionReference?.collection === key ? frame.collectionReference.treatment : frame?.treatment,
        modelledCollectionClosing:null,modelledCollectionDifference:null,collectionCostGapCumulative:null,knownSegmentClosings:null,residualClosing:null,
        variation: equivalentComparison.variation, referenceOrigin,
        variationReferenceSales:equivalentComparison.referenceSales, variationReferenceObservedSales:equivalentComparison.observedSales,
        variationReferenceCollection:equivalentComparison.collection, variationReferenceRecords:equivalentComparison.records,
        variationOrigin:equivalentComparison.provenance, variationQuality:equivalentComparison.quality,
        businesses, businessComplete,
        businessSalesDifference: businessComplete && sales !== null ? sales - businesses.reduce((s, b) => s + b.sales!, 0) : null,
        businessCostDifference: businessComplete && cost !== null ? cost - businesses.reduce((s, b) => s + b.cost!, 0) : null,
        editable, manual, sales, cost, units, margin: sales !== null && sales !== 0 && cost !== null ? (1 - cost / sales) * 100 : null,
        opening, assignedReceipts, receiptTotal, candidateGender, receiptPending, receiptDifference, openingPending,
        operational, partial: balance, closing, days: null, financial: fin, publishedValid: publishedValid(month),
        commercialCollectionCost: historical.length && historical.every(r => !r.invalidCost) ? sum(historical.map(r => r.cost)) : null,
        futureCollectionCost, completeSegmentsTotal: null, partialSegmentsTotal: null, financialDifference: null, beforeAdjustmentDifference: null,
        financialCostDifference: null, aggregateSales, aggregateCost, reference: frame?.reference ?? reference.reference, origin,
        missing: [...new Set(missing)], receiptsOrigin };
    });
    // Only invert the first independent anchor. Recovery tranches retain their
    // existing gaps and basis changes; no movement is replayed into the forward run.
    const seed = anchor ? months[anchor.month - 1].stockAnchor : null;
    if (!fullScenario || !anchor || anchor.month === 1 || !seed || share === null || !reference.valid) return months;
    const revision = reconstructionSourceRevision(data);
    const sourceValid = (name: string, table: string) => !data.errors[name]
      && data.sources[name]?.table === 'forus-analitica-test-datalake.silver.ft_cl_planificacion_' + table
      && Number.isFinite(Date.parse(data.sources[name]?.version ?? ''));
    const sourceIssues = [
      ...(!sourceValid('financial', 'TB_PLAN_FLUJO_INVENTARIO') || !sourceValid('original', 'TB_INVENTARIO_HISTORICO')
        || !sourceValid('commercial', 'TB_TBX_VENTA_TRX_INV_ERP_CL') ? ['Fuentes o versiones de la reconstrucción inversa no verificables.'] : []),
      ...(data.sources.commercialBusiness && (data.sources.commercialBusiness.table !== data.sources.commercial?.table
        || data.sources.commercialBusiness.version !== data.sources.commercial?.version)
        ? ['Versiones comerciales incompatibles entre total y desglose.'] : []),
      ...(seed.localDelta !== 0 || !finiteSegmentAmount(seed.opening)
        ? ['Apertura posterior editada o inválida: no se utiliza como cierre financiero del mes anterior.'] : []),
    ];
    let terminal = seed.opening;
    for (let index = anchor.month - 2; index >= 0; index--) {
      const row = months[index], next = financialAt(row.month + 1), fin = row.financial;
      if (row.closing !== null || row.opening !== null || row.stockAnchor) break;
      const boundaryIssues = [...sourceIssues];
      if (!fin || !publishedValid(row.month) || !data.original.filter(r => r.year === 2026 && r.month === row.month
        && collectionIdentity(r.collection) === key).every(r => Number.isInteger(r.records) && r.records > 0))
        boundaryIssues.push('Cierre de Colección sin respaldo original coincidente.');
      if (!finiteSegmentAmount(fin?.closing) || !finiteSegmentAmount(next?.opening)
        || Math.abs(fin.closing - next.opening) > SEGMENT_TOLERANCE)
        boundaryIssues.push('Sin continuidad financiera entre cierre y apertura publicada.');
      if (!fin || ![fin.opening, fin.receipts, fin.adjustments, fin.cost, fin.closing].every(finiteSegmentAmount)
        || Math.abs(fin.opening! + fin.receipts! + fin.adjustments! - fin.cost! - fin.closing!) > SEGMENT_TOLERANCE)
        boundaryIssues.push('Componentes financieros de Colección incompatibles con su cierre publicado.');
      const missing: string[] = [];
      if (!finiteSegmentAmount(row.assignedReceipts)) missing.push('Ingreso del segmento pendiente');
      if (!finiteSegmentAmount(row.adjustmentsAttributed)) missing.push('Ajuste financiero del segmento pendiente');
      if (!finiteSegmentAmount(row.cost)) missing.push('Costo comercial del segmento ausente o inválido; no se supone cero');
      if (row.receiptTotal !== null && finiteSegmentAmount(fin?.receipts)
        && Math.abs(row.receiptTotal - fin.receipts) > SEGMENT_TOLERANCE)
        boundaryIssues.push('Ingresos de Colección incompatibles con la fuente financiera.');
      const rawReceipts = data.receipts.filter(r => (r.year ?? 2026) === 2026 && r.month === row.month && collectionIdentity(r.collection) === key);
      if (rawReceipts.length && !sourceValid('receipts', 'TB_REPORTE_ACUMULATIVO'))
        boundaryIssues.push('Versión de recepciones no verificable.');
      if (options.receiptMethod === 'candidate' && row.receiptPending !== null && Math.abs(row.receiptPending) > SEGMENT_TOLERANCE)
        missing.push('Ingreso de Colección sin atribución completa');
      if (!finiteSegmentAmount(terminal)) boundaryIssues.push('Extremo posterior no finito o inválido.');
      const reason = [...boundaryIssues, ...missing].join('; ') || null;
      if (reason) {
        row.retroactive = { status: boundaryIssues.length ? 'blocked' : 'referential', anchorMonth: anchor.month,
          sourceRevision: revision, closingReference: boundaryIssues.length ? null : terminal, reason, missing,
          warnings: ['No constituye apertura ni cierre completo; reconstrucción detenida en este mes.'] };
        break;
      }
      const opening = terminal! - row.assignedReceipts! - row.adjustmentsAttributed! + row.cost!;
      if (!Number.isFinite(opening)) {
        row.retroactive = {status:'blocked', anchorMonth:anchor.month, sourceRevision:revision, closingReference:null,
          reason:'La ecuación inversa produce un importe no finito.', missing:[], warnings:[]};
        break;
      }
      const warnings = ['Estimación retroactiva desde anclaje posterior; no corresponde a stock físico observado ni implica conciliación.'];
      if (opening < 0) warnings.push('Apertura retroestimada negativa. Revisar compatibilidad financiera y metodología de distribución.');
      if (terminal! < 0) warnings.push('Stock final retroestimado negativo; no se trunca ni se compensa.');
      row.opening = opening;
      row.closing = terminal;
      row.partial = terminal;
      row.operational = opening + row.assignedReceipts! - row.cost!;
      row.openingState = 'retro-estimated';
      row.missing = [];
      row.retroactive = {status:'recovered', anchorMonth:anchor.month, sourceRevision:revision,
        closingReference:terminal, reason:null, missing:[], warnings};
      row.diagnostics.push(...warnings);
      terminal = opening;
    }
    return months;
  }
  const scenarios = [...universe.values()].map(s => run(s.gender, s.type));
  const selected = run(gender, type);
  let modelledCollectionClosing: number | null = null;
  let cumulativeCostGap: number | null = 0;
  selected.forEach((row, index) => {
    if (row.month === anchor?.month) {
      modelledCollectionClosing = openingTotal !== null && openingDelta !== null ? openingTotal + openingDelta : openingTotal;
      cumulativeCostGap = 0;
    }
    row.completeSegmentsTotal = sum(scenarios.map(s => s[index].closing));
    row.partialSegmentsTotal = sum(scenarios.map(s => s[index].partial));
    const targetCost = row.commercialCollectionCost ?? row.futureCollectionCost;
    row.financialCostDifference = row.publishedValid && targetCost !== null && row.financial?.cost !== null && row.financial?.cost !== undefined
      ? targetCost - row.financial.cost : null;
    row.financialDifference = row.publishedValid && row.financial?.closing !== null && row.financial?.closing !== undefined && row.completeSegmentsTotal !== null
      ? row.financial.closing - row.completeSegmentsTotal : null;
    row.beforeAdjustmentDifference = row.publishedValid && row.financial?.closing !== null && row.financial?.closing !== undefined && row.partialSegmentsTotal !== null
      ? row.financial.closing - row.partialSegmentsTotal : null;
    // Collection control uses the independently known total flows, including the explicitly unassigned portion.
    const localReceipt = row.manual.receipts !== undefined;
    const receiptControl = row.receiptDecision?.kind==='observed-partial' ? null : localReceipt && row.receiptTotal !== null && row.receiptDifference !== null
      ? row.receiptTotal - row.receiptDifference : localReceipt ? null : row.receiptTotal;
    if (row.stockAnchor?.kind==='recovery' && row.stockAnchor.localDelta !== null && modelledCollectionClosing !== null)
      modelledCollectionClosing += row.stockAnchor.localDelta; // Explicit local edit only; never inject a reanchoring basis change.
    const collectionBaseCost = row.commercialCollectionCost ?? row.futureCollectionCost;
    const localAdjustmentDelta = row.manual.adjustments !== undefined && row.editable.adjustments
      ? row.adjustmentsAttributed !== null && row.adjustmentTotal !== null && row.adjustmentShare !== null
        ? row.adjustmentsAttributed-row.adjustmentTotal*row.adjustmentShare : null : 0;
    const adjustmentControl = row.adjustmentTotal !== null && localAdjustmentDelta !== null ? row.adjustmentTotal+localAdjustmentDelta : null;
    const localCost = row.manual.cost !== undefined && row.editable.cost;
    const costControl = !localCost ? collectionBaseCost
      : collectionBaseCost !== null && row.cost !== null && row.baselineCost !== null
        ? collectionBaseCost + row.cost - row.baselineCost : null;
    modelledCollectionClosing = modelledCollectionClosing !== null && receiptControl !== null && adjustmentControl !== null && costControl !== null
      ? modelledCollectionClosing + receiptControl + adjustmentControl - costControl : null;
    row.modelledCollectionClosing = modelledCollectionClosing;
    row.modelledCollectionDifference = row.publishedValid && row.financial?.closing !== null && row.financial?.closing !== undefined && modelledCollectionClosing !== null
      ? row.financial.closing - modelledCollectionClosing : null;
    cumulativeCostGap = anchor && row.month >= anchor.month && cumulativeCostGap !== null && row.financialCostDifference !== null ? cumulativeCostGap + row.financialCostDifference : null;
    row.collectionCostGapCumulative = cumulativeCostGap;
    const knownClosings = scenarios.map(s => s[index].closing).filter(finiteSegmentAmount);
    row.knownSegmentClosings = knownClosings.length ? knownClosings.reduce((s,v) => s+v,0) : null;
    row.residualClosing = modelledCollectionClosing !== null && row.knownSegmentClosings !== null ? modelledCollectionClosing - row.knownSegmentClosings : null;
    row.days = calculatePlanningFinancialDays(selected.map(r => ({ year: 2026, month: r.month, closing: r.closing, cost: r.cost })), 2026, row.month).value;
  });
  const tranches = selected.filter(m=>m.stockAnchor!==null).map((m,index,starts)=>{
    const endMonth=starts[index+1]?.month ? starts[index+1].month-1 : 12;
    const rows=selected.filter(r=>r.month>=m.month&&r.month<=endMonth);
    return { anchor:m.stockAnchor!,startMonth:m.month,endMonth,
      completeMonths:rows.filter(r=>r.closing!==null).map(r=>r.month),
      missingMonths:rows.filter(r=>r.closing===null).map(r=>r.month),
      interruptions:rows.filter(r=>r.interruption.length).map(r=>({month:r.month,reasons:r.interruption})) };
  });
  const alignedFrames = (index:number) => new Set(scenarios.map(s=>s[index].stockFrameMonth)).size===1;
  for (const m of selected) m.states=segmentVariableStates(data,m,selected,reference,selectedShare,fullScenario,coverage.complete&&alignedFrames(m.month-1));
  return { tranches, reanchors:tranches.filter(t=>t.anchor.kind==='recovery'), anchor, anchorCandidates, anchorOrigin, coverage, fullScenario, months: selected, reference, share: selectedShare, initial, baseInitial, openingTotal,
    openingAssigned: openingDelta !== null ? openingAssigned + openingDelta : openingAssigned,
    openingDifference: openingDelta !== null ? -openingDelta : null, openingPending,
    allocations: reference.weights.map(r => ({ gender: r.gender, type: r.type, share: r.share, amount: finiteSegmentAmount(openingTotal) && identified(r) ? openingTotal * r.share : null })),
    segmentCount: universe.size, sourceErrors: data.errors };
}

export const SEGMENT_EVIDENCE_LABELS: Record<SegmentEvidence,string> = {
  observed:'OBSERVADO','validated-zero':'CERO VALIDADO',calculated:'CALCULADO',estimated:'ESTIMADO',missing:'SIN DATO',partial:'PARCIAL','not-applicable':'NO APLICA',
};
function segmentVariableStates(data:SegmentReconstructionData,m:ReconstructionMonth,months:ReconstructionMonth[],
  reference:SegmentWeights,share:number|null,fullScenario:boolean,coherent:boolean):Record<SegmentVariable,SegmentVariableState> {
  const actual=m.origin.startsWith('REAL COMERCIAL'),stockReason=m.missing.join('; '),sources=actual?['commercial']:['toolbox','commercial'];
  const base=(evidence:SegmentEvidence,method:string,sourceKeys:string[],reason:string|null=null):SegmentVariableState=>({
    evidence,method,sources:sourceKeys,months:[m.month],missingMonths:reason?[m.month]:[],anchorMonth:m.stockFrameMonth,share,
    warnings:[],reason,reconciliation:'not-checked',
  });
  const commercial=(value:number|null,field:string)=>base(value===null?actual?'partial':'missing':actual?value===0?'validated-zero':'observed':'estimated',
    actual?'Histórico comercial observado':m.origin,sources,value===null?actual?'Importe comercial inválido o incompleto: '+field:
      'Sin movimiento o atribución comercial del segmento; cobertura no confirmada. '+m.origin:null);
  const opening=base(m.opening===null?'missing':m.openingState==='partial-carry'?'partial':'estimated',
    m.stockAnchor?'Apertura de tramo desde saldo financiero de Colección × participación histórica':'Arrastre del mismo tramo',['financial','original','commercial'],
    m.opening===null?stockReason||'Sin apertura financiera o participación respaldada.':m.openingState==='partial-carry'?stockReason:null);
  const receipts=base(m.assignedReceipts===null?'missing':m.receiptDecision?.kind==='observed-partial'&&m.manual.receipts===undefined?'partial':'estimated',m.receiptsOrigin,['receipts','financial','original','commercial','plan'],
    m.assignedReceipts===null?share===null?'Sin participación histórica respaldada para atribuir ingresos.':'Ingreso del segmento sin atribución completa. '+m.receiptsOrigin:null);
  const adjustments=base(m.adjustmentsAttributed===null?'missing':'estimated',m.adjustmentOrigin,['financial','original','commercial','plan'],
    m.adjustmentsAttributed===null?share===null?'Sin participación histórica respaldada para atribuir ajustes.':'Ajuste financiero del segmento no determinado.':null);
  const closing=base(m.closing!==null?'estimated':m.partial!==null?'partial':'missing',
    'Apertura + ingresos + ajustes financieros estimados - costo comercial',['financial','original','commercial','receipts','toolbox','plan'],
    m.closing===null?stockReason||'Componentes insuficientes para un cierre completo.':null);
  for(const s of [opening,closing]) {
    s.months=Array.from({length:m.stockFrameMonth===null?0:m.month-m.stockFrameMonth+1},(_,i)=>m.stockFrameMonth!+i);
    s.missingMonths=months.filter(r=>s.months.includes(r.month)&&r.closing===null).map(r=>r.month);
    if(s===opening) {
      s.months=s.months.filter(month=>month<m.month);
      s.missingMonths=months.filter(r=>s.months.includes(r.month)&&r.closing===null).map(r=>r.month);
      if(m.openingState==='partial-carry')s.reason=months[m.month-2]?.missing.join('; ')||'Arrastre parcial del tramo anterior.';
    }
    if (m.retroactive?.status === 'recovered') {
      s.method = s === opening
        ? 'Estimación retroactiva: cierre - ingresos - ajustes + costo comercial'
        : 'Estimación retroactiva: continuidad con apertura estimada posterior';
      s.anchorMonth = m.retroactive.anchorMonth;
      s.months = Array.from({length:m.retroactive.anchorMonth-m.month},(_,i)=>m.month+i);
      s.missingMonths = [];
    }
    s.reconciliation=!m.retroactive&&coherent&&m.financialDifference!==null&&Math.abs(m.financialDifference)<=SEGMENT_TOLERANCE?'arithmetic-match':'unreconciled';
    s.warnings=[...m.diagnostics];
    if(m.stockAnchor?.kind==='recovery')s.warnings.push('Nuevo tramo estimado; el cambio de base no es recepción ni ajuste físico.');
  }
  const indicator=calculatePlanningFinancialDays(months.map(r=>({year:2026,month:r.month,closing:r.closing,cost:r.cost})),2026,m.month);
  const days=base(m.days===null?'missing':'estimated','Fórmula original de Días Financieros: costo acumulado desde enero',['commercial','toolbox','financial'],
    m.days===null?indicator.description:null);
  days.months=Array.from({length:m.month},(_,i)=>i+1);days.missingMonths=months.filter(r=>r.month<=m.month&&r.cost===null).map(r=>r.month);
  const variation=base(m.variation===null?m.variationReferenceCollection===null?'not-applicable':'missing':actual?'calculated':'estimated',
    'Comparación entre colecciones equivalentes',['commercial',...(!actual?['toolbox']:[])],m.variation===null?m.variationQuality.reason:null);
  variation.warnings=[...m.variationQuality.warnings];
  const result:Record<SegmentVariable,SegmentVariableState>={
    sales:commercial(m.sales,'venta'),cost:commercial(m.cost,'costo'),margin:base(m.margin===null?m.sales===0?'not-applicable':'missing':actual?'calculated':'estimated',
      '(Venta - costo) / venta × 100',sources,m.margin===null?m.sales===0?'Margen porcentual no calculable con venta neta cero.':'Venta o costo incompletos.':null),
    variation,opening,receipts,adjustments,closing,'financial-days':days,
    'coverage-days':base('missing','Fórmula pendiente de definición',[],'Días Cobertura: fórmula no definida.'),
    gmroi:base('missing','Fórmula pendiente de definición',[],'GMROI: fórmula no definida.'),
  };
  for(const [field,s]of Object.entries(result)) {
    s.sources=s.sources.filter(k=>Boolean(data.sources[k]) && (k!=='plan'||m.receiptsOrigin.includes('del plan')||m.adjustmentOrigin.includes('del plan')));
    if(field==='adjustments' && m.month>=10 && m.adjustmentsAttributed===0 && m.manual.adjustments===undefined && !m.adjustmentOrigin.includes('del plan'))
      s.warnings.push('Cero supuesto del escenario inicial; no ajuste observado.');
    if((field==='cost'&&m.cost!==null&&m.cost<0)||(field==='sales'&&m.sales!==null&&m.sales<0))
      s.warnings.push('Movimiento neto negativo observado; signo conservado.');
    if(field==='receipts'&&m.receiptsOrigin.includes('CANDIDATO'))s.warnings.push('Desglose candidato por Género no certificado.');
    if(field==='receipts'&&m.receiptDecision?.kind==='seasonal-zero'&&m.manual.receipts===undefined)
      s.warnings.push('Cero supuesto estacional del prototipo; no es dato real ni acredita cobertura completa.');
    if(field==='receipts'&&m.receiptsOrigin.includes('Cero financiero'))s.warnings.push('Cero supuesto del escenario; no recepción física certificada.');
  }
  if(!fullScenario&&m.operational!==null)result.closing.reason='Saldo operativo antes de ajustes no atribuidos; no es cierre financiero completo.';
  return result;
}
/** Reuses the BRICK alias policy; coexisting aliases remain separate and explicitly unclassified. */
export function segmentBusinessRows(rows: SegmentCommercial[], sales: number | null, cost: number | null,
  mode: 'observed' | 'estimated', origin: string, signed: boolean, positive = false): SegmentBusinessMonth[] {
  if (!rows.length || rows.some(r => r.business === undefined)) return [];
  const aliases = commercialBusinessNames('BRICK & LIFE');
  const ambiguous = new Set(rows.filter(r => aliases.includes(r.business ?? null)).map(r => r.business)).size > 1;
  const known = new Set(['BRICK & LIFE', 'ECOMMERCE', 'MARKETPLACE', 'WHOLESALE']);
  const names = [...new Set(rows.map(r => !ambiguous && aliases.includes(r.business ?? null) ? 'BRICK & LIFE' : r.business ?? null))];
  const netDenominator = sum(rows.map(r => r.cost));
  const groupedCosts = names.map(name => sum(rows.filter(r => (!ambiguous && aliases.includes(r.business ?? null) ? 'BRICK & LIFE' : r.business ?? null) === name).map(r => r.cost)));
  const positiveDenominator = groupedCosts.every(finiteSegmentAmount) ? groupedCosts.filter(v => v! > 0).reduce<number>((s,v) => s+v!,0) : null;
  const denominator = positive ? positiveDenominator : netDenominator;
  const negativeCost = groupedCosts.filter(finiteSegmentAmount).filter(v => v < 0).reduce((s,v) => s+v,0);
  if (mode === 'estimated' && positive && (netDenominator === null || netDenominator <= SEGMENT_TOLERANCE)) return [];
  if (mode === 'estimated' && (denominator === null || denominator <= SEGMENT_TOLERANCE || rows.some(r => r.invalidCost))) return [];
  const groups = names.map(name => {
    const selected = rows.filter(r => (!ambiguous && aliases.includes(r.business ?? null) ? 'BRICK & LIFE' : r.business ?? null) === name);
    const amount = (field: 'sales' | 'cost' | 'units', invalid: 'invalidSales' | 'invalidCost' | 'invalidUnits') =>
      selected.every(r => !r[invalid]) ? sum(selected.map(r => r[field])) : null;
    const rawCost = amount('cost', 'invalidCost'), share = mode === 'estimated' && rawCost !== null ? (positive && rawCost <= 0 ? 0 : rawCost / denominator!) : null;
    const s = mode === 'observed' ? amount('sales', 'invalidSales') : sales !== null && share !== null ? sales * share : null;
    const c = mode === 'observed' ? rawCost : cost !== null && share !== null ? cost * share : null;
    const pending = name === null || !known.has(name) || ambiguous && aliases.includes(name);
    return { name, label: pending ? 'Pendiente de clasificación ? ' + (name ?? 'Sin negocio') : name!,
      sales: s, cost: c, units: mode === 'observed' ? amount('units', 'invalidUnits') : null,
      margin: s !== null && s !== 0 && c !== null ? (1 - c / s) * 100 : null, classificationPending: pending,
      origin: origin + (mode === 'estimated' && positive ? ' Mix positivo por Negocio; costo neto negativo excluido solo del ponderador: ' + negativeCost + ' MM$. ' : '') + (mode === 'observed' ? ' ? NEGOCIO observado' : ' ? Negocio ESTIMADO por mix de costo del segmento, no observado') + (ambiguous ? ' ? Homologación BRICK ambigua: no se fusionaron categorias.' : '') };
  });
  return mode === 'estimated' && !signed && groups.some(r => r.sales !== null && r.sales < 0 || r.cost !== null && r.cost < 0) ? [] : groups;
}
