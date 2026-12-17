'use client';

import { Fragment, useId } from 'react';
import type { ReactNode } from 'react';
import { BadgeCheck, Calculator, ChartNoAxesCombined, ChevronDown, LockKeyhole, Package, Pencil, RotateCcw, TrendingUp, TriangleAlert } from 'lucide-react';
import { MONTHS } from '../compartido/demo-data';
import { calculateAnnual, calculateSemester, planningColumns } from '../compartido/semester-totals';
import type { PlanningPeriod, SemesterRule } from '../compartido/semester-totals';
import { PlanningCell } from './planning-cell';
import { PlanningFitNumber } from './planning-fit-number';
import { PlanningDecimalsControl, usePlanningDisplay } from '../compartido/planning-display';
import { formatPlanningDays, formatPlanningMargin, formatPlanningMoney, formatPlanningPercent, formatPlanningRatio } from '../compartido/planning-number-format';
import type { PlanningCellProps } from './planning-cell';
import { PLANNING_BUDGET_DESCRIPTION, PLANNING_BUDGET_LABEL, PLANNING_MARGIN_REFERENCE_LABEL } from '../compartido/planning-reference-labels';
import { focusPlanningGrid, navigatePlanningGrid } from './planning-grid-navigation';
import styles from '../compartido/flujo-inventario.module.css';

