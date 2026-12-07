import { NextRequest, NextResponse } from 'next/server';
import { createGoogleFlow, GOOGLE_FLOW_COOKIE_NAME, GOOGLE_FLOW_SECONDS, SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { applicationOrigin, googleAuthorizationUrl } from '@/lib/compartido/google-login';
import { experimentalReturnPath } from '@/lib/compartido/experimental-return';

export const runtime = 'nodejs';
export async function GET(request: NextRequest) {
  const localRedirect = (path: string) => {
    const response = NextResponse.redirect(new URL(path, applicationOrigin()), 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  };
  try {
    const destination=request.nextUrl.searchParams.getAll('returnTo').length===1?experimentalReturnPath(request.nextUrl.searchParams.get('returnTo')):undefined;
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const access = await getSessionAccess(token);
    if (access.user) return localRedirect(destination??'/');
    if (access.status !== 401) return localRedirect('/login?error=' + (access.status === 403 ? 'access_denied' : 'verification_unavailable'));
    const mode = request.nextUrl.searchParams.get('mode') === 'silent' ? 'silent' : 'interactive';
    const { flow, cookie } = createGoogleFlow(undefined, mode, destination);
    const response = NextResponse.redirect(googleAuthorizationUrl(flow), 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.cookies.set(GOOGLE_FLOW_COOKIE_NAME, cookie, { httpOnly: true, sameSite: 'lax', secure: applicationOrigin().startsWith('https:'), path: '/', maxAge: GOOGLE_FLOW_SECONDS });
    return response;
  } catch {
    return localRedirect('/login?error=configuration');
  }
}
