import type { NextRequest } from 'next/server';
import { GET as readGet } from '@/app/api/(flujo-inventario)/(compartido)/inventory-history/options/route';
import { withHybridFinancialRequest } from '@/lib/compartido/hybrid-financial-load';
export const runtime = 'nodejs';
export async function GET(request: NextRequest) { return withHybridFinancialRequest(request, () => readGet(request)); }
