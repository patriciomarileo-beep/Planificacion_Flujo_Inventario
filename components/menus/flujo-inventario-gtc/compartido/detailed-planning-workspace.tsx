'use client';

import { useMemo } from 'react';
import { gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCombination } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { TOTAL_BRAND_VALUE } from '../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { PlanificacionFlujoInventario } from '../planificacion/flujo-inventario-gtc-planificacion';
import { simulateDetailedPlan } from './detailed-planning-model';
import { GtcHistoryReferences } from './gtc-history-references';
import { HistoricalPlanBase, HistoricalSuggestionRows } from './historical-plan-suggestions';
import { historicalOriginText } from './historical-planning-base';
import type { HistoryReferenceChoice } from './historical-planning-base';
import { useDetailedHistoryReference } from './use-detailed-history-reference';
import type { GtcHistoryCache } from './use-gtc-history';
import { useAllocationReference } from './use-allocation-reference';
import type { AllocationCache } from './use-allocation-reference';
import type { AggregatePlanningReference } from './aggregate-planning-reference';
import { buildBusinessProposal } from './business-planning-proposal';
import { AggregateReferenceRow, BusinessProposalPanel, BusinessProposalTotalRow, businessProposalRows, unmappedBusinessRows } from './business-proposal-panel';
import type { DetailedAction, DetailedField, DetailedPlans, DetailedScope } from './detailed-planning-model';
import styles from './flujo-inventario-gtc.module.css';

