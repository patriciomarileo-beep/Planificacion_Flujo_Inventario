import type { CompanyUser } from '@/lib/compartido/company-policy';
import type { NextRequest } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { hybridRealPlanService } from '@/lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service';

export const runtime='nodejs';
const authorize = async (request: Request) => {
  const access = await authorizeGtcRequest(request as NextRequest);
  return { user: access.user as CompanyUser | null, status: access.status };
};
// A real adapter is available, but the default configuration closes before any I/O.
export async function GET(request: NextRequest) { return hybridRealPlanService(authorize).GET(request); }
export async function POST(request: NextRequest) { return hybridRealPlanService(authorize).POST(request); }
