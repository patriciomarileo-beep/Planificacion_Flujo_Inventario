/** Experimental pure simulation. No production planning model imports this module. */
export type AllocationAmount = number | string | null;
export interface AllocationPeriod { year: number; month: number }
export interface OutflowContext {
  poolKey: string;
  scenarioKey: string;
  sourceRevision: string;
  unit: string;
}
export interface ConstrainedOutflowGroup {
  id: string;
  poolKey: string;
  opening: AllocationAmount;
  receipts: AllocationAmount;
  adjustments: AllocationAmount;
  /** Fraction in [0,1]; the whole original composition must sum exactly to one. */
  weight: AllocationAmount;
  /** Explicit business decision: this sibling may assume projected outflows in this pool. */
  eligible: boolean;
}
export interface ConstrainedOutflowInput {
  context: OutflowContext;
  period: AllocationPeriod;
  /** 0..9 fractional places in the chosen unit. Inputs are never silently rounded. */
  amountDecimals: number;
  totalOutflow: AllocationAmount;
  /** Evidence at the allocation detail, even when the parent aggregate is observed. */
  detailEvidence: 'projected' | 'observed' | 'unknown';
  groups: readonly ConstrainedOutflowGroup[];
}
export type ConstrainedOutflowStatus = 'feasible' | 'infeasible' | 'incomplete-data' | 'invalid-input' | 'blocked-continuity';
export interface AllocationIssue {
  code: string;
  category: 'data' | 'input' | 'feasibility' | 'restriction' | 'continuity';
  message: string;
  groupId?: string;
}
export interface AllocationFraction {
  /** Exact ratio of decimal amounts. Use this pair for auditing, not the display approximation. */
  numerator: string;
  denominator: string;
  approximate: number;
}
export interface ConstrainedOutflowRow {
  id: string;
  opening: string;
  receipts: string;
  adjustments: string;
  available: string;
  originalWeight: string;
  proposedOutflow: string;
  assignedOutflow: string;
  /** Assigned / requested; sums below one when some requested outflow remains unassigned. */
  effectiveWeight: AllocationFraction | null;
  /** Assigned / all assigned; describes only the mix actually assigned. */
  assignedMix: AllocationFraction | null;
  closing: string;
  /** Signed change from the original proposed allocation. */
  redistributedOutflow: string;
  eligible: boolean;
  restrictions: string[];
}
export interface ConstrainedOutflowResult {
  method: 'capped-proportional-v1';
  simulation: true;
  status: ConstrainedOutflowStatus;
  period: AllocationPeriod | null;
  context: OutflowContext | null;
  amountDecimals: number | null;
  requestedOutflow: string | null;
  assignedOutflow: string | null;
  unassignedOutflow: string | null;
  /** Sum of positive changes; not the sum of absolute changes (which double-counts transfers). */
  redistributedOutflow: string | null;
  eligibleCapacity: string | null;
  iterations: number;
  quantization: 'largest-remainder; ties by ordinal group id';
  groups: ConstrainedOutflowRow[];
  issues: AllocationIssue[];
}
type Parsed = { units: bigint } | { kind: 'data' | 'input'; code: string; reason: string };
type PreparedGroup = { input: ConstrainedOutflowGroup; opening: bigint; receipts: bigint; adjustments: bigint; available: bigint; weight: bigint };
const WEIGHT_DECIMALS = 15;
const WEIGHT_TOTAL = 10n ** BigInt(WEIGHT_DECIMALS);

