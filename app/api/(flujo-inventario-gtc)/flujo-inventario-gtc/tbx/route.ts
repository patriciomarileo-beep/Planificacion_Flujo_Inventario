import { attachTbxAccountingSnapshot } from './accounting-snapshot';
import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { CompanyUser } from '@/lib/compartido/company-policy';
import { accessScope } from '@/lib/compartido/company-policy';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { BigQuery } from '@google-cloud/bigquery';
import { bigQueryOptions } from '@/lib/compartido/bigquery-auth';
import { inventoryValidationClient } from '@/lib/compartido/inventory-validation-budget';
import { TBX_COMMERCIAL_REFERENCE_CONTRACT, tbxLocalEnabled } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import { createTbxReader } from './reader';
import { createTbxGet } from './handler';
export const runtime='nodejs';
// The TBX allowance must never wrap corporate authentication or current-model readers.
const budgetFile=process.env.INVENTORY_VALIDATION_TBX_BUDGET_FILE;
const clients=globalThis as typeof globalThis&{__inventoryTbxReadersV1?:Map<string,ReturnType<typeof createTbxReader>>};
const readers=clients.__inventoryTbxReadersV1??=new Map();
// Reading the prior commercial year requires its own explicit approval.
const includeReference=process.env.V2_TBX_REFERENCE_DATA_READS_ENABLED==='true';
const key=JSON.stringify([process.env.GOOGLE_CLOUD_PROJECT,process.env.BIGQUERY_LOCATION,budgetFile,process.env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT,process.env.V2_TBX_DATA_READS_ENABLED,...(includeReference?[TBX_COMMERCIAL_REFERENCE_CONTRACT]:[])]);
const reader=readers.get(key)??createTbxReader(inventoryValidationClient(new BigQuery({...bigQueryOptions(),autoRetry:false,maxRetries:0}),budgetFile),process.env.BIGQUERY_LOCATION||'us-east4',{
  allowDataReads:()=>process.env.V2_TBX_DATA_READS_ENABLED==='true'&&Boolean(budgetFile),
  allowCommercialReferenceReads:()=>includeReference,
});
readers.set(key,reader);
const get=createTbxGet(request=>authorizeGtcRequest(request as NextRequest),
  user=>createHash('sha256').update(accessScope(user as CompanyUser)).digest('hex'),async(context,permissionScope,refresh)=>attachTbxAccountingSnapshot(await reader.read(context,permissionScope,refresh)),
  ()=>tbxLocalEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_TBX_LOCAL,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST));
export async function GET(request:NextRequest){return get(request);}
