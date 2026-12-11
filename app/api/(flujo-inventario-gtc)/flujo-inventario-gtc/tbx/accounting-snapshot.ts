import { createHash } from 'node:crypto';
import { createInventoryDiskStore } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { compatibleTbxAccountingSnapshot, tbxAccountingCacheKey, tbxAccountingSnapshotPayload } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-accounting';
import type { PlanningTbxBundle } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import type { TbxAccountingRoyaltySnapshot } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-accounting';
import type { InventoryResponseStore } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-source-cache';
export const TBX_ACCOUNTING_CACHE_NAMESPACE='tbx-accounting-royalty-v1';
/** Called only after the existing TBX authorization and parent read. Never queries BigQuery. */
export async function attachTbxAccountingSnapshot(bundle:PlanningTbxBundle,store:Pick<InventoryResponseStore,'get'>=createInventoryDiskStore(TBX_ACCOUNTING_CACHE_NAMESPACE)):Promise<PlanningTbxBundle>{
  try{
    const saved=await store.get(tbxAccountingCacheKey(bundle.context));
    if(!saved)return bundle;
    const body=saved.body as unknown as TbxAccountingRoyaltySnapshot;
    const digest=createHash('sha256').update(JSON.stringify(tbxAccountingSnapshotPayload(body))).digest('hex');
    if(saved.version!==body.cacheVersion||digest!==body.cacheVersion||!compatibleTbxAccountingSnapshot(body,bundle))return bundle;
    // Read-only presentation data stays outside the applied/draft financial identity.
    return {...bundle,accountingRoyalty:body};
  }catch{return bundle;}
}
