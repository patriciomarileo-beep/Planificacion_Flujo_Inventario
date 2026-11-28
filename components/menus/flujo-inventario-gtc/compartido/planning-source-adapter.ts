import { selectedCommercialAllocation } from './commercial-distribution';
import type { CommercialDistribution } from './commercial-distribution';
import { businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { BusinessPlanEntry } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { gtcHistoryKey, parseGtcHistoryFilters } from './gtc-history-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import { allocationWarnings } from './gtc-allocation-model';
import type { AllocationPoint, GtcAllocationResponse } from './gtc-allocation-model';
import { collectionSeason } from './historical-planning-base';
import { isReceiptResponse, RECEIPTS_TABLE } from './collection-receipts';
import { selectedReceiptAllocation } from './receipt-distribution';
import type { ReceiptDistribution } from './receipt-distribution';
import type { ReceiptResponse } from './collection-receipts';
import type { AggregatePlanningReference } from './aggregate-planning-reference';

/** Money is already MM CLP. This boundary prepares inputs; it never runs the stock/cost engine. */
export type CollectionPlanningScope = GtcHistoryFilters;
export type PreparedStatus = 'disponible' | 'propuesto' | 'adoptado' | 'manual' | 'pendiente' | 'estimado' | 'supuesto';
export interface AmountReference {
  year: number; month: number; source: string; version: string; collection?: string;
}
export interface PreparedAmount {
  value: number | null;
  status: PreparedStatus;
  origin: string;
  year: number;
  month: number;
  warnings: string[];
  reference?: AmountReference;
  estimation?: CommercialEstimation;
  receiptEstimation?: {
    method: 'referencia-comparable' | 'distribucion-v1';
    phase: CommercialPhase;
    support: 'observacion-comparable';
  };
}
export interface ExplicitPlanningAmount {
  value: number | null;
  status: 'adoptado' | 'manual' | 'supuesto';
  origin: string;
  warnings?: readonly string[];
  reference?: AmountReference;
}
export interface VerifiedBusinessMapping {
  financialBusiness: BusinessPlanEntry['name'];
  historicalBusiness: BusinessPlanEntry['name'];
  evidence: string;
  /** Optional period scope prevents alias mappings from crossing incompatible months. */
  months?: readonly number[];
}
export interface CollectionSourceQuality {
  /** Quality approval belongs to this exact target, historical selection and source revision. */
  targetKey: string;
  referenceKey: string;
  sourceVersion: string;
  comparable: boolean;
  comparisonReason: string;
  includesUnclassified: boolean;
  warnings?: readonly string[];
  netReturnsReviews?: readonly { month: number; historicalBusiness: string | null; reason: string }[];
}
export interface AdoptedCollectionAssumptions {
  scope: CollectionPlanningScope;
  opening?: ExplicitPlanningAmount;
  months?: Readonly<Record<string, {
    receipts?: ExplicitPlanningAmount;
    adjustments?: ExplicitPlanningAmount;
    businesses?: readonly {
      name: BusinessPlanEntry['name'];
      sales?: ExplicitPlanningAmount;
      margin?: ExplicitPlanningAmount;
      cost?: ExplicitPlanningAmount;
    }[];
  }>>;
}
export interface CollectionSourceInput {
  scope: CollectionPlanningScope;
  aggregate: AggregatePlanningReference | null;
  participations: GtcAllocationResponse | null;
  mappings: readonly VerifiedBusinessMapping[];
  quality: CollectionSourceQuality | null;
  adopted?: AdoptedCollectionAssumptions;
  receiptReference?: ReceiptResponse | null;
  /** Derived local baseline only; explicit manual/adopted assumptions always win. */
  automaticReceipts?: boolean;
  receiptDistribution?: ReceiptDistribution;
  commercialDistribution?: CommercialDistribution;
  automaticCommercial?: {
    references: readonly { history: GtcAllocationResponse; mappings: readonly VerifiedBusinessMapping[]; quality: CollectionSourceQuality }[];
    /** Empty by default. These are explicit scenario assumptions, never official Forus rates. */
    catalogCollections?: readonly string[];
    phaseShares?: Partial<Record<CommercialPhase, number>>;
  };
}
export interface PreparedBusiness {
  name: BusinessPlanEntry['name'];
  /** Only prior explicit assumptions populate these fields. Proposals are never adopted here. */
  sales: PreparedAmount;
  margin: PreparedAmount;
  cost: PreparedAmount;
  proposal: {
    sales: PreparedAmount;
    margin: PreparedAmount;
    share: number | null;
    numerator: number | null;
    denominator: number | null;
    sourceBusinesses: Array<string | null>;
  };
}
export interface PreparedCollectionSource {
  scope: CollectionPlanningScope;
  key: string;
  opening: PreparedAmount;
  months: Array<{
    year: number; month: number; financialReady: boolean;
    businesses: PreparedBusiness[];
    /** Completeness flag only: no derived monthly/annual financial totals are produced. */
    salesComplete: boolean;
    receipts: PreparedAmount;
    receiptProposal: PreparedAmount;
    adjustments: PreparedAmount;
  }>;
  commercial?: { lifecycle: string; version: string; financialVersion: string | null; financialScenario: string | null; controls: CommercialControl[] };
  receiptContext: PreparedAmount[];
  unassignedHistoricalBusinesses: Array<{
    year: number; month: number; name: string | null; sales: number | null; origin: string;
  }>;
  warnings: string[];
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-8, Math.abs(a) * 1e-10);
const rangeWarning = 'Participación fuera de 0–100%; se conservan los signos y no se distribuye el plan.';
const unique = (messages: readonly string[]) => [...new Set(messages)];
const validName = (name: string | null) => name === null || typeof name === 'string' && name.trim().length > 0;
const monthKey = (year: number, month: number) => year + '-' + month;
const appliesInMonth = (mapping: VerifiedBusinessMapping, month: number) => mapping.months === undefined
  || Array.isArray(mapping.months) && mapping.months.every(value => Number.isInteger(value) && value >= 1 && value <= 12)
    && new Set(mapping.months).size === mapping.months.length && mapping.months.includes(month);

function validateScope(scope: CollectionPlanningScope): void {
  const parsed = parseGtcHistoryFilters(new URLSearchParams({
    marca: scope.brand, clase: scope.className, anio: String(scope.year),
    coleccion: scope.collection, genero: scope.gender, tipo: scope.type,
  }));
  if (!parsed || gtcHistoryKey(parsed) !== gtcHistoryKey(scope) || scope.year < 2000
    || scope.collection === GTC_ALL || scope.gender !== GTC_ALL || scope.type !== GTC_ALL) {
    throw new Error('Hito 1A requiere Marca/Clase/año válidos, Colección específica y Género/Tipo en Todos.');
  }
}

function explicitAmount(input: ExplicitPlanningAmount | undefined, year: number, month: number, missing: string): PreparedAmount {
  if (!input) return { value: null, status: 'pendiente', origin: missing, year, month, warnings: [] };
  const warnings = [...(input.warnings ?? [])];
  const valid = (input.status === 'manual' || input.status === 'adoptado' || input.status === 'supuesto') && input.origin.trim().length > 0
    && (input.value === null || finite(input.value));
  if (!valid) warnings.push('Supuesto inválido: se requiere procedencia y un valor finito o una ausencia explícita.');
  return { value: valid ? input.value : null, status: valid ? input.status : 'pendiente',
    origin: input.origin, year, month, warnings,
    ...(input.reference ? { reference: { ...input.reference } } : {}) };
}

/** Pure, deterministic and intentionally not a complete SimulationInputs object.
 * Unknown receipts/adjustments remain null: a later integration must not use aggregate zero defaults.
 * In particular, this function neither enables localPlan nor imports any experimental workspace.
 */
function prepareCollectionSource(input: CollectionSourceInput): PreparedCollectionSource {
  const { scope, aggregate, participations: history, mappings, quality } = input;
  validateScope(scope);
  const key = gtcHistoryKey(scope), warnings: string[] = [];
  const adopted = input.adopted && gtcHistoryKey(input.adopted.scope) === key ? input.adopted : undefined;
  if (input.adopted && !adopted) warnings.push('Los supuestos recibidos pertenecen a otro escenario; no se aplicaron.');
  const aggregateMatches = Boolean(aggregate && aggregate.brand === scope.brand
    && aggregate.className === scope.className && aggregate.year === scope.year);
  if (!aggregateMatches) warnings.push('Referencia financiera agregada ausente o incompatible con Marca/Clase/año.');
  const financialEntries = aggregateMatches
    ? Object.entries(aggregate!.businesses).filter(([period]) => period.startsWith(scope.year + '-')).flatMap(([, entries]) => entries) : [];
  const names = [...new Set(financialEntries.map(entry => entry.name))].filter(validName);
  // Preserve an existing local scenario during a missing aggregate read; never invent names from commercial data.
  if (!names.length && adopted) {
    names.push(...new Set(Object.values(adopted.months ?? {}).flatMap(row => row.businesses?.map(entry => entry.name) ?? [])));
    warnings.push('Negocios conservados de supuestos previos; cobertura financiera actual pendiente de validación.');
  }
  const referenceProblems: string[] = [];
  if (!history || history.source !== 'bigquery' || history.kind !== 'participaciones'
    || history.filters.brand !== scope.brand || history.filters.className !== scope.className
    || !Number.isInteger(history.filters.year) || history.filters.year < 1900 || history.filters.year >= scope.year || history.filters.collection === GTC_ALL
    || history.filters.gender !== GTC_ALL || history.filters.type !== GTC_ALL) {
    referenceProblems.push('Sin referencia histórica comparable de Colección para la misma Marca/Clase.');
  }
  if (!quality || !history || quality.targetKey !== key || quality.referenceKey !== gtcHistoryKey(history.filters)
    || quality.sourceVersion !== history.sourceModifiedAt || !quality.sourceVersion.trim()
    || !quality.comparable || !quality.comparisonReason.trim()) {
    referenceProblems.push('Comparabilidad o versión histórica no validada para este escenario.');
  }
  if (!quality?.includesUnclassified) referenceProblems.push('No se verificó que el denominador incluya categorías sin clasificación.');
  referenceProblems.push(...(quality?.warnings ?? []));
  const opening = explicitAmount(adopted?.opening, scope.year, 1, 'Stock inicial pendiente de definición; no hereda inventario agregado.');
  const receipts = input.receiptReference;
  const targetSeason = collectionSeason(scope.collection);
  const sourceSeason = receipts ? collectionSeason(receipts.filters.collection) : null;
  const receiptsMatch = receipts && isReceiptResponse(receipts, receipts.filters)
    && receipts.filters.brand === scope.brand && receipts.filters.className === scope.className
    && targetSeason && sourceSeason && targetSeason.family === sourceSeason.family;
  const receiptProposals: PreparedAmount[] = receiptsMatch ? receipts.rows.map(row => ({
    year: row.year + targetSeason.year - sourceSeason.year, month: row.month,
    value: row.status === 'available' ? row.value : null,
    status: row.status === 'available' ? 'propuesto' as const : 'pendiente' as const,
    origin: 'Supuesto basado en ingreso histórico mensual de ' + receipts.filters.collection
      + ', movimiento ' + row.month + '/' + row.year + '. Sin crecimiento; no es recepción futura confirmada.',
    warnings: [...row.warnings],
    reference: { year: row.year, month: row.month, source: RECEIPTS_TABLE,
      version: receipts.sourceModifiedAt, collection: receipts.filters.collection },
  })) : [];
  const receiptContext = receiptProposals.filter(row => row.year !== scope.year && row.value !== null);
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1, period = monthKey(scope.year, month), previous = adopted?.months?.[period];
    const base = aggregateMatches ? aggregate!.businesses[period] ?? [] : [];
    const baseRows = aggregateMatches ? aggregate!.rows.filter(row => row.year === scope.year && row.month === month) : [];
    const totals = businessPlanTotals(base);
    const baseValid = aggregateMatches && aggregate!.ready && !aggregate!.error && baseRows.length === 1
      && new Set(base.map(entry => entry.name)).size === base.length && base.every(entry => validName(entry.name))
      && finite(baseRows[0].sales) && finite(totals.sales) && close(baseRows[0].sales, totals.sales);
    const monthWarnings = history ? allocationWarnings(history.filters.year, month) : [];
    const businesses = names.map((name): PreparedBusiness => {
      const explicit = previous?.businesses?.filter(entry => entry.name === name) ?? [];
      if (explicit.length > 1) throw new Error('Supuestos por negocio duplicados en ' + period + '.');
      const source = base.find(entry => entry.name === name);
      const problems = [...referenceProblems, ...monthWarnings];
      if (!baseValid) problems.push('Base agregada pendiente, duplicada o sin conciliación de ventas por negocio.');
      const links = mappings.filter(mapping => mapping.financialBusiness === name && appliesInMonth(mapping, month));
      if (!links.length || links.some(link => !validName(link.historicalBusiness) || !link.evidence.trim())) problems.push('Correspondencia de negocio pendiente de verificación.');
      const sourceNames = links.map(link => link.historicalBusiness);
      if (new Set(sourceNames).size !== sourceNames.length
        || sourceNames.some(sourceName => mappings.filter(link => link.historicalBusiness === sourceName && appliesInMonth(link, month)).length !== 1)) {
        problems.push('Correspondencia duplicada o superpuesta; no se asigna un origen a varios negocios.');
      }
      const points: AllocationPoint[] = [];
      for (const sourceName of sourceNames) {
        const matches = history?.points.filter(point => point.month === month && point.business === sourceName) ?? [];
        if (matches.length !== 1) { problems.push('Sin un único período histórico para el negocio relacionado.'); continue; }
        const point = matches[0]; points.push(point);
        if (!Number.isInteger(point.records) || !Number.isInteger(point.selectedRecords)
          || point.records <= 0 || point.selectedRecords <= 0 || point.selectedRecords > point.records
          || !finite(point.totalSales) || !finite(point.selectedSales) || point.totalSales <= 0) {
          problems.push('Registros o importes históricos insuficientes; ausencia no equivale a cero.');
          continue;
        }
        const ratio = point.selectedSales / point.totalSales;
        const review = quality?.netReturnsReviews?.find(item => item.month === month
          && item.historicalBusiness === sourceName && item.reason.trim());
        const reviewedExcess = ratio > 1 && Boolean(review);
        if (finite(point.share) && !close(point.share, ratio)) problems.push('Participación informada inconsistente con sus importes históricos.');
        if (ratio < 0) problems.push('Participación negativa por saldos netos: se conserva el signo, sin propuesta automática de venta negativa.');
        if (ratio > 1 && !reviewedExcess) problems.push('Participación superior al 100%: requiere justificación explícita por devoluciones netas.');
        if (!(point.status === 'available' || reviewedExcess && point.status === 'not-calculable'))
          problems.push('El período histórico no está disponible para propuesta.');
        problems.push(...point.warnings.filter(message => !(reviewedExcess && message === rangeWarning)));
      }
      // Combining verified many-to-one mappings weights amounts, never averages percentages.
      const complete = points.length === links.length && points.length > 0
        && points.every(point => finite(point.totalSales) && finite(point.selectedSales));
      const numerator = complete ? points.reduce((sum, point) => sum + point.selectedSales!, 0) : null;
      const denominator = complete ? points.reduce((sum, point) => sum + point.totalSales!, 0) : null;
      const share = finite(numerator) && finite(denominator) && denominator > 0 && finite(numerator / denominator)
        ? numerator / denominator : null;
      if (share === null) problems.push('Participación no calculable desde importes históricos completos.');
      if (!finite(source?.sales) || source.sales < 0) problems.push('Venta agregada del negocio ausente o no compatible con la propuesta.');
      const product = share !== null && finite(source?.sales) ? source.sales * share : null;
      if (product !== null && !finite(product)) problems.push('Propuesta no finita; no se reemplaza por cero.');
      const reviews = quality?.netReturnsReviews?.filter(item => item.month === month
        && sourceNames.includes(item.historicalBusiness) && item.reason.trim()) ?? [];
      const proposalWarnings = unique([...problems, ...reviews.map(review => 'Revisión de devoluciones netas: ' + review.reason)]);
      const proposed = problems.length === 0 && finite(product);
      const reference = history ? { year: history.filters.year, month, source: history.table, version: history.sourceModifiedAt } : undefined;
      const origin = 'Propuesta de distribución, no presupuesto aprobado. Venta agregada del negocio × venta histórica seleccionada / venta histórica total. '
        + 'Denominador de todas las colecciones y clasificaciones, incluidas las no clasificadas. '
        + (aggregate ? 'Base: ' + aggregate.origin + '; escenario ' + aggregate.scenario + '; versión ' + (aggregate.sourceVersion ?? 'no informada') + '. ' : '')
        + (history ? 'Referencia: ' + gtcHistoryKey(history.filters) + '. ' : '')
        + (quality?.comparisonReason ?? '') + ' Negocio financiero: ' + (name ?? 'Sin negocio informado')
        + '. Orígenes NEGOCIO: ' + sourceNames.map(value => value ?? 'Sin negocio informado').join(', ')
        + '. Correspondencia: ' + links.map(link => link.evidence).join('; ') + '.';
      const amount = (value: number | null, status: PreparedStatus, explanation: string, notes: string[] = []): PreparedAmount => ({
        value, status, origin: explanation, year: scope.year, month, warnings: [...notes], ...(reference ? { reference: { ...reference } } : {}),
      });
      const marginValid = baseValid && finite(source?.margin) && source.margin >= 0 && source.margin <= 100;
      return { name,
        sales: explicitAmount(explicit[0]?.sales, scope.year, month, 'Venta de Colección pendiente de adopción o entrada manual.'),
        margin: explicitAmount(explicit[0]?.margin, scope.year, month, 'Margen de Colección pendiente de adopción o entrada manual.'),
        cost: explicitAmount(explicit[0]?.cost, scope.year, month, 'Costo reservado al motor existente o a una edición explícita; no se calcula aquí.'),
        proposal: {
          sales: amount(proposed ? product : null, proposed ? 'propuesto' : 'pendiente', origin, proposalWarnings),
          margin: amount(marginValid ? source!.margin : null, marginValid ? 'propuesto' : 'pendiente',
            'Hipótesis basada en margen agregado. No es margen histórico detallado ni presupuesto aprobado.',
            marginValid ? [] : ['Margen agregado no disponible o fuera del rango de entrada del motor.']),
          share, numerator: finite(numerator) ? numerator : null, denominator: finite(denominator) ? denominator : null,
          sourceBusinesses: [...sourceNames],
        } };
    });
    const unknown = previous?.businesses?.filter(entry => !names.includes(entry.name)) ?? [];
    if (unknown.length) throw new Error('Hay supuestos para negocios ajenos a la referencia financiera en ' + period + '.');
    return { year: scope.year, month, financialReady: baseValid, businesses,
      salesComplete: names.length > 0 && baseValid && businesses.every(entry => finite(entry.sales.value) && entry.sales.value >= 0
        && (entry.sales.status === 'manual' || entry.sales.status === 'adoptado' || entry.sales.status === 'supuesto')),
      receiptProposal: receiptProposals.find(row => row.year === scope.year && row.month === month)
        ?? { value: null, status: 'pendiente', year: scope.year, month, warnings: [],
          origin: 'Sin referencia financiera compatible para este período; no se hereda el ingreso agregado.' },
      receipts: explicitAmount(previous?.receipts, scope.year, month, 'Ingresos de Colección pendientes; no se distribuyen los ingresos agregados.'),
      adjustments: explicitAmount(previous?.adjustments, scope.year, month, 'Hipótesis de ajustes pendiente; su tratamiento pertenece al motor original.'),
    };
  });
  const unassignedHistoricalBusinesses = history && history.filters.brand === scope.brand && history.filters.className === scope.className ? history.points.filter(point => {
      const links = mappings.filter(mapping => mapping.historicalBusiness === point.business && appliesInMonth(mapping, point.month));
      return point.records > 0 && !(links.length === 1 && names.includes(links[0].financialBusiness) && links[0].evidence.trim());
    })
    .map(point => ({ year: history.filters.year, month: point.month, name: point.business,
      sales: finite(point.selectedSales) ? point.selectedSales : null,
      origin: 'Importe histórico sin correspondencia verificada; no forma parte del plan. Fuente ' + history.table + '; versión ' + history.sourceModifiedAt })) : [];
  return { scope: { ...scope }, key, opening, months, receiptContext, unassignedHistoricalBusinesses,
    warnings: unique([...warnings, ...referenceProblems]) };
}

