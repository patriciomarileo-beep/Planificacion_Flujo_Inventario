import type { NextRequest } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { inventoryBigQuery,inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createStockReader } from './reader';
import { createStockGet } from './handler';
export const runtime='nodejs';
const getStock=createStockGet(request=>authorizeGtcRequest(request),createStockReader(inventoryBigQuery,inventoryLocation));
export async function GET(request:NextRequest){return getStock(request);}