interface Props {
  scope: DetailedScope;
  plans: DetailedPlans;
  dispatch: (action: DetailedAction) => void;
  onReturnToAggregate: () => void;
  catalogRows?: readonly GtcCombination[];
  referenceChoices?: Record<string, HistoryReferenceChoice>;
  onReferenceChoiceChange?: (scope: DetailedScope, choice: HistoryReferenceChoice) => void;
  historyCache?: GtcHistoryCache;
  allocationCache?: AllocationCache;
  aggregateReference?: AggregatePlanningReference | null;
  onRetryAggregateReference?: () => void;
}
const noop = () => {};
export function DetailedPlanningWorkspace({ scope, plans, dispatch, onReturnToAggregate, catalogRows = [], referenceChoices, onReferenceChoiceChange, historyCache, allocationCache, aggregateReference = null, onRetryAggregateReference }: Props) {
  const plan = useMemo(() => simulateDetailedPlan(plans, scope), [plans, scope]);
  const reference = useDetailedHistoryReference(scope, catalogRows, referenceChoices, onReferenceChoiceChange, historyCache);
  const history = reference.history.error || reference.history.loading ? null : reference.history.data;
  const allocation = useAllocationReference(reference.choice.year === null || !aggregateReference?.ready
    || !Object.values(aggregateReference.businesses).some(entries => entries.length > 0) ? null
    : { brand: scope.brand, className: scope.className, ...reference.choice, year: reference.choice.year }, allocationCache);
  const sourceConflict = Boolean(history && allocation.data && history.sourceModifiedAt !== allocation.data.sourceModifiedAt);
  const proposal = useMemo(() => buildBusinessProposal(scope, aggregateReference, sourceConflict ? null : allocation.data), [scope, aggregateReference, sourceConflict, allocation.data]);
  const businessNames = [...new Set([...Object.values(aggregateReference?.businesses ?? {}).flatMap(entries => entries.map(entry => entry.name)),
    ...Object.values(plan.draft?.businessMonths ?? {}).flatMap(entries => entries.map(entry => entry.name))])];
  const businessMonths = Object.fromEntries(Object.entries(plan.draft?.businessMonths ?? {}).map(([month, entries]) => [`${scope.year}-${month}`, entries]));
  const businessOrigin = (month: number, name: string | null) => plan.draft?.businessOrigins?.[month]?.[JSON.stringify(name)]
    ?? 'Pendiente · Supuesto local por negocio. No se ha adoptado una propuesta ni ingresado un valor.';
  const plannedOrigin = (month: number, field: 'sales' | 'margin') => {
    if (plan.draft?.businessMonths?.[month]) return 'Planificado · Suma de ventas y costos de los negocios locales. El margen se deriva de los importes; los negocios pendientes impiden completar el total.';
    const origin = plan.draft?.historyOrigins?.[month]?.[field];
    return origin ? historicalOriginText(origin) : plan.draft?.months[month]?.[field] !== undefined
      ? 'Planificado · Supuesto manual local. No es presupuesto aprobado.' : 'Pendiente · Aún no se adoptó ni ingresó un supuesto.';
  };
  const fields = (field: DetailedField): Record<string, string> => Object.fromEntries(
    Object.entries(plan.draft?.months ?? {}).flatMap(([month, values]) => values[field] === undefined ? []
      : [[`${scope.year}-${month}`, values[field]!]]));
  const edit = (field: DetailedField) => (key: string, value: string) =>
    dispatch({ type: 'edit', scope, month: Number(key.split('-')[1]), field, value });
  const classLabel = scope.className === TOTAL_BRAND_VALUE ? 'Total marca' : scope.className;
  const title = [scope.brand, classLabel, gtcLabel(scope.collection), gtcLabel(scope.gender), gtcLabel(scope.type)].join(' / ');
  const missing = plan.rows.filter(row => row.closing === null).length;
  const negative = plan.rows.filter(row => row.closing !== null && row.closing < 0).length;
  return <section className={styles.panelStack} data-gtc-detailed-plan aria-label={'Planificación detallada ' + title}>
    <div className={styles.projectionOrigin}>
      <strong>Planificación detallada — {title}</strong>
      <span>Escenario de planificación local — No guardado en BigQuery</span>
      <small>Selección autónoma. No se consolida automáticamente con otras selecciones ni con el plan agregado.</small>
      <label className={styles.assumptionField}>Stock inicial planificado — enero {scope.year} · MM CLP
        <input type="number" step="any" min="0" inputMode="decimal" aria-label={'Stock inicial planificado enero ' + scope.year}
          placeholder="Pendiente de definir"
          value={plan.inheritedOpening ? plan.opening ?? '' : plan.draft?.opening ?? ''}
          aria-invalid={!plan.inheritedOpening && Boolean(plan.draft?.opening.trim())
            && (!Number.isFinite(Number(plan.draft?.opening)) || Number(plan.draft?.opening) < 0)}
          onChange={event => dispatch({ type: 'opening', scope, value: event.target.value })} />
      </label>
      <small>{plan.inheritedOpening ? 'Apertura derivada del cierre de diciembre del escenario detallado del año anterior. Puede escribir una apertura manual independiente, incluso si ese cierre está pendiente.'
        : 'Supuesto manual en MM CLP. No utiliza stock observado, COSTOVTA ni planes agregados. Cero requiere una entrada explícita.'}</small>
      {plan.hasPreviousPlan && !plan.inheritedOpening && <button type="button" className={styles.targetButton}
        onClick={() => dispatch({ type: 'previous-opening', scope })}>Usar cierre del año anterior</button>}
      {missing > 0 && <small role="status">{missing} meses con cierre pendiente. Complete venta, margen, ingresos y ajustes; cero también debe ingresarse explícitamente.</small>}
      {negative > 0 && <p className={styles.warning} role="alert">Stock final negativo en {negative} meses. Revise los supuestos; los saldos se conservan sin corrección automática.</p>}
      <button type="button" className={styles.targetButton} onClick={onReturnToAggregate}>Volver a planificación agregada</button>
    </div>
    <PlanificacionFlujoInventario key={title + scope.year} year={scope.year} rows={plan.rows} scenarioMonths={plan.months}
      history={[]} context={plan.context} monthlySales={fields('sales')} monthlyMargins={fields('margin')}
      monthlyCosts={{}} salesMarginBases={{}} receipts={fields('receipts')} businessMonths={businessMonths} editedBusinessMonths={Object.keys(businessMonths)}
      onBusinessChange={(key, name, field, raw) => field !== 'cost' && dispatch({ type: 'edit-business', scope,
        month: Number(key.split('-')[1]), name, field, value: raw, names: businessNames })} salesSourceResponse={null} salesScenario="" comparisonYears={[]} onComparisonYearsChange={noop}
      salesSource="history" budget={null} showToolboxReference={false} onToolboxReferenceChange={noop}
      showToolboxMarginReference={false} onToolboxMarginReferenceChange={noop}
      onSalesChange={edit('sales')} onMarginChange={edit('margin')} onReceiptChange={edit('receipts')}
      onResetMargin={key => edit('margin')(key, '')} onCostChange={noop} onResetCost={noop}
      onResetMonth={key => dispatch({ type: 'reset-month', scope, month: Number(key.split('-')[1]) })}
      local={{ adjustments: fields('adjustments'), onAdjustmentChange: edit('adjustments'),
        businessNames, businessOrigin,
        businessReferences: { sales: [...businessProposalRows(scope, aggregateReference, proposal, 'sales'), ...unmappedBusinessRows(aggregateReference, sourceConflict ? null : allocation.data)],
          margin: businessProposalRows(scope, aggregateReference, proposal, 'margin'), cost: businessProposalRows(scope, aggregateReference, proposal, 'cost') },
        salesReferences: <><AggregateReferenceRow scope={scope} baseline={aggregateReference} field="sales" />
          <BusinessProposalTotalRow scope={scope} proposal={proposal} /><HistoricalSuggestionRows scope={scope} data={history} field="sales" draft={plan.draft} /></>,
        marginReferences: <><AggregateReferenceRow scope={scope} baseline={aggregateReference} field="margin" /><HistoricalSuggestionRows scope={scope} data={history} field="margin" draft={plan.draft} /></>,
        openingReferences: <AggregateReferenceRow scope={scope} baseline={aggregateReference} field="opening" />,
        receiptReferences: <AggregateReferenceRow scope={scope} baseline={aggregateReference} field="receipts" />,
        plannedOrigin,
        references: <>
          <BusinessProposalPanel scope={scope} baseline={aggregateReference} proposal={proposal} draft={plan.draft}
            loading={allocation.loading || Boolean(aggregateReference && !aggregateReference.ready && !aggregateReference.error)}
            error={sourceConflict ? 'Las referencias comerciales provienen de versiones distintas. Actualice la referencia histórica antes de adoptar.' : allocation.error ?? aggregateReference?.error ?? null}
            onRetry={() => { allocation.retry(); if (sourceConflict) reference.history.retry(); onRetryAggregateReference?.(); }}
            onAdopt={(months, replaceExisting) => proposal && dispatch({ type: 'adopt-business', scope, proposal, months, replaceExisting })}
            onUndo={() => dispatch({ type: 'undo-business', scope })} />
          <GtcHistoryReferences scope={scope} catalogRows={catalogRows} reference={reference} />
          <HistoricalPlanBase key={title + scope.year} scope={scope} data={history} draft={plan.draft}
            onApply={(months, replaceExisting, acknowledgeWarnings) => history && dispatch({ type: 'adopt-history', scope,
              data: history, months, replaceExisting, acknowledgeWarnings, application: crypto.randomUUID() })}
            onUndo={() => dispatch({ type: 'undo-history', scope })} />
        </> }} />
  </section>;
}
