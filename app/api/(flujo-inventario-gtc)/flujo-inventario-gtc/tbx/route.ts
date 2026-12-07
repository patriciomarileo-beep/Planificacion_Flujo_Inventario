import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { CompanyUser } from '@/lib/compartido/company-policy';
import { accessScope } from '@/lib/compartido/company-policy';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { inventoryBigQuery,inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { tbxLocalEnabled } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import { createTbxReader } from './reader';
import { createTbxGet } from './handler';
export const runtime='nodejs';
const reader=createTbxReader(inventoryBigQuery,inventoryLocation,{allowDataReads:()=>process.env.V2_TBX_DATA_READS_ENABLED==='true'&&Boolean(process.env.INVENTORY_VALIDATION_BUDGET_FILE&&process.env.INVENTORY_VALIDATION_TBX_BUDGET_FILE)});
const get=createTbxGet(request=>authorizeGtcRequest(request as NextRequest),
  user=>createHash('sha256').update(accessScope(user as CompanyUser)).digest('hex'),reader.read,
  ()=>tbxLocalEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_TBX_LOCAL,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST));
export async function GET(request:NextRequest){return get(request);}
