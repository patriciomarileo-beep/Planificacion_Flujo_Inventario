import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { accessScope } from '@/lib/compartido/company-policy';
export const runtime = 'nodejs';
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const headers = { 'Cache-Control': 'private, no-store' };
  return access.user ? NextResponse.json({ role: access.user.role, scope: accessScope(access.user) }, { headers })
    : NextResponse.json({ error: access.error }, { status: access.status, headers });
}
