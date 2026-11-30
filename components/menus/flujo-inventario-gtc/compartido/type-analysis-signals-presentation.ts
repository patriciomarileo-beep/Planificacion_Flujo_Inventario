import type { TypeAnalysisRow, TypeAnalysisSignal } from './intermediate-type-analysis-model';

export type SignalIcon = 'decline' | 'margin' | 'stock' | 'shortfall' | 'below' | 'above' | 'information' | 'pending' | 'partial';
export interface AnalysisSignalItem extends TypeAnalysisSignal {
  group: 'primary' | 'quality'; tone: 'negative' | 'attention' | 'blue' | 'neutral'; icon: SignalIcon;
  kind: 'signal' | 'quality';
}
export interface CommonAnalysisSignals {
  horizonTypes: string[]; horizonNote: string | null;
  provisionalTypes: string[]; provisionalNote: string | null;
}
const primary = ['sales-decline','negative-margin','zero-stock','calculated-shortfall','below-target','above-target'];
const quality = ['commercial-incomplete','pending-stock','financial-incomplete','partial','provisional','target-horizon'];
const icons: Record<string,SignalIcon> = {
  'sales-decline':'decline','negative-margin':'margin','zero-stock':'stock','calculated-shortfall':'shortfall',
  'below-target':'below','above-target':'above','commercial-incomplete':'information','pending-stock':'pending',
  'financial-incomplete':'partial','target-horizon':'pending',partial:'partial',provisional:'information',
};
function item(signal: TypeAnalysisSignal, kind: AnalysisSignalItem['kind'] = 'signal'): AnalysisSignalItem {
  return { ...signal, kind, group: primary.includes(signal.id) ? 'primary' : 'quality', icon: icons[signal.id] ?? 'information',
    tone: ['sales-decline','negative-margin'].includes(signal.id) ? 'negative'
      : ['zero-stock','calculated-shortfall','below-target','commercial-incomplete'].includes(signal.id) ? 'attention'
        : signal.id === 'above-target' ? 'blue' : 'neutral' };
}
/** Presentation aggregation over the currently visible rows, never a new financial classification. */
export function commonAnalysisSignals(rows: readonly TypeAnalysisRow[]): CommonAnalysisSignals {
  const horizon = rows.filter(row => row.signals.some(s => s.id === 'target-horizon')
    && !row.signals.some(s => ['pending-stock','financial-incomplete'].includes(s.id))).map(row => row.type);
  const horizonTypes = horizon.length > 1 ? horizon : [];
  const provisionalTypes = rows.length > 1 && rows.every(row => row.provisional) ? rows.map(row => row.type) : [];
  return { horizonTypes, provisionalTypes,
    horizonNote: horizonTypes.length ? 'Objetivo y brecha pendientes para ' + horizonTypes.length + ' Tipos visibles por limitación del horizonte de reposición.' : null,
    provisionalNote: provisionalTypes.length ? 'Los ' + provisionalTypes.length + ' Tipos visibles contienen indicadores provisionales; alcance por indicador en Detalle. Las ventas conservan su procedencia.' : null };
}
/** Every original signal survives either in the row or its explicitly scoped common note. */
export function presentTypeAnalysisSignals(row: TypeAnalysisRow, common?: CommonAnalysisSignals) {
  const all = row.signals.map(signal => item(signal));
  if (row.partial) all.push(item({id:'partial',label:'Parcial'},'quality'));
  if (row.provisional) all.push(item({id:'provisional',label:'Provisional'},'quality'));
  const order = [...primary,...quality];
  all.sort((a,b) => (order.indexOf(a.id) < 0 ? order.length : order.indexOf(a.id))
    - (order.indexOf(b.id) < 0 ? order.length : order.indexOf(b.id)) || a.id.localeCompare(b.id,'es-CL'));
  const grouped = all.filter(signal => signal.kind === 'signal' && signal.id === 'target-horizon' && common?.horizonTypes.includes(row.type)
    || signal.kind === 'quality' && signal.id === 'provisional' && common?.provisionalTypes.includes(row.type));
  const shown = all.filter(signal => !grouped.includes(signal));
  return { all, grouped, primary: shown.filter(s => s.group === 'primary'), quality: shown.filter(s => s.group === 'quality') };
}
export function analysisVariationSign(value: number | null): 'positive' | 'negative' | 'zero' | 'pending' {
  return value === null || !Number.isFinite(value) ? 'pending' : value > 0 ? 'positive' : value < 0 ? 'negative' : 'zero';
}
