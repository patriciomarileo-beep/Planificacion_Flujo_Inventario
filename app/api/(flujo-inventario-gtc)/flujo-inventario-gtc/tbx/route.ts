import { attachTbxAccountingSnapshot } from './accounting-snapshot';
import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { CompanyUser } from '@/lib/compartido/company-policy';
import { accessScope } from '@/lib/compartido/company-policy';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { tbxLocalEnabled } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import { tbxReaderServices } from './service';
import { createTbxGet } from './handler';
export const runtime='nodejs';
const get=createTbxGet(request=>authorizeGtcRequest(request as NextRequest),
  user=>createHash('sha256').update(accessScope(user as CompanyUser)).digest('hex'),async(context,permissionScope,refresh)=>attachTbxAccountingSnapshot(await tbxReaderServices.read(context,permissionScope,refresh)),
  ()=>tbxLocalEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_TBX_LOCAL,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST));
export async function GET(request:NextRequest){return get(request);}
