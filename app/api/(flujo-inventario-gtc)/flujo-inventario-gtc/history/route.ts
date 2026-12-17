import { withHybridFinancialRequest, hybridFinancialLoadActive } from '@/lib/compartido/hybrid-financial-load';
import type { NextRequest } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createGtcHistoryReader } from './reader';
import { createGtcHistoryGet } from './handler';
import { createGtcAllocationReader } from './allocation-reader';

import { createSegmentReconstructionReader } from './segment-reader';
import { createObservedInventoryReader } from './observed-reader';

export const runtime = 'nodejs';
const read = createGtcHistoryReader(inventoryBigQuery, inventoryLocation);
const reconstruction=createSegmentReconstructionReader(inventoryBigQuery,inventoryLocation);
const observed=createObservedInventoryReader(inventoryBigQuery,inventoryLocation,Date.now,reconstruction.peekObservedSources,hybridFinancialLoadActive);
const getHistory = createGtcHistoryGet(request =>
  authorizeGtcRequest(request), read,
  createGtcAllocationReader(inventoryBigQuery, inventoryLocation),
  createGtcAllocationReader(inventoryBigQuery, inventoryLocation, undefined, true),
  reconstruction,observed);
async function readGet(request: NextRequest) { return getHistory(request); }

export async function GET(request: NextRequest) { return withHybridFinancialRequest(request, () => readGet(request)); }
