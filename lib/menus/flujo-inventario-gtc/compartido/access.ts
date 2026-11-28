import type { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { createGtcRequestAuthorizer } from './access-policy';

export const authorizeGtcRequest = createGtcRequestAuthorizer(request =>
  getSessionAccess((request as NextRequest).cookies.get(SESSION_COOKIE_NAME)?.value,
    request.headers.get('x-goog-iap-jwt-assertion')));
