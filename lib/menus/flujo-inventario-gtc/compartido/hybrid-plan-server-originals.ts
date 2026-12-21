import { createHash, randomUUID } from 'node:crypto';
import { createPlanningScenarioSession, createPlanningScenarioSessionRegistry, planningSessionOriginalIntact } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session';
import { assertRecoveredPlanningSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-recovery';
import type { PlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session-model';
import type { ScenarioPlanningPolicies } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-policies';
import { hybridBoundOriginal, hybridComparableOriginalContent } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity';
import { scenarioCanonical } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model';
import type { HybridOriginalRegistration } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity';
import { accessScope, canAccessBrand, canEditCompanyData } from '../../../compartido/company-policy';
import { parseAnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { provisionalSalesBase } from '../../flujo-inventario/compartido/inventory-budget';
import { defaultToolboxSalesScenario, previousMonthBoundary, toolboxScenarioSales, toolboxScenarioCosts, toolboxScenarioMargins } from './flujo-inventario-sales';
import { v2CommercialValues } from './flujo-inventario-sales-v2';
import { GTC_ALL } from './gtc-catalog';
import { saveAssert } from './hybrid-plan-save-transport';
import { automaticFinancialContext } from '../../../../components/menus/flujo-inventario-gtc/compartido/automatic-financial-context';
import { simulateInventory } from '../../../../components/menus/flujo-inventario-gtc/compartido/projection-model';
import { scenarioYearMonths } from '../../../../components/menus/flujo-inventario-gtc/compartido/scenario-year';
import { historicalMeanReceiptProjection, withoutMeanReceiptForecast } from '../../../../components/menus/flujo-inventario-gtc/compartido/general-receipt-forecast';
import { generalReceiptAnchor, connectEstimatedReceiptAnchor } from '../../../../components/menus/flujo-inventario-gtc/compartido/intermediate-receipt-anchor';
import { baseReceiptAnchor, distributeBaseCommercial } from '../../../../components/menus/flujo-inventario-gtc/compartido/intermediate-base-planning';
import { deriveHybridReceiptSnapshot, hybridReceiptSource } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-receipts';
import { deriveHybridStockSnapshot, hybridStockSource } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-stocks';
import { simulateJointReplenishment } from '../../../../components/menus/flujo-inventario-gtc/compartido/intermediate-replenishment';
import { jointProjectedReceipts } from '../../../../components/menus/flujo-inventario-gtc/compartido/intermediate-receipt-presentation';
import { auxiliaryCoverageCosts } from '../../../../components/menus/flujo-inventario-gtc/compartido/coverage-cost-horizon';
import { distributeIntermediateBusinesses } from '../../../../components/menus/flujo-inventario-gtc/compartido/intermediate-business-distribution';
import { createIntermediatePlanningAdapter } from '../../../../components/menus/flujo-inventario-gtc/compartido/intermediate-planning-adapter';
import { preparePlanningRuntime, EXPERIMENTAL_PLANNING_POLICIES } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime';
import { planningModelIdentity } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-data-model';
import { planningRuntimeOriginalSignature, planningRuntimeValidity, planningRuntimeValidityCurrent } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import { captureHybridRoyalty, withHybridRoyaltyCheckpoint } from '../../../../components/menus/flujo-inventario-gtc/compartido/hybrid-royalty-snapshot';
import type { CompanyUser } from '../../../compartido/company-policy';
import type { AnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { InventoryBudget } from '../../flujo-inventario/compartido/inventory-budget';
import type { AccountingMarginResponse } from '../../flujo-inventario/planificacion/inventory-accounting-margin';
import type { ToolboxSalesResponse } from './flujo-inventario-sales';
import type { GtcCatalog } from './gtc-catalog';
import type { CurrentHybridRecoverySources } from './hybrid-plan-recovery';
import type { ObservedPlanningSnapshot } from '../../../../components/menus/flujo-inventario-gtc/compartido/observed-inventory-planning';
import type { HybridInventorySources } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import type { InventoryMonth } from '../../../../components/menus/flujo-inventario-gtc/compartido/demo-data';
import type { AggregatePlanningReference } from '../../../../components/menus/flujo-inventario-gtc/compartido/aggregate-planning-reference';

/** Capability supplied by authenticated server readers. Never a browser URL, hash or financial graph. */
export interface HybridTrustedSources {
  readonly datasetIdentity: string;
  verify(user: CompanyUser): Promise<void>;
  read(resource: string, params: URLSearchParams, user: CompanyUser): Promise<unknown>;
}
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

/** Assemble the existing V2 inputs from verified server readers, not from a browser checkpoint. */
export function createHybridTrustedOriginalResolver(options: {
  sources(context: AnnualPlanFilters, request?: Request): HybridTrustedSources;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  let cached: { key: string; value: CurrentHybridRecoverySources } | undefined;
  let pending: { key: string; task: Promise<CurrentHybridRecoverySources> } | undefined;
  return async (requested: AnnualPlanFilters, permissionScope: string, user?: CompanyUser, request?: Request): Promise<CurrentHybridRecoverySources> => {
    const checked = parseAnnualPlanFilters(requested);
    const context = { brand: checked.brand, className: checked.className, year: checked.year };
    saveAssert(user && canAccessBrand(user, context.brand) && sha(accessScope(user)) === permissionScope,
      403, 'trusted-permissions', 'Los originales requieren la autorización corporativa vigente del servidor.');
    saveAssert(context.year === 2026, 400, 'trusted-year', 'El contrato financiero vigente admite 2026 y presupuesto 2027.');
    const source = options.sources(context, request);
    await source.verify(user);
    const key = JSON.stringify([context, permissionScope, source.datasetIdentity]);
    if (cached?.key === key && planningRuntimeValidityCurrent(cached.value.validity, now())) return cached.value;
    if (pending) {
      saveAssert(pending.key === key, 429, 'trusted-busy', 'Ya se están preparando otros originales financieros.');
      return pending.task;
    }
    // One original graph per process; concurrent requests share its deeply immutable baseline.
    cached = undefined;
    const task = assemble(context, permissionScope, source, user);
    const flight = pending = { key, task };
    try { const value = await task; cached = { key, value }; return value; }
    finally { if (pending === flight) pending = undefined; }
  };

  async function assemble(context: AnnualPlanFilters, permissionScope: string, source: HybridTrustedSources, user: CompanyUser) {
    const at = now();
    const params = (extra: Record<string, string> = {}) => new URLSearchParams({ marca: context.brand, clase: context.className, anio: String(context.year), ...extra });
    const read = async <T>(resource: string, extra: Record<string, string> = {}): Promise<T> =>
      await source.read('/api/flujo-inventario-gtc/' + resource, params(extra), user) as T;
    const [snapshot, supplement, catalog, totals, businesses, accounting, royalty, budget, reference, older, histories] = await Promise.all([
      read<ObservedPlanningSnapshot>('history', { detalle: 'inventario-observado-2026', coleccion: GTC_ALL, genero: GTC_ALL, tipo: GTC_ALL }),
      read<HybridInventorySources>('hybrid-sources'), read<GtcCatalog>('options'),
      read<ToolboxSalesResponse>('sales', { politica: 'real-forecast-2026' }),
      read<ToolboxSalesResponse>('sales', { politica: 'real-forecast-2026', detalle: 'negocio' }),
      read<AccountingMarginResponse>('accounting-margin'), read<AccountingMarginResponse>('accounting-margin', { metrica: 'royalty' }),
      read<InventoryBudget>('budget', { anio: String(context.year + 1) }),
      read<ToolboxSalesResponse>('sales', { anio: String(context.year - 1) }),
      read<ToolboxSalesResponse>('sales', { anio: String(context.year - 2) }),
      Promise.all([context.year - 2, context.year - 1, context.year].map(year => read<{ cacheVersion: string; rows: InventoryMonth[] }>('financial-history', { anio: String(year) }))),
    ]);
    saveAssert(snapshot.year === context.year, 409, 'trusted-year', 'Los originales no pertenecen al periodo solicitado.');
    const versions = histories.map(h => JSON.parse(h.cacheVersion).history as string);
    saveAssert(versions.every(v => typeof v === 'string' && v === versions[0]), 409, 'trusted-revisions', 'Los históricos no comparten una revisión financiera.');
    const historyVersion = versions[0];
    // Match the existing original-source UI contract exactly; no saved plans or manual inputs are loaded.
    const history = histories.flatMap(h => h.rows.map(row => ({ ...row, sales: row.sales ?? 0, margin: 0, source: 'bigquery' as const })));
    const stamps = history.map(row => row.daysEvidence?.table.endsWith('TB_PLAN_FLUJO_INVENTARIO') ? Number(row.daysEvidence.version) : NaN);
    saveAssert(stamps.length && stamps.every(v => Number.isFinite(v) && v > 0) && new Set(stamps).size === 1,
      409, 'trusted-history', 'No hay evidencia homogénea de actualización de los históricos.');
    const sourceModifiedAt = new Date(stamps[0]).toISOString();
    const identity = planningModelIdentity({ model: 'hybrid', permissionScope });
    const effective = deriveHybridStockSnapshot(deriveHybridReceiptSnapshot(snapshot, hybridReceiptSource(supplement, permissionScope), at, history), hybridStockSource(supplement, permissionScope), at);
    const commercial = distributeBaseCommercial(effective, totals, { recoverCoverage: true, alignOctoberActual: true });
    const forecast = historicalMeanReceiptProjection(context, history, { ready: true, historyVersion, sourceModifiedAt });
    const financialContext = automaticFinancialContext(history, context.year);
    const paired = v2CommercialValues(totals, context), boundary = previousMonthBoundary(new Date(at));
    const prior = [older, reference].map(response => {
      const scenario = defaultToolboxSalesScenario(response);
      return { sales: toolboxScenarioSales(response, scenario, response.year, boundary), costs: toolboxScenarioCosts(response, scenario, response.year, boundary), margins: toolboxScenarioMargins(response, scenario, response.year, boundary) };
    });
    const sales = Object.assign({}, ...prior.map(p => p.sales), paired.sales), costs = Object.assign({}, ...prior.map(p => p.costs), paired.costs), margins = Object.assign({}, ...prior.map(p => p.margins), paired.margins);
    const simulation = simulateInventory(financialContext, {
      growth: 0, margin: financialContext.suggestedMargin, manualMargin: false, manualOpening: null,
      salesBases: {}, receipts: {}, adjustments: {}, monthlySales: {}, monthlyMargins: {}, monthlyCosts: {}, salesMarginBases: {},
      originalSourcesOnly: true, ...(forecast ? { generalReceiptForecast: forecast } : {}),
      startAfter: context.year === 2026 ? { year: context.year, month: 9 } : undefined,
      businessTotals: {}, sourcedSales: sales, sourcedCosts: costs, sourcedMargins: margins,
      yearSalesBase: provisionalSalesBase(budget, new Date(at).getFullYear()),
    });
    const generalMonths = scenarioYearMonths(simulation.months, history, context.year, sales, costs, margins, true);
    const rawAnchor = connectEstimatedReceiptAnchor(generalReceiptAnchor({ ...context, rows: withoutMeanReceiptForecast(generalMonths), ready: true,
      receiptsReady: true, receiptHistoryVersion: historyVersion, receiptSourceModifiedAt: sourceModifiedAt,
      receiptReferences: financialContext.receiptReferences, receiptScenarioId: source.datasetIdentity } as AggregatePlanningReference, true, {}, undefined, history), forecast);
    const anchor = baseReceiptAnchor(effective, rawAnchor);
    saveAssert(anchor, 409, 'trusted-anchor', 'No existe un ancla automática compatible.');
    const signature = planningRuntimeOriginalSignature({ model: identity, context, catalog, snapshot: effective, commercial: totals, distribution: commercial, businesses,
      historyVersion, sourceModifiedAt, history, generalMonths, anchor: rawAnchor, budget, accounting, reference });
    const datasetId = sha(signature), revisions = { snapshot: effective.revision, toolbox: totals.cacheVersion!, commercial: commercial.revision };
    const matrix = distributeIntermediateBusinesses({ context, totals, detail: businesses, commercial, revisions });
    const viewInput = { includeBusinessDetails: true, business: { matrix, loading: false, error: null, requested: true }, context, catalog,
      finance: { snapshot: effective, active: true, loading: false, error: null }, commercial: { distribution: commercial, source: totals, loading: false, error: null },
      state: 'ready' as const, projectedReceipts: jointProjectedReceipts(effective, anchor),
      replenishment: simulateJointReplenishment(effective, commercial, anchor, { scenario: 'base-september', allocationPolicy: 'future-coverage', now: at }),
      coverageHorizon: auxiliaryCoverageCosts(effective, commercial, budget, at), now: () => at };
    const adapter = createIntermediatePlanningAdapter(viewInput);
    const prepared = await preparePlanningRuntime({ input: { context: { ...context, year: snapshot.year }, datasetId, expectedDatasetId: datasetId,
      revisions, expectedRevisions: revisions, commercial, totals, businesses, readScope: scope => adapter.read(scope), state: 'ready' },
      inventory: { policy: 'fixed-original-m2', snapshot: effective, anchor, history, historyVersion, sourceModifiedAt, now: at },
      indicators: { catalog, budget, accounting, reference, now: at }, generalMonths: generalMonths.map(m => ({ month: m.month, sales: m.sales, cost: m.cost })), adapter, viewInput });
    await source.verify(user);
    const validity = planningRuntimeValidity(effective, catalog);
    saveAssert(planningRuntimeValidityCurrent(validity, now()), 409, 'trusted-expired', 'Los originales vencieron durante la preparación.');
    return { session: withHybridRoyaltyCheckpoint(prepared.session, captureHybridRoyalty(prepared.session, royalty)), validity, policies: EXPERIMENTAL_PLANNING_POLICIES };
  }
}

/** One retained original, matching the existing resolver's capacity. No database or new cache layer.
 * A restart/replacement makes its reference unavailable; save never substitutes newer sources. */
export function createHybridSessionOriginalRegistry(options:{
  original(context:AnnualPlanFilters,scope:string,user?:CompanyUser,request?:Request):Promise<CurrentHybridRecoverySources|null>;
  now?:()=>number;
}) {
  const now=options.now??Date.now,contextKey=(c:AnnualPlanFilters)=>JSON.stringify([c.brand,c.className,c.year]);
  let held:{owner:string;scope:string;context:string;value:CurrentHybridRecoverySources;descriptor:HybridOriginalRegistration;registry:ReturnType<typeof createPlanningScenarioSessionRegistry>}|undefined;
  let pending:{key:string;task:Promise<HybridOriginalRegistration>}|undefined;
  const authorize=(context:AnnualPlanFilters,scope:string,user?:CompanyUser)=>saveAssert(user&&canEditCompanyData(user)&&canAccessBrand(user,context.brand)
    &&sha(accessScope(user))===scope,403,'session-original-permissions','No hay permisos actuales para los originales de esta sesion.');
  const retain=(context:AnnualPlanFilters,scope:string,user:CompanyUser,value:CurrentHybridRecoverySources)=>{
    saveAssert(planningSessionOriginalIntact(value.session)&&value.session.applied.version===0&&!value.session.draft
      &&value.session.original.inventory?.source.hybridFinancialPreparation?.identity.permissionScope===scope
      &&value.session.original.identity.brand===context.brand&&value.session.original.identity.className===context.className&&value.session.original.identity.year===context.year,
      409,'session-original-unavailable','Los originales archivados no conservan su contexto e integridad.');
    const actual=sha(scenarioCanonical(hybridComparableOriginalContent(hybridBoundOriginal(value.session.original))));
    const registry=createPlanningScenarioSessionRegistry(),registered=registry.register(value.session);
    saveAssert(registered.ok,409,'session-original-registration','No se pudieron registrar los originales confiables.');
    const descriptor:HybridOriginalRegistration=Object.freeze({token:randomUUID(),fingerprint:actual,
      capturedAt:value.session.original.inventory!.source.snapshot.fetchedAt,registeredAt:new Date(now()).toISOString(),revisions:value.session.sources.revisions,...(value.session.hybridRoyalty?{royalty:value.session.hybridRoyalty}:{})});
    held={owner:user.email,scope,context:contextKey(context),value,descriptor,registry};return descriptor;
  };
  return {
    registerRecovered(context:AnnualPlanFilters,scope:string,user:CompanyUser,saved:PlanningScenarioSession,policies:ScenarioPlanningPolicies){
      authorize(context,scope,user);
      saveAssert(!pending,429,'session-original-busy','Ya se estan registrando otros originales.');
      // Only an archive verified in this server process can supply trusted originals.
      assertRecoveredPlanningSession(saved,saved.original,saved.sources,policies);
      const session=withHybridRoyaltyCheckpoint(createPlanningScenarioSession(saved.original,saved.sources,saved.domain,true),saved.hybridRoyalty);
      saveAssert(session.key===saved.key,409,'session-original-mismatch','La identidad archivada no coincide con sus originales.');
      const original={session,policies,validity:planningRuntimeValidity(saved.original.inventory!.source.snapshot,saved.original.indicators!.source.catalog)};
      return {registration:retain(context,scope,user,original),original};
    },
    async register(context:AnnualPlanFilters,scope:string,user:CompanyUser,fingerprint:string,request:Request):Promise<HybridOriginalRegistration>{
      authorize(context,scope,user);saveAssert(/^[a-f0-9]{64}$/.test(fingerprint),400,'session-original-fingerprint','Falta la huella financiera de la sesion.');
      const key=JSON.stringify([contextKey(context),scope,user.email,fingerprint]);
      if(held&&held.owner===user.email&&held.scope===scope&&held.context===contextKey(context)&&held.descriptor.fingerprint===fingerprint)return held.descriptor;
      if(pending){saveAssert(pending.key===key,429,'session-original-busy','Ya se estan registrando otros originales.');return pending.task;}
      const task=(async()=>{
        const value=await options.original(context,scope,user,request);
        saveAssert(value&&planningSessionOriginalIntact(value.session)&&value.session.applied.version===0&&!value.session.draft
          &&value.session.original.inventory?.source.hybridFinancialPreparation?.identity.permissionScope===scope
          &&value.session.original.identity.brand===context.brand&&value.session.original.identity.className===context.className&&value.session.original.identity.year===context.year
          &&planningRuntimeValidityCurrent(value.validity,now()),409,'session-original-unavailable','No hay originales vigentes y confiables para registrar esta sesion. Se conserva el aplicado.');
        const actual=sha(scenarioCanonical(hybridComparableOriginalContent(hybridBoundOriginal(value.session.original))));
        saveAssert(actual===fingerprint,409,'session-original-mismatch','El original de la sesion no coincide con el corte verificado al registrarlo. Se conserva el aplicado; no se sustituyeron sus fuentes.');
        return retain(context,scope,user,value);
      })();
      const flight=pending={key,task};try{return await task;}finally{if(pending===flight)pending=undefined;}
    },
    async resolve(context:AnnualPlanFilters,scope:string,user?:CompanyUser,request?:Request):Promise<CurrentHybridRecoverySources>{
      authorize(context,scope,user);const token=request?.headers.get('x-hybrid-original-session');
      saveAssert(held&&token===held.descriptor.token&&held.owner===user!.email&&held.scope===scope&&held.context===contextKey(context)
        &&held.registry.get(held.value.session.key)===held.value.session&&planningSessionOriginalIntact(held.value.session),
        409,'session-original-unavailable','Los originales confiables de esta sesion no estan disponibles en este proceso (reinicio o sustitucion del registro). Se conserva el aplicado; no se consultaron fuentes nuevas para reemplazarlos.');
      return held.value;
    },
  };
}
