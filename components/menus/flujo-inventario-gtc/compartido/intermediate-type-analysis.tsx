'use client';

import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { InventoryNeedAmount } from './intermediate-planning-needs';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Gauge, LayoutDashboard, Package } from 'lucide-react';
import { gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { createIntermediatePlanningAdapter, IntermediateIndicator } from './intermediate-planning-adapter';
import type { TypeAnalysisViewState } from './intermediate-type-analysis-navigation';
import { PlanningCellTooltipProvider } from './planning-cell-tooltip';
import { TypeAnalysisSignals, TypeAnalysisSignalsDetail } from './type-analysis-signals';
import { analysisVariationSign, commonAnalysisSignals } from './type-analysis-signals-presentation';
import { TypeAnalysisSalesCell, TypeAnalysisSalesDetail } from './type-analysis-sales-cell';
import { PlanningDecimalsControl, usePlanningDisplay } from './planning-display';
import { formatPlanningMoney, formatPlanningPercent } from './planning-number-format';
import { analysisValue, prepareTypeAnalysis, selectTypeAnalysisRows, typeAnalysisBars } from './intermediate-type-analysis-model';
import type { TypeAnalysisMetric, TypeAnalysisPeriod, TypeAnalysisRow, TypeAnalysisSort, TypeAnalysisSortKey, TypeAnalysisSourceState } from './intermediate-type-analysis-model';
import base from './flujo-inventario-gtc.module.css';
import styles from './intermediate-type-analysis.module.css';

export interface IntermediateTypeAnalysisProps {
  scope: GtcHistoryFilters; catalog: GtcCatalog | null;
  adapter: Pick<ReturnType<typeof createIntermediatePlanningAdapter>,'read'|'types'> | null;
  navigation: ReactNode; state: TypeAnalysisViewState;
  sourceNotice?:string;sourceState?: TypeAnalysisSourceState;inventoryTargetDays?:number;
  onChooseType: (type: string, state: TypeAnalysisViewState) => void;
  onReturnToGender: () => void;
}
const months = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const ratio = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const states = { loading: 'Cargando', error: 'Error del adaptador', incompatible: 'Contexto o revisión incompatible', expired: 'Revisión vencida', ready: '' };

export function IntermediateTypeAnalysis({ scope, catalog, adapter, navigation, state, sourceState, sourceNotice, inventoryTargetDays=30, onChooseType, onReturnToGender }: IntermediateTypeAnalysisProps) {
  const heading = useRef<HTMLHeadingElement>(null), area = useRef<HTMLElement>(null), tableArea = useRef<HTMLDivElement>(null);
  const [period, setPeriod] = useState<TypeAnalysisPeriod>(state.period ?? state.month ?? 12);
  const [filter, setFilter] = useState(state.filter ?? 'all');
  const [sort, setSort] = useState<TypeAnalysisSort>(state.sort ?? { key: 'closing', direction: 'desc' });
  const [expandedType, setExpandedType] = useState<string | null>(null);
  const detailId = useId(), signalsNoteId = useId(), methodNoteId = useId();
  const { moneyDecimals, showCellTooltips, setShowCellTooltips } = usePlanningDisplay();
  const data = useMemo(() => prepareTypeAnalysis({ scope, catalog, adapter, period, sourceState }),
    [scope.brand,scope.className,scope.year,scope.gender,catalog,adapter,period,sourceState?.loading,sourceState?.error]);
  const visible = useMemo(() => selectTypeAnalysisRows(data, filter, sort), [data, filter, sort]);
  const commonSignals = useMemo(() => commonAnalysisSignals(visible), [visible]);
  const end = period === 'year' ? 12 : period, monthLabel = months[end - 1].toLocaleLowerCase('es-CL');
  const periodLabel = period === 'year' ? 'Total anual' : months[end - 1];
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (area.current) area.current.scrollTop = state.scrollTop;
    if (state.pageScrollTop !== undefined) window.scrollTo(0, state.pageScrollTop);
    if (tableArea.current) tableArea.current.scrollLeft = state.tableScrollLeft ?? 0;
  }, []);
  const open = (type: string) => onChooseType(type, { ...state, period, filter, sort, scrollTop: area.current?.scrollTop ?? 0, pageScrollTop: window.scrollY, tableScrollLeft: tableArea.current?.scrollLeft ?? 0 });
  const formatted = (indicator: IntermediateIndicator | null | undefined) => {
    if (!indicator) return data.state === 'ready' ? 'Pendiente' : data.state === 'loading' ? 'Cargando' : 'No disponible';
    const value = analysisValue(indicator);
    if (value === null) return indicator.availability === 'not-calculable' ? 'No calculable'
      : indicator.availability === 'loading' ? 'Cargando' : indicator.availability === 'source-error' ? 'Error de fuente' : 'Pendiente';
    if (indicator.unit === 'money') return formatPlanningMoney(value, moneyDecimals);
    if (indicator.unit === 'percent' || indicator.unit === 'margin') return formatPlanningPercent(value) + ' %';
    if (indicator.unit === 'ratio') return ratio.format(value);
    return new Intl.NumberFormat('es-CL', { minimumFractionDigits: indicator.cell.dayDecimals ?? 0, maximumFractionDigits: indicator.cell.dayDecimals ?? 0 }).format(value);
  };
  const metric = (indicator: IntermediateIndicator | null | undefined) => <span data-analysis-value={analysisValue(indicator) ?? undefined}
    data-analysis-availability={indicator?.availability} className={analysisValue(indicator) === null ? styles.pending : undefined}>
    {formatted(indicator)}{indicator?.partial && analysisValue(indicator) !== null && <small className={styles.quality} data-analysis-quality="partial">Parcial</small>}
  </span>;
  const needMetric = (amount: InventoryNeedAmount | undefined, signed = false) => <span
    data-analysis-value={amount?.value ?? undefined} data-need-state={amount?.state ?? 'pending'}
    aria-label={amount?.value === null ? amount.reason : undefined}
    className={amount?.state !== 'available' ? amount?.state === 'not-applicable' ? styles.notApplicable : styles.pending : undefined}>
    {amount?.state === 'not-applicable' ? 'No aplica' : amount?.state === 'not-calculable' ? 'No calculable'
      : amount?.state !== 'available' || amount.value === null ? 'Pendiente'
      : (signed && amount.value > 0 ? '+' : '') + formatPlanningMoney(amount.value, moneyDecimals)}
  </span>;
  const order = (key: TypeAnalysisSortKey) => setSort(current => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }));
  const sortHeader = (key: TypeAnalysisSortKey, text: string) => <th scope="col" aria-sort={sort.key === key ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>
    <button type="button" aria-label={'Ordenar por ' + text} onClick={() => order(key)}><span className={styles.columnLabel}>{text}</span>
      {sort.key === key && (sort.direction === 'asc' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}</button>
  </th>;
  const chart = (id: 'closing' | 'coverage-days', title: string, unit: string) => {
    const bars = typeAnalysisBars(visible, id);
    return <figure className={styles.chart} data-analysis-chart={id}>
      <figcaption><span className={styles.chartTitle}>{id === 'closing' ? <Package size={14} aria-hidden="true" /> : <Gauge size={14} aria-hidden="true" />}{title}</span><small>{unit} · cierre de {monthLabel}</small></figcaption>
      <ul aria-label={title}>
        {visible.map((row, index) => {
          const bar = bars.rows[index];
          return <li key={row.type} data-chart-pending={bar.value === null || undefined}><button type="button" data-chart-type={row.type} onClick={() => open(row.type)}
            aria-label={row.name + ': ' + title + ' ' + formatted(row.indicators[id]) + ' ' + unit + '. Abrir hoja financiera'}>
            <span className={styles.chartName}>{row.name}</span>
            <svg viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true" data-bar-value={bar.value ?? undefined}>
              {bar.value !== null && <><rect x="0" y="2" width="100" height="12" rx="1.5" className={styles.barTrack} /><line x1={bars.zero} x2={bars.zero} y1="1" y2="15" className={styles.zeroLine} />
                {bar.value === 0 ? <circle cx={bars.zero} cy="8" r="1" className={styles.zeroPoint} />
                  : <rect x={bar.start!} y="2" width={bar.width!} height="12" rx="1.5" className={bar.value < 0 ? styles.negativeBar : styles.bar} />}</>}
            </svg>
            <span className={styles.chartValue}>{metric(row.indicators[id])}</span>
          </button></li>;
        })}
      </ul>
      {!visible.length && <p className={styles.empty}>Sin Tipos para este filtro.</p>}
      <div className={styles.chartScale}>Escala propia: {formatPlanningMoney(bars.scale.minimum, moneyDecimals)}–{formatPlanningMoney(bars.scale.maximum, moneyDecimals)} {unit}</div>
    </figure>;
  };
  const detail = (row: TypeAnalysisRow) => <div className={styles.detailPanel}>
      <strong>{row.name} · {periodLabel} {scope.year}</strong>
      <dl>{([['margin','Margen comercial (%)'],['financial-days','Días Financieros'],['receipts','Ingresos · MM CLP'],['cost','Salidas a costo · MM CLP']] as const).map(([id,label]) =>
        <div key={id}><dt>{label}</dt><dd>{metric(row.indicators[id])}</dd></div>)}</dl>
      <TypeAnalysisSignalsDetail row={row} />
      <TypeAnalysisSalesDetail name={row.name} comparison={row.comparison} />
      {row.needs && <section className={styles.needsDetail} aria-label="Necesidades de inventario">
        <strong>Objetivo de reposición: {row.needs.targetDays ?? '—'} días · Provisional</strong>
        <p>Posición al cierre de {monthLabel}. Necesidades e ingresos ya asignados se muestran por separado; no se agregan nuevamente al stock.</p>
        <dl>{([
          ['stockTarget','Stock objetivo'], ['signedGap','Brecha firmada'], ['minimumNeed','Necesidad mínima antes del reparto'],
          ['minimumAssigned','Mínimo asignado'], ['additionalAssigned','Adicional asignado'],
          ['additionalPending','Necesidad adicional pendiente después del reparto'], ['shortfall','Faltante mensual no cubierto'],
          ['excess','Inventario por encima del objetivo'],
        ] as const).map(([id,label]) => <div key={id}><dt>{label} · MM CLP</dt><dd data-analysis-need={id}>{needMetric(row.needs![id],id==='signedGap')}</dd></div>)}</dl>
        {row.needs.stockTarget.state !== 'available' && <p data-needs-reason>{row.needs.stockTarget.reason}</p>}
        {end === 12 && <p>Cubrir el consumo de diciembre no demuestra disponibilidad para enero. Objetivo y necesidad posterior pendientes; no se utiliza el horizonte auxiliar 2027.</p>}
        <details><summary>Necesidades · Procedencia y advertencias</summary>
          {row.needs.warnings.map((text,i)=><p key={'w'+i}>{text}</p>)}
          <p>Universo del objetivo: {row.needs.universe.targetIds.length} grupos; los importes mensuales no omiten miembros desconocidos.</p>
          {row.needs.provenance.map((text,i)=><p key={i}>{text}</p>)}<p>Revisión: {row.needs.revision}</p>
        </details>
      </section>}
      <p>GMROI comercial acumulado enero–{monthLabel}. No es el GMROI contable de Marca/Clase.</p>
      <p>Stock cero no demuestra falta de mercadería. Días Cobertura utiliza los doce meses siguientes; no es el objetivo de reposición de {inventoryTargetDays} días.</p>
      {Object.entries(row.indicators).map(([id, indicator]) => <details key={id}><summary>{({
        sales:'Venta neta',variation:'Variación',margin:'Margen comercial',opening:'Stock inicial',receipts:'Ingresos',adjustments:'Ajustes',cost:'Salidas a costo',closing:'Stock final','financial-days':'Días Financieros','coverage-days':'Días Cobertura',gmroi:'GMROI comercial',
      } as Record<TypeAnalysisMetric,string>)[id as TypeAnalysisMetric]} · Procedencia</summary>
        {indicator ? <><p>{indicator.provisional && 'Indicador provisional. '}{indicator.partial && 'Resultado parcial. '}{indicator.warning}</p><p>{indicator.pendingReason?.provenance ?? indicator.provenance}</p>
          <p>Universo: {indicator.universe.includedIds.length}/{indicator.universe.selectedIds.length} grupos del cálculo; no certifica integridad de todos sus insumos.</p></>
          : <p>{data.message || 'Indicador no disponible.'}</p>}
      </details>)}
    </div>;
  return <PlanningCellTooltipProvider enabled={showCellTooltips} available={data.state === 'ready'}><section ref={area} className={styles.analysis} data-type-analysis data-analysis-period={period}
    data-analysis-state={data.state} data-analysis-context={JSON.stringify([scope.brand,scope.className,scope.year,scope.gender])}>
    {sourceNotice&&<p role="status">{sourceNotice}</p>}
    <div className={styles.heading}>
      <div><h3 ref={heading} tabIndex={-1}><LayoutDashboard size={19} aria-hidden="true" />Análisis de tipos</h3>
        <p>{scope.brand} / {scope.className} / {gtcLabel(scope.gender)} / {scope.year}</p></div>
      <button type="button" className={base.targetButton} onClick={onReturnToGender}><ArrowLeft size={16} aria-hidden="true" />Volver a Género</button>
    </div>
    <div className={styles.contextBar}>{navigation}<div className={styles.toolbar}>
      <label>Período<select aria-label="Período de análisis" value={period} onChange={event => setPeriod(event.target.value === 'year' ? 'year' : Number(event.target.value))}>
        {months.map((name,i) => <option key={i} value={i+1}>{name}</option>)}<option value="year">Total anual</option>
      </select></label>
      <label>Tipos<select aria-label="Filtrar Tipos" value={filter} onChange={event => setFilter(event.target.value as typeof filter)}>
        <option value="all">Todos ({data.counts.all})</option>
        <option value="zero-stock">Stock cero ({data.counts.zeroStock ?? '—'})</option>
        <option value="pending-stock">Stock pendiente ({data.counts.pendingStock ?? '—'})</option>
      </select></label><PlanningDecimalsControl />
      <label className={base.cellTooltipToggle}><input type="checkbox" checked={showCellTooltips} onChange={event => setShowCellTooltips(event.target.checked)} />Mostrar tooltips</label>
    </div></div>
    {data.state !== 'ready' && <div className={styles.notice} role={data.state === 'loading' ? 'status' : 'alert'}>
      <strong>{states[data.state]}.</strong> {data.message}
    </div>}
    <dl className={styles.summary} aria-label="Resumen financiero del Género">
      <div><dt>{period === 'year' ? 'Venta anual' : 'Venta '+monthLabel}<span className={styles.kpiMeta}>MM CLP</span></dt><dd data-analysis-kpi="sales">{metric(data.gender.sales)}</dd></div>
      <div><dt>Stock final {monthLabel}<span className={styles.kpiMeta}>MM CLP</span></dt><dd data-analysis-kpi="closing">{metric(data.gender.closing)}</dd></div>
      <div><dt>Stock cero<span className={styles.kpiMeta}>Tipos</span></dt><dd data-analysis-kpi="zero-stock">{data.counts.zeroStock ?? '—'}</dd></div>
      <div><dt>Stock pendiente<span className={styles.kpiMeta}>Tipos</span></dt><dd data-analysis-kpi="pending-stock">{data.counts.pendingStock ?? '—'}</dd></div>
    </dl>
    <p id={methodNoteId} className={styles.method}>Subtotales de Género del adaptador, sin sumar solo los Tipos completos. {commonSignals.provisionalNote ?? 'La provisionalidad se identifica por Tipo e indicador.'} Aprobación de negocio pendiente.</p>
    <div className={styles.charts}>{chart('closing','Stock final por Tipo','MM CLP')}{chart('coverage-days','Días Cobertura por Tipo','días')}</div>
    <div className={styles.tableHeading}><h4>Comparación financiera por Tipo</h4>
      {commonSignals.horizonNote && <p id={signalsNoteId} className={styles.commonSignals} data-common-signal="target-horizon" data-common-types={JSON.stringify(commonSignals.horizonTypes)}>{commonSignals.horizonNote}</p>}<span>{visible.length}/{data.counts.all} Tipos · {periodLabel} {scope.year}</span></div>
    <div ref={tableArea} className={styles.tableScroll} role="region" aria-label="Comparación financiera por Tipo" tabIndex={0}>
      <table className={styles.table}><caption>Importes en MM CLP · Cobertura en días · GMROI comercial acumulado enero–{monthLabel}, en veces</caption>
        <thead><tr>{sortHeader('name','Tipo')}{sortHeader('sales',period==='year'?'Venta anual':'Venta '+monthLabel)}{sortHeader('variation','Variación (%)')}
          {sortHeader('closing','Stock final '+monthLabel)}<th scope="col">Stock objetivo<br /><small>MM CLP</small></th><th scope="col">Brecha<br /><small>MM CLP</small></th>{sortHeader('coverage-days','Días Cobertura')}{sortHeader('gmroi','GMROI acum. a '+monthLabel)}
          <th scope="col" className={styles.signalsHeading}>Señales</th><th scope="col" className={styles.actionsHeading}>Acción</th></tr></thead>
        <tbody>{visible.map(row => <Fragment key={row.type}><tr data-analysis-type={row.type}>
          <th scope="row"><button className={styles.typeName} type="button" onClick={() => open(row.type)}>{row.name}</button></th>
          <TypeAnalysisSalesCell name={row.name} comparison={row.comparison}>{metric(row.indicators.sales)}</TypeAnalysisSalesCell>
          {(['variation','closing'] as const).map(id => <td key={id} data-analysis-metric={id}
            data-variation-sign={id === 'variation' ? analysisVariationSign(analysisValue(row.indicators[id])) : undefined}>{metric(row.indicators[id])}</td>)}
          <td data-analysis-metric="stock-target">{needMetric(row.needs?.stockTarget)}</td>
          <td data-analysis-metric="inventory-gap" className={row.needs?.signedGap.state === 'available'
            ? row.needs.signedGap.value! > 0 ? styles.gapPositive : row.needs.signedGap.value! < 0 ? styles.gapNegative : undefined : undefined}>
            {needMetric(row.needs?.signedGap,true)}</td>
          {(['coverage-days','gmroi'] as const).map(id=><td key={id} data-analysis-metric={id}>{metric(row.indicators[id])}</td>)}
          <td className={styles.signals}><TypeAnalysisSignals row={row} common={commonSignals}
            describedBy={[commonSignals.horizonTypes.includes(row.type) ? signalsNoteId : '', commonSignals.provisionalTypes.includes(row.type) ? methodNoteId : ''].filter(Boolean).join(' ') || undefined} /></td>
          <td className={styles.actions}><span className={styles.actionGroup}><button type="button" data-analysis-open aria-label={'Abrir hoja de '+row.name} onClick={() => open(row.type)}>Abrir <ArrowRight size={12} aria-hidden="true" /></button>
            <button type="button" aria-label={'Detalle de '+row.name} aria-expanded={expandedType===row.type}
              aria-controls={expandedType===row.type ? detailId : undefined} onClick={() => setExpandedType(current => current===row.type ? null : row.type)}>Detalle</button></span>
          </td>
        </tr>{expandedType===row.type && <tr data-analysis-detail><td colSpan={10}><div id={detailId}>{detail(row)}</div></td></tr>}</Fragment>)}</tbody>
      </table>
      {!visible.length && <p className={styles.empty}>Sin Tipos para este filtro.</p>}
    </div>
    <p className={styles.method}>Venta y variación: {period === 'year' ? 'acumulados anuales' : 'del mes seleccionado'}. Stock, DF y cobertura: cierre de {monthLabel}. GMROI: acumulado enero–{monthLabel}. Brecha = objetivo − stock final; referencia provisional de reposición de {inventoryTargetDays} días. Un pendiente no equivale a cero.</p>
  </section></PlanningCellTooltipProvider>;
}
