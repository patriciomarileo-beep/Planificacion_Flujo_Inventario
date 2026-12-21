'use client';
import { PlanningSavedPlansDrawer } from './compartido/planning-saved-plans-drawer';
import { PlanificacionFlujoInventario } from './planificacion/flujo-inventario-gtc-planificacion';
import { hybridSavedGeneralSheetProps } from './compartido/planning-hybrid-saved-entry';
import { confirmSavedPlanNavigation } from './compartido/planning-saved-plans';
import { hybridAppliedSaved } from './compartido/planning-hybrid-plan-client';
import type { SavedPlanDirectoryItem } from '@/lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-directory';
import { buildFinancialTree, financialTreeScopeKey } from './compartido/planning-financial-tree';
import { PlanningFinancialTreeDrawer } from './compartido/planning-financial-tree-drawer';
import type { ScenarioScope } from './compartido/planning-scenario-model';
import { HYBRID_LOCAL_CONTEXT } from '@/lib/compartido/hybrid-local-mode';
import type { HybridLocalContext } from '@/lib/compartido/hybrid-local-mode';

import { usePlanningTbx } from './compartido/use-planning-tbx';
import { usePlanningHybridInventory } from './compartido/use-planning-hybrid-inventory';
import { tbxCatalog } from './compartido/planning-tbx-presentation';
import { PlanningTbxWorkspace } from './compartido/planning-tbx-workspace';
import { PLANNING_DATA_MODELS } from './compartido/planning-data-model';
import { usePlanningScenarioRuntime, PlanningScenarioStatus } from './compartido/planning-scenario-runtime-provider';
import type { ReceiptScenarioAnchor } from './compartido/intermediate-receipt-anchor';
import { createObservedPlanningCache } from './compartido/observed-inventory-client';
import { commercialOverridesToken } from './compartido/commercial-distribution';
import type { CommercialCompositionCache } from './compartido/use-allocation-reference';

