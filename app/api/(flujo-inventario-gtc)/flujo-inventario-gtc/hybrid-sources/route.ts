import { withHybridFinancialRequest } from '@/lib/compartido/hybrid-financial-load';
import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { CompanyUser } from '@/lib/compartido/company-policy';
import { accessScope } from '@/lib/compartido/company-policy';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { tbxReaderServices } from '../tbx/service';
import { inventoryBigQuery } from '@/lib/compartido/inventory-bigquery';
import { createHybridCachedInventoryReader } from './cached-reader';
import { createHybridInventoryGet } from './handler';
export const runtime='nodejs';
const reader=createHybridCachedInventoryReader(inventoryBigQuery,(context,permissions,refresh)=>tbxReaderServices.readInventory(context,permissions,refresh));
const get=createHybridInventoryGet(request=>authorizeGtcRequest(request as NextRequest),
  user=>createHash('sha256').update(accessScope(user as CompanyUser)).digest('hex'),reader.read,
  ()=>process.env.NODE_ENV==='development'||process.env.NEXT_PUBLIC_V2_SCENARIO_TEST==='true');
async function readGet(request:NextRequest){return get(request);}

export async function GET(request: NextRequest) { return withHybridFinancialRequest(request, () => readGet(request)); }
