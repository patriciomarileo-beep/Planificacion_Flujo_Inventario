'use client';

import { useEffect, useMemo, useState } from 'react';
import { Activity, BookOpenText, ChartNoAxesCombined, ClipboardList, DatabaseZap } from 'lucide-react';
import { ALL_BRANDS_VALUE, ALL_CLASSES_LABEL, ALL_CLASSES_VALUE } from '@/lib/inventory-history-filter';
import type { ConsolidationInfo } from '@/lib/inventory-history-filter';
import { TOTAL_BRAND_VALUE } from '@/lib/inventory-brand-plan';
import { BrandPlanningPanel } from './brand-plan';
import type { InventoryMonth } from './demo-data';
import { BrandCombobox } from './brand-combobox';
import { DetalleFinancieroFlujoInventario } from './flujo-inventario-detalle-financiero';
import { HistoricoFlujoInventario } from './flujo-inventario-historico';
import { ProyeccionesFlujoInventario } from './flujo-inventario-proyecciones';
import { PlanningDisplayProvider } from './planning-display';
import { planningFetch } from './planning-data-cache';
import { usePlanningCacheUpdates, usePlanningRevision } from './use-planning-cache';
import { preloadInventoryEntry, preloadPlanningData } from './planning-preload';
import styles from './flujo-inventario.module.css';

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

const TABS = [
  { key: 'history' as const, label: 'Histórico · Flujo de Inventario', icon: Activity },
  { key: 'planning' as const, label: 'Planificación · Flujo de Inventario', icon: ClipboardList },
  { key: 'projection' as const, label: 'Proyecciones · Flujo de Inventario', icon: ChartNoAxesCombined },
  { key: 'detail' as const, label: 'Detalle financiero · Flujo de Inventario', icon: BookOpenText },
];

