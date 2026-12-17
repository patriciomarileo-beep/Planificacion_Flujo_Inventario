import type { NextRequest } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { hybridLocalStartup, hybridLocalNormalReads } from '@/lib/compartido/hybrid-local-mode';
import { hybridLocalCacheService, hybridLocalPublicError } from '@/lib/compartido/hybrid-local-service';
import { createHybridLocalGet } from './handler';
export const runtime = 'nodejs';
export async function GET(request: NextRequest) {
  const startup = hybridLocalStartup();
  return createHybridLocalGet({ enabled: () => startup !== null&&!hybridLocalNormalReads(), context: startup?.context,
    authorize: current => authorizeGtcRequest(current as NextRequest),
    read: (resource, params, user) => hybridLocalCacheService().read(resource, params, user),
    error: hybridLocalPublicError })(request);
}
