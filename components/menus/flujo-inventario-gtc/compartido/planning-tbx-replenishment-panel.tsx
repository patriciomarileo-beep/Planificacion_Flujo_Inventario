'use client';
import { usePlanningDisplay } from './planning-display';
import { formatPlanningMoney } from './planning-number-format';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { scenarioCanonical } from './planning-scenario-model';
import type { TbxFutureBudgetPlan } from './planning-tbx-replenishment';
import type { ScenarioReadonly } from './planning-scenario-model';
import type { MonthlyGridRow } from './monthly-planning-grid';
import type { GtcHistoryFilters } from './gtc-history-model';
import styles from './planning-tbx-commercial-reconciliation.module.css';

/** Disclosure over the same monthly budget and funded rows used by the financial grid. */
export function PlanningTbxReplenishmentPanel({plan,scope,referenceRows,editing=false}:{
  editing?:boolean;plan:ScenarioReadonly<TbxFutureBudgetPlan>;scope:GtcHistoryFilters;referenceRows:ScenarioReadonly<MonthlyGridRow[]>;
}){
  const {moneyDecimals}=usePlanningDisplay(),money=(v:number|null)=>v===null?'Pend.':formatPlanningMoney(v,moneyDecimals);
  const selected=plan.scopes.find(s=>scenarioCanonical(s.selection)===scenarioCanonical(scope));
  const rows=[
    {label:'Presupuesto general mensual',values:plan.months.map(m=>m.budget)},
    {label:'Ingresos asignados a Tipos',values:plan.months.map(m=>m.assigned)},
    {label:'Saldo futuro sin asignar',values:plan.months.map(m=>m.residual)},
    {label:'Saldo reservado sin asignar',values:plan.months.map(m=>m.reserved)},
    {label:'Mínimo no financiado',values:plan.months.map(m=>m.unfundedMinimum)},
    {label:'Necesidad de cobertura no financiada',values:plan.months.map(m=>m.unfundedCoverage)},
    {label:'Cobertura no financiada del contexto',values:plan.months.map(m=>selected?.months.find(p=>p.month===m.month)?.allocation?.unfundedCoverage??null)},
    {label:scope.gender===GTC_ALL?'Presupuesto del contexto':'Asignación al contexto seleccionado',
      values:plan.months.map(m=>selected?.months.find(p=>p.month===m.month)?.receipts??null)},
  ];
  const reference=(id:string,month:number)=>{const cell=referenceRows.find(r=>r.id===id)?.cells[month-1];return cell?.kind==='value'?cell.value??null:null;};
  return <section className={styles.panel} data-tbx-funding-state={plan.publishable?'partial':plan.state}
    data-tbx-funding-key={plan.key} aria-label="Presupuesto futuro compartido TBX">
    <h3>Presupuesto futuro compartido · {plan.targetDays} días</h3>
    <p role={plan.publishable?'status':'alert'}>{plan.publishable?editing?'Presupuesto conservado · Escenario parcial en memoria.':'Presupuesto conservado · Escenario parcial, solo lectura.':editing?'Reparto de ingresos no financiado · La hoja conserva referencias independientes compatibles, no asignaciones aplicadas.':'Reparto no publicado · La grilla conserva las referencias independientes.'} {editing?plan.reason.replace(' ni habilita edición.','.'):plan.reason}</p>
    <div className={styles.scroll} tabIndex={0} role="region" aria-label="Asignaciones y necesidades no financiadas">
      <table className={styles.table}><caption>MM CLP condicionados · Cada presupuesto financia exclusivamente su mes. El objetivo de cobertura no está garantizado. {!plan.publishable&&'Reparto rechazado: estas asignaciones no están aplicadas. La grilla conserva las necesidades independientes identificadas como referencia.'}</caption>
        <thead><tr><th scope="col">Concepto</th>{plan.months.map(m=><th key={m.month} scope="col">{m.month}/2026</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.label} data-funding-metric={row.label}><th scope="row">{row.label}</th>
          {row.values.map((v,i)=><td key={i} data-funding-value={v??undefined}>{money(v)}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <p>Presupuesto = asignaciones + saldo sin asignar. Una asignación a Tipo consume su reserva de Género una sola vez. Un cero en la necesidad independiente de Género no prohíbe financiar sus Tipos.</p>
    {selected?.partial&&<p>Género: subtotal de Tipos respaldados. Sus stocks futuros pueden corresponder a una cohorte menor que el histórico completo; no se inventa continuidad para los Tipos pendientes. Los indicadores incompatibles permanecen pendientes.</p>}
    <details><summary>Referencia independiente y subtotal de trabajo</summary>
      <div className={styles.scroll}><table className={styles.table}>
        <caption>Los originales C/A permanecen intactos. Las referencias C de Género no son presupuestos adicionales.</caption>
        <thead><tr>{['Mes','Venta referencia','Costo referencia','Ingreso necesario referencia','Venta de trabajo','Costo de trabajo','Ingreso financiado'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{plan.months.map(m=>{const p=selected?.months.find(p=>p.month===m.month);return <tr key={m.month}>
          <th scope="row">{m.month}/2026</th>{[reference('sales',m.month),reference('cost',m.month),reference('receipts',m.month),p?.sales??null,p?.cost??null,p?.receipts??null]
            .map((v,i)=><td key={i}>{money(v)}</td>)}</tr>;})}</tbody>
      </table></div>
    </details>
    <details><summary>Reservas y Tipos pendientes ({plan.excluded.length})</summary>
      {plan.months.flatMap(m=>m.reservations.map(r=><p key={m.month+'/'+r.gender}>{r.gender} · {m.month}/2026:
        reserva {r.target}, asignado {r.assigned}, pendiente {r.pending} MM CLP.</p>))}
      {plan.excluded.map((r,i)=><p key={i}>{r.gender??'Sin Género'} / {r.type??'Sin Tipo'}: {r.reason}</p>)}
      <p>Estos saldos futuros permanecen separados de los registros históricos sin atribución. Los conflictos comerciales de referencia se conservan en el bloque inferior.</p>
    </details>
  </section>;
}
