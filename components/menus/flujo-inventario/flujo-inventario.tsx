'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { BookOpenText, ClipboardList, LayoutDashboard } from 'lucide-react';
import { ALL_CLASSES_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import type { CompanyRole } from '@/lib/compartido/company-policy';
import { BrandCombobox } from './compartido/brand-combobox';
import { DiccionarioFlujoInventario } from './diccionario/flujo-inventario-detalle-financiero';
import { ProyeccionesFlujoInventario } from './compartido/flujo-inventario-proyecciones';
import { PlanningDisplayProvider } from './compartido/planning-display';
import { useInventoryCatalog } from './compartido/use-inventory-catalog';
import { usePlanningCacheUpdates, usePlanningRevision } from './compartido/use-planning-cache';
import { usePlanningFiltersReady } from './compartido/use-planning-filters-ready';
import { planningDataCache } from './compartido/planning-data-cache';
import { ConsolidatedBrands } from './compartido/consolidated-brands';
import { LoadingStatus } from './compartido/loading-status';
import styles from './compartido/flujo-inventario.module.css';

type InventoryTab = 'planning' | 'dashboard' | 'detail';

const collator = new Intl.Collator('es-CL');

const TABS = [
  { key: 'planning' as const, label: 'Planificación', icon: ClipboardList },
  { key: 'dashboard' as const, label: 'Reportería', icon: LayoutDashboard },
  { key: 'detail' as const, label: 'Diccionario', icon: BookOpenText },
];

export function FlujoInventario({ readOnly = false, role, navigationGuardRef }: { readOnly?: boolean; role: CompanyRole; navigationGuardRef?: RefObject<((action: () => void) => void) | null> }) {
  const currentYear = new Date().getFullYear();
  const projectionYears = Array.from({ length: 4 }, (_, index) => currentYear + index);
  const [tab, setTab] = useState<InventoryTab>('planning');
  const moduleRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const isPlanningView = tab === 'planning' || tab === 'dashboard';
  const hasSelectedPlanningBrand = selectedBrands.length > 0;
  const requiresPlanningBrand = isPlanningView && !hasSelectedPlanningBrand;
  const historyRevision = usePlanningRevision('history');
  const toolboxRevision = usePlanningRevision('toolbox');
  const [planningAllClasses, setPlanningAllClasses] = useState(false);
  const [individualHasEdits, setIndividualHasEdits] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null);
  const [guardSaving, setGuardSaving] = useState(false);
  const [guardError, setGuardError] = useState(false);
  const [sheetRevision, setSheetRevision] = useState(0);
  const saveRequestRef = useRef<(() => Promise<boolean>) | null>(null);
  const guardDialog = useRef<HTMLDialogElement>(null);
  const requestNavigation = (action: () => void) => {
    if (!individualHasEdits) { action(); return; }
    setGuardError(false);
    setPendingNavigation(() => action);
  };
  useEffect(() => {
    if (!navigationGuardRef) return;
    navigationGuardRef.current = requestNavigation;
    return () => { navigationGuardRef.current = null; };
  });
  useEffect(() => {
    if (!individualHasEdits) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [individualHasEdits]);
  useEffect(() => {
    const dialog = guardDialog.current;
    if (!pendingNavigation || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [pendingNavigation]);
  const continueNavigation = (discard: boolean) => {
    const action = pendingNavigation;
    setPendingNavigation(null);
    setIndividualHasEdits(false);
    if (discard) setSheetRevision(value => value + 1);
    action?.();
  };
  const saveAndContinue = async () => {
    if (!saveRequestRef.current || guardSaving) { setGuardError(true); return; }
    setGuardSaving(true); setGuardError(false);
    try {
      if (await saveRequestRef.current()) continueNavigation(false);
      else setGuardError(true);
    } catch { setGuardError(true); }
    finally { setGuardSaving(false); }
  };
  const isPlanningAllClasses = isPlanningView && planningAllClasses;
  const [className, setClassName] = useState('CALZADO');
  const [projectionYear, setProjectionYear] = useState(currentYear);
  const { catalog, brands: catalogBrands, loading: catalogLoading, error: catalogError, refreshError: catalogRefreshError, retry: retryCatalog } = useInventoryCatalog(`${historyRevision}|${toolboxRevision}`);

  const brands = useMemo(() => [...new Set(catalogBrands ?? [])].sort(collator.compare), [catalogBrands]);
  const activeBrands = useMemo(() => selectedBrands.filter(item => brands.includes(item)), [selectedBrands, brands]);
  const multipleBrands = activeBrands.length > 1;
  const selectedIndividualBrand = activeBrands[0] ?? '';
  const classes = useMemo(() => [...new Set(catalog?.filter((item) => activeBrands.includes(item.brand)).map((item) => item.className) ?? [])].sort(collator.compare), [catalog, activeBrands]);
  const selectedClass = classes.includes(className) ? className : classes[0] ?? '';
  const projectionClass = selectedClass;
  const projectionHistoricalYears = useMemo(() => [...new Set(catalog?.filter((item) => item.brand === selectedIndividualBrand && item.className === projectionClass && item.year >= 2024 && item.year <= 2026).map((item) => item.year) ?? [])].sort((a, b) => a - b), [catalog, selectedIndividualBrand, projectionClass]);
  const allClassesHistoricalYears = useMemo(() => [...new Set(catalog?.filter((item) => item.brand === selectedIndividualBrand && item.year >= 2024 && item.year <= 2026).map((item) => item.year) ?? [])].sort((a, b) => a - b), [catalog, selectedIndividualBrand]);
  const filtersReady = usePlanningFiltersReady(isPlanningView && hasSelectedPlanningBrand && !multipleBrands && !catalogLoading && !catalogError,
    selectedIndividualBrand, isPlanningAllClasses ? TOTAL_BRAND_VALUE : projectionClass, projectionYear);
  const missingHistoricalClasses = isPlanningView && hasSelectedPlanningBrand && !catalogLoading && !catalogError && Boolean(selectedIndividualBrand) && classes.length === 0;
  const waitingForFilters = isPlanningView && hasSelectedPlanningBrand && !multipleBrands && !catalogLoading && !catalogError && !missingHistoricalClasses && !filtersReady;
  const versionError = usePlanningCacheUpdates(filtersReady || (isPlanningView && multipleBrands && !catalogLoading && !catalogError));

  useEffect(() => {
    const moduleElement = moduleRef.current;
    const controlsElement = controlsRef.current;
    if (!moduleElement || !controlsElement) return;
    const updateOffset = () => {
      moduleElement.style.setProperty('--inventory-controls-offset', `${Math.ceil(controlsElement.getBoundingClientRect().height) + 16}px`);
    };
    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(controlsElement);
    return () => {
      observer.disconnect();
      moduleElement.style.removeProperty('--inventory-controls-offset');
    };
  }, [tab]);
  useEffect(() => {
    if (!catalog || catalog.length === 0) return;
    if (activeBrands.length !== selectedBrands.length) setSelectedBrands(activeBrands);
    if (className !== selectedClass) setClassName(selectedClass);
  }, [catalog, className, activeBrands, selectedBrands, selectedClass]);

  if (planningDataCache.accessDenied()) return <div className={styles.warning} role="alert">Tu sesión o autorización cambió. <a href="/login">Volver a ingresar</a></div>;

  return <PlanningDisplayProvider><div ref={moduleRef} data-inventory-module="flujo-inventario" className={`${styles.module} ${tab === 'planning' ? styles.planningModule : ''}`}>
    <h1 className={styles.srOnly}>Flujo de Inventario</h1>

    <div ref={controlsRef} className={styles.stickyControls}>
    <div className={styles.tabs} role="tablist" aria-label="Formularios de Flujo de Inventario">
      {TABS.map(({ key, label, icon: Icon }) => <button key={key} id={`inventory-tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls={`inventory-panel-${key}`} className={tab === key ? styles.activeTab : ''} onClick={() => { if (key !== tab) requestNavigation(() => setTab(key)); }}><Icon size={16} aria-hidden="true" />{label}</button>)}
    </div>

    {tab !== 'detail' && <>
      {isPlanningView && versionError && <p className={styles.warning} role="status">{versionError}</p>}
      {catalogError && <div className={styles.warning} role={'alert'}><p>{catalogError}</p><button className="secondary-button" type="button" onClick={retryCatalog}>Reintentar marcas</button></div>}
      {catalogRefreshError && <p role="status">No se pudo actualizar el catálogo. Se conservan las opciones disponibles. <button className="secondary-button" type="button" onClick={retryCatalog}>Reintentar</button></p>}
      {!catalogLoading && !catalogError && catalog?.length === 0 && <p className={styles.warning} role="status">No hay marcas disponibles para tu usuario. Revisa las marcas asignadas con un administrador.</p>}
      <div className={`${styles.filters} ${isPlanningView ? styles.stickyFilters : ''}`} aria-label={'Filtros de BigQuery y simulación'}>
        <BrandCombobox brands={brands} includeAllBrands={role === 'ADMINISTRADOR'} value={activeBrands}
          disabled={catalogLoading || Boolean(catalogError) || brands.length === 0}
          placeholder={catalogLoading ? 'Cargando marcas...' : catalogError ? 'Error de conexion' : brands.length === 0 ? 'Sin marcas disponibles' : 'Selecciona una marca'}
          onChange={(value) => {
            if (JSON.stringify(value) !== JSON.stringify(activeBrands)) requestNavigation(() => setSelectedBrands(value));
          }} />
        <label>Clase<select value={requiresPlanningBrand ? '' : isPlanningAllClasses ? ALL_CLASSES_VALUE : selectedClass} disabled={requiresPlanningBrand || catalogLoading || Boolean(catalogError) || classes.length === 0} onChange={(event) => {
          const value = event.target.value;
          const current = isPlanningAllClasses ? ALL_CLASSES_VALUE : selectedClass;
          if (value === current) return;
          requestNavigation(() => {
            if (isPlanningView && value === ALL_CLASSES_VALUE) { setPlanningAllClasses(true); return; }
            setPlanningAllClasses(false); setClassName(value);
          });
        }}>
          {requiresPlanningBrand && <option value={''}>Selecciona una marca</option>}
          {classes.length === 0 && <option value={''}>{catalogLoading ? 'Cargando clases...' : catalogError ? 'Error de conexion' : 'Sin clases disponibles'}</option>}
          {isPlanningView && classes.length > 0 && <option value={ALL_CLASSES_VALUE}>TODAS</option>}
          {classes.map((item) => <option key={item} value={item}>{item}</option>)}
        </select></label>
        <label>Año planificado<select value={projectionYear} disabled={requiresPlanningBrand} onChange={(event) => { const value = Number(event.target.value); if (value !== projectionYear) requestNavigation(() => setProjectionYear(value)); }}>
          {projectionYears.map((year) => <option key={year} value={year}>{year}</option>)}
        </select></label>
        {tab === 'dashboard' && isPlanningAllClasses && !multipleBrands && !requiresPlanningBrand && <p className={styles.filterStatus} role="status">
          Todas las clases de {selectedIndividualBrand} · Consolidado de consulta · {projectionYear}.
        </p>}
      </div>
    </>}
    </div>

    {tab === 'detail' && <div id="inventory-panel-detail" role="tabpanel" aria-labelledby="inventory-tab-detail">
      <DiccionarioFlujoInventario />
    </div>}
    <div id={`inventory-panel-${isPlanningView ? tab : 'planning'}`} role="tabpanel" aria-labelledby={`inventory-tab-${isPlanningView ? tab : 'planning'}`} hidden={!isPlanningView}>
      {requiresPlanningBrand && !catalogLoading && !catalogError && brands.length > 0 && <div className={styles.emptyState} role="status">Selecciona una marca para mostrar {tab === 'dashboard' ? 'la Reportería' : 'los datos de planificación'}.</div>}
      {multipleBrands && isPlanningView && !catalogLoading && !catalogError && catalog && selectedClass && <ConsolidatedBrands
        key={JSON.stringify([activeBrands, isPlanningAllClasses ? TOTAL_BRAND_VALUE : selectedClass, projectionYear])}
        brands={activeBrands} className={isPlanningAllClasses ? TOTAL_BRAND_VALUE : selectedClass} year={projectionYear} catalog={catalog}
        view={tab === 'dashboard' ? 'dashboard' : 'planning'} />}
      {waitingForFilters && <LoadingStatus title="Aplicando filtros" detail="Preparando la información seleccionada." />}
      {missingHistoricalClasses && <div className={styles.emptyState} role="status">No hay clases históricas disponibles para {selectedIndividualBrand}.</div>}
      <div hidden={multipleBrands || isPlanningAllClasses || requiresPlanningBrand || waitingForFilters || missingHistoricalClasses}>
      <ProyeccionesFlujoInventario key={`${selectedIndividualBrand}|${projectionClass}|${projectionYear}|${sheetRevision}`} saveRequestRef={saveRequestRef} readOnly={readOnly} active={filtersReady && !isPlanningAllClasses} onEditsChange={setIndividualHasEdits} view={tab === 'dashboard' ? 'dashboard' : 'planning'} brand={selectedIndividualBrand} className={projectionClass}
        historicalYears={projectionHistoricalYears} selectedYear={projectionYear}
        catalogLoading={catalogLoading} catalogError={catalogError} />
      </div>
      {planningAllClasses && <div hidden={multipleBrands || !isPlanningAllClasses || requiresPlanningBrand || waitingForFilters || missingHistoricalClasses}>
        <ProyeccionesFlujoInventario key={`${selectedIndividualBrand}|${TOTAL_BRAND_VALUE}`} readOnly={readOnly} active={filtersReady && isPlanningAllClasses}
          view={tab === 'dashboard' ? 'dashboard' : 'planning'} brand={selectedIndividualBrand} className={TOTAL_BRAND_VALUE}
          historicalYears={allClassesHistoricalYears} selectedYear={projectionYear}
          catalogLoading={catalogLoading} catalogError={catalogError} />
      </div>}
    </div>
    {pendingNavigation && <dialog ref={guardDialog} className={styles.planSaveDialog} aria-labelledby="unsaved-title" onCancel={event => { event.preventDefault(); if (!guardSaving) setPendingNavigation(null); }}>
      <h4 id="unsaved-title">Cambios sin guardar</h4>
      <p>La hoja mensual tiene cambios sin guardar. ¿Deseas guardarlos antes de continuar?</p>
      {guardError && <p role="alert">No se pudo completar el guardado. Continúa editando para revisar el error y vuelve a intentarlo.</p>}
      <div className={styles.unsavedActions}>
        <button type="button" className={styles.targetButton} disabled={guardSaving} onClick={() => setPendingNavigation(null)}>Seguir editando</button>
        <button type="button" className={styles.targetButton} disabled={guardSaving} onClick={() => continueNavigation(true)}>Salir sin guardar</button>
        <button type="button" className={styles.planSaveButton} disabled={guardSaving} onClick={() => { void saveAndContinue(); }}>{guardSaving ? 'Guardando...' : 'Guardar y continuar'}</button>
      </div>
    </dialog>}
  </div></PlanningDisplayProvider>;
}
