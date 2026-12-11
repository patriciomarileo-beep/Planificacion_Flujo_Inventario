import { inventoryApportion, inventoryMoney, inventoryUnits } from './inventory-distribution-money';

export interface ReceiptAllocationConstraints {
  mode: 'shadow-manual-receipts-v1';
  brand: string; className: string; year: 2026;
  snapshotRevision: string; commercialRevision: string;
  months: Array<{ month: number;
    types: Array<{ id: string; value: string; operationId: string }>;
    genders: Array<{ gender: string; value: string; operationId: string }>;
  }>;
}
export interface ReceiptPool { id: string; gender: string | null; ids: string[]; residual: bigint; target: bigint | null }
export interface ReceiptPoolRow { id: string; gender: string; ready: boolean }
const q = (s: string) => inventoryUnits(s, 9);
const assert = (test: unknown, reason: string) => { if (!test) throw Error(reason); };
/** Budget constraints only. Stock, needs and targets are still calculated by the existing joint engine. */
export function prepareReceiptPools(rows: ReceiptPoolRow[], budget: bigint,
  constraints: ReceiptAllocationConstraints['months'][number] | undefined, assigned: Map<string, bigint>): ReceiptPool[] {
  const types = constraints?.types ?? [], genders = constraints?.genders ?? [];
  assert(new Set(types.map(p => p.id)).size === types.length && new Set(genders.map(p => p.gender)).size === genders.length,
    'Objetivos de ingresos duplicados.');
  for (const p of types) {
    assert(rows.some(r => r.id === p.id && r.ready) && q(p.value) >= 0n, 'Asignación manual sin trayectoria financiera compatible.');
    assigned.set(p.id, q(p.value));
  }
  const fixed = new Set(types.map(p => p.id)), pools: ReceiptPool[] = [];
  let available = budget;
  for (const g of genders) {
    const selected = rows.filter(r => r.gender === g.gender), target = q(g.value);
    assert(selected.length && target >= 0n, 'Objetivo de Género sin universo compatible.');
    const held = types.filter(t => selected.some(r => r.id === t.id)).reduce((n, p) => n + q(p.value), 0n);
    assert(held <= target, 'Asignaciones de Tipo superan el objetivo reservado de Género.');
    pools.push({ id: JSON.stringify(['gender', g.gender]), gender: g.gender,
      ids: selected.filter(r => r.ready && !fixed.has(r.id)).map(r => r.id), residual: target - held, target });
    available -= target;
  }
  const outside = types.filter(t => !genders.some(g => rows.some(r => r.id === t.id && r.gender === g.gender)));
  available -= outside.reduce((n, p) => n + q(p.value), 0n);
  assert(available >= 0n, 'El presupuesto efectivo no cubre las reservas y asignaciones manuales.');
  pools.push({ id: 'unreserved', gender: null, ids: rows.filter(r => r.ready && !fixed.has(r.id)
    && !genders.some(g => g.gender === r.gender)).map(r => r.id), residual: available, target: null });
  return pools;
}
/** The same capped needs apportionment serves both the original and constrained paths. */
export function grantReceiptNeeds(pool: ReceiptPool, needs: Array<{ id: string; cost: bigint }>, assigned: Map<string, bigint>) {
  const selected = needs.filter(n => pool.ids.includes(n.id));
  const required = selected.reduce((n, p) => n + p.cost, 0n);
  if (required <= 0n || pool.residual <= 0n) return;
  const grant = pool.residual < required ? pool.residual : required, amounts = inventoryApportion(grant, selected);
  selected.forEach((n, i) => assigned.set(n.id, (assigned.get(n.id) ?? 0n) + amounts[i]));
  pool.residual -= grant;
}
export function receiptReservations(pools: ReceiptPool[], rows: ReceiptPoolRow[], assigned: Map<string, bigint>) {
  return pools.filter(p => p.gender !== null).map(p => {
    const received = rows.filter(r => r.gender === p.gender).reduce((n, r) => n + (assigned.get(r.id) ?? 0n), 0n);
    return { gender: p.gender!, target: inventoryMoney(p.target!, 9), assigned: inventoryMoney(received, 9),
      pending: inventoryMoney(p.residual, 9) };
  });
}
/** The same hard protection semantics, independent of a legacy snapshot or source wrapper. */
export function validateReceiptPoolProtections(month:number,budget:bigint,
  constraints:ReceiptAllocationConstraints['months'][number]|undefined,
  protections:readonly {month:number;scope:{kind:'general'|'gender'|'type';gender?:string;type?:string};target:string}[]) {
  for(const p of protections.filter(p=>p.month===month)){
    const held=p.scope.kind==='general'?inventoryMoney(budget,9):p.scope.kind==='gender'
      ?constraints?.genders.find(g=>g.gender===p.scope.gender)?.value
      :constraints?.types.find(t=>t.id===JSON.stringify([p.scope.gender,p.scope.type]))?.value;
    assert(held!==undefined&&q(held)===q(p.target),'La asignación o presupuesto protegido cambió; reparto rechazado atómicamente.');
  }
}
