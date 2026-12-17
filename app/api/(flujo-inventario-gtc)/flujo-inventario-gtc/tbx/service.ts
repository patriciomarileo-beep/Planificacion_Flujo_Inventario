import { BigQuery } from '@google-cloud/bigquery';
import { bigQueryOptions } from '../../../../../lib/compartido/bigquery-auth';
import { inventoryValidationClient, inventoryValidationSplitClient, InventoryValidationBudgetError } from '../../../../../lib/compartido/inventory-validation-budget';
import { createTbxReader } from './reader';
import { hybridFinancialLoadActive, hybridFinancialBudgetActive, hybridFinancialClient } from '../../../../../lib/compartido/hybrid-financial-load';
import type { TbxContext } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
/** Share only verified original responses under identical SQL/parameters/permissions, never financial state. */
export function createTbxReaderServices(factory:typeof createTbxReader=createTbxReader){
  const readers=new Map<string,ReturnType<typeof createTbxReader>>();
  const requests=new Map<string,Promise<unknown>>();
  async function serialized<T>(context:TbxContext,permissions:string,load:()=>Promise<T>):Promise<T>{
    const key=JSON.stringify([process.env.GOOGLE_CLOUD_PROJECT,process.env.BIGQUERY_LOCATION,process.env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT,context,permissions]);
    const previous=requests.get(key);
    const task=(async()=>{if(previous)await previous.catch(()=>undefined);return load();})();requests.set(key,task);
    try{return await task;}finally{if(requests.get(key)===task)requests.delete(key);}
  }
  const service={get(model:'tbx'|'hybrid'){
    const budgetFile=process.env[model==='hybrid'?'INVENTORY_VALIDATION_HYBRID_BUDGET_FILE':'INVENTORY_VALIDATION_TBX_BUDGET_FILE'];
    const includeReference=model==='tbx'&&process.env.V2_TBX_REFERENCE_DATA_READS_ENABLED==='true';
    const enabled=process.env[model==='hybrid'?'V2_HYBRID_INVENTORY_DATA_READS_ENABLED':'V2_TBX_DATA_READS_ENABLED']==='true';
    if(model==='hybrid'&&budgetFile&&[process.env.INVENTORY_VALIDATION_BUDGET_FILE,process.env.INVENTORY_VALIDATION_TBX_BUDGET_FILE].includes(budgetFile))
      throw new InventoryValidationBudgetError('El control de lecturas hibridas requiere un presupuesto independiente.','budget');
    const generic=model==='hybrid'&&hybridFinancialLoadActive();
    const standard=model==='hybrid'&&!generic&&!budgetFile;
    const transport=[process.env.GOOGLE_CLOUD_PROJECT,process.env.BIGQUERY_LOCATION,process.env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT];
    const group=JSON.stringify(transport),key=JSON.stringify([group,model,generic?'context-policy-v1':budgetFile,enabled,includeReference]);
    const held=readers.get(key);if(held)return held;
    const raw=new BigQuery({...bigQueryOptions(),retryOptions:{autoRetry:false,maxRetries:0}});
    const reader=factory(generic?hybridFinancialClient(raw):standard?inventoryValidationSplitClient(raw,process.env.INVENTORY_VALIDATION_BUDGET_FILE,''):inventoryValidationClient(raw,budgetFile||''),process.env.BIGQUERY_LOCATION||'us-east4',{
      allowDataReads:()=>enabled&&(standard||(generic?hybridFinancialBudgetActive():Boolean(budgetFile))),allowCommercialReferenceReads:()=>includeReference,
      reuseOriginals:(context,permission)=>[...readers.entries()].filter(([other])=>JSON.parse(other)[0]===group&&other!==key).flatMap(([,r])=>r.peekOriginals(context,permission)),
    });readers.set(key,reader);return reader;
  },readInventory(context:TbxContext,permissions:string,refresh=false){return serialized(context,permissions,()=>service.get('hybrid').readInventory(context,permissions,refresh));},
    read(context:TbxContext,permissions:string,refresh=false){return serialized(context,permissions,()=>service.get('tbx').read(context,permissions,refresh));}};
  return service;
}
const state=globalThis as typeof globalThis&{__inventoryTbxSourcesV2?:ReturnType<typeof createTbxReaderServices>};
export const tbxReaderServices=state.__inventoryTbxSourcesV2??=createTbxReaderServices();
