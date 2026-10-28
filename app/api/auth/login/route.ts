import { NextResponse } from 'next/server';

import { createSessionToken, isAllowedCompanyEmail, normalizeEmail, SESSION_COOKIE_NAME } from '@/lib/auth';

export const runtime = 'nodejs';

interface LoginBody {
  email?: string;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as LoginBody;
  const email = normalizeEmail(body.email ?? '');

  if (!email || !isAllowedCompanyEmail(email)) {
    return NextResponse.json(
      { error: 'Ingresa un correo corporativo @forus.cl.' },
      { status: 400 },
    );
  }

  const response = NextResponse.json({ ok: true, email });
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: createSessionToken(email),
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 8 * 60 * 60,
  });

  return response;
}
