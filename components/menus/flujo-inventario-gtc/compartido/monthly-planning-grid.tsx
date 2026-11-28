'use client';

import { Fragment, useId } from 'react';
import type { ReactNode } from 'react';
import { Calculator, ChevronDown, LockKeyhole, Pencil, RotateCcw, TriangleAlert } from 'lucide-react';
import { MONTHS } from './demo-data';
import { PlanningCellTooltipProvider, usePlanningCellTooltip } from './planning-cell-tooltip';
import { planningCellExplanation } from './planning-cell-explanation';
import { calculateAnnual, calculateSemester, planningColumns } from './semester-totals';
import type { PlanningPeriod, SemesterRule } from './semester-totals';
import { PlanningCell } from './planning-cell';
import { PlanningDecimalsControl, usePlanningDisplay } from './planning-display';
import { formatPlanningMargin, formatPlanningMoney, formatPlanningPercent } from './planning-number-format';
import type { PlanningCellProps } from './planning-cell';
import { PLANNING_BUDGET_DESCRIPTION, PLANNING_BUDGET_LABEL, PLANNING_MARGIN_REFERENCE_LABEL } from './planning-reference-labels';
import { PROJECTED_FINANCIAL_DAYS_NOTE } from './projected-financial-days';
import styles from './flujo-inventario-gtc.module.css';

