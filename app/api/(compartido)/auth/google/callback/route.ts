import { NextRequest, NextResponse } from 'next/server';
import { createSessionToken, GOOGLE_FLOW_COOKIE_NAME, readGoogleFlow, SESSION_COOKIE_NAME, SESSION_SECONDS } from '@/lib/compartido/auth';
import { readCompanyAccess } from '@/lib/compartido/auth-service';
import { applicationOrigin, exchangeGoogleCode, GoogleLoginError } from '@/lib/compartido/google-login';
import { experimentalReturnPath } from '@/lib/compartido/experimental-return';

export const runtime = 'nodejs';
export async function GET(request: NextRequest) {
  const origin = applicationOrigin(), secure = origin.startsWith('https:');
  const options = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/' };
  const failure = (code: string,destination?:string) => {
    const safe=experimentalReturnPath(destination);
    const response = NextResponse.redirect(new URL('/login?error=' + code+(safe?'&returnTo='+encodeURIComponent(safe):''), origin), 303);
    response.headers.set('Cache-Control', 'no-store'); response.headers.set('Referrer-Policy', 'no-referrer');
    response.cookies.set(GOOGLE_FLOW_COOKIE_NAME, '', { ...options, maxAge: 0 });
    response.cookies.set(SESSION_COOKIE_NAME, '', { ...options, maxAge: 0 });
    return response;
  };
  const params = request.nextUrl.searchParams;
  const flow = readGoogleFlow(request.cookies.get(GOOGLE_FLOW_COOKIE_NAME)?.value, params.get('state'));
  if (!flow || params.getAll('state').length !== 1) return failure('invalid_callback');
  if (params.has('error')) return failure(flow.mode === 'silent' ? 'sso_required' : 'google_cancelled',flow.returnTo);
  const code = params.get('code');
  if (!code || code.length > 4096 || params.getAll('code').length !== 1) return failure('invalid_callback');
  try {
    const identity = await exchangeGoogleCode(code, flow);
    const user = await readCompanyAccess(identity.email, true);
    if (!user) return failure('access_denied');
    const response = NextResponse.redirect(new URL(experimentalReturnPath(flow.returnTo)??'/', origin), 303);
    response.headers.set('Cache-Control', 'no-store'); response.headers.set('Referrer-Policy', 'no-referrer');
    response.cookies.set(GOOGLE_FLOW_COOKIE_NAME, '', { ...options, maxAge: 0 });
    response.cookies.set(SESSION_COOKIE_NAME, createSessionToken({ ...identity, role: user.role }), { ...options, maxAge: SESSION_SECONDS });
    return response;
  } catch (error) {
    return failure(error instanceof GoogleLoginError ? error.code : 'verification_unavailable');
  }
}