export type CommercialPhase = 'anticipada' | 'principal' | 'residual' | 'desconocida';
export interface CommercialEstimation {
  method: 'distribucion-v1' | 'participacion-mensual' | 'patron-etapa' | 'parametro-escenario';
  support: 'observacion-comparable' | 'hipotesis-etapa' | 'supuesto-configurado';
  phase: CommercialPhase; referenceCollection: string | null; referenceYear: number | null; donorMonths: number[];
  frame: string;
}
export interface CommercialControl {
  year: number; month: number; name: string | null; aggregate: number | null;
  assigned: number | null; unassigned: number | null;
  status: 'seleccion-y-resto' | 'no-estimable' | 'fuera-de-control'; frame: string | null;
}
export function collectionCommercialPhase(collection: string, year: number, month: number): CommercialPhase {
  const season = collectionSeason(collection);
  if (!season || !Number.isInteger(month) || month < 1 || month > 12) return 'desconocida';
  const first = season.family === 'INVIERNO' ? 3 : season.family === 'VERANO' ? 9 : 1;
  const endYear = season.year + (season.family === 'VERANO' ? 1 : 0);
  const last = season.family === 'INVIERNO' ? 8 : season.family === 'VERANO' ? 2 : 3;
  const index = year * 12 + month;
  return index < season.year * 12 + first ? 'anticipada' : index > endYear * 12 + last ? 'residual' : 'principal';
}
export function collectionLifecycle(collection: string, year: number): string {
  const season = collectionSeason(collection);
  return !season ? 'Colección de ciclo desconocido' : year < season.year ? 'Colección futura · anticipación'
    : year === season.year ? 'Colección del año planificado'
    : 'Colección anterior · edad calendario ' + (year - season.year) + ' año(s)';
}
export function prepareCollectionPlanningSource(input: CollectionSourceInput): PreparedCollectionSource {
  const base = prepareCollectionSource(input);
  const commercial = input.automaticCommercial || input.commercialDistribution ? projectCollectionCommercialYear(input, base) : base;
  return input.automaticReceipts ? projectCollectionReceipts(input, commercial) : commercial;
}