export interface MonthlyValueCell {
  kind: 'value';
  context?: 'segment';
  value: number | null | undefined;
  unit?: 'money' | 'percent' | 'margin' | 'days' | 'ratio';
  dayDecimals?: 0 | 2;
  provenance: string;
  emptyLabel?: string;
  availability?: 'observed' | 'calculated' | 'not-connected' | 'no-records' | 'loading' | 'source-error' | 'invalid' | 'not-calculable' | 'partial' | 'provisional';
  warning?: string;
  status?: string;
  negative?: boolean;
  focusable?: boolean;
  testId?: string;
}
export type MonthlyGridCell = MonthlyValueCell | { kind: 'editable'; props: PlanningCellProps };
type DataAttributes = { 'data-history-indicator'?: string; 'data-history-year'?: number; 'data-toolbox-reference'?: string; 'data-toolbox-margin-reference'?: string; 'data-total-indicator'?: string; 'data-class-indicator'?: string; 'data-class-name'?: string; 'data-business-detail'?: string; 'data-business-indicator'?: 'sales' | 'margin' | 'cost' };
export interface MonthlyReferenceRow {
  id: string;
  label: string;
  description?: string;
  note?: string;
  cells: MonthlyGridCell[];
  periodCells?: Partial<Record<PlanningPeriod, MonthlyValueCell>>;
  months?: number[];
  semester?: SemesterRule;
  attributes?: DataAttributes;
  hierarchy?: boolean;
}
export interface MonthlyGridRow {
  id: string;
  label: string;
  unit: string;
  kind: 'editable' | 'calculated' | 'reference';
  groupStart?: 'commercial' | 'inventory';
  emphasis?: 'sales' | 'closing' | 'days';
  description?: string;
  cells: MonthlyGridCell[];
  semester?: SemesterRule;
  periodCells?: Partial<Record<PlanningPeriod, MonthlyValueCell>>;
  references?: ReactNode;
  breakdown?: MonthlyReferenceRow[];
  disclosure?: { expanded: boolean; onToggle: () => void; label: string };
  breakdownNote?: ReactNode;
  attributes?: DataAttributes;
}
export type MonthlyReadonlyRow = Omit<MonthlyGridRow, 'cells' | 'kind'> & { cells: MonthlyValueCell[]; kind: 'calculated' | 'reference' };
export interface MonthlyComparisons {
  availableYears: number[];
  selectedYears: number[];
  onYearsChange: (years: number[]) => void;
  toolbox: { enabled: boolean; visible: boolean; onChange: (visible: boolean) => void };
  toolboxMargin: { enabled: boolean; visible: boolean; onChange: (visible: boolean) => void };
}
interface BaseProps {
  compact?: boolean;
  cellTooltipContext?: string;
  cellTooltipTotalTypes?: number;
  heading?: string;
  navigation?: ReactNode;
  beforeTable?: ReactNode;
  context?: ReactNode;
  readOnlyScenario?: boolean;
  readOnlyLabel?: string;
  caption?: string;
  groupDescriptions?: Partial<Record<'commercial' | 'inventory',string>>;
  footnote?: ReactNode;
  localPlan?: boolean;
  actions?: ReactNode;
  status?: ReactNode;
  year: number;
  months: Array<{ month: number; edited?: boolean }>;
  comparisons: MonthlyComparisons;
  warnings?: string[];
  regionLabel: string;
  id?: string;
  disclosure?: { expanded: boolean; onToggle: () => void };
}
type Props = BaseProps & (
  { mode: 'class'; rows: MonthlyGridRow[]; onRestoreMonth: (month: number) => void } |
  { mode: 'brand-total'; rows: MonthlyReadonlyRow[]; onRestoreMonth?: never }
);
const format = (value: number) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);
export function MonthlyReadonlyCell({ cell, reference = false, period, detailLabel, concept, totalTypes, year }: { cell: MonthlyValueCell; reference?: boolean; period?: PlanningPeriod; detailLabel?: string; concept?: string; totalTypes?: number; year?: number }) {
  const { moneyDecimals } = usePlanningDisplay();
  // This visual correction is scoped to 2026; preserve other years and indicators.
  const financialDaysDisplay = year === 2026 && concept === 'financial-days';
  const tooltip = usePlanningCellTooltip(), tooltipKey = useId();
  const valid = cell.value !== null && cell.value !== undefined && Number.isFinite(cell.value);
  const text = valid ? (cell.unit === 'margin' || cell.unit === 'ratio' ? formatPlanningMargin(cell.value!) : cell.unit === 'percent' ? formatPlanningPercent(cell.value!) : cell.unit === 'days' && cell.dayDecimals === 2 ? formatPlanningMoney(cell.value!, financialDaysDisplay ? moneyDecimals : 2) : cell.unit === 'days' && cell.dayDecimals === 0 ? new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 }).format(cell.value!) : cell.unit === 'days' ? format(cell.value!) : formatPlanningMoney(cell.value!, moneyDecimals)) : cell.emptyLabel ?? 'Pendiente';
  const unit = cell.unit === 'percent' || cell.unit === 'margin' ? '%' : cell.unit === 'days' ? 'días' : cell.unit === 'ratio' ? 'veces' : 'MM CLP';
  const display = text + (valid && cell.unit === 'percent' ? '%' : '');
  const help = (period === 'year' ? 'TOTAL ANUAL. ' : period ? 'TOTAL H' + period + '. ' : '') + display + (valid && (unit !== '%' || cell.unit === 'margin') ? ' ' + unit : '') + '. ' + cell.provenance;
  const valueClass = !valid ? styles.planHistoryUnavailable : reference ? styles.planHistoryValue : styles.planCalculatedValue;
  if (tooltip && detailLabel) {
    const explanation = detailLabel + '\n' + display + (valid ? ' ' + unit : '') + '. ' + planningCellExplanation(cell, concept ?? '', totalTypes);
    return <td data-availability={cell.availability} data-planning-value={cell.context === 'segment' && valid ? cell.value! : undefined}
      data-cell-provenance={cell.provenance} data-cell-status={cell.status} data-cell-warning={cell.warning} data-cell-details
      aria-label={explanation} aria-describedby={tooltip.activeKey === tooltipKey ? tooltip.id : undefined} tabIndex={0}
      className={[styles.planningCellDetail, cell.negative ? styles.planNegative : '', period === 'year' ? styles.planAnnualCell : period ? styles.planSemesterCell : ''].filter(Boolean).join(' ')}
      data-semester={period && period !== 'year' ? 'H' + period : undefined} data-annual={period === 'year' ? true : undefined}
      onPointerEnter={event => { if (event.pointerType !== 'touch') tooltip.show(event.currentTarget, tooltipKey, explanation); }}
      onPointerLeave={tooltip.leave} onFocus={event => tooltip.show(event.currentTarget, tooltipKey, explanation)} onBlur={tooltip.leave}
      onClick={event => tooltip.show(event.currentTarget, tooltipKey, explanation)}
      onKeyDown={event => {
        if (event.key === 'Escape') tooltip.dismiss();
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); tooltip.show(event.currentTarget, tooltipKey, explanation); }
        if (tooltip.enabled && tooltip.activeKey === tooltipKey && ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key)) { event.preventDefault(); tooltip.scroll(event.key); }
      }}>
      <span className={valueClass} data-testid={cell.testId}>{display}</span>
    </td>;
  }
  const number = <span className={valueClass} style={cell.context === 'segment' && !valid ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } : undefined} title={cell.focusable && cell.unit !== 'days' ? help : undefined} aria-label={cell.focusable && cell.unit !== 'days' ? help : undefined} tabIndex={cell.focusable && cell.unit !== 'days' ? 0 : undefined} data-testid={cell.unit !== 'days' ? cell.testId : undefined}>{display}</span>;
  return <td data-availability={cell.availability} data-planning-value={cell.context === 'segment' && valid ? cell.value! : undefined} title={help} aria-label={help} className={[cell.negative ? styles.planNegative : '', period === 'year' ? styles.planAnnualCell : period ? styles.planSemesterCell : ''].filter(Boolean).join(' ')} data-semester={period && period !== 'year' ? 'H' + period : undefined} data-annual={period === 'year' ? true : undefined}>
    {cell.unit === 'days' ? <span className={styles.planDaysValue} tabIndex={cell.focusable ? 0 : undefined}
      title={help} aria-label={help} data-testid={cell.testId}>
      {number}{valid && cell.context !== 'segment' && !financialDaysDisplay && number}
    </span> : number}
    {cell.status && <small data-cell-status>{cell.status}</small>}
    {cell.warning && <small>{cell.warning}</small>}
  </td>;
}
export function periodValueCell(spec: SemesterRule | undefined, period: PlanningPeriod): MonthlyValueCell {
  const result = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
  return { kind: 'value', value: result.value, provenance: result.description,
    unit: spec?.rule === 'margin' ? 'margin' : spec?.rule === 'variation' ? 'percent' : spec?.rule === 'days' ? 'days' : 'money',
    emptyLabel: result.status === 'not-calculable' ? 'No calculable' : result.status === 'partial' ? 'Parcial' : 'Sin dato',
    negative: spec?.rule === 'closing' && result.value !== null && result.value < 0 };
}
export function MonthlyPlanningReferenceRow({ row, tooltipContext, year }: { row: MonthlyReferenceRow; tooltipContext?: string; year?: number }) {
  const editable = row.cells.some(cell => cell.kind === 'editable');
  return <tr className={styles.planHistoryRow + (row.hierarchy ? ' ' + styles.brandClassRow : '')} {...row.attributes}>
    <th scope="row" title={row.description}><span>{editable ? <Pencil size={11} aria-hidden="true" /> : <LockKeyhole size={11} aria-hidden="true" />}{row.label}</span>
      {row.note && <small>{row.note}</small>}
      {row.description && <span className={styles.srOnly}> · {row.description}, {editable ? 'editable por mes' : 'solo lectura'}</span>}
    </th>
    {planningColumns(row.months ?? row.cells.map((_, index) => index + 1)).map((column) => column.kind === 'month'
      ? row.cells[column.index].kind === 'editable'
        ? <PlanningCell key={column.month} {...(row.cells[column.index] as Extract<MonthlyGridCell, { kind: 'editable' }>).props} />
        : <MonthlyReadonlyCell key={column.month} cell={row.cells[column.index] as MonthlyValueCell} reference detailLabel={tooltipContext ? tooltipContext + ' · ' + row.label + ' · ' + MONTHS[column.month - 1] + ' ' + year : undefined} concept={row.attributes?.['data-business-indicator']} />
      : <MonthlyReadonlyCell key={column.kind === 'year' ? 'year' : 'H' + column.semester}
          cell={row.periodCells?.[column.kind === 'year' ? 'year' : column.semester] ?? periodValueCell(row.semester, column.kind === 'year' ? 'year' : column.semester)}
          reference period={column.kind === 'year' ? 'year' : column.semester} detailLabel={tooltipContext ? tooltipContext + ' · ' + row.label + ' · ' + (column.kind === 'year' ? 'TOTAL ' : 'H' + column.semester + ' ') + year : undefined} concept={row.attributes?.['data-business-indicator']} />)}
  </tr>;
}
function PlanningCellProvenance({ rows, year }: { rows: MonthlyGridRow[]; year: number }) {
  return <details className={styles.projectionReferences} data-cell-provenance-details>
    <summary>Procedencia completa de las celdas</summary>
    <p>Los tooltips muestran un resumen. Aquí se conservan las advertencias, fuentes y revisiones originales, aunque estén desactivados.</p>
    {rows.flatMap(row => [row, ...(row.breakdown ?? [])]).map(row => <details key={row.id}><summary>{row.label}</summary>
      {[...row.cells.map((cell, i) => ({ label: MONTHS[i] + ' ' + year, cell })), ...([1, 2, 'year'] as const).map(period => ({ label: period === 'year' ? 'TOTAL ' + year : 'H' + period + ' ' + year, cell: row.periodCells?.[period] ?? periodValueCell(row.semester, period) }))]
        .map(({ label, cell }) => cell?.kind === 'value' ? <p key={label}><strong>{label}.</strong> {[cell.status, cell.warning, cell.provenance].filter(Boolean).join(' · ')}</p> : null)}
    </details>)}
  </details>;
}
export function MonthlyPlanningGrid(props: Props) {
  const { year, months, rows, comparisons, warnings = [], disclosure } = props;
  const { showCellTooltips, setShowCellTooltips } = usePlanningDisplay();
  const columns = planningColumns(months.map((item) => item.month));
  const headingId = useId();
  const regionId = useId();
  const comparisonControls = (!props.localPlan && <fieldset className={styles.planComparisons}>
      <legend>Comparar con históricos</legend>
      <div>{comparisons.availableYears.map((historicalYear) => <label key={historicalYear}>
        <input type="checkbox" checked={comparisons.selectedYears.includes(historicalYear)}
          onChange={(event) => comparisons.onYearsChange(event.target.checked
            ? [...comparisons.selectedYears, historicalYear] : comparisons.selectedYears.filter((value) => value !== historicalYear))} />{historicalYear}
      </label>)}
        {comparisons.availableYears.length === 0 && <span>Sin años históricos disponibles para comparar.</span>}
        <label className={styles.toolboxComparison} title={PLANNING_BUDGET_DESCRIPTION}><input type="checkbox" checked={comparisons.toolbox.visible}
          disabled={!comparisons.toolbox.enabled} onChange={(event) => comparisons.toolbox.onChange(event.target.checked)} />{PLANNING_BUDGET_LABEL}</label>
        <label title={PLANNING_BUDGET_DESCRIPTION}><input type="checkbox" checked={comparisons.toolboxMargin.visible} disabled={!comparisons.toolboxMargin.enabled}
          onChange={(event) => comparisons.toolboxMargin.onChange(event.target.checked)} />{PLANNING_MARGIN_REFERENCE_LABEL}</label>
      </div>
      <p>Solo comparación visual. Históricos y estimado Toolbox son referencias de solo lectura; mostrarlos no cambia la base activa ni sus supuestos.{' '}{PLANNING_BUDGET_DESCRIPTION}.</p>
    </fieldset>);
  const interpretation = (<p className={styles.planFootnote}>{props.footnote ?? <>Margen y costo son hipótesis simplificadas. Ingresos no equivale a OTB. «Sin dato» no significa cero; «No comparable» indica una referencia no utilizable. {props.mode === 'class' ? 'Días Financieros: stock final dividido por las salidas a costo acumuladas de enero al mes, divididas por (30 × mes).' : year === 2027 ? PROJECTED_FINANCIAL_DAYS_NOTE : 'Días proyectados: seis meses futuros / 180. Días históricos: metodología DIAS_FINAN de Patricio, INVIERNO + VERANO y costo enero–mes. Metodologías distintas; consolidado histórico candidato.'}</>}</p>);
  return <PlanningCellTooltipProvider available={!!props.cellTooltipContext} enabled={!!props.cellTooltipContext && showCellTooltips}><section className={styles.band} aria-labelledby={headingId} data-planning-mode={props.mode}>
    <div className={styles.sectionHeading}><div><h3 id={headingId}>{props.heading ?? <>Hoja mensual {year}</>}</h3>
      {props.context ?? <p>Plan simulado · MM CLP, % o días según la fila.</p>}</div>
      <div className={styles.planHeadingActions}><PlanningDecimalsControl />
      {props.actions}
      {disclosure && <button type="button" className={styles.targetButton} aria-expanded={disclosure.expanded}
        aria-controls={props.id ?? regionId} onClick={disclosure.onToggle}>Ver desglose por clase</button>}
      </div>
    </div>
    {props.navigation}
    {props.beforeTable}
    {!props.compact && props.status}
    {!props.compact && comparisonControls}
    <div className={styles.planLegend} aria-label="Estados de la hoja">
      {!props.localPlan && <span><LockKeyhole size={14} />Histórico de referencia</span>}<span><Pencil size={14} />{props.readOnlyScenario ? (props.readOnlyLabel ?? 'Escenario local de solo lectura') : props.mode === 'class' ? 'Supuesto editable' : 'Supuestos de clase · Total de solo lectura'}</span>
      <span><Calculator size={14} />Valor calculado</span><span><TriangleAlert size={14} />Pendiente de validar</span>
      {props.cellTooltipContext && <label className={styles.cellTooltipToggle}><input type="checkbox" checked={showCellTooltips} onChange={event => setShowCellTooltips(event.target.checked)} />Mostrar tooltips</label>}
      {props.mode === 'class' && !props.readOnlyScenario && <><span>• Modificación manual</span><span>Clic o Tab para editar · Procedencia al consultar la celda</span></>}
    </div>
    {warnings.map((warning) => <p className={styles.scenarioMissing} role="status" key={warning}>{warning}</p>)}
    <div id={props.id ?? regionId} className={styles.planScroll} tabIndex={0} role="region" aria-label={props.regionLabel}>
      <table className={styles.planTable}>
        <caption className={styles.srOnly}>{props.caption ?? <>Plan comercial y flujo de inventario. {props.readOnlyScenario ? 'Reconstrucción local de solo lectura.' : props.mode === 'brand-total' ? 'Consolidado de referencia de solo lectura.' : 'Escenario individual editable.'} Importes en MM CLP; porcentajes y días según la fila.</>}</caption>
        <colgroup><col className={styles.planConceptColumn} />{columns.map((column) => <col key={column.kind === 'month' ? column.month : column.kind === 'year' ? 'year' : 'H' + column.semester} />)}</colgroup>
        <thead><tr><th scope="col">Concepto / unidad</th>{columns.map((column) => {
          if (column.kind === 'year') return <th scope="col" key="year" className={styles.planAnnualCell} aria-label={'TOTAL ' + year} title={'Enero-diciembre ' + year + '; total anual de solo lectura'}>TOTAL {year}</th>;
          if (column.kind === 'semester') return <th scope="col" key={'H' + column.semester} className={styles.planSemesterCell} aria-label={'TOTAL H' + column.semester} title={(column.semester === 1 ? 'Enero-junio ' : 'Julio-diciembre ') + year}>TOTAL H{column.semester}</th>;
          const { month } = column; const edited = months[column.index]?.edited;
          return <th scope="col" key={month} aria-label={MONTHS[month - 1] + ' ' + year}>
            <div className={styles.planMonthHeading}><span title={MONTHS[month - 1] + ' ' + year}>{MONTHS[month - 1]}</span>
              {props.mode === 'class' && !props.readOnlyScenario && <button type="button" title={'Restaurar sugerencias ' + MONTHS[month - 1] + ' ' + year}
                aria-label={'Restaurar mes ' + MONTHS[month - 1] + ' ' + year} disabled={!edited} onClick={() => props.onRestoreMonth(month)}><RotateCcw size={12} /></button>}
            </div></th>;
        })}</tr></thead>
        <tbody>{rows.map((row) => <Fragment key={row.id}>
          {row.groupStart && <tr className={styles.planGroup}><th scope="row">{row.groupStart === 'commercial' ? 'PLAN COMERCIAL' : 'FLUJO DE INVENTARIO'}</th>
            <td colSpan={columns.length}>{props.groupDescriptions?.[row.groupStart] ?? (row.groupStart === 'commercial' ? 'Ventas y margen del escenario' : 'Cierre = apertura + ingresos + ajustes - salidas a costo')}</td></tr>}
          <tr className={row.emphasis === 'sales' ? styles.planSales : row.emphasis === 'closing' ? styles.planClosing : row.emphasis === 'days' ? styles.planDays : undefined} {...row.attributes}>
            <th scope="row" title={row.description}>{row.label}
              {row.disclosure && <button type="button" className={styles.planRowDisclosure} aria-expanded={row.disclosure.expanded}
                aria-label={row.disclosure.label} onClick={row.disclosure.onToggle}>
                <ChevronDown size={13} aria-hidden="true" />Por negocio
              </button>}<small>
              {row.kind === 'editable' && props.mode === 'class' ? <Pencil size={12} /> : <Calculator size={12} />} {row.unit}
            </small></th>
            {columns.map((column) => {
              if (column.kind === 'year') return <MonthlyReadonlyCell key="year" cell={row.periodCells?.year ?? periodValueCell(row.semester, 'year')} period="year" detailLabel={props.cellTooltipContext ? props.cellTooltipContext + ' · ' + row.label + ' · TOTAL ' + year : undefined} concept={row.id} totalTypes={props.cellTooltipTotalTypes} year={year} />;
              if (column.kind === 'semester') return <MonthlyReadonlyCell key={'H' + column.semester} cell={row.periodCells?.[column.semester] ?? periodValueCell(row.semester, column.semester)} period={column.semester} detailLabel={props.cellTooltipContext ? props.cellTooltipContext + ' · ' + row.label + ' · H' + column.semester + ' ' + year : undefined} concept={row.id} totalTypes={props.cellTooltipTotalTypes} year={year} />;
              const cell = row.cells[column.index];
              return cell.kind === 'editable' ? <PlanningCell key={column.month} {...cell.props} /> : <MonthlyReadonlyCell key={column.month} cell={cell} detailLabel={props.cellTooltipContext ? props.cellTooltipContext + ' · ' + row.label + ' · ' + MONTHS[column.month - 1] + ' ' + year : undefined} concept={row.id} totalTypes={props.cellTooltipTotalTypes} year={year} />;
            })}
          </tr>
          {row.breakdown?.map((item) => <MonthlyPlanningReferenceRow key={item.id} row={item} tooltipContext={props.cellTooltipContext} year={year} />)}
          {row.disclosure?.expanded && row.breakdownNote && <tr className={styles.planHistoryRow}>
            <td colSpan={columns.length + 1} className={styles.planBreakdownNote}>{row.breakdownNote}</td>
          </tr>}
          {row.references}
        </Fragment>)}</tbody>
      </table>
    </div>
    {props.compact ? <>
      {props.status && <details className={styles.projectionReferences}><summary>Información del escenario</summary>{props.status}</details>}
      {!props.localPlan && <details className={styles.projectionReferences} data-planning-comparisons><summary>Comparar con históricos</summary>{comparisonControls}</details>}
      <details className={styles.projectionReferences}><summary>Notas de interpretación</summary>{interpretation}{props.cellTooltipContext && <PlanningCellProvenance rows={rows} year={year} />}</details>
    </> : interpretation}
  </section></PlanningCellTooltipProvider>;
}
