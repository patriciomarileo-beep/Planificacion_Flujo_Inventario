import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { createSavedPlanDirectory } from '@/lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-directory';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import type { CompanyUser } from '@/lib/compartido/company-policy';
import type { NextRequest } from 'next/server';

export const runtime='nodejs';
const read=createSavedPlanDirectory({client:inventoryBigQuery,location:inventoryLocation,
  maximumBytesBilled:process.env.HYBRID_PLAN_DIRECTORY_MAXIMUM_BYTES_BILLED??'',
  enabled:()=>process.env.HYBRID_PLAN_DIRECTORY_ENABLED==='true'&&process.env.HYBRID_REAL_PERSISTENCE_READS_ENABLED==='true',
  authorize:async request=>{const access=await authorizeGtcRequest(request as NextRequest);return {user:access.user as CompanyUser|null,status:access.status};}});
// GET only. Configuration is closed by default; metadata and SQL require explicit authorization.
export async function GET(request:NextRequest){return read(request);}
