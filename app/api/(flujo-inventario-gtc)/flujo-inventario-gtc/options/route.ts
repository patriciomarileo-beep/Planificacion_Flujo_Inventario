import type { NextRequest } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createGtcCatalogReader } from './reader';
import { createGtcOptionsGet } from './handler';

export const runtime = 'nodejs';
const readCatalog = createGtcCatalogReader(inventoryBigQuery, inventoryLocation);
const getOptions = createGtcOptionsGet(request =>
  authorizeGtcRequest(request), readCatalog);

export async function GET(request: NextRequest) { return getOptions(request); }
