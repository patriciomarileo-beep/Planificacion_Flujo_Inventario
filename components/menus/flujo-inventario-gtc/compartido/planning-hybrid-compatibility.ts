import { inventoryUnits } from './inventory-distribution-money';
import type { TbxContext, TbxRawRow } from './planning-tbx-model';

/** Approved pilot exceptions are evidence for this context only, never a calendar-wide rule. */
export function hybridPilotPolicy(context:TbxContext,month:number) {
  const pilot=context.brand==='CATERPILLAR'&&context.className==='CALZADO'&&context.year===2026;
  return {originalOnly:pilot&&[4,7,8,9].includes(month),scale:pilot&&[7,8].includes(month),
    materialityClp:pilot&&[1,2,5].includes(month)?11:0};
}

/** Diagnostic suspicion only. Never approves a value, changes a limit or rescales an amount. */
export function possibleHybridScale(amount:bigint,control:bigint,complete=true):boolean {
  return amount>0n&&control>0n&&(amount>=control*100n||complete&&amount*100n<=control);
}

export function hybridReceiptEvidence(rows:readonly TbxRawRow[]) {
  let amount=0n,known=0,nulls=0,records=0,invalid=false;
  for(const row of rows){
    const count=Number(row.source_rows),valid=Number(row.known_cost_rows),missing=Number(row.null_cost_rows);
    if(![count,valid,missing].every(Number.isSafeInteger)||count<1||valid<0||missing<0||valid+missing!==count){invalid=true;continue;}
    records+=count;known+=valid;nulls+=missing;
    if(row.receipts_original_unit===null){if(valid)invalid=true;continue;}
    try{if(!valid)invalid=true;amount+=inventoryUnits(row.receipts_original_unit,3);}catch{invalid=true;}
  }
  return {amount,records,known,nulls,invalid,absent:rows.length===0,backedZero:rows.length>0&&!invalid&&nulls===0&&known>0&&amount===0n};
}

/** Shared receipt evidence, without changing General or assuming missing groups are zero. */
export function hybridReceiptMonth(context:TbxContext,month:number,rows:readonly TbxRawRow[],groups:readonly {id:string}[],control?:bigint){
  const evidence=hybridReceiptEvidence(rows),policy=hybridPilotPolicy(context,month),direct=new Map<string,bigint>();
  let reason='',complete=true,availability:import('./planning-hybrid-inventory-sources').HybridAvailabilityState=
    evidence.absent?'absent':evidence.invalid?'incompatible':!evidence.known?'null':evidence.nulls?'partial':'available';
  if(policy.originalOnly)reason=policy.scale?'Escala incompatible del piloto aprobado: método original conservado.':'Excepción del piloto aprobado: método original conservado en este mes.';
  else if(!rows.length)reason='Sin registros directos; método original, no cero observado.';
  if(evidence.invalid){complete=false;reason||='Conteos o precision monetaria incompatibles; metodo original conservado.';}
  for(const row of rows){
    const id=JSON.stringify([row.GENERO_NAME,row.TIPO_NAME]);
    if(!groups.some(g=>g.id===id)){complete=false;reason||='Existe un Tipo sin correspondencia compatible.';continue;}
    if(row.receipts_original_unit===null||Number(row.known_cost_rows)!==Number(row.source_rows)||Number(row.null_cost_rows)!==0){complete=false;reason||='Ingresos nulos o incompletos; método original.';continue;}
    try{const amount=inventoryUnits(row.receipts_original_unit,3);
      if(amount<0n){complete=false;reason||='Retorno directo conservado como evidencia; no compatible con los límites de este reparto.';continue;}
      direct.set(id,(direct.get(id)??0n)+amount);
    }catch{complete=false;reason||='Importe o precisión directa incompatible; no se corrige ni redondea.';}
  }
  const sum=[...direct.values()].reduce((n,v)=>n+v,0n);
  if(evidence.known>0&&!evidence.invalid&&evidence.nulls===0&&(policy.scale||control!==undefined&&complete&&possibleHybridScale(sum,control,groups.every(g=>direct.has(g.id))))){
    availability='possible-scale';reason||='Posible diferencia de unidad/escala con el control original; sin corregir importes, método original conservado.';
  }
  return {evidence,policy,direct,sum,reason,complete,availability};
}
