import { compatibleHybridRoyalty } from './hybrid-royalty-snapshot';
import type { HybridRoyaltySnapshot } from './hybrid-royalty-snapshot';
import { royaltyRow } from '../../flujo-inventario/planificacion/royalty-row';
import type { AccountingMarginResponse } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { PlanningModelIdentity } from './planning-data-model';
import type { ScenarioScope } from './planning-scenario-model';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';

interface Inputs {
  identity: PlanningModelIdentity;
  scope: ScenarioScope;
  context: { brand: string; className: string; year: number };
  rows: MonthlyGridRow[];
  royalty: AccountingMarginResponse | null;
  commercial: Pick<ToolboxSalesResponse, 'brand' | 'className' | 'year' | 'table' | 'cacheVersion'> | null;
  error?: string | null;
  expectedToolboxVersion?: string;
  /** Defined (including null for legacy) pins recovered plans to their saved source. */
  snapshot?: HybridRoyaltySnapshot|null;
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** Read-only presentation uses either the live compatible source or its immutable archive. */
export function withHybridGeneralRoyalty(input: Inputs): MonthlyGridRow[] {
  if (input.identity.model !== 'hybrid' || input.scope.kind !== 'general') return input.rows;
  const { context } = input;
  const pinned=input.snapshot!==undefined, royalty=pinned?input.snapshot?.source??null:input.royalty;
  const commercial=pinned?input.snapshot?.commercial??null:input.commercial;
  const compatible=compatibleHybridRoyalty(context,commercial,royalty,pinned?input.snapshot?.expectedToolboxVersion:input.expectedToolboxVersion);
  const source = compatible ? royalty : null;
  const salesRow = input.rows.find(row => row.id === 'sales');
  const sales = Array.from({length:12}, (_,index) => {
    const cell = salesRow?.cells[index];
    const raw = cell?.kind === 'value' ? cell.value : cell?.props.exactValue !== undefined
      ? cell.props.exactValue : cell?.props.value === '' ? null : cell ? Number(cell.props.value) : null;
    return {month:index+1,value:finite(raw)?raw:null};
  });
  const original = royaltyRow(source?{...source,months:[...source.months]}:null, context.year, sales);
  const description = 'Royalty con signo de Toolbox / Venta neta × 100. Referencia de solo lectura; no modifica los márgenes.';
  const issue = (pinned?input.snapshot?.issue:input.error) || (!compatible ? 'Royalty pendiente: falta una respuesta del mismo contexto y revisión Toolbox de la hoja.' : '');
  const adapt = (cell: typeof original.cells[number], months: number[]): MonthlyValueCell => {
    const included = months.filter(month => finite(source?.months.find(point => point.month === month)?.value)
      && finite(sales[month-1].value));
    const observed = included.length > 0 && included.every(month => {
      const point = source!.months.find(value => value.month === month)!;
      return point.scenario === `${context.year}E` && point.records > 0 && !point.manual && !point.derived;
    });
    const provenance = cell.provenance.replace(original.description ?? '', description)
      + (issue ? ` ${source ? 'Se conserva la última respuesta compatible. ' : ''}${issue}` : '');
    return {kind:'value',value:cell.value,unit:cell.unit,emptyLabel:cell.emptyLabel ?? '—',focusable:true,
      availability:!included.length?'not-connected':cell.value==null?'not-calculable':included.length<months.length?'partial':observed?'observed':'provisional',
      provenance,tooltipExplanation:provenance,
      ...(months.length>1?{coverage:{months:included,expectedMonths:months,state:included.length===months.length?'complete' as const:included.length?'partial' as const:'missing' as const}}:{})};
  };
  const half1=Array.from({length:6},(_,i)=>i+1),half2=half1.map(month=>month+6);
  const row:MonthlyGridRow={id:original.id,label:original.label,unit:original.unit,hideUnit:original.hideUnit,kind:'calculated',description,
    cells:original.cells.map((cell,index)=>adapt(cell,[index+1])),
    periodCells:{1:adapt(original.periodCells![1]!,half1),2:adapt(original.periodCells![2]!,half2),year:adapt(original.periodCells!.year!,[...half1,...half2])}};
  const result=input.rows.filter(value=>value.id!=='royalty');
  const afterMargin=result.findIndex(value=>value.id==='margin');
  result.splice(afterMargin<0?0:afterMargin+1,0,row);
  return result;
}
