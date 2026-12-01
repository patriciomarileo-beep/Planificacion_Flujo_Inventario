import type { PlanningFinancialSummary } from './planning-financial-summary-model';

/** Labels over existing quality metadata; never evaluates or aggregates financial values. */
export function planningSheetState(input: { summary: PlanningFinancialSummary; readOnly: boolean; provisional: boolean; partial?: boolean }) {
  const {summary,readOnly,provisional}=input;
  const status = summary.state === 'loading' ? 'Cargando' : summary.state === 'error' ? 'Error de datos'
    : summary.state === 'expired' ? 'Revisión vencida' : summary.state === 'incompatible' ? 'Revisión o contexto incompatible'
      : provisional ? readOnly ? 'Simulación provisional' : 'Escenario provisional' : 'Escenario local';
  const labels = [status];
  if(input.partial || summary.indicators.some(i=>i.partial)) labels.push('Parcial');
  if(summary.state === 'ready' && summary.indicators.some(i=>i.value===null)) labels.push('Indicadores pendientes');
  labels.push(readOnly?'Solo lectura':'Edición local');
  if(provisional) labels.push('Validación pendiente');
  const variableUniverse=summary.indicators.some(i=>{
    const u=i.universe;if(u?.basis!=='commercial'||u.membersByMonth.length<2)return false;
    const first=u.membersByMonth[0].ids;
    return u.membersByMonth.some(m=>m.ids.length!==first.length||m.ids.some(id=>!first.includes(id)));
  });
  return {text:labels.join(' · '),warning:variableUniverse?'Universo comercial variable entre meses; consulta la cobertura de cada indicador.':null};
}
