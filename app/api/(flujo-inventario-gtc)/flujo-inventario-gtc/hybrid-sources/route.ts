import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { NextRequest } from 'next/server';
import type { CompanyUser } from '@/lib/compartido/company-policy';
import { accessScope } from '@/lib/compartido/company-policy';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import type { InventoryValidationState } from '@/lib/compartido/inventory-validation-budget';
import { createHybridInventorySourceReader, HybridInventorySourceError } from './reader';
import { createHybridInventoryGet } from './handler';
export const runtime='nodejs';
const reader=createHybridInventorySourceReader(async()=>{
  const file=process.env.INVENTORY_VALIDATION_TBX_BUDGET_FILE;
  if(!file)throw new HybridInventorySourceError('No está configurado el registro de resultados originales TBX guardados.',424);
  return JSON.parse(await readFile(file,'utf8')) as InventoryValidationState;
});
const get=createHybridInventoryGet(request=>authorizeGtcRequest(request as NextRequest),
  user=>createHash('sha256').update(accessScope(user as CompanyUser)).digest('hex'),reader.read,
  ()=>process.env.NODE_ENV==='development'||process.env.NEXT_PUBLIC_V2_SCENARIO_TEST==='true');
export async function GET(request:NextRequest){return get(request);}
