import { inventoryApportion, inventoryMoney } from './inventory-distribution-money';
import { scenarioAssert } from './planning-scenario-model';
/** Existing GT-then-cell monetary distribution, shared by actual Businesses and direct TBX Types. */
export function allocateScenarioCostChange(rows:readonly {id:string;weightId?:string;groupId:string;weight:bigint;sales:number;cost:number}[],
  delta:bigint,directCost:boolean) {
  const ids=[...new Set(rows.map(c=>c.groupId))].sort();
  const weights=ids.map(id=>({id,cost:rows.filter(c=>c.groupId===id).reduce((n,c)=>n+c.weight,0n)}));
  scenarioAssert(weights.reduce((n,p)=>n+p.cost,0n)>0n,'zero-denominator','Base comercial libre cero.');
  const changes=inventoryApportion(delta,weights);
  return ids.flatMap((groupId,index)=>{
    const selected=rows.filter(c=>c.groupId===groupId);
    const parts=inventoryApportion(changes[index],selected.map(c=>({id:c.weightId??c.id,cost:c.weight})));
    return selected.map((c,i)=>{
      const cost=c.cost+Number(inventoryMoney(parts[i],9));
      scenarioAssert(Number.isFinite(cost)&&cost>=0,'negative-cost','El objetivo exigiría costos negativos; no se satura ni compensa.');
      scenarioAssert(directCost||cost<=c.sales||c.cost>c.sales&&cost<=c.cost,'signed-margin-policy','El reparto introduciría o agravaría una pérdida sin política aprobada.');
      return {id:c.id,cost};
    });
  });
}
