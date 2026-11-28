'use client';

import { useMemo } from 'react';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { collectionCommercialMode, distributeCollectionCommercial } from './commercial-distribution';
import { useCommercialComposition } from './use-allocation-reference';
import type { CommercialCompositionCache } from './use-allocation-reference';
import { acceptedOpeningCurrent, stockDistributionKey } from './stock-opening-distribution';
import type { AggregateStockSource, StockComposition, StockDistributions } from './stock-opening-distribution';
import { distributeCollectionReceipts, receiptPeriodKey } from './receipt-distribution';
import type { ReceiptCompositionFilters } from './receipt-distribution';
import { usePlanningRevision } from './use-planning-cache';
import { gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { useCollectionReceipts, useReceiptComposition } from './use-collection-receipts';
import type { ReceiptCache, ReceiptCompositionCache } from './use-collection-receipts';
import { gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCombination } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { AggregatePlanningReference } from './aggregate-planning-reference';
import type { CollectionSourceInput, CommercialPhase, CollectionPlanningScope, PreparedCollectionSource, VerifiedBusinessMapping } from './planning-source-adapter';
import { prepareCollectionPlanningSource, collectionCommercialPhase } from './planning-source-adapter';
import { gtcHistoryKey } from './gtc-history-model';
import { collectionSeason, commercialSeasonMonths, matchingReferenceRows, suggestHistoryReference } from './historical-planning-base';
import { useAllocationReference } from './use-allocation-reference';
import { allocationWarnings } from './gtc-allocation-model';
import type { GtcAllocationResponse } from './gtc-allocation-model';
import type { AllocationCache } from './use-allocation-reference';
import { collectionAssumptions, collectionEngineInputs, EMPTY_COLLECTION_DRAFT } from './collection-planning-state';
import type { CollectionBasePart, CollectionPlanningAction, CollectionPlanningDrafts } from './collection-planning-state';
import type { BusinessField } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';

export interface CollectionPlanningConnection {
  scope: CollectionPlanningScope;
  catalogRows: readonly GtcCombination[];
  drafts: CollectionPlanningDrafts;
  dispatch: (action: CollectionPlanningAction) => void;
  cache: AllocationCache;
  commercialCompositionCache?: CommercialCompositionCache;
  receiptCache?: ReceiptCache;
  receiptCompositionCache?: ReceiptCompositionCache;
  stockDistributions?: StockDistributions;
  setStockDistributions?: (update: (current: StockDistributions) => StockDistributions) => void;
  stockCache?: Map<string, StockComposition>;
}
/** Summer January/February must use the following movement year of the comparable collection. */
export function collectionHistoryReference(scope: CollectionPlanningScope, rows: readonly GtcCombination[]) {
  const reference = suggestHistoryReference(scope, rows);
  const target = collectionSeason(scope.collection), comparable = collectionSeason(reference.collection);
  if (target?.family === 'VERANO' && scope.year === target.year + 1 && comparable?.family === 'VERANO') {
    const movementYear = comparable.year + 1;
    const available = matchingReferenceRows(rows.filter(row => row.brand === scope.brand && row.className === scope.className), reference)
      .some(row => row.years.includes(movementYear));
    return { ...reference, year: available && movementYear < scope.year ? movementYear : null };
  }
  return reference;
}
/** BRICK equivalence was confirmed by the user. Preserve raw NEGOCIO and complete channel coverage. */
export function collectionBusinessMappings(names: readonly (string | null)[], history: GtcAllocationResponse | null,
  verified: Readonly<Record<string, boolean>>, referenceId: string | null) {
  const mappings: VerifiedBusinessMapping[] = [];
  const matches = names.filter(name => name !== 'BRICK & LIFE'
    && history?.points.some(point => point.records > 0 && point.business === name));
  const verification = (name: string | null) => JSON.stringify([referenceId, name]);
  const knownNames = ['ECOMMERCE', 'MARKETPLACE', 'WHOLESALE'];
  for (const name of matches) if (knownNames.includes(name ?? '') || verified[verification(name)]) mappings.push({
    financialBusiness: name, historicalBusiness: name, evidence: knownNames.includes(name ?? '')
      ? 'Correspondencia por nombre verificada para V2: NEGOCIO ' + name + ' → negocio financiero del mismo nombre; todos sus CANAL. Referencia ' + referenceId
      : 'Correspondencia de igual nombre confirmada por el planificador para ' + referenceId,
  });
  const issues: Array<{ month: number; reason: string }> = [];
  if (names.includes('BRICK & LIFE') && history) {
    const aliases = ['BRICK & MORTAR', 'BRICK & LIFE'];
    const observed = aliases.filter(name => history.points.some(point => point.records > 0 && point.business === name));
    for (let month = 1; month <= 12; month++) {
      const origins = aliases.filter(name => history.points.some(point => point.month === month && point.records > 0 && point.business === name));
      if (origins.length > 1 || names.includes('BRICK & MORTAR') && origins.includes('BRICK & MORTAR')) {
        issues.push({ month, reason: 'Ambigüedad BRICK: ambos nombres o destinos están presentes; cobertura pendiente, no se suman importes.' });
        continue;
      }
      const origin = origins[0] ?? (observed.length === 1 ? observed[0] : undefined);
      if (origin) mappings.push({ financialBusiness: 'BRICK & LIFE', historicalBusiness: origin, months: [month],
        evidence: 'Regla de negocio confirmada por el usuario: BRICK & MORTAR = BRICK & LIFE. Dimensión NEGOCIO, todos sus CANAL; sin reclasificar canales.' });
    }
  }
  return { mappings, matches, verification, issues };
}
/** Derived display information only; the existing adapter and reducer remain the financial authorities. */
export function collectionProposalProgress(prepared: PreparedCollectionSource | null) {
  const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const mainMonths = prepared ? commercialSeasonMonths(prepared.scope) : [];
  const all = prepared?.months.flatMap(month => month.businesses) ?? [];
  const available = (row: typeof all[number], field: 'sales' | 'margin') =>
    !row.proposal.sales.warnings.some(warning => /registros repetidos/.test(warning))
    && row[field].status === 'pendiente' && row.proposal[field].status === 'propuesto' && finite(row.proposal[field].value)
    && (field !== 'margin' || !['manual', 'adoptado'].includes(row.cost.status));
  const businesses = [...new Set(all.map(row => row.name))].map(name => {
    const rows = all.filter(row => row.name === name);
    const proposals = rows.filter(row => available(row, 'sales')).length;
    const adopted = rows.filter(row => row.sales.status === 'adoptado' && finite(row.sales.value)).length;
    const manual = rows.filter(row => row.sales.status === 'manual' && finite(row.sales.value)).length;
    const reasons = [...new Set(rows.flatMap(row => row.proposal.sales.warnings))];
    const automatic = rows.filter(row => row.sales.status === 'estimado').length;
    const reason = automatic ? automatic + ' ventas automáticas estimadas' : proposals ? proposals + ' ventas mensuales para adoptar'
      : adopted + manual === 12 ? 'Ventas definidas para los doce meses'
      : reasons.some(reason => /Correspondencia/.test(reason)) ? 'Correspondencia de negocio pendiente'
      : reasons.some(reason => /Comparabilidad/.test(reason)) ? 'Confirmar comparabilidad de la referencia'
      : reasons.some(reason => /Base agregada/.test(reason)) ? 'Base financiera por negocio no disponible o sin conciliar'
      : reasons.some(reason => /Sin un único|insuficientes|Sin referencia/.test(reason)) ? 'Sin registros o participaciones utilizables'
      : 'Sin propuestas de venta utilizables';
    return { name, automatic, proposals, adopted, manual, reason, reasons,
      proposalMonths: prepared?.months.filter(month => month.businesses.some(row => row.name === name && available(row, 'sales'))).map(month => month.month) ?? [] };
  });
  const periods = prepared?.months.map(month => ({
    month: month.month, main: mainMonths.includes(month.month),
    sales: month.businesses.filter(row => available(row, 'sales')).length,
    margins: month.businesses.filter(row => available(row, 'margin')).length,
    warned: month.businesses.some(row => row.proposal.sales.warnings.some(warning => /registros repetidos/.test(warning))),
    missingBusinesses: month.businesses.filter(row => row.sales.value === null).map(row => row.name),
  })) ?? [];
  return { businesses, periods, mainMonths,
    mainAdoptable: periods.some(period => period.main && !period.warned && period.sales + period.margins > 0),
    sales: all.filter(row => available(row, 'sales')).length,
    margins: all.filter(row => available(row, 'margin')).length,
    adopted: businesses.reduce((sum, row) => sum + row.adopted, 0),
    manual: businesses.reduce((sum, row) => sum + row.manual, 0),
    excludedMonths: prepared?.months.filter(month => month.businesses.some(row =>
      row.proposal.sales.warnings.some(warning => /registros repetidos/.test(warning)))).map(month => month.month) ?? [] };
}
export function collectionReferenceComparable(scope: CollectionPlanningScope,
  reference: { collection: string; year: number | null }): boolean {
  const target = collectionSeason(scope.collection), source = collectionSeason(reference.collection);
  return Boolean(target && source && target.family === source.family && source.year < target.year
    && reference.year === source.year + scope.year - target.year && reference.year < scope.year);
}
export function collectionBaseAvailability(prepared: PreparedCollectionSource | null,
  draft: import('./collection-planning-state').CollectionPlanningDraft,
  state: { part: CollectionBasePart; commercialReady: boolean; receiptsReady: boolean; token: string }) {
  const main = prepared ? commercialSeasonMonths(prepared.scope) : [];
  const rows = prepared?.months.filter(month => main.includes(month.month)) ?? [];
  const eligible = rows.flatMap(month => month.businesses).filter(row => row.proposal.sales.status === 'propuesto'
    && !row.proposal.sales.warnings.some(warning => /registros repetidos/.test(warning)));
  const sales = eligible.filter(row => row.sales.status === 'pendiente').length;
  const margins = eligible.filter(row => row.margin.status === 'pendiente' && row.proposal.margin.status === 'propuesto'
    && !['manual', 'adoptado'].includes(row.cost.status)).length;
  const validReceipts = prepared?.months.filter(row => row.receiptProposal.status === 'propuesto'
    && row.receiptProposal.value !== null && !row.receiptProposal.warnings.length) ?? [];
  const receipts = validReceipts.filter(row => row.receipts.status === 'pendiente'
    && draft.months[row.year + '-' + row.month]?.receipt === undefined
    && !draft.months[row.year + '-' + row.month]?.receiptBase).length;
  const commercial = state.commercialReady && eligible.length > 0;
  const financial = state.receiptsReady && validReceipts.length > 0;
  const ready = state.part === 'all' ? commercial && financial : state.part === 'commercial' ? commercial : financial;
  return { ...state, ready, sales: state.part === 'receipts' ? 0 : sales, margins: state.part === 'receipts' ? 0 : margins,
    receipts: state.part === 'commercial' ? 0 : receipts,
    hasChanges: (state.part !== 'receipts' && sales + margins > 0) || (state.part !== 'commercial' && receipts > 0),
    main, salesMonths: rows.filter(month => month.businesses.some(row => eligible.includes(row))).map(row => row.month),
    receiptMonths: validReceipts.map(row => row.month),
    businessNames: [...new Set(eligible.map(row => row.name))], commercial, financial };
}
/** Two bounded reference frames preserve collection age relative to movement year. */
export function annualCollectionReferences(scope: CollectionPlanningScope, rows: readonly GtcCombination[]) {
  const target = collectionSeason(scope.collection);
  if (!target) return [];
  const scoped = rows.filter(row => row.brand === scope.brand && row.className === scope.className);
  const years = [...new Set(scoped.flatMap(row => row.years))].filter(year => year < scope.year).sort((a, b) => b - a);
  const candidates = years.flatMap(year => {
    const sourceYear = target.year - (scope.year - year);
    const matching = scoped.filter(row => {
      const season = collectionSeason(gtcValue(row.collection));
      return season?.family === target.family && season.year === sourceYear && row.years.includes(year);
    });
    const values = [...new Set(matching.map(row => gtcValue(row.collection)))];
    return values.length === 1 ? [{ collection: values[0], gender: scope.gender, type: scope.type, year }] : [];
  }).slice(0, 2);
  if (!candidates.length && scope.year > target.year) {
    const year = years.find(year => scoped.some(row => gtcValue(row.collection) === scope.collection && row.years.includes(year)));
    if (year !== undefined) candidates.push({ collection: scope.collection, gender: scope.gender, type: scope.type, year });
  }
  return candidates;
}
export function annualReferenceComparable(scope: CollectionPlanningScope, reference: { collection: string; year: number | null }) {
  if (reference.year === null || reference.year >= scope.year) return false;
  const target = collectionSeason(scope.collection), source = collectionSeason(reference.collection);
  return Boolean(target && source && target.family === source.family
    && (scope.year - target.year === reference.year - source.year
      || reference.collection === scope.collection && scope.year > target.year));
}
export function useCollectionPlanning(connection: CollectionPlanningConnection | undefined, aggregate: AggregatePlanningReference, stockSource?: AggregateStockSource | null) {
  const scope = connection?.scope;
  const commercialMode = scope ? collectionCommercialMode(connection!.drafts,scope) : 'conservative';
  const draft = scope ? connection!.drafts[gtcHistoryKey(scope)] ?? EMPTY_COLLECTION_DRAFT : EMPTY_COLLECTION_DRAFT;
  const legacyReceiptReference = useMemo(() => scope ? collectionHistoryReference(scope, connection!.catalogRows) : null,
    [scope?.brand, scope?.className, scope?.year, scope?.collection, connection?.catalogRows]);
  const annualReferences = scope ? annualCollectionReferences(scope, connection!.catalogRows) : [];
  const automaticReference = annualReferences[0] ?? legacyReceiptReference;
  const reference = scope && draft.commercialReference
    ? { ...draft.commercialReference, gender: scope.gender, type: scope.type } : automaticReference;
  const referenceChoices = scope ? connection!.catalogRows.filter(row => row.brand === scope.brand && row.className === scope.className)
    .flatMap(row => row.years.map(year => ({ collection: gtcValue(row.collection), gender: scope.gender, type: scope.type, year })))
    .filter((row, index, rows) => row.year < scope.year && collectionSeason(row.collection)?.family === collectionSeason(scope.collection)?.family
      && rows.findIndex(other => other.collection === row.collection && other.year === row.year) === index) : [];
  const comparable = Boolean(scope && reference && annualReferenceComparable(scope, reference)
    && referenceChoices.some(row => row.collection === reference.collection && row.year === reference.year));
  const filters = scope && reference?.year !== null && reference?.year !== undefined
    ? { brand: scope.brand, className: scope.className, ...reference, year: reference.year } : null;
  const receiptCollection = draft.receiptReferenceCollection ?? draft.commercialReference?.collection ?? legacyReceiptReference?.collection ?? scope?.collection;
  const receiptSeason = receiptCollection ? collectionSeason(receiptCollection) : null;
  const targetReceiptSeason = scope ? collectionSeason(scope.collection) : null;
  // Query the reference's equivalent movement year, not its launch year. This also covers older collections.
  const receiptMovementYear = scope && receiptSeason && targetReceiptSeason
    ? receiptSeason.year + scope.year - targetReceiptSeason.year : null;
  const receiptFilters = scope && receiptCollection && receiptSeason && targetReceiptSeason && receiptMovementYear !== null
    && receiptSeason.family === targetReceiptSeason.family
    ? { brand: scope.brand, className: scope.className, collection: receiptCollection,
      firstYear: receiptMovementYear - 1, lastYear: receiptMovementYear + 1 } : null;
  const receiptRead = useCollectionReceipts(draft.receiptMethod === 'comparable' ? receiptFilters : null, connection?.receiptCache);
  const receiptCollections = scope ? [...new Set([scope.collection, ...(connection?.catalogRows ?? [])
    .filter(row => row.brand === scope.brand && row.className === scope.className)
    .map(row => gtcValue(row.collection))])].filter(value => collectionSeason(value)?.family === targetReceiptSeason?.family) : [];
  const allocation = useAllocationReference(draft.commercialMethod==='collection-life-v1'?filters:null, connection?.cache);
  const data = allocation.data;
  const needsOtherFrame = data && data.points.some(point => point.selectedRecords === 0 || point.status !== 'available'
    || point.warnings.length > 0 || allocationWarnings(data.filters.year, point.month).length > 0);
  const otherReference = annualReferences.find(choice => choice.year < (reference?.year ?? 0));
  const otherFilters = scope && needsOtherFrame && otherReference
    ? { brand: scope.brand, className: scope.className, ...otherReference } : null;
  const otherAllocation = useAllocationReference(draft.commercialMethod==='collection-life-v1'?otherFilters:null, connection?.cache);
  const referenceId = data ? JSON.stringify([gtcHistoryKey(data.filters), data.sourceModifiedAt]) : null;
  const names = [...new Set(Object.values(aggregate.businesses).flatMap(entries => entries.map(entry => entry.name)))];
  const { mappings, matches, verification, issues: mappingIssues } = collectionBusinessMappings(names, data, draft.verifiedBusinesses, referenceId);
  const stockDistribution = stockSource ? connection?.stockDistributions?.[stockDistributionKey(stockSource)] : undefined;
  const openingStale = Boolean(scope && draft.openingBase && !draft.openingManual
    && !acceptedOpeningCurrent(draft.openingBase, stockSource, stockDistribution, scope.collection));
  const adopted = scope ? collectionAssumptions(scope, draft, stockSource, stockDistribution) : undefined;
  const missingNames = Object.values(adopted?.months ?? {}).flatMap(month => month.businesses ?? [])
    .some(entry => !names.includes(entry.name));
  // A changed or incomplete financial catalogue cannot erase an existing local scenario.
  const financialReference = missingNames ? null : aggregate;
  const sourceInput: CollectionSourceInput | null = scope ? {
    scope, aggregate: financialReference, participations: data, mappings,
    quality: data ? { targetKey: gtcHistoryKey(scope), referenceKey: gtcHistoryKey(data.filters),
      sourceVersion: data.sourceModifiedAt, comparable,
      comparisonReason: comparable
        ? 'Colección de la misma familia y año de movimiento equivalente según el calendario comercial. Solo se convierte en supuesto mediante adopción explícita.'
        : 'Comparabilidad no establecida: revisa Colección y año real del movimiento.',
      // The existing ALLOCATION_QUERY denominator contains both selected and other rows, including NULL dimensions.
      includesUnclassified: true } : null,
    adopted, receiptReference: receiptRead.data, automaticReceipts: true,
    automaticCommercial: { catalogCollections: [...new Set(connection!.catalogRows
      .filter(row => row.brand === scope.brand && row.className === scope.className).map(row => gtcValue(row.collection)))], references: [data, otherAllocation.data].flatMap(history => {
      if (!history) return [];
      return [{ history, mappings: collectionBusinessMappings(names, history, draft.verifiedBusinesses,
        JSON.stringify([gtcHistoryKey(history.filters), history.sourceModifiedAt])).mappings,
        quality: { targetKey: gtcHistoryKey(scope), referenceKey: gtcHistoryKey(history.filters),
          sourceVersion: history.sourceModifiedAt, comparable: annualReferenceComparable(scope, history.filters),
          comparisonReason: 'Misma edad calendario y etapa comercial; la misma Colección solo aporta observaciones residuales cuando corresponde.',
          includesUnclassified: true } }];
    }), phaseShares: Object.fromEntries(Object.entries(draft.commercialPhaseShares ?? {})
      .filter(([, raw]) => raw.trim() !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0 && Number(raw) <= 100)
      .map(([phase, raw]) => [phase, Number(raw)])) },

  } : null;
  const receiptRevision=usePlanningRevision('history');
  const compositionFilters:ReceiptCompositionFilters|null=scope&&draft.receiptMethod!=='comparable'
    && Object.keys(aggregate.receiptReferences??{}).length ? {brand:scope.brand,className:scope.className,
      periods:[...new Map(Object.values(aggregate.receiptReferences??{}).map(r=>[receiptPeriodKey(r),{year:r.year,month:r.month}])).values()]} : null;
  const receiptComposition=useReceiptComposition(compositionFilters,connection?.receiptCompositionCache,receiptRevision,aggregate.receiptHistoryVersion);
  const receiptDistribution=scope&&draft.receiptMethod!=='comparable'?distributeCollectionReceipts(aggregate,receiptComposition.data,connection!.drafts):null;
  if(sourceInput&&receiptDistribution)sourceInput.receiptDistribution=receiptDistribution;
  // One reference frame set for the whole financial scenario, independent of the selected cohort.
  const commercialYears = scope ? [...new Set(connection!.catalogRows.filter(row=>row.brand===scope.brand&&row.className===scope.className)
    .flatMap(row=>row.years))].filter(year=>year<scope.year).sort((a,b)=>b-a).slice(0,2) : [];
  const commercialFilters = (year:number|undefined) => scope && year!==undefined && draft.commercialMethod!=='collection-life-v1'
    ? {...scope,year,collection:GTC_ALL,gender:GTC_ALL,type:GTC_ALL} : null;
  const commercialComposition = useCommercialComposition(commercialFilters(commercialYears[0]),connection?.commercialCompositionCache,receiptRevision);
  const previousComposition = useCommercialComposition(commercialFilters(commercialYears[1]),connection?.commercialCompositionCache,receiptRevision);
  const commercialDistribution = scope && draft.commercialMethod!=='collection-life-v1'
    ? distributeCollectionCommercial(aggregate,[commercialComposition.data,previousComposition.data].filter((data):data is NonNullable<typeof data>=>Boolean(data)),connection!.drafts,commercialMode) : null;
  if(sourceInput&&commercialDistribution)sourceInput.commercialDistribution=commercialDistribution;
  const prepared = sourceInput ? prepareCollectionPlanningSource(sourceInput) : null;
  const receiptAdoptable = prepared?.months.filter(row => row.receiptProposal.status === 'propuesto'
    && row.receiptProposal.value !== null && row.receipts.status === 'pendiente'
    && !row.receiptProposal.warnings.length
    && draft.months[row.year + '-' + row.month]?.receipt === undefined
    && !draft.months[row.year + '-' + row.month]?.receiptBase) ?? [];
  const receiptCounts = {
    automatic: prepared?.months.filter(row => row.receipts.status === 'estimado').length ?? 0,
    adopted: prepared?.months.filter(row => row.receipts.status === 'adoptado' && row.receipts.value !== null).length ?? 0,
    manual: prepared?.months.filter(row => row.receipts.status === 'manual' && row.receipts.value !== null).length ?? 0,
    supposed: prepared?.months.filter(row => row.receipts.status === 'supuesto' && row.receipts.value !== null).length ?? 0,
    missing: prepared?.months.filter(row => row.receipts.value === null).length ?? 12,
  };
  const receiptSuggestion = (period: string) => {
    const row = prepared?.months.find(row => row.year + '-' + row.month === period);
    return row?.receiptProposal.status === 'propuesto' ? row.receiptProposal.value : undefined;
  };
  const receiptOrigin = (period: string) => {
    const row = prepared?.months.find(row => row.year + '-' + row.month === period);
    if (!row) return 'Ingreso pendiente para la Colección seleccionada.';
    const actual = row.receipts, proposal = row.receiptProposal;
    const reference = actual.reference ?? proposal.reference;
    return actual.status + ' · ' + actual.origin
      + (actual.value === null ? ' ' + proposal.origin + ' ' + proposal.warnings.join(' ') : '')
      + (reference ? ' Fuente ' + reference.source + '; versión ' + reference.version
        + '; Colección ' + reference.collection + '; movimiento ' + reference.month + '/' + reference.year + '.' : '');
  };
  const commercialReady = commercialDistribution ? aggregate.ready&&!commercialComposition.loading&&!previousComposition.loading&&!commercialComposition.error&&!previousComposition.error
    : comparable && Boolean(data) && !allocation.loading && !allocation.error
    && financialReference?.ready === true && !financialReference.error;
  const receiptsReady = receiptDistribution ? !receiptComposition.loading && !receiptComposition.error
    && receiptDistribution.months.every(m=>m.total!==null)
    : Boolean(receiptRead.data) && !receiptRead.loading && !receiptRead.error;
  const preparationToken = JSON.stringify([prepared?.key, filters, receiptFilters, comparable, commercialReady, receiptsReady,
    data?.sourceModifiedAt, receiptRead.data?.sourceModifiedAt, financialReference?.sourceVersion, financialReference?.scenario,
    prepared?.months.map(month => [month.month,
      month.businesses.map(row => [row.name, row.proposal.sales, row.proposal.margin]), month.receiptProposal])]);
  const preparation = (part: CollectionBasePart) => collectionBaseAvailability(prepared, draft, {
    part, commercialReady, receiptsReady, token: preparationToken,
  });
  const automaticCount = prepared?.months.flatMap(month => month.businesses).filter(row => row.sales.status === 'estimado').length ?? 0;
  const unestimable = prepared?.months.map(month => ({ month: month.month,
    businesses: month.businesses.filter(row => row.sales.value === null).map(row => row.name) })).filter(row => row.businesses.length > 0) ?? [];
  const bridge = prepared ? collectionEngineInputs(prepared, draft) : null;
  const progress = collectionProposalProgress(prepared);
  const selectedPoints = data?.points.filter(point => point.selectedRecords > 0) ?? [];
  const historicalMonths = [...new Set(selectedPoints.map(point => point.month))].sort((a, b) => a - b);
  const referenceStatus = !filters ? 'Referencia histórica no cargada: el catálogo no ofrece un año de movimiento anterior para esta selección.'
    : allocation.loading ? 'Consultando referencia histórica mediante GET · detalle=participaciones.'
    : allocation.error ? 'No se pudo cargar la referencia histórica: ' + allocation.error
    : data && !selectedPoints.length ? 'Referencia histórica cargada, sin registros para la Colección consultada.'
    : data ? 'Referencia histórica cargada · meses con registros: ' + historicalMonths.join(', ') + '.'
    : 'Referencia histórica no cargada.';

  const origin = (period: string, name: string | null, field: BusinessField) => {
    const month = Number(period.split('-')[1]), row = prepared?.months[month - 1]?.businesses.find(item => item.name === name);
    if (!row) return 'Pendiente de datos para la Colección seleccionada.';
    const actual = row[field];
    const suggestion = field === 'cost' ? null : row.proposal[field];
    return (field === 'cost' && actual.status === 'pendiente'
      ? 'Costo calculado mediante las reglas originales de venta y margen; pendiente si falta una entrada.'
      : actual.status + ' · ' + actual.origin)
      + (suggestion?.status === 'propuesto' && actual.status !== 'estimado' ? ' Propuesta no adoptada: ' + suggestion.value + '. ' + suggestion.origin : '')
      + ([...actual.warnings, ...(suggestion?.warnings ?? [])].length ? ' Advertencias: ' + [...new Set([...actual.warnings, ...(suggestion?.warnings ?? [])])].join(' ') : '')
      + (actual.status === 'manual' && actual.value === 0 && field === 'sales' ? ' Sin actividad planificada por decisión explícita; no es un cero histórico.' : '')
      + (actual.reference ? ' Referencia ' + actual.reference.month + '/' + actual.reference.year + '; ' + actual.reference.source + '.' : '');
  };
  const suggestion = (period: string, name: string | null, field: BusinessField) => {
    if (field === 'cost') return undefined;
    const row = prepared?.months[Number(period.split('-')[1]) - 1]?.businesses.find(item => item.name === name);
    return row && row.proposal[field].status === 'propuesto' ? row.proposal[field].value : undefined;
  };
  return { commercialMode, commercialComposition, previousComposition, commercialDistribution, receiptComposition, receiptDistribution, sourceInput, openingStale, receiptCounts, automaticCount, unestimable, otherAllocation, annualReferences, receiptRead, receiptCollection, receiptCollections, receiptFilters, receiptAdoptable, receiptSuggestion, receiptOrigin, preparation, preparationToken, commercialReady, receiptsReady, comparable, referenceChoices, scope, draft, reference, referenceId, allocation, matches, verification, prepared, bridge, origin, suggestion, progress, referenceStatus, mappingIssues,
    historicalMonths,
    noReferenceMonths: Array.from({ length: 12 }, (_, i) => i + 1).filter(month => !historicalMonths.includes(month)),
    financialWarning: missingNames ? 'La cobertura de negocios de la referencia cambió. Se conservaron los supuestos locales; las propuestas quedan pendientes.' : null,
    label: scope ? [scope.brand, scope.className, gtcLabel(scope.collection)].join(' / ') : '',
    partial: prepared?.months.some(month => month.businesses.some(row => row.proposal.sales.status !== 'propuesto')) ?? true,
    adoptable: progress.sales + progress.margins > 0 };
}
