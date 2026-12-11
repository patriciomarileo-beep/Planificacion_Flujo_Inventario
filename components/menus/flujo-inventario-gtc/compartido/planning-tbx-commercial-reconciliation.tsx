'use client';
import { useId } from 'react';
import { usePlanningDisplay } from './planning-display';
import { formatPlanningMoney } from './planning-number-format';
import type { TbxCommercialReconciliation } from './planning-tbx-commercial';
import styles from './planning-tbx-commercial-reconciliation.module.css';

/** Presentation of independent controls and arithmetic balances, never an allocation operation. */
export function PlanningTbxCommercialReconciliation({ plan }: {plan:TbxCommercialReconciliation}) {
  const heading=useId(), {moneyDecimals}=usePlanningDisplay();
  if(!plan.active)return null;
  const money=(value:number|null)=>value===null?'Pend.':formatPlanningMoney(value,moneyDecimals);
  const conflict=(value:number|null)=>value!==null&&value<0;
  const rows=[
    {label:'Control general · Venta',values:plan.months.map(m=>m.controlSales)},
    {label:'Control general · Costo',values:plan.months.map(m=>m.controlCost)},
    {label:'Tipos estables A · Venta',values:plan.months.map(m=>m.stableSales)},
    {label:'Tipos estables A · Costo',values:plan.months.map(m=>m.stableCost)},
    {label:'Ventas pendientes de asignación',values:plan.months.map(m=>m.pendingSales)},
    {label:'Costos pendientes de asignación',values:plan.months.map(m=>m.pendingCost)},
    {label:'General − Géneros · Venta',values:plan.months.map(m=>m.classMinusGenresSales)},
    {label:'General − Géneros · Costo',values:plan.months.map(m=>m.classMinusGenresCost)},
  ];
  const negative=plan.months.some(m=>[m.pendingSales,m.pendingCost,m.classMinusGenresSales,m.classMinusGenresCost].some(conflict))
    ||plan.genres.some(m=>conflict(m.pendingSales)||conflict(m.pendingCost));
  return <section className={styles.panel} aria-labelledby={heading} data-tbx-commercial-reconciliation data-reconciliation-state={negative?'conflict':'provisional'}>
    <h3 id={heading}>Conciliación comercial futura</h3>
    <p role="status">Plan provisional · {negative?'Conflictos entre controles':'Pendiente de conciliación'} · MM CLP condicionados · Solo lectura.</p>
    <div className={styles.scroll} tabIndex={0} role="region" aria-label="Controles comerciales de septiembre a diciembre de 2026">
      <table className={styles.table}>
        <caption>Marca/Clase · Control C, Tipos estables A y saldos proyectados sin asignación</caption>
        <thead><tr><th scope="col">Concepto</th>{['Sep','Oct','Nov','Dic'].map(m=><th key={m} scope="col">{m} 2026</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.label}><th scope="row">{row.label}</th>{row.values.map((value,i)=><td key={i}
          data-conflict={conflict(value)||undefined} data-balance-value={value??undefined}
          title={conflict(value)?'Conflicto: diferencia negativa conservada; no se recorta ni compensa. Valor sin redondeo: '+value:'Saldo proyectado condicionado; no es un movimiento histórico ni una asignación a Tipo.'}>
          {money(value)}{conflict(value)&&<small>Conflicto</small>}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <p>El saldo futuro es control general menos Tipos estables. No es un registro histórico sin atribución ni una venta inventada por Tipo. No se distribuye automáticamente. Los controles de Género son referencias independientes: no pueden sumarse como un escenario ya conciliado.</p>
    <details><summary>Referencias y conflictos por Género</summary>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label="Detalle de referencias comerciales por Género"><table className={styles.table}>
        <thead><tr>{['Género / mes','Control venta','Control costo','Tipos venta','Tipos costo','Diferencia venta','Diferencia costo'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{plan.genres.map(row=><tr key={JSON.stringify([row.gender,row.month])}>
          <th scope="row">{row.gender??'Sin Género'} · {row.month}/2026</th>
          {[row.controlSales,row.controlCost,row.stableTypes?row.stableSales:null,row.stableTypes?row.stableCost:null,row.pendingSales,row.pendingCost].map((value,i)=><td key={i} data-conflict={i>=4&&conflict(value)||undefined}>{money(value)}{i>=4&&conflict(value)&&<small>Conflicto</small>}</td>)}
        </tr>)}</tbody>
      </table></div>
      <p>Una referencia ausente permanece pendiente. Los saldos positivos por Género no constituyen asignaciones simultáneamente financiadas por el control general.</p>
    </details>
    <details><summary>Tipos incluidos y pendientes</summary>
      <p>Estables A ({plan.stableTypes.length}): {plan.stableTypes.map(t=>(t.gender??'Sin Género')+' / '+(t.type??'Sin Tipo')).join(' · ')||'Ninguno con referencia suficiente'}.</p>
      <p>Pendientes: {plan.pendingTypes.map(t=>(t.gender??'Sin Género')+' / '+(t.type??'Sin Tipo')).join(' · ')||'Ninguno'}.</p>
      <p>SANDALIA no recibe una estimación. B permanece fuera de este plan. Las proyecciones no se reparten por Canal ni Colección.</p>
    </details>
  </section>;
}
