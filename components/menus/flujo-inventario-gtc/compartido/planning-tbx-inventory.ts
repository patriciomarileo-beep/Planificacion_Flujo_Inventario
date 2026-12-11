import { evaluateFutureInventory } from './future-inventory-target';
import type { FutureInventoryCost } from './future-inventory-target';
import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';

export const TBX_INVENTORY_TARGET_DAYS = [30, 60, 90, 120] as const;
export type TbxInventoryTargetDays = typeof TBX_INVENTORY_TARGET_DAYS[number];
export const TBX_INVENTORY_PROJECTION_NOTICE = 'Escenario C provisional · Septiembre–diciembre 2026 desde el cierre directo de agosto. Ingresos necesarios, no recepciones reales ni compras confirmadas. Ajustes futuros = 0 supuesto, distinto del residuo histórico. Stock objetivo por consumo secuencial con meses de 30 días; no equivale al indicador Días Cobertura sobre doce meses. Hipótesis de cierre, aditividad, valorización, universo y CLP. Niveles independientes, sin conciliación ni distribución automática; solo lectura.';
export interface TbxInventoryProjectionMonth {
  month: number; opening: number | null; receipts: number | null; adjustments: number | null;
  cost: number | null; closing: number | null; stockTarget: number | null; gap: number | null; reason: string;
}
export interface TbxInventoryProjection {
  targetDays: TbxInventoryTargetDays; months: readonly TbxInventoryProjectionMonth[];
  receiptsTotal: number | null; state: 'available' | 'partial' | 'pending'; reason: string;
}
/** Independent conditional TBX trajectory. Never reads, allocates or changes source records. */
export function projectTbxInventory(input: {
  year: number; groupId: string; revision: string; targetDays: TbxInventoryTargetDays;
  augustStock: number | null; costs: readonly FutureInventoryCost[]; blockedReason?: string;
  fixedReceipts?:Readonly<Record<number,number|null>>;
}): TbxInventoryProjection {
  if (!(TBX_INVENTORY_TARGET_DAYS as readonly number[]).includes(input.targetDays)) throw Error('Objetivo TBX no admitido.');
  let opening = input.augustStock;
  let why = input.blockedReason || (input.year !== 2026 ? 'La proyección de inventario corresponde exclusivamente a septiembre–diciembre de 2026.' : '');
  if (opening === null || !Number.isFinite(opening) || opening < 0) why ||= 'Cierre directo de agosto ausente, negativo o incompatible.';
  if (why) opening=null;
  const months: TbxInventoryProjectionMonth[] = [];
  for (let month = 9; month <= 12; month++) {
    const matches = input.costs.filter(c => c.year === 2026 && c.month === month);
    const current = matches[0]; let cost: number | null = null;
    try {
      if (matches.length !== 1 || current.groupId !== input.groupId || current.revision !== input.revision || !current.provenance
        || !['observed','projected','certified-zero'].includes(current.evidence)) throw Error('Costo ausente, duplicado o incompatible.');
      const amount = inventoryUnits(current.value, 9);
      if (amount < 0n || amount === 0n && (current.evidence !== 'certified-zero' || !current.zeroCertificate)
        || amount !== 0n && current.evidence === 'certified-zero') throw Error('Costo negativo o cero no respaldado.');
      cost = Number(inventoryMoney(amount, 9));
    } catch { why ||= 'Costo de '+month+'/2026 ausente, nulo, duplicado o incompatible; no equivale a cero.'; }
    if (!why && opening !== null && cost !== null) {
      const assessment = evaluateFutureInventory({groupId:input.groupId,close:{year:2026,month},
        stock:quantizeInventorySource(opening,9).value,stockState:'compatible',stockProvenance:'Cierre TBX agosto y continuidad condicionada',
        costs:input.costs,costRevision:input.revision,horizonEnd:{year:2027,month:12},targetDays:input.targetDays,compatible:true});
      if (assessment.target.state === 'available' && assessment.target.inventory) {
        const target = assessment.target.inventory.value, receipts = input.fixedReceipts ? input.fixedReceipts[month] : Math.max(0,cost+target-opening);
        if(receipts==null||!Number.isFinite(receipts)||receipts<0){why="Presupuesto mensual fijo ausente o incompatible.";months.push({month,opening,receipts:null,adjustments:null,cost,closing:null,stockTarget:target,gap:null,reason:why});opening=null;continue;}
        const closing = opening+receipts-cost, gap = target-closing;
        if ([receipts,closing,gap].every(Number.isFinite) && closing >= 0) {
          months.push({month,opening,receipts,adjustments:0,cost,closing,stockTarget:target,gap,
            reason:TBX_INVENTORY_PROJECTION_NOTICE+' Objetivo '+input.targetDays+' días. '+(input.fixedReceipts?'Presupuesto mensual fijo; sin ampliación automática.':'Ingreso = max(0, costo + objetivo − apertura).')+' Brecha = objetivo − cierre; negativa indica exceso, sin recorte de stock. '+assessment.target.reason});
          opening=closing; continue;
        }
        why='Resultado de proyección no finito o stock negativo; trayectoria bloqueada.';
      } else why=assessment.target.reason;
    }
    months.push({month,opening,receipts:null,adjustments:null,cost,closing:null,stockTarget:null,gap:null,
      reason:why+' Continuidad pendiente; no se rellenan ausencias ni se sustituyen por cero. '+TBX_INVENTORY_PROJECTION_NOTICE});
    opening=null;
  }
  const available=months.filter(m=>m.closing!==null);
  return {targetDays:input.targetDays,months,receiptsTotal:available.length===4?months.reduce((n,m)=>n+m.receipts!,0):null,
    state:available.length===4?'available':available.length?'partial':'pending',reason:why||TBX_INVENTORY_PROJECTION_NOTICE};
}
