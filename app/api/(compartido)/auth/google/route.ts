import { NextResponse } from 'next/server';
import { createGoogleFlow, GOOGLE_FLOW_COOKIE_NAME, GOOGLE_FLOW_SECONDS } from '@/lib/compartido/auth';
import { applicationOrigin, googleAuthorizationUrl } from '@/lib/compartido/google-login';

export const runtime = 'nodejs';
export async function GET() {
  try {
    const { flow, cookie } = createGoogleFlow();
    const response = NextResponse.redirect(googleAuthorizationUrl(flow), 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.cookies.set(GOOGLE_FLOW_COOKIE_NAME, cookie, { httpOnly: true, sameSite: 'lax', secure: applicationOrigin().startsWith('https:'), path: '/', maxAge: GOOGLE_FLOW_SECONDS });
    return response;
  } catch {
    return NextResponse.redirect(new URL('/login?error=configuration', applicationOrigin()), 303);
  }
}