import { is2026SegmentReconstruction } from './compartido/segment-reconstruction-2026';
import { SegmentReconstruction2026 } from './compartido/segment-reconstruction-2026-panel';
import type { SegmentReconstructionCache } from './compartido/use-segment-reconstruction-2026';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { Activity, ArrowLeft, BookOpenText, ChartNoAxesCombined, ClipboardList, DatabaseZap, FolderOpen, GitFork, LayoutDashboard } from 'lucide-react';
import { ALL_BRANDS_VALUE, ALL_CLASSES_LABEL, ALL_CLASSES_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';
import type { ConsolidationInfo } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { BrandPlanningPanel } from './compartido/brand-plan';
import type { InventoryMonth } from './compartido/demo-data';
import { BrandCombobox } from './compartido/brand-combobox';
import { DetalleFinancieroFlujoInventario } from './diccionario/flujo-inventario-gtc-detalle-financiero';
import { HistoricoFlujoInventario } from './historico/flujo-inventario-gtc-historico';
import { ProyeccionesFlujoInventario } from './proyecciones/flujo-inventario-gtc-proyecciones';
import { PlanningDisplayProvider } from './compartido/planning-display';
import { usePlanningDataCache } from './compartido/planning-data-cache-context';
import { usePlanningCacheUpdates, usePlanningRevision } from './compartido/use-planning-cache';
import { preloadInventoryEntry, preloadPlanningData } from './compartido/planning-preload';
import styles from './compartido/flujo-inventario-gtc.module.css';
import { GtcCommercialFilters } from './compartido/gtc-commercial-filters';
import { IntermediatePlanningSheet } from './compartido/intermediate-planning-sheet';
import type { GtcHistoryCache } from './compartido/use-gtc-history';
import { PlanningNavigation } from './compartido/planning-navigation';
import { compatibleTypeAnalysis, openTypeAnalysis, typeAnalysisContextKey } from './compartido/intermediate-type-analysis-navigation';
import type { TypeAnalysisSession, TypeAnalysisViewState } from './compartido/intermediate-type-analysis-navigation';
import analysisStyles from './compartido/intermediate-type-analysis.module.css';
import { emptyNavigationSession, activeNavigationSelection, navigationScopeKey, reconcileNavigation, selectNavigation, visitNavigation, navigationLevel } from '../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation';
import type { GtcNavigationSession } from '../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation';
import { GTC_COLLECTION_NAVIGATION_ENABLED, visiblePlanningNavigation, visiblePlanningSelection } from '../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation-visibility';
import { gtcHistoryKey } from './compartido/gtc-history-model';
import { collectionPlanningReducer } from './compartido/collection-planning-state';
import type { CollectionPlanningDrafts, CollectionPlanningAction } from './compartido/collection-planning-state';
import { receiptOverridesToken } from './compartido/receipt-distribution';
import type { ReceiptCache, ReceiptCompositionCache } from './compartido/use-collection-receipts';
import { stockDistributionKey } from './compartido/stock-opening-distribution';
import type { StockComposition, StockDistributions } from './compartido/stock-opening-distribution';
import type { AllocationCache } from './compartido/use-allocation-reference';
import { useGtcCatalog } from './compartido/use-gtc-catalog';
import { GTC_ALL, gtcValue, isGtcDetailed, reconcileGtcSelection } from '../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcSelection } from '../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';

type InventoryTab = 'history' | 'planning' | 'projection' | 'detail';

interface HistoryResponse {
  source: 'bigquery';
  rows: Array<Omit<InventoryMonth, 'source' | 'margin'>>;
  warnings: string[];
  complete: boolean;
  consolidation?: ConsolidationInfo;
}

interface HistoryOption {
  brand: string;
  className: string;
  year: number;
  rowCount: number;
  monthsWithMovements: number;
}

const collator = new Intl.Collator('es-CL');
const GtcProjectionWorkspace = memo(ProyeccionesFlujoInventario);
const GtcBrandWorkspace = memo(BrandPlanningPanel);

/** Keep legacy local drafts separate too; immutable source caches remain reusable. */
function useModelState<T>(model:'current'|'hybrid',initial:()=>T):[T,Dispatch<SetStateAction<T>>] {
  const [values,setValues]=useState(()=>({current:initial(),hybrid:initial()}));
  const setValue=useCallback<Dispatch<SetStateAction<T>>>(update=>setValues(previous=>({...previous,
    [model]:typeof update==='function'?(update as (value:T)=>T)(previous[model]):update})),[model]);
  return [values[model],setValue];
}

const TABS = [
  { key: 'history' as const, label: 'Histórico · Flujo de Inventario', icon: Activity },
  { key: 'planning' as const, label: 'Planificación · Flujo de Inventario', icon: ClipboardList },
  { key: 'projection' as const, label: 'Proyecciones · Flujo de Inventario', icon: ChartNoAxesCombined },
  { key: 'detail' as const, label: 'Detalle financiero · Flujo de Inventario', icon: BookOpenText },
];

export function FlujoInventarioGtc({ allowAllBrands = true, localMerrell = false, localContext = HYBRID_LOCAL_CONTEXT }: { allowAllBrands?: boolean; localMerrell?: boolean; localContext?: HybridLocalContext }) {
  const planningDataCache=usePlanningDataCache(),planningFetch=planningDataCache.fetch;
  const scenarioRuntime=usePlanningScenarioRuntime();
  const tbxSelected=scenarioRuntime?.selectedModel==='tbx';
  const workspaceModel=scenarioRuntime?.selectedModel==='hybrid'?'hybrid':'current';
  const currentYear = new Date().getFullYear();
  const projectionYears = localMerrell ? [localContext.year] : Array.from({ length: 4 }, (_, index) => currentYear + index);
  const [storedTab, setTab] = useState<InventoryTab>('planning');
  // Keep legacy workspaces available internally; normalize hidden selections before effects or rendering.
  const tab: InventoryTab = TABS.some(item => item.key === 'planning' && item.key === storedTab) ? storedTab : 'planning';
  const [navigationSessions, setNavigationSessions] = useState<Record<string,GtcNavigationSession>>({});
  const [typeAnalysis, setTypeAnalysis] = useModelState<TypeAnalysisSession | null>(workspaceModel,()=>null);
  const analyzeTypesButton = useRef<HTMLButtonElement>(null);
  const [financialTreeOpen,setFinancialTreeOpen]=useState(false),[financialTreeError,setFinancialTreeError]=useState<string|null>(null);
  const financialTreeContext=useRef<string|null>(null);
  const financialSheetStart=useRef<HTMLDivElement>(null),scrollToFinancialSheet=useRef(false);
  useEffect(()=>{
    if(financialTreeOpen||!scrollToFinancialSheet.current)return;
    scrollToFinancialSheet.current=false;
    const frame=requestAnimationFrame(()=>financialSheetStart.current?.scrollIntoView({block:'start'}));
    return()=>cancelAnimationFrame(frame);
  },[financialTreeOpen]);
  const visibleDirectoryContext=useRef('');
  const [savedPlansOpen,setSavedPlansOpen]=useState(false);
  const [directoryDestination,setDirectoryDestination]=useState<SavedPlanDirectoryItem|null>(null);
  const [pendingDirectoryTree,setPendingDirectoryTree]=useState<string|null>(null);
  // Commit draft and shared distribution metadata together; all financial transitions remain in the existing reducer.
  const [collectionSession, setCollectionSession] = useModelState(workspaceModel,()=>({ drafts: {} as CollectionPlanningDrafts, distributions: {} as StockDistributions }));
  const collectionDrafts = collectionSession.drafts, stockDistributions = collectionSession.distributions;
  const dispatchCollection = (action: CollectionPlanningAction) => setCollectionSession(current => {
    if(action.type==='generate-plan'&&action.input.receiptDistribution
      && action.input.receiptDistribution.overridesToken!==receiptOverridesToken(current.drafts,action.scope))return current;
    if(action.type==='generate-plan'&&action.input.commercialDistribution
      &&action.input.commercialDistribution.overridesToken!==commercialOverridesToken(current.drafts,action.scope))return current;
    const checked = action.type === 'generate-plan' ? { ...action, stock: { ...action.stock,
      activeDistribution: action.stock.source ? current.distributions[stockDistributionKey(action.stock.source)] : undefined } } : action;
    const drafts = collectionPlanningReducer(current.drafts, checked);
    if (drafts === current.drafts) return current;
    const proposal = checked.type === 'generate-plan'
      && drafts[gtcHistoryKey(checked.input.scope)]?.annualPreparation?.adoptedOpening?.distributionId === checked.stock.proposal?.id
      ? checked.stock.proposal : null;
    return { drafts, distributions: proposal ? { ...current.distributions, [stockDistributionKey(proposal.source)]: proposal } : current.distributions };
  });
  const setStockDistributions = (update: (current: StockDistributions) => StockDistributions) =>
    setCollectionSession(current => ({ ...current, distributions: update(current.distributions) }));
  const [segmentReconstructionCache] = useModelState(workspaceModel,()=>({current:new Map() as SegmentReconstructionCache}));
  const [collectionCache] = useModelState(workspaceModel,()=>({current:new Map() as AllocationCache}));
  const [commercialCompositionCache] = useModelState(workspaceModel,()=>({current:new Map() as CommercialCompositionCache}));
  const [receiptCache] = useModelState(workspaceModel,()=>({current:new Map() as ReceiptCache}));
  const [receiptCompositionCache] = useModelState(workspaceModel,()=>({current:new Map() as ReceiptCompositionCache}));
  const [stockCache] = useModelState(workspaceModel,()=>({current:new Map<string, StockComposition>()}));
  const versionError = usePlanningCacheUpdates(tab === 'planning'&&!tbxSelected);
  const historyRevision = usePlanningRevision('history');
  const catalogSourceRevision = usePlanningRevision('all');
  const [receiptScenario,setReceiptScenario]=useModelState<ReceiptScenarioAnchor|null>(workspaceModel,()=>null);
  const ownObservedInventoryCache=useMemo(()=>createObservedPlanningCache(undefined,undefined,scenarioRuntime?.identity),[scenarioRuntime?.identity]);
  const observedInventoryCache=scenarioRuntime?.enabled?scenarioRuntime.observedCache:ownObservedInventoryCache;
  const intermediateHistoryCache = useMemo<GtcHistoryCache>(()=>new Map(),[historyRevision]);
  const [catalogRevision, setCatalogRevision] = useModelState(workspaceModel,()=>'');
  const [totalBrand, setTotalBrand] = useState(false);
  const [individualHasEdits, setIndividualHasEdits] = useModelState(workspaceModel,()=>false);
  const isBrandTotal = tab === 'planning' && totalBrand;
  const [brand, setBrand] = useState(localMerrell ? localContext.brand : 'KEDS');
  const [className, setClassName] = useState(localMerrell ? localContext.className : 'CALZADO');
  const [allBrands, setAllBrands] = useState(false);
  const [allClasses, setAllClasses] = useState(false);
  const [allClassName, setAllClassName] = useState('CALZADO');
  const [historyYear, setHistoryYear] = useState(2024);
  const [projectionYear, setProjectionYear] = useState(localMerrell ? localContext.year : currentYear);
  const [catalog, setCatalog] = useModelState<HistoryOption[] | null>(workspaceModel,()=>null);
  const [catalogLoading, setCatalogLoading] = useModelState(workspaceModel,()=>true);
  const [catalogError, setCatalogError] = useModelState<string | null>(workspaceModel,()=>null);
  const [realHistory, setRealHistory] = useModelState<InventoryMonth[]>(workspaceModel,()=>[]);
  const [historyWarnings, setHistoryWarnings] = useModelState<string[]>(workspaceModel,()=>[]);
  const [historyLoading, setHistoryLoading] = useModelState(workspaceModel,()=>false);
  const [historyError, setHistoryError] = useModelState<string | null>(workspaceModel,()=>null);
  const [historyComplete, setHistoryComplete] = useModelState(workspaceModel,()=>false);
  const [historyLoadedKey, setHistoryLoadedKey] = useModelState(workspaceModel,()=>'');
  const [consolidation, setConsolidation] = useModelState<ConsolidationInfo | null>(workspaceModel,()=>null);

  const directoryOption=directoryDestination&&scenarioRuntime?.selectedModel==='hybrid'?directoryDestination:null;
  const brands = useMemo(() => [...new Set([...(catalog?.map((item) => item.brand) ?? []),...(directoryOption?[directoryOption.brand]:[])])].sort(collator.compare), [catalog,directoryOption]);
  const selectedIndividualBrand = brands.includes(brand) ? brand : brands[0] ?? (localMerrell ? localContext.brand : '');
  const isAllBrands = tab === 'history' && allBrands;
  const isAllClasses = tab === 'history' && allClasses;
  const isConsolidated = isAllBrands || isAllClasses;
  const selectedBrand = isAllBrands ? ALL_BRANDS_VALUE : selectedIndividualBrand;
  const classes = useMemo(() => [...new Set([...(catalog?.filter((item) => isAllBrands || item.brand === selectedBrand).map((item) => item.className) ?? []),...(directoryOption?.brand===selectedBrand?[directoryOption.className]:[])])].sort(collator.compare), [catalog, isAllBrands, selectedBrand,directoryOption]);
  const individualClassSelection = isAllBrands ? allClassName : className;
  const selectedClass = isAllClasses ? ALL_CLASSES_VALUE : classes.includes(individualClassSelection) ? individualClassSelection : classes[0] ?? (localMerrell ? localContext.className : '');
  const years = useMemo(() => [...new Set(catalog?.filter((item) => (isAllBrands || item.brand === selectedBrand) && (isAllClasses || item.className === selectedClass)).map((item) => item.year) ?? [])].sort((a, b) => a - b), [catalog, isAllBrands, isAllClasses, selectedBrand, selectedClass]);
  const individualClasses = useMemo(() => [...new Set([...(catalog?.filter((item) => item.brand === selectedIndividualBrand).map((item) => item.className) ?? []),...(directoryOption?.brand===selectedIndividualBrand?[directoryOption.className]:[])])].sort(collator.compare), [catalog, selectedIndividualBrand,directoryOption]);
  const projectionClass = individualClasses.includes(className) ? className : individualClasses[0] ?? '';
  const projectionHistoricalYears = useMemo(() => [...new Set(catalog?.filter((item) => item.brand === selectedIndividualBrand && item.className === projectionClass && item.year >= 2024 && item.year <= 2026).map((item) => item.year) ?? [])].sort((a, b) => a - b), [catalog, selectedIndividualBrand, projectionClass]);
  const tbx=usePlanningTbx(tbxSelected&&!catalogLoading&&!catalogError&&!!selectedIndividualBrand&&!!projectionClass,
    {brand:selectedIndividualBrand,className:projectionClass,year:projectionYear},scenarioRuntime?.registry??null,scenarioRuntime?.identity??null);
  const directCatalog=useMemo(()=>tbx.bundle?tbxCatalog(tbx.bundle):null,[tbx.bundle]);
  const savedContext=scenarioRuntime?.selectedModel==='hybrid'?scenarioRuntime.registry.contextKey({brand:selectedIndividualBrand,className:projectionClass,year:projectionYear}):null;
  const savedPlan=savedContext&&scenarioRuntime?.registry.savedSelected(savedContext)?scenarioRuntime.registry.saved(savedContext):null;
  usePlanningHybridInventory(scenarioRuntime?.selectedModel==='hybrid'&&!catalogLoading&&!catalogError&&!savedPlan,
    {brand:selectedIndividualBrand,className:projectionClass,year:projectionYear},scenarioRuntime?.hybridInventorySources??null);
  const recoveredPlan=savedContext?scenarioRuntime?.registry.saved(savedContext):null;
  const financialTree=useMemo(()=>{
    if(!recoveredPlan?.saved?.authorized||!recoveredPlan.saved.ready)return {data:null,error:null};
    try{return {data:buildFinancialTree(recoveredPlan),error:null};}
    catch(error){return {data:null,error:error instanceof Error?error.message:'No se pudo preparar el Árbol Financiero.'};}
  },[recoveredPlan,recoveredPlan?.saved?.packet]);
  financialTreeContext.current=savedContext;
  visibleDirectoryContext.current=JSON.stringify([selectedIndividualBrand,projectionClass,projectionYear,scenarioRuntime?.selectedModel]);
  useEffect(()=>{setFinancialTreeOpen(false);setFinancialTreeError(null);},[savedContext]);
  const openFinancialTree=useCallback((context:string)=>{if(context===financialTreeContext.current){setFinancialTreeError(null);setFinancialTreeOpen(true);}},[]);
  useEffect(()=>{if(pendingDirectoryTree&&pendingDirectoryTree===savedContext){setFinancialTreeError(null);setFinancialTreeOpen(true);setPendingDirectoryTree(null);}},[pendingDirectoryTree,savedContext]);
  const browseSavedPlan=async(item:SavedPlanDirectoryItem)=>{
    if(!scenarioRuntime||!item.id||item.state!=='candidate')throw Error('Selecciona una candidata coordinada compatible.');
    if(localMerrell)throw Error('El explorador no cambia el contexto de una captura local aislada.');
    const runtime=scenarioRuntime,previous=runtime.active.entry,applied=previous?.session.applied,visibleContext=visibleDirectoryContext.current;
    const draft=!!runtime.registry.pendingEditor()||!!previous?.session.draft;
    const unsaved=!!applied&&applied.version>0&&!hybridAppliedSaved(applied,runtime.planClient.state(runtime.active.context).savedApplied);
    if(!confirmSavedPlanNavigation(draft,unsaved,message=>window.confirm(message)))return;
    const restored=await runtime.planClient.recoverContext(item,item.id,()=>visibleDirectoryContext.current===visibleContext&&!runtime.registry.pendingEditor()&&(!previous||previous.session.applied===applied));
    if(!restored)throw Error(runtime.planClient.state(runtime.planClient.contextKey(item)).error??'No se pudo abrir la planificación. Se conserva el escenario anterior.');
    runtime.activateRecovered(restored);
    setDirectoryDestination(item);setBrand(item.brand);setClassName(item.className);setProjectionYear(item.year);
    setAllBrands(false);setAllClasses(false);setTotalBrand(false);setTypeAnalysis(null);
    setSavedPlansOpen(false);setPendingDirectoryTree(restored.binding!.context);
  };
  const savedCatalog=useMemo(()=>{
    const catalog=savedPlan?.saved?.authorized?savedPlan.viewInput?.catalog:null;
    if(!catalog)return null;
    const {brand,className,year}=savedPlan!.session.original.identity;
    return {...catalog,combinations:savedPlan!.saved!.packet.plan.tables.type.filter(row=>row.MES===1)
      .map(row=>({brand,className,collection:null,gender:row.GENERO??null,type:row.TIPO??null,years:[year]}))};
  },[savedPlan]);
  const currentCommercial=useGtcCatalog(tab === 'planning' && !tbxSelected && !savedPlan && !catalogLoading && !catalogError, selectedIndividualBrand,planningDataCache.identity);
  // Recovered navigation belongs to the stored plan, independently of today's catalog or edit lease.
  const commercial=tbxSelected?{catalog:directCatalog,loading:tbx.loading,error:tbx.error,retry:tbx.retry}:savedPlan
    ?{catalog:savedCatalog,loading:false,error:savedPlan.saved?.authorized?savedCatalog?null:'Catálogo de la planificación guardada no disponible.':'No hay autorización vigente para consultar la planificación guardada.',retry:currentCommercial.retry}:currentCommercial;
  const commercialRows = useMemo(() => commercial.catalog?.combinations.filter(row =>
    totalBrand || row.className === projectionClass) ?? [], [commercial.catalog, totalBrand, projectionClass]);
  const navigationKey = navigationScopeKey({ brand: selectedIndividualBrand,
    className: isBrandTotal ? TOTAL_BRAND_VALUE : projectionClass, year: projectionYear });
  const storedNavigation = navigationSessions[navigationKey];
  const navigation = visiblePlanningNavigation(storedNavigation ?? emptyNavigationSession());
  const resolvedNavigation = commercial.catalog&&!scenarioRuntime?.tbxEnabled ? reconcileNavigation(commercialRows, navigation) : navigation;
  const resolvedCommercialSelection = activeNavigationSelection(resolvedNavigation);
  const updateNavigation = (update: (current:GtcNavigationSession)=>GtcNavigationSession) =>
    setNavigationSessions(all=>({...all,[navigationKey]:visiblePlanningNavigation(update(visiblePlanningNavigation(all[navigationKey]??emptyNavigationSession())))}));
  useEffect(() => {
    if (!scenarioRuntime?.tbxEnabled && commercial.catalog && storedNavigation && resolvedNavigation !== storedNavigation)
      setNavigationSessions(all=>({...all,[navigationKey]:resolvedNavigation}));
  }, [commercial.catalog, navigationKey, storedNavigation, resolvedNavigation]);
  const selectFinancialTreeNode=(scope:ScenarioScope)=>{
    try{
      if(!savedContext||!scenarioRuntime||!recoveredPlan?.saved?.authorized||!financialTree.data)throw Error('La planificación guardada ya no está disponible para navegar.');
      if(scenarioRuntime.registry.pendingEditor())throw Error('Aplica o descarta los cambios pendientes antes de abrir otra hoja.');
      const tree=financialTree.data,rows=tree.root.children.flatMap(gender=>gender.children.map(type=>({brand:tree.brand,className:tree.className,year:tree.year,
        collection:null,gender:gender.scope.kind==='gender'?gender.scope.gender:null,type:type.scope.kind==='type'?type.scope.type:null,years:[tree.year]})));
      const all=[tree.root,...tree.root.children,...tree.root.children.flatMap(node=>node.children)];
      if(!all.some(node=>node.id===financialTreeScopeKey(scope)))throw Error('La hoja no pertenece a la planificación recuperada.');
      if(scope.kind!=='general')scenarioRuntime.registry.read(recoveredPlan,{brand:tree.brand,className:tree.className,year:tree.year,collection:GTC_ALL,
        gender:gtcValue(scope.gender),type:scope.kind==='type'?gtcValue(scope.type):GTC_ALL});
      scenarioRuntime.registry.selectSaved(savedContext,true);
      updateNavigation(current=>{
        let next=visitNavigation(current,'general');
        if(scope.kind!=='general')next=selectNavigation(next,'gender',gtcValue(scope.gender),rows);
        if(scope.kind==='type')next=selectNavigation(next,'type',gtcValue(scope.type),rows);
        return visitNavigation(next,scope.kind);
      });
      scrollToFinancialSheet.current=true;setTypeAnalysis(null);setFinancialTreeOpen(false);
    }catch(error){setFinancialTreeError(error instanceof Error?error.message:'No se pudo abrir la hoja guardada.');}
  };
  const setCommercialSelection = (selection:GtcSelection) => {
    setTypeAnalysis(null);
    const visibleSelection=visiblePlanningSelection(selection);
    updateNavigation(current=>({...current,
      selection:reconcileGtcSelection(commercialRows,visibleSelection),level:navigationLevel(visibleSelection),legacy:true}));
  };
  const isCollectionPlanning = GTC_COLLECTION_NAVIGATION_ENABLED && tab === 'planning' && !isBrandTotal && resolvedCommercialSelection.collection !== GTC_ALL
    && resolvedCommercialSelection.gender === GTC_ALL && resolvedCommercialSelection.type === GTC_ALL;
  const reconstructionScope = { brand: selectedIndividualBrand, className: projectionClass, year: projectionYear, ...resolvedCommercialSelection };
  const reconstructSegment = GTC_COLLECTION_NAVIGATION_ENABLED && tab === 'planning' && !isBrandTotal && is2026SegmentReconstruction(reconstructionScope);
  const isCommercialDetail = tab === 'planning' && isGtcDetailed(resolvedCommercialSelection) && !isCollectionPlanning;
  const analysisKey = typeAnalysisContextKey(reconstructionScope, tab === 'planning' && !isBrandTotal);
  const activeAnalysis = compatibleTypeAnalysis(typeAnalysis, analysisKey, resolvedNavigation);
  const showTypeAnalysis = activeAnalysis?.view === 'analysis';
  const canAnalyzeTypes = analysisKey !== null && resolvedNavigation.level === 'gender';
  useEffect(() => {
    if (typeAnalysis && !activeAnalysis) setTypeAnalysis(null);
  }, [typeAnalysis, activeAnalysis]);
  const openAnalysis = () => {
    if (analysisKey && canAnalyzeTypes) setTypeAnalysis(openTypeAnalysis(analysisKey, activeAnalysis));
  };
  const openAnalysisType = (type: string, state: TypeAnalysisViewState) => {
    if (!analysisKey || !showTypeAnalysis) return;
    const next = selectNavigation(resolvedNavigation, 'type', type, commercialRows);
    if (next === resolvedNavigation) return;
    updateNavigation(() => next);
    setTypeAnalysis({ contextKey: analysisKey, view: 'type', selectedType: type, state });
  };
  const returnToAnalysis = () => {
    if (!analysisKey || activeAnalysis?.view !== 'type') return;
    updateNavigation(current => visitNavigation(current, 'gender'));
    setTypeAnalysis(openTypeAnalysis(analysisKey, activeAnalysis));
  };
  const returnToGender = () => {
    updateNavigation(current => visitNavigation(current, 'gender'));
    setTypeAnalysis(null);
    requestAnimationFrame(() => analyzeTypesButton.current?.focus());
  };
  const selectedYear = years.includes(historyYear) ? historyYear : years[0] ?? 0;
  const selectedOption = isConsolidated ? null : catalog?.find((item) => item.brand === selectedBrand && item.className === selectedClass && item.year === selectedYear);
  const consolidatedOptions = isConsolidated ? catalog?.filter((item) => (isAllBrands || item.brand === selectedBrand) && (isAllClasses || item.className === selectedClass) && item.year === selectedYear) ?? [] : [];
  const consolidatedBrandCount = new Set(consolidatedOptions.map((item) => item.brand)).size;
  const consolidatedClassCount = new Set(consolidatedOptions.map((item) => item.className)).size;
  const historyKey = `${selectedBrand}|${selectedClass}|${selectedYear}|${historyRevision}`;
  const projectionHistoryKey = projectionHistoricalYears.join(',');

  useEffect(() => { if(!tbxSelected)void preloadInventoryEntry(planningDataCache.read, undefined, allowAllBrands); }, [tbxSelected,planningDataCache]);
  useEffect(() => {
    if (tbxSelected || savedPlan || !catalog || catalogLoading || catalogError || tab === 'detail') return;
    void preloadPlanningData(selectedIndividualBrand, projectionClass, projectionYear, projectionHistoricalYears,planningDataCache.read);
  }, [catalog, catalogLoading, catalogError, selectedIndividualBrand, projectionClass, projectionYear, projectionHistoryKey, historyRevision, tab, tbxSelected,planningDataCache,savedPlan]);

  useEffect(() => {
    if (!catalog || catalog.length === 0) return;
    if (brand !== selectedIndividualBrand) setBrand(selectedIndividualBrand);
    if (!isAllClasses && isAllBrands && allClassName !== selectedClass) setAllClassName(selectedClass);
    if (!isAllClasses && !isAllBrands && className !== selectedClass) setClassName(selectedClass);
    if (tab === 'history' && selectedYear && historyYear !== selectedYear) setHistoryYear(selectedYear);
  }, [catalog, brand, className, allClassName, historyYear, isAllBrands, isAllClasses, selectedIndividualBrand, selectedClass, selectedYear, tab]);

  useEffect(() => {
    if (tbxSelected&&catalog!==null||catalog !== null && catalogRevision === catalogSourceRevision) return;
    const controller = new AbortController();
    setCatalogLoading(catalog === null);
    setCatalogError(null);
    planningFetch('/api/inventory-history/options')
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudieron cargar los filtros.');
        if (body.source !== 'bigquery' || !Array.isArray(body.combinations)) throw new Error('Catalogo de filtros invalido.');
        return body.combinations as HistoryOption[];
      })
      .then((options) => { if (!controller.signal.aborted) { setCatalog(options); setCatalogRevision(catalogSourceRevision); } })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setCatalogError(error instanceof Error ? error.message : 'Error de conexion con BigQuery.');
      })
      .finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [catalog, catalogRevision, catalogSourceRevision, tbxSelected,planningFetch]);

  useEffect(() => {
    if (tab !== 'history' || !catalog || !selectedBrand || !selectedClass || !selectedYear) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ marca: selectedBrand, clase: selectedClass, anio: String(selectedYear) });
    setHistoryLoading(true);
    setHistoryError(null);
    setRealHistory([]);
    setConsolidation(null);
    setHistoryLoadedKey('');
    planningFetch(`/api/inventory-history?${params}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudo consultar el historico.');
        return body as HistoryResponse;
      })
      .then((body) => {
        if (controller.signal.aborted) return;
        if (body.source !== 'bigquery') throw new Error('Origen de datos inesperado.');
        setRealHistory(body.rows.map((row) => ({ ...row, sales: row.sales ?? 0, margin: 0, source: 'bigquery' })));
        setHistoryWarnings(body.warnings);
        setHistoryComplete(body.complete);
        setConsolidation(body.consolidation ?? null);
        setHistoryLoadedKey(historyKey);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setHistoryError(error instanceof Error ? error.message : 'Error al consultar el historico.');
      })
      .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => controller.abort();
  }, [tab, catalog, selectedBrand, selectedClass, selectedYear, historyKey,planningFetch]);

  const compatibilityControls = <fieldset className={styles.navigationCompatibility}>
    <legend>Filtros compatibles · {GTC_COLLECTION_NAVIGATION_ENABLED ? 'Colección y otros alcances' : 'Género y Tipo'}</legend>
    <p>{GTC_COLLECTION_NAVIGATION_ENABLED ? 'Conserva el acceso a la planificación por Colección y a las selecciones anteriores de V2.' : 'Selecciones alternativas por Género y Tipo.'}</p>
    <GtcCommercialFilters collectionEnabled={GTC_COLLECTION_NAVIGATION_ENABLED} rows={commercialRows} selection={resolvedCommercialSelection}
      catalog={commercial.catalog} loading={commercial.loading} error={commercial.error} onRetry={commercial.retry}
      onChange={(field,value)=>setCommercialSelection({...resolvedCommercialSelection,[field]:value})} />
  </fieldset>;
  const hierarchyBar = tab==='planning' && !isBrandTotal ? <><PlanningNavigation
    collectionEnabled={GTC_COLLECTION_NAVIGATION_ENABLED} key={navigationKey} brand={selectedIndividualBrand} className={projectionClass} year={projectionYear}
    session={resolvedNavigation} rows={commercialRows} loading={commercial.loading} error={commercial.error}
    onChoose={(field,value)=>{setTypeAnalysis(null);updateNavigation(current=>selectNavigation(current,field,value,commercialRows));}}
    onVisit={level=>{setTypeAnalysis(null);updateNavigation(current=>visitNavigation(current,level));}} />
    {(canAnalyzeTypes && !showTypeAnalysis || activeAnalysis?.view === 'type') && <div className={analysisStyles.controls}>
      {canAnalyzeTypes && !showTypeAnalysis && <button ref={analyzeTypesButton} type="button" className={styles.targetButton}
        disabled={commercial.loading || !!commercial.error || !commercial.catalog} onClick={openAnalysis}>
        <LayoutDashboard size={16} aria-hidden="true" />Analizar tipos
      </button>}
      {activeAnalysis?.view === 'type' && <button type="button" className={styles.targetButton} onClick={returnToAnalysis}>
        <ArrowLeft size={16} aria-hidden="true" />Volver al análisis de tipos
      </button>}
    </div>}
  </> : undefined;
  const sheetNavigation=savedPlan?undefined:hierarchyBar;
  const unconnected = isCommercialDetail && !reconstructSegment;

  const savedGeneralProps=useMemo(()=>savedPlan?.saved?.authorized&&savedPlan.saved.ready&&!isCommercialDetail?hybridSavedGeneralSheetProps(savedPlan):null,[savedPlan,savedPlan?.saved?.authorized,savedPlan?.saved?.ready,savedPlan?.session.applied,isCommercialDetail]);
  const planningWorkspaces = savedPlan?(savedGeneralProps?<PlanificacionFlujoInventario {...savedGeneralProps}/>:null):(
      <div data-gtc-aggregate hidden={isCommercialDetail && !reconstructSegment}>
      <div hidden={isBrandTotal}>
      {scenarioRuntime?.editing&&projectionYear!==2026?<div className={styles.emptyState} role="status">La edición experimental compartida está disponible solo para 2026. Regresa a ese año para continuar con el escenario aplicado.</div>:<GtcProjectionWorkspace scenarioCatalog={tbxSelected?directCatalog:currentCommercial.catalog} scenarioObservedCache={observedInventoryCache} showPlanningSheet={!unconnected} navigation={sheetNavigation} navigationAdvanced={!unconnected && !reconstructSegment ? compatibilityControls : undefined} key={`${workspaceModel}|${selectedIndividualBrand}|${projectionClass}`} active={(tab === 'projection' || tab === 'planning') && !isBrandTotal} onEditsChange={setIndividualHasEdits} onReceiptScenarioChange={setReceiptScenario} view={tab === 'planning' ? 'planning' : 'projection'} brand={selectedIndividualBrand} className={projectionClass}
        collection={isCollectionPlanning ? { scope: { brand: selectedIndividualBrand, className: projectionClass,
          year: projectionYear, ...resolvedCommercialSelection }, catalogRows: commercialRows, drafts: collectionDrafts,
          dispatch: dispatchCollection, cache: collectionCache.current, commercialCompositionCache:commercialCompositionCache.current, receiptCache: receiptCache.current, receiptCompositionCache: receiptCompositionCache.current, stockDistributions, setStockDistributions, stockCache: stockCache.current } : undefined}
        historicalYears={projectionHistoricalYears} selectedYear={projectionYear}
        catalogLoading={catalogLoading} catalogError={catalogError} />}
      </div>
      <div hidden={!isBrandTotal}><GtcBrandWorkspace key={workspaceModel} active={isBrandTotal} brand={selectedIndividualBrand} year={projectionYear} expectedClasses={individualClasses} /></div>
      </div>
  );
  return <PlanningDisplayProvider><div className={styles.module} data-inventory-version="gtc" data-planning-model={scenarioRuntime?.selectedModel??'current'}>
    <header className={styles.moduleHeader}>
      <div><span className={styles.miniLabel}>Flujo Inventario · V2</span><h2>Flujo Inventario (Género, Tipo{GTC_COLLECTION_NAVIGATION_ENABLED ? ', Colección' : ''})</h2><p>Consulta histórica y simulación de inventario</p></div>
      <button type="button" className={styles.targetButton} disabled={!scenarioRuntime?.enabled} onClick={()=>setSavedPlansOpen(true)}><FolderOpen size={17} aria-hidden="true"/>Planificaciones guardadas</button>
      <span className={styles.demoBadge}><DatabaseZap size={15} aria-hidden={'true'} />{tbxSelected ? scenarioRuntime?.tbxEditing?'MODELO TBX · EDICIÓN EXPERIMENTAL':'MODELO TBX · SOLO LECTURA' : scenarioRuntime?.editing ? 'EDICIÓN COMPARTIDA EXPERIMENTAL · EN MEMORIA' : reconstructSegment ? 'RECONSTRUCCIÓN 2026 · LOCAL' : isCollectionPlanning ? 'PLANIFICACIÓN POR COLECCIÓN · LOCAL' : isCommercialDetail ? 'CONSULTA DETALLADA · SOLO LECTURA' : tab === 'history' ? 'Datos históricos — BigQuery' : tab === 'projection' || tab === 'planning' ? 'PLAN SIMULADO · BIGQUERY' : 'MODELO CONCEPTUAL'}</span>
    </header>

    <p className={styles.planFootnote} role="note">{scenarioRuntime?.selectedModel==='hybrid'?'Modelo híbrido · Guardado coordinado desde GUARDAR, sujeto a permisos y autorización del servidor.':'V2 independiente · Guardado en BigQuery deshabilitado.'} La planificación automática utiliza fuentes originales; {scenarioRuntime?.selectedModel==='hybrid' ? 'la planificación vigente se recupera desde el selector del Híbrido.' : GTC_COLLECTION_NAVIGATION_ENABLED ? 'los planes guardados solo se recuperan explícitamente en el escenario separado de Colección.' : 'la recuperación explícita de escenarios guardados se conserva fuera de la navegación pública actual.'}</p>

    <PlanningScenarioStatus onHybridRecovered={openFinancialTree} hybridActions={<button type="button" className={styles.targetButton}
      disabled={!recoveredPlan?.saved?.authorized||!recoveredPlan.saved.ready||!!scenarioRuntime?.registry.pendingEditor()}
      title={recoveredPlan?.saved?.authorized?'Explorar las hojas de la planificación recuperada':'Recupera una planificación para explorar sus hojas'}
      onClick={()=>savedContext&&openFinancialTree(savedContext)}><GitFork size={16} aria-hidden="true"/>Árbol Financiero</button>}/>
    <PlanningSavedPlansDrawer open={savedPlansOpen} permissionScope={scenarioRuntime?.identity.permissionScope??''} onClose={()=>setSavedPlansOpen(false)} onSelect={browseSavedPlan}/>
    <PlanningFinancialTreeDrawer onExplore={()=>{setFinancialTreeOpen(false);setSavedPlansOpen(true);}} open={financialTreeOpen&&!!recoveredPlan?.saved?.authorized} tree={financialTree.data}
      error={financialTreeError??financialTree.error} onClose={()=>setFinancialTreeOpen(false)} onSelect={selectFinancialTreeNode}/>
    <div className={styles.tabs} role="tablist" aria-label="Formularios de Flujo de Inventario">
      {TABS.filter(item => item.key === 'planning').map(({ key, label, icon: Icon }) => <button key={key} id={`gtc-inventory-tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls={`gtc-inventory-panel-${key}`} className={tab === key ? styles.activeTab : ''} onClick={() => setTab(key)}><Icon size={16} aria-hidden="true" />{label}</button>)}
    </div>

    {tab !== 'detail' && <>
      {tab === 'planning' && !tbxSelected && versionError && <p className={styles.warning} role="status">{versionError}</p>}
      {catalogError && <div className={styles.warning} role={'alert'}>{catalogError}</div>}
      <div className={styles.filters + (tab === 'planning' ? ' ' + styles.gtcPlanningFilters : '')} aria-label={'Filtros de BigQuery y simulación'}>
        <BrandCombobox brands={brands} value={selectedBrand} includeAllBrands={allowAllBrands && tab === 'history'}
          disabled={catalogLoading || Boolean(catalogError) || brands.length === 0}
          placeholder={catalogLoading ? 'Cargando marcas...' : catalogError ? 'Error de conexion' : 'Sin marcas disponibles'}
          onChange={(value) => {
            if ((tab === 'planning' || tab === 'projection') && value !== selectedBrand && individualHasEdits
              && !window.confirm('Cambiar marca reinicia la planificación individual actual. ¿Continuar?')) return;
            if (value === ALL_BRANDS_VALUE) { if (!isAllClasses) setAllClassName(selectedClass); setAllBrands(true); }
            else { setBrand(value); if (tab === 'history') setAllBrands(false); }
          }} />
        <label>Clase<select value={isBrandTotal ? TOTAL_BRAND_VALUE : selectedClass} disabled={catalogLoading || Boolean(catalogError) || classes.length === 0} onChange={(event) => {
          const value = event.target.value;
          if (value === TOTAL_BRAND_VALUE) { setTotalBrand(true); return; }
          if ((tab === 'planning' || tab === 'projection') && value !== projectionClass && individualHasEdits
            && !window.confirm('Cambiar clase reinicia la planificación individual actual. Total marca no guarda sus ediciones. ¿Continuar?')) return;
          setTotalBrand(false);
          if (value === ALL_CLASSES_VALUE) setAllClasses(true);
          else { if (isAllBrands) setAllClassName(value); else setClassName(value); setAllClasses(false); }
        }}>
          {tab === 'planning' && classes.length > 0 && <option value={TOTAL_BRAND_VALUE} disabled={tbxSelected || localMerrell}>Total marca</option>}
          {classes.length === 0 && <option value={localMerrell ? localContext.className : ''}>{localMerrell ? localContext.className : catalogLoading ? 'Cargando clases...' : catalogError ? 'Error de conexion' : 'Sin clases disponibles'}</option>}
          {tab === 'history' && classes.length > 0 && <option value={ALL_CLASSES_VALUE}>{ALL_CLASSES_LABEL}</option>}
          {classes.map((item) => <option key={item} value={item}>{item}</option>)}
        </select></label>
        {tab === 'history' ? <label>Año calendario<select value={selectedYear || ''} disabled={catalogLoading || Boolean(catalogError) || years.length === 0} onChange={(event) => setHistoryYear(Number(event.target.value))}>
          {years.length === 0 && <option value={''}>{catalogLoading ? 'Cargando años...' : catalogError ? 'Error de conexion' : 'Sin años disponibles'}</option>}
          {years.map((year) => <option key={year} value={year}>{year}</option>)}
        </select></label> : <label>{tab === 'planning' ? 'Año planificado' : 'Año proyectado'}<select value={projectionYear} onChange={(event) => setProjectionYear(Number(event.target.value))}>
          {[...new Set([...(tbxSelected?[2024,2025]:[]),...projectionYears,projectionYear])].sort((a,b)=>a-b).map((year) => <option key={year} value={year}>{year}</option>)}
        </select></label>}

        {scenarioRuntime?.enabled&&tab==='planning'&&<fieldset className={styles.planComparisons+' '+styles.dataModelSelector} data-planning-model-switch>
          <legend>Fuente de datos</legend><div>{(['current','tbx','hybrid']as const).filter(model=>model!=='tbx'||scenarioRuntime.tbxEnabled).map(model=><button key={model} type="button" className={styles.targetButton}
            aria-pressed={scenarioRuntime.selectedModel===model} disabled={localMerrell && model!=='hybrid' || model==='tbx'&&isBrandTotal}
            onClick={()=>scenarioRuntime.setModel(model)}>{PLANNING_DATA_MODELS[model]}</button>)}</div>
          <p>{workspaceModel==='hybrid'?'Modelo híbrido: mismas fuentes y cálculos del Modelo actual; escenario independiente en memoria.':scenarioRuntime?.tbxEditing?'Modelo TBX: históricos protegidos y planificación experimental en memoria; las lecturas reales conservan su autorización.':'Modelo TBX: histórico experimental de solo lectura; la lectura real requiere autorización.'}</p>
        </fieldset>}
        {tab === 'history' && selectedOption && <p className={styles.filterStatus} role={'status'}>
          {selectedOption.rowCount} registros en la tabla; {selectedOption.monthsWithMovements} meses con ingresos o costo.
          {selectedOption.monthsWithMovements === 0 && <strong> Sin movimientos de ingreso o costo registrados.</strong>}
        </p>}
        {isConsolidated && selectedYear > 0 && <p className={styles.filterStatus} role={'status'}>
          Consolidado de {consolidatedBrandCount} marcas y {consolidatedClassCount} clases con registros en {selectedYear}. No certificado.
        </p>}
        {(tab === 'projection' || tab === 'planning') && (allBrands || allClasses) && <p className={styles.filterStatus} role={'status'}>
          Escenario individual: {selectedIndividualBrand} / {projectionClass}; las opciones Todas solo se aplican a Historico.
        </p>}
      </div>
    </>}

    {tab !== 'projection' && tab !== 'planning' && <div id={`gtc-inventory-panel-${tab}`} role="tabpanel" aria-labelledby={`gtc-inventory-tab-${tab}`}>
      {tab === 'detail' ? <DetalleFinancieroFlujoInventario /> : (
        catalogLoading ? <div className={styles.emptyState} role={'status'}>Cargando marcas, clases y años...</div> :
        catalogError ? <div className={styles.warning} role={'alert'}>{catalogError}</div> :
        catalog?.length === 0 ? <div className={styles.emptyState}>Sin opciones disponibles en BigQuery.</div> :
        historyError ? <div className={styles.warning} role={'alert'}>{historyError}</div> :
        historyLoading || historyLoadedKey !== historyKey ? <div className={styles.emptyState} role={'status'}>Cargando datos historicos...</div> :
        realHistory.length === 0
          ? <div className={styles.emptyState}><strong>Sin registros historicos</strong><p>La combinacion no tiene filas en la tabla.</p></div> :
        <HistoricoFlujoInventario rows={realHistory} warnings={historyWarnings} complete={historyComplete} consolidation={consolidation} />
      )}
    </div>}
    <div ref={financialSheetStart} id={`gtc-inventory-panel-${tab === 'planning' ? 'planning' : 'projection'}`} role="tabpanel" aria-labelledby={`gtc-inventory-tab-${tab === 'planning' ? 'planning' : 'projection'}`} hidden={tab !== 'projection' && tab !== 'planning'}>
      {savedPlan&&hierarchyBar}
      {tbxSelected?<PlanningTbxWorkspace scope={reconstructionScope} bundle={tbx.bundle} originals={tbx.originals} loading={tbx.loading} error={tbx.error} retry={tbx.retry}
        navigation={sheetNavigation} analysis={{visible:!!showTypeAnalysis,state:activeAnalysis?.state??{scrollTop:0}}} onChooseType={openAnalysisType} onReturnToGender={returnToGender}/>:<>
      {scenarioRuntime?.tbxEnabled&&commercial.catalog&&JSON.stringify(reconcileGtcSelection(commercialRows,resolvedCommercialSelection))!==JSON.stringify(resolvedCommercialSelection)&&<p className={styles.warning} role="status">La selección no está disponible en Modelo actual. Se conservan los filtros; selecciona otro Género o Tipo.</p>}
      {unconnected && <IntermediatePlanningSheet key={workspaceModel}
        scope={{...reconstructionScope,className:isBrandTotal?TOTAL_BRAND_VALUE:projectionClass}}
        navigation={sheetNavigation} navigationAdvanced={compatibilityControls} cache={intermediateHistoryCache} receiptScenario={receiptScenario} observedCache={observedInventoryCache} sourceRevision={historyRevision}
        typeAnalysis={analysisKey ? { visible: !!showTypeAnalysis, catalog: commercial.catalog,
          state: activeAnalysis?.state ?? {scrollTop:0}, onChooseType: openAnalysisType, onReturnToGender: returnToGender } : undefined} />}
      {GTC_COLLECTION_NAVIGATION_ENABLED ? <SegmentReconstruction2026 active={reconstructSegment} scope={reconstructionScope} cache={segmentReconstructionCache.current} navigationAdvanced={compatibilityControls}>
        {planningWorkspaces}
      </SegmentReconstruction2026> : planningWorkspaces}
      {isBrandTotal && <details className={styles.advancedConfig}><summary>Opciones avanzadas de planificación</summary>{compatibilityControls}</details>}
      </>}
    </div>
  </div></PlanningDisplayProvider>;
}
