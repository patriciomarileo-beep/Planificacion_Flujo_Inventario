'use client';

import { useState } from 'react';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { TOTAL_BRAND_VALUE } from '../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { DetailedDraft, DetailedScope } from './detailed-planning-model';
import type { AggregatePlanningReference } from './aggregate-planning-reference';
import type { BusinessPlanningProposal } from './business-planning-proposal';
import type { GtcAllocationResponse } from './gtc-allocation-model';
import { proposalEntryOrigin } from './business-planning-proposal';
import { commercialSeasonMonths } from './historical-planning-base';
import { MONTHS } from './demo-data';
import { MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import type { MonthlyReferenceRow, MonthlyValueCell } from './monthly-planning-grid';
import { formatPlanningMoney } from './planning-number-format';
import { usePlanningDisplay } from './planning-display';
import styles from './flujo-inventario-gtc.module.css';

interface Props {
  scope: DetailedScope; baseline: AggregatePlanningReference | null; proposal: BusinessPlanningProposal | null; draft?: DetailedDraft;
  loading: boolean; error: string | null; onRetry: () => void;
  onAdopt: (months: number[], replace: boolean) => void; onUndo: () => void;
}
export function BusinessProposalPanel({ scope, baseline, proposal, draft, loading, error, onRetry, onAdopt, onUndo }: Props) {
  const [review, setReview] = useState<{ key: string; months: number[]; replace: boolean } | null>(null);
  const key = proposal ? JSON.stringify([proposal.referenceKey, proposal.sourceModifiedAt, proposal.aggregateVersion, proposal.months]) : '';
  const eligible = (month: number) => proposal?.months.find(row => row.month === month)?.entries.some(entry => entry.status === 'Estimado')
    && !proposal?.months.find(row => row.month === month)?.warnings.length;
  const defaultMonths = scope.collection === GTC_ALL ? Array.from({ length: 12 }, (_, i) => i + 1) : commercialSeasonMonths(scope);
  const choice = review?.key === key ? review : { key, months: defaultMonths.filter(eligible), replace: false };
  const available = choice.months.filter(month => eligible(month) && (choice.replace || !draft?.businessMonths?.[month]
    && draft?.months[month]?.sales === undefined && draft?.months[month]?.margin === undefined));
  const { moneyDecimals } = usePlanningDisplay();
  const money = (n: number | null | undefined) => n === null || n === undefined ? 'Pendiente' : formatPlanningMoney(n, moneyDecimals) + ' MM CLP';
  const annual = baseline?.rows.length === 12 && baseline.rows.every(row => row.sales !== null)
    ? baseline.rows.reduce((sum, row) => sum + row.sales!, 0) : null;
  const unmapped = [...new Set(proposal?.months.flatMap(row => row.unmapped) ?? [])];
  return <section className={styles.projectionOrigin} data-gtc-business-proposal aria-label="Propuesta detallada vinculada al plan agregado">
    <strong>Propuesta de planificación por negocio</strong>
    <p>Venta estimada = venta agregada del negocio × participación histórica de la selección comparable. Sin crecimiento adicional.
      {' '}El margen agregado de ese negocio se utiliza como hipótesis editable; no es un presupuesto detallado aprobado.</p>
    {baseline && <small>Base Marca/Clase {scope.year}: ventas anuales {money(annual)}; apertura enero {money(baseline.rows.find(row => row.month === 1)?.opening)}.
      {' '}{baseline.origin}.{baseline.hasLocalEdits && ' Incluye ediciones locales de la planificación agregada de V2.'} Estos importes agregados no se copian como stock ni ingresos del detalle.</small>}
    {loading && <p role="status">Preparando la base agregada y las participaciones históricas…</p>}
    {error && <p className={styles.warning} role="alert">{error} <button className={styles.targetButton} type="button" onClick={onRetry}>Reintentar participaciones</button></p>}
    {!loading && !error && !proposal && <p role="status">{scope.className === TOTAL_BRAND_VALUE
      ? 'Propuesta pendiente para Total Marca: su consolidado de referencia requiere validar las mismas clases y negocios antes de distribuir. Puede planificar localmente; no se reparte un total de cobertura diferente.'
      : 'Propuesta pendiente: se necesita una base agregada por negocio y una referencia comercial válida. La edición local permanece disponible.'}</p>}
    {proposal && <>
      <p className={styles.planFootnote}>El denominador incluye todas las colecciones, géneros y tipos de la misma Marca/Clase/mes/negocio, incluidos los no clasificados.
        {' '}Cada selección es autónoma; no se consolidan selecciones superpuestas. La coincidencia del identificador de negocio es una correspondencia técnica inicial; las coberturas comerciales y contables de ambas fuentes requieren validación.</p>
      {unmapped.length > 0 && <p className={styles.targetNotice}>Sin correspondencia validada con los negocios agregados: {unmapped.map(name => name ?? 'Sin negocio informado').join(', ')}.
        {' '}Se conservan sus importes en las participaciones de origen; no se reasignan. BRICK & MORTAR no se convierte automáticamente en BRICK & LIFE.</p>}
      <details className={styles.projectionReferences}><summary>Revisar meses y reemplazo de la propuesta por negocio</summary>
        <fieldset className={styles.gtcAdoptionMonths}><legend>Meses de la propuesta</legend>
          {Array.from({ length: 12 }, (_, i) => <label key={i}><input type="checkbox" aria-label={'Proponer negocios ' + MONTHS[i]}
            checked={choice.months.includes(i + 1)} disabled={!eligible(i + 1)}
            onChange={event => setReview({ ...choice, months: event.target.checked ? [...choice.months, i + 1] : choice.months.filter(m => m !== i + 1) })} />
            {MONTHS[i]} · {eligible(i + 1) ? 'Propuesta disponible' : 'Pendiente o advertido'}</label>)}
        </fieldset>
        <label className={styles.gtcAdoptionOption}><input type="checkbox" checked={choice.replace}
          onChange={event => setReview({ ...choice, replace: event.target.checked })} />Reemplazar explícitamente ventas y márgenes ya definidos en los meses seleccionados.</label>
      </details>
      <button type="button" className={styles.targetButton} disabled={!available.length} onClick={() => onAdopt(available, choice.replace)}>Adoptar propuesta de ventas por negocio</button>
      <small>{available.length} meses disponibles. Se adoptan ventas estimables y márgenes de la base agregada como hipótesis. Las ventas sin correspondencia permanecen pendientes y editables.
        {' '}Despliegue Venta neta y Margen para revisar la base agregada, la propuesta y los valores planificados por negocio.</small>
    </>}
    {draft?.lastBusinessApplication && <button type="button" className={styles.targetButton} onClick={onUndo}>Deshacer última propuesta por negocio</button>}
    <small>Stock inicial, ingresos y ajustes detallados requieren supuestos explícitos. No se aplica a ellos la participación de ventas.</small>
  </section>;
}

type Field = 'sales' | 'margin' | 'cost';
export function businessProposalRows(scope: DetailedScope, baseline: AggregatePlanningReference | null, proposal: BusinessPlanningProposal | null, field: Field): MonthlyReferenceRow[] {
  const names = [...new Set(Object.values(baseline?.businesses ?? {}).flatMap(entries => entries.map(entry => entry.name)))];
  return names.flatMap(name => (['aggregate', 'proposal'] as const).map(kind => {
    const entries = Array.from({ length: 12 }, (_, i) => kind === 'aggregate' ? baseline?.businesses[`${scope.year}-${i + 1}`]?.find(entry => entry.name === name)
      : proposal?.months.find(row => row.month === i + 1)?.entries.find(entry => entry.name === name));
    const series = (column: 'sales' | 'cost') => entries.map((entry, i) => ({ month: i + 1, value: entry?.[column] ?? null }));
    return { id: `${field}-${kind}-${JSON.stringify(name)}`, label: `${kind === 'aggregate' ? 'Base' : 'Estimado'} · ${name ?? 'Sin negocio informado'}`,
      note: kind === 'aggregate' ? 'Marca/Clase · No distribuido' : 'Propuesta · No adoptada', hierarchy: true,
      cells: entries.map((entry, i): MonthlyValueCell => ({ kind: 'value', value: entry?.[field] ?? null,
        unit: field === 'margin' ? 'margin' : 'money', emptyLabel: 'Pendiente',
        provenance: kind === 'aggregate' ? `${baseline?.origin ?? 'Base pendiente'}. Importe de toda la Marca/Clase, no de la categoría seleccionada.`
          : proposal && entry ? proposalEntryOrigin(proposal, i + 1, entry as BusinessPlanningProposal['months'][number]['entries'][number]) : 'Sin propuesta disponible.',
        warning: kind === 'proposal' ? (entry as { status?: string })?.status ?? 'Pendiente' : undefined })),
      semester: field === 'margin' ? { rule: 'margin' as const, sales: series('sales'), cost: series('cost') } : { rule: 'sum' as const, values: series(field) } };
  }));
}
export function AggregateReferenceRow({ scope, baseline, field }: { scope: DetailedScope; baseline: AggregatePlanningReference | null; field: 'sales' | 'margin' | 'opening' | 'receipts' }) {
  const series = (column: 'sales' | 'cost' | 'opening' | 'receipts') => Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value: baseline?.rows.find(row => row.month === i + 1)?.[column] ?? null }));
  return <MonthlyPlanningReferenceRow row={{ id: `aggregate-${field}`, label: 'Base agregada', note: 'Marca/Clase · No distribuido',
    description: 'Referencia agregada de Patricio. No corresponde al detalle comercial seleccionado ni se adopta automáticamente.',
    cells: Array.from({ length: 12 }, (_, i) => ({ kind: 'value', value: baseline?.rows.find(row => row.month === i + 1)?.[field] ?? null,
      unit: field === 'margin' ? 'margin' : 'money', provenance: `${baseline?.origin ?? 'Base pendiente'} · ${scope.brand} / ${scope.className}. Importe agregado, no del detalle.` })),
    semester: field === 'margin' ? { rule: 'margin', sales: series('sales'), cost: series('cost') }
      : { rule: field === 'opening' ? 'opening' : 'sum', values: series(field) } }} />;
}
export function BusinessProposalTotalRow({ scope, proposal }: { scope: DetailedScope; proposal: BusinessPlanningProposal | null }) {
  const months = Array.from({ length: 12 }, (_, i) => businessPlanTotals(proposal?.months.find(row => row.month === i + 1)?.entries ?? []));
  return <MonthlyPlanningReferenceRow row={{ id: 'business-proposal-total', label: 'Propuesta por negocio', note: 'Estimado · No adoptado',
    cells: months.map((row): MonthlyValueCell => ({ kind: 'value', value: row.sales, provenance: 'Suma de las propuestas de todos los negocios. Si un negocio está pendiente no se presenta una suma parcial como total.', emptyLabel: 'Pendiente' })),
    semester: { rule: 'sum', values: months.map((row, i) => ({ month: i + 1, value: row.sales })) } }} />;
}
export function unmappedBusinessRows(baseline: AggregatePlanningReference | null, reference: GtcAllocationResponse | null): MonthlyReferenceRow[] {
  if (!baseline || !reference) return [];
  const names = new Set(Object.values(baseline.businesses).flatMap(entries => entries.map(entry => entry.name?.trim().toUpperCase() ?? null)));
  const unknown = [...new Set(reference.points.filter(point => point.records > 0 && !names.has(point.business?.trim().toUpperCase() ?? null)).map(point => point.business))];
  return unknown.map(name => {
    const cells = Array.from({ length: 12 }, (_, i): MonthlyValueCell => {
      const point = reference.points.find(point => point.month === i + 1 && point.business === name);
      return { kind: 'value', value: point?.selectedSales ?? null, emptyLabel: 'Sin registros', warning: 'Sin correspondencia',
        provenance: `Venta histórica seleccionada de ${name ?? 'Sin negocio informado'}, mes ${i + 1}/${reference.filters.year}. `
          + `Denominador de toda la Marca/Clase/negocio: ${point?.totalSales ?? 'pendiente'} MM CLP. Fuente ${reference.table}; versión ${reference.sourceModifiedAt}. `
          + `No se asigna a un negocio Toolbox ni se incluye en el plan. ${point?.warnings.join(' ') ?? ''}` };
    });
    return { id: 'unmapped-' + JSON.stringify(name), label: `Origen · ${name ?? 'Sin negocio informado'}`, note: 'Histórico sin correspondencia', cells,
      semester: { rule: 'sum', values: cells.map((cell, i) => ({ month: i + 1, value: cell.value })) } };
  });
}
