import { withHybridFinancialRequest, hybridFinancialLoadActive } from '@/lib/compartido/hybrid-financial-load';
import type { NextRequest } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createGtcCatalogReader } from './reader';
import { createGtcOptionsGet } from './handler';

export const runtime = 'nodejs';
const readCatalog = createGtcCatalogReader(inventoryBigQuery, inventoryLocation, Date.now, hybridFinancialLoadActive);
const getOptions = createGtcOptionsGet(request =>
  authorizeGtcRequest(request), readCatalog);

async function readGet(request: NextRequest) { return getOptions(request); }

export async function GET(request: NextRequest) { return withHybridFinancialRequest(request, () => readGet(request)); }
