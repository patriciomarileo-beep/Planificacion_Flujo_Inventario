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
