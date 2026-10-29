import { BigQuery } from '@google-cloud/bigquery';
import { NextRequest, NextResponse } from 'next/server';
import { readSessionEmail, SESSION_COOKIE_NAME } from '@/lib/auth';
import { parseBudgetFilters } from '@/lib/inventory-budget';
import { BudgetReadError, createBudgetReader } from './reader';

export const runtime = 'nodejs';
const bigquery = new BigQuery({ projectId: process.env.GOOGLE_CLOUD_PROJECT || 'forus-analitica-test-datalake' });
const readBudget = createBudgetReader(bigquery, process.env.BIGQUERY_LOCATION || 'us-east4');
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest) {
  if (!readSessionEmail(request.cookies.get(SESSION_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: 'Sesión no autorizada.' }, { status: 401, headers });
  }
  const filters = parseBudgetFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Se requiere marca y clase individuales y año 2027.' }, { status: 400, headers });
  try {
    return NextResponse.json(await readBudget(filters.brand, filters.className), { headers });
  } catch (error) {
    if (error instanceof BudgetReadError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    console.error('Inventory budget read error:', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'No se pudo consultar el estimado Toolbox. Revisa credenciales y permisos; no se sustituyeron sus valores.' }, { status: 503, headers });
  }
}