export function FlujoInventario() {
  const currentYear = new Date().getFullYear();
  const projectionYears = Array.from({ length: 4 }, (_, index) => currentYear + index);
  const [tab, setTab] = useState<InventoryTab>('history');
  const versionError = usePlanningCacheUpdates(tab === 'planning');
  const historyRevision = usePlanningRevision('history');
  const [catalogRevision, setCatalogRevision] = useState('');
  const [totalBrand, setTotalBrand] = useState(false);
  const [individualHasEdits, setIndividualHasEdits] = useState(false);
  const isBrandTotal = tab === 'planning' && totalBrand;
  const [brand, setBrand] = useState('KEDS');
  const [className, setClassName] = useState('CALZADO');
  const [allBrands, setAllBrands] = useState(false);
  const [allClasses, setAllClasses] = useState(false);
  const [allClassName, setAllClassName] = useState('CALZADO');
  const [historyYear, setHistoryYear] = useState(2024);
  const [projectionYear, setProjectionYear] = useState(currentYear);
  const [catalog, setCatalog] = useState<HistoryOption[] | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [realHistory, setRealHistory] = useState<InventoryMonth[]>([]);
  const [historyWarnings, setHistoryWarnings] = useState<string[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyComplete, setHistoryComplete] = useState(false);
  const [historyLoadedKey, setHistoryLoadedKey] = useState('');
  const [consolidation, setConsolidation] = useState<ConsolidationInfo | null>(null);

  const brands = useMemo(() => [...new Set(catalog?.map((item) => item.brand) ?? [])].sort(collator.compare), [catalog]);
  const selectedIndividualBrand = brands.includes(brand) ? brand : brands[0] ?? '';
  const isAllBrands = tab === 'history' && allBrands;
  const isAllClasses = tab === 'history' && allClasses;
  const isConsolidated = isAllBrands || isAllClasses;
  const selectedBrand = isAllBrands ? ALL_BRANDS_VALUE : selectedIndividualBrand;
  const classes = useMemo(() => [...new Set(catalog?.filter((item) => isAllBrands || item.brand === selectedBrand).map((item) => item.className) ?? [])].sort(collator.compare), [catalog, isAllBrands, selectedBrand]);
  const individualClassSelection = isAllBrands ? allClassName : className;
  const selectedClass = isAllClasses ? ALL_CLASSES_VALUE : classes.includes(individualClassSelection) ? individualClassSelection : classes[0] ?? '';
  const years = useMemo(() => [...new Set(catalog?.filter((item) => (isAllBrands || item.brand === selectedBrand) && (isAllClasses || item.className === selectedClass)).map((item) => item.year) ?? [])].sort((a, b) => a - b), [catalog, isAllBrands, isAllClasses, selectedBrand, selectedClass]);
  const individualClasses = useMemo(() => [...new Set(catalog?.filter((item) => item.brand === selectedIndividualBrand).map((item) => item.className) ?? [])].sort(collator.compare), [catalog, selectedIndividualBrand]);
  const projectionClass = individualClasses.includes(className) ? className : individualClasses[0] ?? '';
  const projectionHistoricalYears = useMemo(() => [...new Set(catalog?.filter((item) => item.brand === selectedIndividualBrand && item.className === projectionClass && item.year >= 2024 && item.year <= 2026).map((item) => item.year) ?? [])].sort((a, b) => a - b), [catalog, selectedIndividualBrand, projectionClass]);
  const selectedYear = years.includes(historyYear) ? historyYear : years[0] ?? 0;
  const selectedOption = isConsolidated ? null : catalog?.find((item) => item.brand === selectedBrand && item.className === selectedClass && item.year === selectedYear);
  const consolidatedOptions = isConsolidated ? catalog?.filter((item) => (isAllBrands || item.brand === selectedBrand) && (isAllClasses || item.className === selectedClass) && item.year === selectedYear) ?? [] : [];
  const consolidatedBrandCount = new Set(consolidatedOptions.map((item) => item.brand)).size;
  const consolidatedClassCount = new Set(consolidatedOptions.map((item) => item.className)).size;
  const historyKey = `${selectedBrand}|${selectedClass}|${selectedYear}|${historyRevision}`;
  const projectionHistoryKey = projectionHistoricalYears.join(',');

  useEffect(() => { void preloadInventoryEntry(); }, []);
  useEffect(() => {
    if (!catalog || catalogLoading || catalogError || tab === 'detail') return;
    void preloadPlanningData(selectedIndividualBrand, projectionClass, projectionYear, projectionHistoricalYears);
  }, [catalog, catalogLoading, catalogError, selectedIndividualBrand, projectionClass, projectionYear, projectionHistoryKey, historyRevision, tab]);

  useEffect(() => {
    if (!catalog || catalog.length === 0) return;
    if (brand !== selectedIndividualBrand) setBrand(selectedIndividualBrand);
    if (!isAllClasses && isAllBrands && allClassName !== selectedClass) setAllClassName(selectedClass);
    if (!isAllClasses && !isAllBrands && className !== selectedClass) setClassName(selectedClass);
    if (tab === 'history' && selectedYear && historyYear !== selectedYear) setHistoryYear(selectedYear);
  }, [catalog, brand, className, allClassName, historyYear, isAllBrands, isAllClasses, selectedIndividualBrand, selectedClass, selectedYear, tab]);

  useEffect(() => {
    if (catalog !== null && catalogRevision === historyRevision) return;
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
      .then((options) => { if (!controller.signal.aborted) { setCatalog(options); setCatalogRevision(historyRevision); } })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setCatalogError(error instanceof Error ? error.message : 'Error de conexion con BigQuery.');
      })
      .finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [catalog, catalogRevision, historyRevision]);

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
  }, [tab, catalog, selectedBrand, selectedClass, selectedYear, historyKey]);

  return <PlanningDisplayProvider><div className={styles.module}>
    <header className={styles.moduleHeader}>
      <div><span className={styles.miniLabel}>Flujo Inventario</span><h2>Flujo de Inventario</h2><p>Consulta histórica y simulación de inventario</p></div>
      <span className={styles.demoBadge}><DatabaseZap size={15} aria-hidden={'true'} />{tab === 'history' ? 'Datos históricos — BigQuery' : tab === 'projection' || tab === 'planning' ? 'PLAN SIMULADO · BIGQUERY' : 'MODELO CONCEPTUAL'}</span>
    </header>

    <div className={styles.tabs} role="tablist" aria-label="Formularios de Flujo de Inventario">
      {TABS.map(({ key, label, icon: Icon }) => <button key={key} id={`inventory-tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls={`inventory-panel-${key}`} className={tab === key ? styles.activeTab : ''} onClick={() => setTab(key)}><Icon size={16} aria-hidden="true" />{label}</button>)}
    </div>

    {tab !== 'detail' && <>
      {tab === 'planning' && versionError && <p className={styles.warning} role="status">{versionError}</p>}
      {catalogError && <div className={styles.warning} role={'alert'}>{catalogError}</div>}
      <div className={styles.filters} aria-label={'Filtros de BigQuery y simulación'}>
        <BrandCombobox brands={brands} value={selectedBrand} includeAllBrands={tab === 'history'}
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
          {tab === 'planning' && classes.length > 0 && <option value={TOTAL_BRAND_VALUE}>Total marca</option>}
          {classes.length === 0 && <option value={''}>{catalogLoading ? 'Cargando clases...' : catalogError ? 'Error de conexion' : 'Sin clases disponibles'}</option>}
          {tab === 'history' && classes.length > 0 && <option value={ALL_CLASSES_VALUE}>{ALL_CLASSES_LABEL}</option>}
          {classes.map((item) => <option key={item} value={item}>{item}</option>)}
        </select></label>
        {tab === 'history' ? <label>Año calendario<select value={selectedYear || ''} disabled={catalogLoading || Boolean(catalogError) || years.length === 0} onChange={(event) => setHistoryYear(Number(event.target.value))}>
          {years.length === 0 && <option value={''}>{catalogLoading ? 'Cargando años...' : catalogError ? 'Error de conexion' : 'Sin años disponibles'}</option>}
          {years.map((year) => <option key={year} value={year}>{year}</option>)}
        </select></label> : <label>{tab === 'planning' ? 'Año planificado' : 'Año proyectado'}<select value={projectionYear} onChange={(event) => setProjectionYear(Number(event.target.value))}>
          {projectionYears.map((year) => <option key={year} value={year}>{year}</option>)}
        </select></label>}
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

    {tab !== 'projection' && tab !== 'planning' && <div id={`inventory-panel-${tab}`} role="tabpanel" aria-labelledby={`inventory-tab-${tab}`}>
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
    <div id={`inventory-panel-${tab === 'planning' ? 'planning' : 'projection'}`} role="tabpanel" aria-labelledby={`inventory-tab-${tab === 'planning' ? 'planning' : 'projection'}`} hidden={tab !== 'projection' && tab !== 'planning'}>
      <div hidden={isBrandTotal}>
      <ProyeccionesFlujoInventario key={`${selectedIndividualBrand}|${projectionClass}`} active={(tab === 'projection' || tab === 'planning') && !isBrandTotal} onEditsChange={setIndividualHasEdits} view={tab === 'planning' ? 'planning' : 'projection'} brand={selectedIndividualBrand} className={projectionClass}
        historicalYears={projectionHistoricalYears} selectedYear={projectionYear}
        catalogLoading={catalogLoading} catalogError={catalogError} />
      </div>
      <div hidden={!isBrandTotal}><BrandPlanningPanel active={isBrandTotal} brand={selectedIndividualBrand} year={projectionYear} expectedClasses={individualClasses} /></div>
    </div>
  </div></PlanningDisplayProvider>;
}