/** Exact fixed-quantum parsing, including decimal/scientific number representations. */
function parseDecimal(value: AllocationAmount, decimals: number): Parsed {
  if (value === null || value === undefined) return {kind:'data',code:'MISSING_AMOUNT',reason:'Falta un importe; no se interpreta como cero.'};
  if (typeof value !== 'string' && typeof value !== 'number' || typeof value === 'number' && !Number.isFinite(value))
    return {kind:'input',code:'INVALID_AMOUNT',reason:'Importe no finito o de tipo inválido.'};
  if (typeof value==='number' && Math.abs(value)>Number.MAX_SAFE_INTEGER) return {kind:'input',code:'UNSAFE_NUMBER',reason:'Para importes grandes utiliza un decimal en texto; no se acepta un número potencialmente redondeado.'};
  const raw = String(value).trim();
  if (!raw) return {kind:'data',code:'MISSING_AMOUNT',reason:'Importe vacío; no se interpreta como cero.'};
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match || raw.length > 120) return {kind:'input',code:'INVALID_AMOUNT',reason:'Se requiere un decimal sin separadores de miles.'};
  const exponent = Number(match[4] ?? 0);
  if (!Number.isInteger(exponent) || Math.abs(exponent)>100) return {kind:'input',code:'AMOUNT_RANGE',reason:'Exponente fuera del rango numérico admitido.'};
  const fraction = match[3] ?? '', digits = (match[2]+fraction).replace(/^0+/,'') || '0';
  const shift = exponent-fraction.length+decimals;
  let units = BigInt(digits);
  if (units===0n) return {units:0n};
  if (shift >= 0) units *= 10n ** BigInt(shift);
  else {
    const divisor = 10n ** BigInt(-shift);
    if (units%divisor!==0n) return {kind:'input',code:'EXCESS_PRECISION',reason:'El importe no es múltiplo de la precisión declarada; no se redondea.'};
    units /= divisor;
  }
  if (units.toString().length>38+decimals) return {kind:'input',code:'AMOUNT_RANGE',reason:'Importe fuera del rango admitido de 38 dígitos enteros.'};
  return {units:match[1]==='-'?-units:units};
}
function formatUnits(units: bigint, decimals: number): string {
  const sign=units<0n?'-':'', raw=(units<0n?-units:units).toString().padStart(decimals+1,'0');
  if (!decimals) return sign+raw;
  const tail=raw.slice(-decimals).replace(/0+$/,'');
  return sign+raw.slice(0,-decimals)+(tail?'.'+tail:'');
}
function fraction(numerator: bigint, denominator: bigint, decimals: number): AllocationFraction | null {
  if (denominator===0n) return null;
  return {numerator:formatUnits(numerator,decimals),denominator:formatUnits(denominator,decimals),
    approximate:Number(numerator*WEIGHT_TOTAL/denominator)/Number(WEIGHT_TOTAL)};
}
function emptyResult(input: ConstrainedOutflowInput, status: ConstrainedOutflowStatus, issues: AllocationIssue[]): ConstrainedOutflowResult {
  const context=input?.context;
  const validContext=context && ['poolKey','scenarioKey','sourceRevision','unit'].every(k=>typeof context[k as keyof OutflowContext]==='string'&&context[k as keyof OutflowContext].trim());
  const period=input?.period;
  const validPeriod=period && Number.isInteger(period.year)&&period.year>=1&&period.year<=9999&&Number.isInteger(period.month)&&period.month>=1&&period.month<=12;
  const decimals=Number.isInteger(input?.amountDecimals)&&input.amountDecimals>=0&&input.amountDecimals<=9?input.amountDecimals:null;
  const total=decimals===null?null:parseDecimal(input.totalOutflow,decimals);
  return {method:'capped-proportional-v1',simulation:true,status,period:validPeriod?{year:period.year,month:period.month}:null,context:validContext?{poolKey:context.poolKey,scenarioKey:context.scenarioKey,sourceRevision:context.sourceRevision,unit:context.unit}:null,
    amountDecimals:decimals,requestedOutflow:total&&'units' in total&&total.units>=0n?formatUnits(total.units,decimals!):null,
    assignedOutflow:null,unassignedOutflow:null,redistributedOutflow:null,eligibleCapacity:null,iterations:0,
    quantization:'largest-remainder; ties by ordinal group id',groups:[],issues};
}
function contextValid(context: OutflowContext): boolean {
  return Boolean(context && ['poolKey','scenarioKey','sourceRevision','unit'].every(k=>{
    const value=context[k as keyof OutflowContext];return typeof value==='string'&&value.trim().length>0;
  }));
}
/** Hamilton apportionment at the declared monetary quantum. No monetary residue is discarded. */
function apportion(total: bigint, rows: readonly PreparedGroup[]): bigint[] {
  const denominator=rows.reduce((s,r)=>s+r.weight,0n);
  if (!denominator) return rows.map(()=>0n);
  const portions=rows.map((r,index)=>({index,id:r.input.id,value:total*r.weight/denominator,remainder:total*r.weight%denominator}));
  let remaining=total-portions.reduce((s,p)=>s+p.value,0n);
  const order=[...portions].sort((a,b)=>a.remainder===b.remainder
    ? a.id<b.id?-1:a.id>b.id?1:0 : a.remainder>b.remainder?-1:1);
  for (const portion of order) {
    if (remaining===0n) break;
    portion.value++;remaining--;
  }
  return portions.map(p=>p.value);
}
export function distributeConstrainedOutflow(input: ConstrainedOutflowInput): ConstrainedOutflowResult {
  const issues: AllocationIssue[]=[];
  const issue=(code:string,category:AllocationIssue['category'],message:string,groupId?:string)=>issues.push({code,category,message,...(groupId?{groupId}:{})});
  if (!input || typeof input!=='object') return emptyResult(input,'invalid-input',[{code:'INVALID_REQUEST',category:'input',message:'Solicitud no válida.'}]);
  if (!contextValid(input.context)) issue('MISSING_CONTEXT','data','Se requiere pool, escenario, revisión de fuentes y unidad.');
  if (!input.period || !Number.isInteger(input.period.year)||input.period.year<1||input.period.year>9999
    ||!Number.isInteger(input.period.month)||input.period.month<1||input.period.month>12) issue('INVALID_PERIOD','input','Período mensual inválido.');
  const validPrecision=Number.isInteger(input.amountDecimals)&&input.amountDecimals>=0&&input.amountDecimals<=9;
  if (!validPrecision) issue('INVALID_PRECISION','input','La precisión monetaria debe estar entre 0 y 9.');
  if (input.detailEvidence==='observed') issue('OBSERVED_OUTFLOW','input','No se redistribuyen salidas observadas al nivel de detalle.');
  else if (input.detailEvidence!=='projected') issue('MISSING_PROVENANCE','data','Se requiere procedencia proyectada explícita al nivel de detalle; no se decide por el mes.');
  if (!Array.isArray(input.groups as unknown)||input.groups.length===0) issue('MISSING_GROUPS','data','Falta el universo de grupos hermanos.');
  if (!validPrecision || !Array.isArray(input.groups as unknown)) return emptyResult(input,issues.some(i=>i.category==='input')?'invalid-input':'incomplete-data',issues);
  const total=parseDecimal(input.totalOutflow,input.amountDecimals);
  if (!('units' in total)) issue(total.code,total.kind,total.reason);
  else if (total.units<0n) issue('NEGATIVE_TARGET','input','La salida total a distribuir no puede ser negativa.');
  const prepared: PreparedGroup[]=[], ids=new Set<string>();
  for (const g of input.groups) {
    if (!g||typeof g!=='object'||typeof g.id!=='string'||!g.id.trim()||g.id!==g.id.trim()||ids.has(g.id)) {
      issue('INVALID_GROUP_ID','input','Identificador de grupo vacío, ambiguo o repetido.');continue;
    }
    ids.add(g.id);
    if (typeof g.poolKey!=='string'||!g.poolKey.trim()) issue('MISSING_GROUP_POOL','data','Falta el total compatible del grupo.',g.id);
    else if (contextValid(input.context)&&g.poolKey!==input.context.poolKey) issue('INCOMPATIBLE_POOL','input','El grupo no pertenece al mismo total compatible.',g.id);
    if (typeof g.eligible!=='boolean') issue('MISSING_ELIGIBILITY','data','Se requiere elegibilidad comercial explícita.',g.id);
    const opening=parseDecimal(g.opening,input.amountDecimals),receipts=parseDecimal(g.receipts,input.amountDecimals),
      adjustments=parseDecimal(g.adjustments,input.amountDecimals),weight=parseDecimal(g.weight,WEIGHT_DECIMALS);
    for (const [name,value] of [['opening',opening],['receipts',receipts],['adjustments',adjustments],['weight',weight]] as const)
      if (!('units' in value)) issue(value.code,value.kind,name+': '+value.reason,g.id);
    if ('units' in weight && (weight.units<0n||weight.units>WEIGHT_TOTAL)) issue('INVALID_WEIGHT','input','Ponderación fuera de 0–1.',g.id);
    if ('units' in opening&&'units' in receipts&&'units' in adjustments&&'units' in weight)
      prepared.push({input:g,opening:opening.units,receipts:receipts.units,adjustments:adjustments.units,
        available:opening.units+receipts.units+adjustments.units,weight:weight.units});
  }
  if (prepared.length>0&&prepared.length===input.groups.length&&prepared.reduce((s,r)=>s+r.weight,0n)!==WEIGHT_TOTAL)
    issue('WEIGHTS_NOT_ONE','input','La composición original completa debe sumar exactamente 1; no se normalizan porcentajes incompletos.');
  if (issues.length || !('units' in total)) return emptyResult(input,issues.some(i=>i.category==='input')?'invalid-input':'incomplete-data',issues);
  const requested=(total as {units:bigint}).units, decimals=input.amountDecimals;
  const proposed=apportion(requested,prepared), assigned=prepared.map(()=>0n);
  const eligibleCapacity=prepared.filter(r=>r.input.eligible&&r.weight>0n&&r.available>0n).reduce((s,r)=>s+r.available,0n);
  const negative=prepared.filter(r=>r.available<0n);
  for (const r of negative) issue('NEGATIVE_AVAILABILITY','feasibility','Apertura + ingresos + ajustes es negativo. No se recorta a cero ni se inventa un movimiento.',r.input.id);
  let remaining=requested,iterations=0;
  // Negative availability cannot be repaired by assigning nonnegative outflows: do not allocate this frame.
  if (!negative.length) {
    let active=prepared.map((r,index)=>index).filter(i=>prepared[i].input.eligible&&prepared[i].weight>0n&&prepared[i].available>0n);
    while (remaining>0n&&active.length>0) {
      iterations++;
      const denominator=active.reduce((s,i)=>s+prepared[i].weight,0n);
      const saturated=active.filter(i=>prepared[i].available*denominator<=remaining*prepared[i].weight);
      if (saturated.length) {
        for (const i of saturated) {assigned[i]=prepared[i].available;remaining-=assigned[i];}
        const saturatedSet=new Set(saturated);
        active=active.filter(i=>!saturatedSet.has(i));
      } else {
        const parts=apportion(remaining,active.map(i=>prepared[i]));
        active.forEach((i,index)=>{assigned[i]=parts[index];});
        remaining=0n;
      }
    }
  }
  if (remaining>0n) issue('UNASSIGNED_OUTFLOW','feasibility','Hay salida prevista sin asignar; no se reduce el forecast de origen.');
  const assignedTotal=requested-remaining;
  const groups=prepared.map((r,i):ConstrainedOutflowRow=>{
    const restrictions:string[]=[];
    if (!r.input.eligible) restrictions.push('INELIGIBLE_GROUP');
    if (r.weight===0n) restrictions.push('ZERO_WEIGHT_NOT_REDISTRIBUTED');
    if (r.available===0n) restrictions.push('NO_AVAILABLE_STOCK');
    if (r.available<0n) restrictions.push('NEGATIVE_AVAILABILITY');
    if (r.available>=0n&&assigned[i]===r.available&&r.input.eligible&&r.weight>0n) restrictions.push('CAPACITY_REACHED');
    if (negative.length) restrictions.push('FRAME_NOT_ALLOCATED');
    const delta=assigned[i]-proposed[i];
    return {id:r.input.id,opening:formatUnits(r.opening,decimals),receipts:formatUnits(r.receipts,decimals),
      adjustments:formatUnits(r.adjustments,decimals),available:formatUnits(r.available,decimals),
      originalWeight:formatUnits(r.weight,WEIGHT_DECIMALS),proposedOutflow:formatUnits(proposed[i],decimals),
      assignedOutflow:formatUnits(assigned[i],decimals),effectiveWeight:fraction(assigned[i],requested,decimals),
      assignedMix:fraction(assigned[i],assignedTotal,decimals),closing:formatUnits(r.available-assigned[i],decimals),
      redistributedOutflow:formatUnits(delta,decimals),eligible:r.input.eligible,restrictions};
  });
  const redistributed=assigned.reduce((s,v,i)=>s+(v>proposed[i]?v-proposed[i]:0n),0n);
  return {...emptyResult(input,negative.length||remaining>0n?'infeasible':'feasible',issues),
    assignedOutflow:formatUnits(assignedTotal,decimals),unassignedOutflow:formatUnits(remaining,decimals),
    redistributedOutflow:formatUnits(redistributed,decimals),eligibleCapacity:formatUnits(eligibleCapacity,decimals),iterations,groups};
}
export interface OutflowSequenceMonth {
  input: ConstrainedOutflowInput;
  openingSource: 'provided' | 'previous-closing';
}
export interface OutflowSequenceMonthResult {
  openingSource: OutflowSequenceMonth['openingSource'];
  carriedFrom: AllocationPeriod | null;
  result: ConstrainedOutflowResult;
}
export interface OutflowSequenceResult {
  status: ConstrainedOutflowStatus;
  months: OutflowSequenceMonthResult[];
  issues: AllocationIssue[];
}
/** Continuous simulation only. It neither reanchors nor carries unresolved projected demand. */
export function simulateConstrainedOutflowSequence(months: readonly OutflowSequenceMonth[]): OutflowSequenceResult {
  if (!Array.isArray(months as unknown)||!months.length) return {status:'invalid-input',months:[],issues:[{code:'EMPTY_SEQUENCE',category:'input',message:'Faltan períodos de simulación.'}]};
  const results: OutflowSequenceMonthResult[]=[];
  let firstFailure: ConstrainedOutflowStatus | null=null;
  for (const month of months) {
    const input=month?.input,previous=results[results.length-1]?.result;
    let result: ConstrainedOutflowResult | null=null,carriedFrom: AllocationPeriod | null=null;
    const reject=(code:string,message:string)=>emptyResult(input,'invalid-input',[{code,category:'continuity',message}]);
    if (firstFailure) result=emptyResult(input,'blocked-continuity',[{code:'PREVIOUS_PERIOD_UNRESOLVED',category:'continuity',message:'El período anterior no es factible; no se atraviesa la interrupción.'}]);
    else if (!month||!input||!['provided','previous-closing'].includes(month.openingSource)) result=reject('INVALID_OPENING_SOURCE','Origen de apertura no definido.');
    else if (!previous&&month.openingSource==='previous-closing') result=reject('NO_PREVIOUS_CLOSING','No existe un cierre anterior para iniciar la secuencia.');
    else if (previous) {
      const contextMatches=contextValid(input.context)&&previous.context
        &&(['poolKey','scenarioKey','sourceRevision','unit'] as const).every(k=>input.context[k]===previous.context![k])
        &&input.amountDecimals===previous.amountDecimals;
      const periodMatches=input.period&&previous.period&&Number.isInteger(input.period.year)&&Number.isInteger(input.period.month)
        &&input.period.month>=1&&input.period.month<=12&&input.period.year*12+input.period.month===previous.period.year*12+previous.period.month+1;
      const previousIds=new Set(previous.groups.map(g=>g.id));
      const groupMatches=Array.isArray(input.groups as unknown)&&input.groups.length===previousIds.size
        &&new Set(input.groups.map(g=>g?.id)).size===previousIds.size&&input.groups.every(g=>g&&previousIds.has(g.id));
      if (!contextMatches) result=reject('INCOMPATIBLE_CONTINUITY','Cambio de total, escenario, revisión de fuentes, unidad o precisión.');
      else if (!periodMatches) result=reject('PERIOD_GAP','Los períodos deben ser consecutivos; no se inventan movimientos de un mes omitido.');
      else if (!groupMatches) result=reject('GROUP_UNIVERSE_CHANGED','El universo de grupos no coincide con el cierre anterior.');
      else if (month.openingSource==='previous-closing') {
        if (input.groups.some(g=>g.opening!==null)) result=reject('CARRY_OVERRIDES_OPENING','La continuidad debe solicitarse con aperturas null; no sobrescribe importes explícitos.');
        else {
          const openings=new Map(previous.groups.map(g=>[g.id,g.closing]));
          const carried={...input,groups:input.groups.map(g=>({...g,opening:openings.get(g.id)!}))};
          result=distributeConstrainedOutflow(carried);carriedFrom=previous.period;
        }
      } else {
        const mismatch=input.groups.some(g=>{
          const value=parseDecimal(g.opening,input.amountDecimals),closing=parseDecimal(previous.groups.find(p=>p.id===g.id)!.closing,input.amountDecimals);
          return 'units' in value&&'units' in closing&&value.units!==closing.units;
        });
        if (mismatch) result=reject('OPENING_DISCONTINUITY','La apertura explícita no coincide con el cierre anterior. No se reancla automáticamente.');
      }
    }
    result??=distributeConstrainedOutflow(input);
    results.push({openingSource:month?.openingSource,carriedFrom,result});
    if (!firstFailure&&result.status!=='feasible') firstFailure=result.status;
  }
  return {status:firstFailure??'feasible',months:results,issues:results.flatMap(r=>r.result.issues)};
}