export interface MonthlyValueCell {
  kind: 'value';
  value: number | null | undefined;
  unit?: 'money' | 'percent' | 'margin' | 'days' | 'ratio';
  dayDecimals?: 0 | 2;
  provenance: string;
  originData?: 'REAL';
  emptyLabel?: string;
  showEmptyLabel?: boolean;
  warning?: string;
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
  hideUnit?: boolean;
  kind: 'editable' | 'calculated' | 'reference';
  groupStart?: 'commercial' | 'inventory' | 'ratios';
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
const ROW_GROUPS = {
  commercial: { label: 'Plan Comercial', description: 'Ventas y margen del escenario', icon: TrendingUp },
  inventory: { label: 'Flujo de Inventario', description: 'Cierre = apertura + ingresos + ajustes - salidas a costo', icon: Package },
  ratios: { label: 'Ratios', description: 'Indicadores de eficiencia y rentabilidad', icon: ChartNoAxesCombined },
};
function MonthlyGroupIcon({ group }: { group: NonNullable<MonthlyGridRow['groupStart']> }) {
  const Icon = ROW_GROUPS[group].icon;
  return <Icon size={17} strokeWidth={1.8} />;
}
export interface MonthlyComparisons {
  budgetYear?: number;
  availableYears: number[];
  selectedYears: number[];
  onYearsChange: (years: number[]) => void;
  toolbox: { enabled: boolean; visible: boolean; onChange: (visible: boolean) => void };
  toolboxMargin: { enabled: boolean; visible: boolean; onChange: (visible: boolean) => void };
}
interface BaseProps {
  actions?: ReactNode;
  controls?: ReactNode;
  bodyStatus?: ReactNode;
  readOnly?: boolean;
  showComparisons?: boolean;
  readOnlyLabel?: string;
  status?: ReactNode;
  year: number;
  months: Array<{ month: number; edited?: boolean; originData?: 'REAL' }>;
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
export function MonthlyReadonlyCell({ cell, reference = false, period, month }: { cell: MonthlyValueCell; reference?: boolean; period?: PlanningPeriod; month?: number }) {
  const { moneyDecimals, missingAsZero } = usePlanningDisplay();
  const valid = cell.value !== null && cell.value !== undefined && Number.isFinite(cell.value);
  const displayedValue = valid ? cell.value! : 0;
  const text = cell.unit === 'margin' ? formatPlanningMargin(displayedValue) : cell.unit === 'percent' ? formatPlanningPercent(displayedValue) : cell.unit === 'ratio' ? formatPlanningRatio(displayedValue) : cell.unit === 'days' ? formatPlanningDays(displayedValue, cell.dayDecimals) : formatPlanningMoney(displayedValue, moneyDecimals);
  const unit = cell.unit === 'percent' || cell.unit === 'margin' ? '%' : cell.unit === 'days' ? 'días' : cell.unit === 'ratio' ? 'veces' : 'MM CLP';
  const display = !valid && (cell.showEmptyLabel || !missingAsZero) ? cell.emptyLabel ?? (cell.showEmptyLabel ? '—' : 'Pendiente') : text + (cell.unit === 'percent' ? '%' : '');
  const actual = valid && !period && cell.originData === 'REAL';
  const provenance = missingAsZero ? cell.provenance : cell.provenance
    .replace(' Se muestra 0 solo para visualización; el cálculo permanece pendiente.', ' El cálculo permanece pendiente; no equivale a cero.')
    .replace('Los valores mensuales considerados 0 por criterio de la hoja se incluyen en el promedio. ', '');
  const help = (actual ? 'Dato real · ORIGEN_DATO = REAL. ' : '') + (period === 'year' ? 'TOTAL ANUAL. ' : period ? 'TOTAL H' + period + '. ' : month ? MONTHS[month - 1] + '. ' : '') + display + (!valid && (cell.showEmptyLabel || !missingAsZero) ? '' : unit !== '%' || cell.unit === 'margin' ? ' ' + unit : '') + '. ' + (!valid ? missingAsZero && !cell.showEmptyLabel ? 'Sin datos suficientes para calcular: se muestra 0 por criterio de Hoja mensual. ' : 'Sin datos suficientes para calcular; no equivale a cero. ' : '') + provenance;
  const valueClass = !valid ? styles.planHistoryUnavailable : reference ? styles.planHistoryValue : styles.planCalculatedValue;
  const number = cell.unit === 'days' ? <PlanningFitNumber text={display} className={valueClass} /> : <span className={valueClass}>{display}</span>;
  return <td data-planning-cell data-defaulted-zero={(!valid && missingAsZero && !cell.showEmptyLabel) || undefined} data-period-label={period === 'year' ? 'Total anual' : period ? 'Total H' + period : month ? MONTHS[month - 1] : undefined} tabIndex={-1} data-origin-data={actual ? 'REAL' : undefined} title={help} aria-label={help} className={[actual ? styles.planActualCell : '', cell.negative ? styles.planNegative : '', period === 'year' ? styles.planAnnualCell : period ? styles.planSemesterCell : ''].filter(Boolean).join(' ')} data-semester={period && period !== 'year' ? 'H' + period : undefined} data-annual={period === 'year' ? true : undefined}>
    {cell.unit === 'days' ? <span className={styles.planDaysValue} tabIndex={cell.focusable ? 0 : undefined}
      title={help} aria-label={help} data-testid={cell.testId}>
      {number}
    </span> : number}
    {cell.warning && <small>{cell.warning}</small>}
  </td>;
}
export function periodValueCell(spec: SemesterRule | undefined, period: PlanningPeriod): MonthlyValueCell {
  const result = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
  return { kind: 'value', value: result.value, provenance: result.description,
    unit: spec?.rule === 'margin' ? 'margin' : spec?.rule === 'variation' ? 'percent' : spec?.rule === 'days' ? 'days' : 'money',
    emptyLabel: result.status === 'not-calculable' ? '—' : result.status === 'partial' ? 'Parcial' : 'Sin dato',
    negative: spec?.rule === 'closing' && result.value !== null && result.value < 0 };
}
export function MonthlyPlanningReferenceRow({ row }: { row: MonthlyReferenceRow }) {
  const editable = row.cells.some(cell => cell.kind === 'editable');
  return <tr className={styles.planHistoryRow + (row.hierarchy ? ' ' + styles.brandClassRow : '')} {...row.attributes}>
    <th scope="row" title={row.description}><span>{editable ? <Pencil size={11} aria-hidden="true" /> : <LockKeyhole size={11} aria-hidden="true" />}{row.label}</span>
      {row.note && <small>{row.note}</small>}
      {row.description && <span className={styles.srOnly}> · {row.description}, {editable ? 'editable por mes' : 'solo lectura'}</span>}
    </th>
    {planningColumns(row.months ?? row.cells.map((_, index) => index + 1)).map((column) => column.kind === 'month'
      ? row.cells[column.index].kind === 'editable'
        ? <PlanningCell key={column.month} {...(row.cells[column.index] as Extract<MonthlyGridCell, { kind: 'editable' }>).props} monthLabel={MONTHS[column.month - 1]} />
        : <MonthlyReadonlyCell key={column.month} cell={row.cells[column.index] as MonthlyValueCell} reference month={column.month} />
      : <MonthlyReadonlyCell key={column.kind === 'year' ? 'year' : 'H' + column.semester}
          cell={row.periodCells?.[column.kind === 'year' ? 'year' : column.semester] ?? periodValueCell(row.semester, column.kind === 'year' ? 'year' : column.semester)}
          reference period={column.kind === 'year' ? 'year' : column.semester} />)}
  </tr>;
}
export function MonthlyPlanningGrid(props: Props) {
  const { year, months, rows, comparisons, warnings = [], disclosure } = props;
  const budgetLabel = comparisons.budgetYear ? `${comparisons.budgetYear} PPTO (provisorio)` : PLANNING_BUDGET_LABEL;
  const marginReferenceLabel = comparisons.budgetYear ? `Margen estimado (%) · ${budgetLabel}` : PLANNING_MARGIN_REFERENCE_LABEL;
  const budgetDescription = comparisons.budgetYear ? `Referencia PPTO ${comparisons.budgetYear} de Hoja mensual, compartida con Reportería.` : PLANNING_BUDGET_DESCRIPTION;
  const columns = planningColumns(months.map((item) => item.month));
  const semesterGroups = ([1, 2] as const).map(semester => ({
    semester,
    count: columns.filter(column => column.kind === 'month'
      ? (column.month <= 6 ? 1 : 2) === semester
      : column.kind === 'semester' && column.semester === semester).length,
  })).filter(group => group.count > 0);
  const hasAnnualColumn = columns.some(column => column.kind === 'year');
  const actualMonths = new Set(months.filter((item, index) => item.originData === 'REAL' || rows.some(row => {
    const cell = row.cells[index];
    return cell?.kind === 'editable' ? cell.props.originData === 'REAL' : cell?.originData === 'REAL';
  })).map(item => item.month));
  const headingId = useId();
  const regionId = useId();
  return <section className={`${styles.band} ${styles.monthlySheet}`} aria-labelledby={headingId} data-planning-mode={props.mode} data-planning-readonly={props.readOnly || undefined}>
    <div className={styles.sectionHeading}><div><h3 id={headingId}>Hoja mensual <span className={styles.planYearBadge}>{year}</span></h3>
      <p>Plan comercial e inventario · Importes en MM CLP</p>
      </div>
      <div className={styles.planHeadingActions}><PlanningDecimalsControl />
      {props.actions}
      {disclosure && <button type="button" className={styles.targetButton} aria-expanded={disclosure.expanded}
        aria-controls={props.id ?? regionId} onClick={disclosure.onToggle}>Ver desglose por clase</button>}
      </div>
    </div>
    {props.controls}
    {props.bodyStatus ? props.bodyStatus : <>
    {props.status}
    {(props.showComparisons ?? !props.readOnly) && <fieldset className={styles.planComparisons}>
      <legend>Comparar con históricos</legend>
      <div>{comparisons.availableYears.map((historicalYear) => <label key={historicalYear}>
        <input type="checkbox" checked={comparisons.selectedYears.includes(historicalYear)}
          onChange={(event) => comparisons.onYearsChange(event.target.checked
            ? [...comparisons.selectedYears, historicalYear] : comparisons.selectedYears.filter((value) => value !== historicalYear))} />{historicalYear}
      </label>)}
        {comparisons.availableYears.length === 0 && <span>Sin años históricos disponibles para comparar.</span>}
        <label className={styles.toolboxComparison} title={budgetDescription}><input type="checkbox" checked={comparisons.toolbox.visible}
          disabled={!comparisons.toolbox.enabled} onChange={(event) => comparisons.toolbox.onChange(event.target.checked)} />{budgetLabel}</label>
        <label title={budgetDescription}><input type="checkbox" checked={comparisons.toolboxMargin.visible} disabled={!comparisons.toolboxMargin.enabled}
          onChange={(event) => comparisons.toolboxMargin.onChange(event.target.checked)} />{marginReferenceLabel}</label>
      </div>
    </fieldset>}
    <div className={styles.planLegend} aria-label="Estados de la hoja">
      {props.readOnly ? <span><LockKeyhole size={14} />{props.readOnlyLabel ?? 'Versión guardada · Solo lectura'}</span> : <>
      <span className={styles.planActualLegend} title="El gris claro y la etiqueta REAL identifican los meses con datos ORIGEN_DATO = REAL."><BadgeCheck size={14} aria-hidden="true" />Mes con datos REAL · Gris claro</span>
      <span><LockKeyhole size={14} />Histórico o plan de referencia</span><span><Pencil size={14} />{props.mode === 'class' ? 'Supuesto editable' : 'Supuestos de clase · Total de solo lectura'}</span>
      <span><Calculator size={14} />Valor calculado</span><span><TriangleAlert size={14} />Pendiente de validar</span>
      {props.mode === 'class' && <span>• Modificación manual</span>}
      </>}
    </div>
    {warnings.map((warning) => <p className={styles.scenarioMissing} role="status" key={warning}>{warning}</p>)}
    <div id={props.id ?? regionId} className={styles.planScroll} tabIndex={0} role="region" aria-label={props.regionLabel}
      onFocus={event => { if (event.target === event.currentTarget) focusPlanningGrid(event.currentTarget); }}
      onKeyDownCapture={navigatePlanningGrid}>
      <table className={styles.planTable} role="table">
        <caption className={styles.srOnly}>Plan comercial y flujo de inventario. {props.readOnly ? props.readOnlyLabel ?? 'Versión guardada de solo lectura.' : props.mode === 'brand-total' ? 'Consolidado de referencia de solo lectura.' : 'Escenario individual editable.'} Importes en MM CLP; porcentajes y días según la fila.</caption>
        <colgroup><col className={styles.planConceptColumn} />{columns.map((column) => <col key={column.kind === 'month' ? column.month : column.kind === 'year' ? 'year' : 'H' + column.semester}
          className={column.kind === 'year' ? styles.planAnnualColumn : undefined}
          data-month-origin={column.kind === 'month' && actualMonths.has(column.month) ? 'REAL' : undefined} />)}</colgroup>
        <thead>
          <tr className={styles.planSemesterHeading}>
            <th scope="col" rowSpan={2} className={styles.planConceptHeading}>Concepto / unidad</th>
            {semesterGroups.map(group => <th key={group.semester} colSpan={group.count}>
              {group.semester === 1 ? 'Primer semestre · Enero a junio' : 'Segundo semestre · Julio a diciembre'}
            </th>)}
            {hasAnnualColumn && <th scope="col" rowSpan={2} className={styles.planAnnualCell} aria-label={'TOTAL ' + year}
              title={'Enero-diciembre ' + year + '; total anual de solo lectura'}><span>Total anual</span><strong>{year}</strong></th>}
          </tr>
          <tr className={styles.planMonthsHeading}>{columns.map((column) => {
          if (column.kind === 'year') return null;
          if (column.kind === 'semester') return <th scope="col" key={'H' + column.semester} className={styles.planSemesterCell} aria-label={'TOTAL H' + column.semester} title={(column.semester === 1 ? 'Enero-junio ' : 'Julio-diciembre ') + year}>TOTAL H{column.semester}</th>;
          const { month } = column; const edited = months[column.index]?.edited;
          const actual = actualMonths.has(month);
          const monthLabel = MONTHS[month - 1] + ' ' + year;
          return <th scope="col" key={month} data-month-origin={actual ? 'REAL' : undefined}
            aria-label={monthLabel + (actual ? ' · Mes con datos REAL' : '')}
            title={actual ? monthLabel + ' · Mes con datos ORIGEN_DATO = REAL. Cada importe conserva su procedencia.' : monthLabel}>
            <div className={styles.planMonthHeading}><span title={MONTHS[month - 1] + ' ' + year}>{MONTHS[month - 1]}</span>
              {props.mode === 'class' && !props.readOnly && <button type="button" title={'Restaurar sugerencias ' + MONTHS[month - 1] + ' ' + year}
                aria-label={'Restaurar mes ' + MONTHS[month - 1] + ' ' + year} disabled={!edited} onClick={() => props.onRestoreMonth(month)}><RotateCcw size={12} /></button>}
            </div>{actual && <span className={styles.planActualMonthLabel}>REAL</span>}</th>;
        })}</tr></thead>
        <tbody>{rows.map((row) => <Fragment key={row.id}>
          {row.groupStart && <tr className={styles.planGroup} data-planning-group={row.groupStart}>
            <th colSpan={columns.length + 1}>
              <div className={styles.planGroupHeading}>
                <span className={styles.planGroupTitle}>
                  <span className={styles.planGroupIcon} aria-hidden="true"><MonthlyGroupIcon group={row.groupStart} /></span>
                  {ROW_GROUPS[row.groupStart].label}
                </span>
                <span className={styles.planGroupDescription}>{ROW_GROUPS[row.groupStart].description}</span>
              </div>
            </th>
          </tr>}
          <tr className={row.emphasis === 'sales' ? styles.planSales : row.emphasis === 'closing' ? styles.planClosing : row.emphasis === 'days' ? styles.planDays : undefined} {...row.attributes}>
            <th scope="row" title={row.description}>{row.label}
              {row.disclosure && <button type="button" className={styles.planRowDisclosure} aria-expanded={row.disclosure.expanded}
                aria-label={row.disclosure.label} onClick={row.disclosure.onToggle}>
                <ChevronDown size={13} aria-hidden="true" />Por negocio
              </button>}{!row.hideUnit && <small>
              {row.kind === 'editable' && props.mode === 'class' ? <Pencil size={12} /> : <Calculator size={12} />} {row.unit}
            </small>}</th>
            {columns.map((column) => {
              if (column.kind === 'year') return <MonthlyReadonlyCell key="year" cell={row.periodCells?.year ?? periodValueCell(row.semester, 'year')} period="year" />;
              if (column.kind === 'semester') return <MonthlyReadonlyCell key={'H' + column.semester} cell={row.periodCells?.[column.semester] ?? periodValueCell(row.semester, column.semester)} period={column.semester} />;
              const cell = row.cells[column.index];
              return cell.kind === 'editable' ? <PlanningCell key={column.month} {...cell.props} monthLabel={MONTHS[column.month - 1]} /> : <MonthlyReadonlyCell key={column.month} cell={cell} month={column.month} />;
            })}
          </tr>
          {row.breakdown?.map((item) => <MonthlyPlanningReferenceRow key={item.id} row={item} />)}
          {row.disclosure?.expanded && row.breakdownNote && <tr className={styles.planHistoryRow}>
            <td colSpan={columns.length + 1} className={styles.planBreakdownNote}>{row.breakdownNote}</td>
          </tr>}
          {row.references}
        </Fragment>)}</tbody>
      </table>
    </div>
    </>}
  </section>;
}