/** Financial references retain collection age and calendar month; no stock or cost formulas here.
 * Missing/ambiguous zeros never become estimates. A stage curve needs a justified financial scale;
 * until supplied, the existing manual receipt input is the explicit scenario fallback.
 */
export function projectCollectionReceipts(input: CollectionSourceInput, prepared?: PreparedCollectionSource): PreparedCollectionSource {
  const base = prepared ?? prepareCollectionSource(input);
  if (input.receiptDistribution) return { ...base, months: base.months.map(month => {
    if (month.receipts.status === 'manual' || month.receipts.status === 'adoptado') return month;
    const selected=selectedReceiptAllocation(input.receiptDistribution!,input.scope.collection,month.month),row=selected.row;
    const reference=row?.reference ? {year:row.reference.year,month:row.reference.month,source:RECEIPTS_TABLE,
      version:row.referenceVersion??'pendiente'} : undefined;
    const value=selected.value;
    const origin=value!==null
      ? (selected.item?.origin??(row?.reference?'Distribuido desde V1: cero asignado por ausencia de participación en la composición completa; no es cero histórico observado.'
          :'Cero del total efectivo V1 sin referencia histórica elegible; no confirma ausencia real de recepciones.'))
        +' Total V1: '+row?.total+' MM CLP. Origen del total efectivo: '+row?.origin+'. Participación: '+(selected.item?.share===null?'manual':(selected.item?.share??0)*100+'%')+'. '+(row?.warnings.join(' ')??'')
      : 'Ingreso no asignable desde V1: '+(row?.warnings.join(' ')??'composición pendiente')+'. El importe no se sustituye por el método comparable.';
    const receipts:PreparedAmount=value!==null?{year:month.year,month:month.month,value,status:'estimado',origin,
      warnings:row?.warnings??[],reference,receiptEstimation:{method:'distribucion-v1',phase:collectionCommercialPhase(input.scope.collection,month.year,month.month),support:'observacion-comparable'}}
      :month.receipts.status==='supuesto'?month.receipts:{...month.receipts,value:null,status:'pendiente',origin,warnings:row?.warnings??[]};
    // The previous comparable proposal is never adopted implicitly in the V1 distribution mode.
    return {...month,receipts,receiptProposal:{...receipts,status:value===null?'pendiente':'propuesto'}};
  }) };
  return { ...base, months: base.months.map(month => {
    if (month.receipts.status === 'manual' || month.receipts.status === 'adoptado') return month;
    const proposal = month.receiptProposal, reference = proposal.reference;
    const phase = collectionCommercialPhase(input.scope.collection, month.year, month.month);
    const historicalPhase = reference?.collection
      ? collectionCommercialPhase(reference.collection, reference.year, reference.month) : 'desconocida';
    const eligible = proposal.status === 'propuesto' && finite(proposal.value) && proposal.value > 0
      && proposal.warnings.length === 0 && reference && reference.year < input.scope.year
      && phase !== 'desconocida' && phase === historicalPhase;
    const receipts: PreparedAmount = eligible ? {
      ...proposal, status: 'estimado',
      origin: 'Ingreso futuro estimado automáticamente: referencia financiera comparable de igual edad y mes, sin crecimiento. '
        + 'No es recepción confirmada, orden de compra, OTB ni presupuesto aprobado. '
        + 'Los escenarios independientes no certifican una distribuci?n completa del agregado.',
      receiptEstimation: { method: 'referencia-comparable', phase, support: 'observacion-comparable' },
    } : month.receipts.status === 'supuesto' ? month.receipts : { ...month.receipts, origin: 'Ingreso no estimable: falta una recepción histórica válida de igual edad y mes. '
      + 'No se repite el lanzamiento de una Colección antigua ni se interpreta ausencia como cero. '
      + 'Puedes introducir un supuesto manual.',
      warnings: [...proposal.warnings] };
    return { ...month, receipts };
  }) };
}
/** Pure commercial allocation only. Stock, costs and financial indicators remain in the existing engine. */
export function projectCollectionCommercialYear(input: CollectionSourceInput, prepared?: PreparedCollectionSource): PreparedCollectionSource {
  const base = prepared ?? prepareCollectionSource(input), season = collectionSeason(input.scope.collection);
  if (input.commercialDistribution) {
    const distribution = input.commercialDistribution;
    const months = base.months.map(month => {
      const businesses = month.businesses.map(original => {
        const selected = selectedCommercialAllocation(distribution, input.scope.collection, month.month, original.name);
        const point = selected.point;
        const reference = point?.referenceYear ? {year:point.referenceYear,month:month.month,
          source:'Histórico comercial por Colección',version:point.referenceVersion??'pendiente'} : undefined;
        const origin = selected.item?.origin ?? (selected.sales !== null
          ? 'Distribuido desde V1: cero asignado por ausencia de participación en una composición completa. No es venta cero observada.'
          : 'Sin asignación comercial sustentada; el importe efectivo V1 permanece en residual.');
        const amount = (field:'sales'|'cost',value:number|null):PreparedAmount => {
          const previous = original[field], explicit = previous.status==='manual'||previous.status==='adoptado';
          if(value===null&&previous.status==='supuesto')return previous;
          return {...previous,value:explicit?previous.value:value,status:explicit?previous.status:value===null?'pendiente':'estimado',
            origin:explicit?previous.origin:origin,warnings:point?.warnings??[],reference};
        };
        const sales = amount('sales',selected.sales), cost = amount('cost',selected.cost);
        // The same weighted-margin helper used by V1; never average percentages.
        const marginValue = businessPlanTotals([{name:original.name,sales:sales.value,cost:cost.value,margin:null}]).margin;
        const margin = original.margin.status==='manual'||original.margin.status==='adoptado' ? original.margin
          : {...original.margin,value:marginValue,status:marginValue===null?'pendiente' as const:'estimado' as const,
            origin:'Margen derivado de la venta y costo efectivos distribuidos con la regla original de Patricio.',warnings:point?.warnings??[],reference};
        return {...original,sales,cost,margin,proposal:{...original.proposal,
          sales:{...sales,status:sales.value===null?'pendiente' as const:'propuesto' as const},
          margin:{...margin,status:margin.value===null?'pendiente' as const:'propuesto' as const},
          share:selected.item?.share??(selected.sales===0?0:null),numerator:null,denominator:null}};
      });
      return {...month,businesses,salesComplete:businesses.length>0&&businesses.every(row=>finite(row.sales.value))};
    });
    return {...base,months,commercial:{lifecycle:collectionLifecycle(input.scope.collection,input.scope.year),version:'distribucion-v1',
      financialVersion:input.aggregate?.sourceVersion??null,financialScenario:input.aggregate?.scenario??null,controls:[]}};
  }
  const references = (input.automaticCommercial?.references ?? []).filter(ref =>
    ref.history.filters.brand === input.scope.brand && ref.history.filters.className === input.scope.className
    && ref.history.filters.gender === GTC_ALL && ref.history.filters.type === GTC_ALL
    && ref.history.filters.year < input.scope.year
    && collectionSeason(ref.history.filters.collection)?.family === season?.family);
  const preparedReferences = references.map(ref => ({ ...ref, prepared: prepareCollectionSource({
    ...input, automaticCommercial: undefined, adopted: undefined, receiptReference: undefined,
    participations: ref.history, mappings: ref.mappings, quality: ref.quality,
  }) }));
  const controls: CommercialControl[] = [];
  const months = base.months.map(month => {
    const phase = collectionCommercialPhase(input.scope.collection, input.scope.year, month.month);
    const businesses = month.businesses.map(original => {
      const source = input.aggregate?.businesses[monthKey(month.year, month.month)]?.find(row => row.name === original.name);
      const validFinancial = month.financialReady && finite(source?.sales) && source.sales >= 0;
      let share: number | null = null, numerator: number | null = null, denominator: number | null = null;
      let estimation: CommercialEstimation | undefined, reference: AmountReference | undefined;
      let historicalBusinesses: Array<string | null> = [];
      let reason = !season ? 'Temporada/año de Colección no interpretables; no se inventa una etapa.'
        : !validFinancial ? 'Referencia financiera por negocio incompleta o sin conciliar.'
        : 'No hay observaciones válidas de la misma etapa de vida. Puedes definir una participación de escenario explícita.';
      const notes: string[] = [];
      for (const ref of preparedReferences) {
        notes.push(...allocationWarnings(ref.history.filters.year, month.month));
        const linked = ref.mappings.filter(link => link.financialBusiness === original.name
          && (!link.months || link.months.includes(month.month))).map(link => link.historicalBusiness);
        notes.push(...ref.history.points.filter(point => point.month === month.month && linked.includes(point.business)).flatMap(point => point.warnings));
      }
      const catalogue = input.automaticCommercial?.catalogCollections ?? [];
      const ambiguousCollection = (encoded: string) => {
        const selected = collectionSeason(encoded);
        return selected && new Set(catalogue.filter(value => {
          const candidate = collectionSeason(value);
          return candidate?.family === selected.family && candidate.year === selected.year;
        })).size > 1;
      };
      const ambiguous = ambiguousCollection(input.scope.collection);
      if (ambiguous) reason = 'Varias denominaciones de catálogo representan la misma temporada/año; cobertura pendiente de distinguir.';
      const eligibleRefs = preparedReferences.filter(ref => {
        if (!season || ambiguous || ambiguousCollection(ref.history.filters.collection)) return false;
        const s = collectionSeason(ref.history.filters.collection)!;
        return ref.history.filters.year - s.year === input.scope.year - season!.year
          || ref.history.filters.collection === input.scope.collection && phase === 'residual';
      });
      if (season && validFinancial) {
        // First choice: same calendar month, equivalent age. A residual proxy only uses residual observations.
        for (const ref of eligibleRefs) {
          const donorPhase = collectionCommercialPhase(ref.history.filters.collection, ref.history.filters.year, month.month);
          const row = ref.prepared.months[month.month - 1].businesses.find(row => row.name === original.name);
          if (donorPhase !== phase || !row || row.proposal.sales.status !== 'propuesto') continue;
          share = row.proposal.share; numerator = row.proposal.numerator; denominator = row.proposal.denominator;
          reference = row.proposal.sales.reference; historicalBusinesses = [...row.proposal.sourceBusinesses];
          estimation = { method: 'participacion-mensual', support: 'observacion-comparable', phase,
            referenceCollection: ref.history.filters.collection, referenceYear: ref.history.filters.year,
            donorMonths: [month.month], frame: JSON.stringify(['mes', ref.history.filters.year, month.month, ref.history.table, ref.history.sourceModifiedAt]) };
          break;
        }
        if (share === null) for (const ref of eligibleRefs) {
          const links = ref.mappings.filter(link => link.financialBusiness === original.name
            && (!link.months || link.months.includes(month.month)));
          if (!links.length) { notes.push('Correspondencia de negocio no verificada o ambigua en la referencia.'); continue; }
          const sourceNames = links.map(link => link.historicalBusiness);
          const targetPoints = ref.history.points.filter(point => point.month === month.month && sourceNames.includes(point.business));
          const badReturns = collectionCommercialPhase(ref.history.filters.collection, ref.history.filters.year, month.month) === phase && targetPoints.some(point => finite(point.selectedSales) && finite(point.totalSales)
            && (point.selectedSales < 0 || point.totalSales <= 0 || point.selectedSales > point.totalSales));
          if (badReturns) { notes.push('Saldos netos negativos o participación superior al 100%; no se corrigen mediante promedios.'); continue; }
          const donors = ref.prepared.months.filter(donor =>
            collectionCommercialPhase(ref.history.filters.collection, ref.history.filters.year, donor.month) === phase)
            .map(donor => ({ month: donor.month, row: donor.businesses.find(row => row.name === original.name) }))
            .filter(item => item.row?.proposal.sales.status === 'propuesto'
              && finite(item.row.proposal.numerator) && finite(item.row.proposal.denominator));
          if (!donors.length) continue;
          numerator = donors.reduce((sum, item) => sum + item.row!.proposal.numerator!, 0);
          denominator = donors.reduce((sum, item) => sum + item.row!.proposal.denominator!, 0);
          if (denominator <= 0 || numerator < 0 || numerator > denominator) continue;
          share = numerator / denominator;
          historicalBusinesses = [...new Set(donors.flatMap(item => item.row!.proposal.sourceBusinesses))];
          estimation = { method: 'patron-etapa', support: 'hipotesis-etapa', phase,
            referenceCollection: ref.history.filters.collection, referenceYear: ref.history.filters.year,
            donorMonths: donors.map(item => item.month), frame: JSON.stringify(['etapa', ref.history.filters.year, donors.map(item => item.month), ref.history.table, ref.history.sourceModifiedAt]) };
          reference = { year: ref.history.filters.year, month: donors[0].month, source: ref.history.table,
            version: ref.history.sourceModifiedAt, collection: ref.history.filters.collection };
          notes.push('Hipótesis de persistencia de participación por etapa: sumas de numeradores / sumas de denominadores de meses válidos; no certifica reparto entre todas las colecciones.');
          break;
        }
        const parameter = input.automaticCommercial?.phaseShares?.[phase];
        if (share === null && finite(parameter) && parameter >= 0 && parameter <= 100) {
          share = parameter / 100; numerator = null; denominator = null; reference = undefined; historicalBusinesses = [];
          estimation = { method: 'parametro-escenario', support: 'supuesto-configurado', phase,
            referenceCollection: null, referenceYear: null, donorMonths: [], frame: JSON.stringify(['parametro', phase, parameter]) };
          notes.push('Parámetro explícito del escenario para meses no estimables; no es una regla oficial ni un dato observado.');
        }
      }
      const estimate = share !== null && validFinancial ? source!.sales! * share : null;
      const available = finite(estimate) && estimate >= 0 && share !== null && share >= 0 && share <= 1 && estimation !== undefined;
      const explanation = available ? 'Estimación comercial automática local, no presupuesto aprobado. ' + estimation!.method
        + ': venta agregada del negocio × participación ' + share + '. Etapa ' + phase
        + (estimation!.referenceCollection ? '; Colección histórica ' + estimation!.referenceCollection + ', movimiento '
          + estimation!.referenceYear + ', meses ' + estimation!.donorMonths.join(',') : '; parámetro de escenario')
        + '. Referencia financiera: ' + (input.aggregate?.origin ?? 'no disponible')
        + '; escenario ' + (input.aggregate?.scenario ?? 'no informado')
        + '; versión ' + (input.aggregate?.sourceVersion ?? 'no informada')
        + (input.aggregate?.hasLocalEdits ? '; incluye ediciones locales agregadas' : '')
        + '. Orígenes NEGOCIO: ' + historicalBusinesses.map(value => value ?? 'Sin negocio informado').join(', ') + '. ' + notes.join(' ') : reason + ' ' + notes.join(' ');
      const proposal: PreparedAmount = { year: month.year, month: month.month,
        value: available ? estimate : null, status: available ? 'estimado' : 'pendiente',
        origin: explanation, warnings: [...notes], ...(reference ? { reference: { ...reference } } : {}),
        ...(estimation ? { estimation } : {}) };
      const choose = (value: PreparedAmount, automatic: PreparedAmount) =>
        value.status === 'manual' || value.status === 'adoptado' ? value : automatic.value !== null ? automatic : value.status === 'supuesto' ? value : automatic;
      const margin: PreparedAmount = { ...original.proposal.margin,
        status: original.proposal.margin.value !== null && original.proposal.margin.status === 'propuesto' ? 'estimado' : 'pendiente',
        origin: 'Hipótesis basada en margen agregado del negocio. No es margen histórico detallado.',
        reference: { year: input.scope.year, month: month.month, source: input.aggregate?.origin ?? 'Referencia financiera agregada',
          version: input.aggregate?.sourceVersion ?? 'no informada' } };
      const sales = choose(original.sales, proposal), finalMargin = choose(original.margin, margin);
      const applied = sales.value;
      const inControl = finite(applied) && validFinancial && applied >= 0 && applied <= source!.sales! + 1e-8;
      controls.push({ year: month.year, month: month.month, name: original.name, aggregate: validFinancial ? source!.sales : null,
        assigned: inControl ? applied : null, unassigned: inControl ? source!.sales! - applied! : null,
        status: inControl ? 'seleccion-y-resto' : finite(applied) && validFinancial ? 'fuera-de-control' : 'no-estimable',
        frame: estimation?.frame ?? null });
      // A zero-cost hypothesis belongs only to its zero-activity hypothesis. New evidence wins.
      const cost = original.cost.status === 'supuesto' && (sales.status !== 'supuesto' || sales.value !== 0)
        ? explicitAmount(undefined, month.year, month.month, 'Costo calculado por el motor con la venta y el margen vigentes.')
        : original.cost;
      return { ...original, sales, margin: finalMargin, cost,
        proposal: { ...original.proposal, sales: proposal, margin, share, numerator, denominator, sourceBusinesses: historicalBusinesses } };
    });
    return { ...month, businesses, salesComplete: businesses.length > 0 && businesses.every(row => finite(row.sales.value)) };
  });
  return { ...base, months, commercial: { lifecycle: collectionLifecycle(input.scope.collection, input.scope.year),
    version: 'collection-life-v1', financialVersion: input.aggregate?.sourceVersion ?? null, financialScenario: input.aggregate?.scenario ?? null, controls } };
}
/** A complete set is checked as a set. Never normalize the selected collection in isolation. */
export function reconcileCollectionCommercialSet(plans: readonly PreparedCollectionSource[], expectedCollections: readonly string[]) {
  const canonical = (value: string) => { const season = collectionSeason(value); return season ? season.family + '-' + season.year : value; };
  const first = plans[0], uniqueKeys = new Set(plans.map(plan => canonical(plan.scope.collection)));
  const compatible = Boolean(first) && uniqueKeys.size === plans.length
    && plans.every(plan => plan.scope.brand === first.scope.brand && plan.scope.className === first.scope.className && plan.scope.year === first.scope.year
      && plan.commercial?.financialVersion === first.commercial?.financialVersion
      && plan.commercial?.financialScenario === first.commercial?.financialScenario);
  const complete = compatible && new Set(expectedCollections).size === expectedCollections.length
    && expectedCollections.length === plans.length && expectedCollections.every(value => plans.some(plan => plan.scope.collection === value));
  return first?.commercial?.controls.map(control => {
    const points = plans.map(plan => plan.commercial?.controls.find(row => row.month === control.month && row.name === control.name));
    const valid = compatible && points.every(point => point?.status === 'seleccion-y-resto' && point.aggregate === control.aggregate);
    const comparableFrame = valid && new Set(points.map(point => point!.frame)).size === 1;
    const assigned = valid ? points.reduce((sum, point) => sum + point!.assigned!, 0) : null;
    const over = assigned !== null && control.aggregate !== null && assigned > control.aggregate + 1e-8;
    return { month: control.month, name: control.name, aggregate: control.aggregate, assigned,
      unassigned: assigned !== null && control.aggregate !== null && !over ? control.aggregate - assigned : null,
      status: !compatible || over ? 'incompatible' : complete && comparableFrame && valid ? 'conjunto-completo' : 'cobertura-parcial',
      warning: 'La igualdad aritmética no certifica conciliación contable entre Toolbox y transacciones.' };
  }) ?? [];
}
