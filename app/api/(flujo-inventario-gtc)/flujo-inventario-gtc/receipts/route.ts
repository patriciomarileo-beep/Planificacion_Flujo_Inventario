import type { NextRequest } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createReceiptReader, createReceiptCompositionReader } from './reader';
import { createReceiptGet } from './handler';

export const runtime = 'nodejs';
const getReceipts = createReceiptGet(request => authorizeGtcRequest(request),
  createReceiptReader(inventoryBigQuery, inventoryLocation), createReceiptCompositionReader(inventoryBigQuery, inventoryLocation));
export async function GET(request: NextRequest) { return getReceipts(request); }
