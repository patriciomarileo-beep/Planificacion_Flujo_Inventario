import { createHash } from 'node:crypto';
import { accessScope, canAccessBrand } from '@/lib/compartido/company-policy';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { DashboardShell } from '@/components/compartido/dashboard-shell';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { experimentalReturnPath } from '@/lib/compartido/experimental-return';
import { hybridLocalStartup, hybridFrozenMode, hybridLocalScope, hybridLocalNormalReads } from '@/lib/compartido/hybrid-local-mode';
import { hybridLocalCacheService, hybridLocalPublicError } from '@/lib/compartido/hybrid-local-service';

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // The existing Google client returns to the root URL. Forward before rendering any dashboard HTML.
  if (params.code !== undefined || (params.error !== undefined && params.state !== undefined)) {
    const callback = new URLSearchParams();
    for (const name of ['code', 'state', 'error']) {
      const value = params[name];
      if (Array.isArray(value)) value.forEach(item => callback.append(name, item));
      else if (value !== undefined) callback.set(name, value);
    }
    redirect('/api/auth/google/callback?' + callback);
  }
  const cookieStore = await cookies();
  const access = await getSessionAccess(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  if (!access.user) {
    const destination=experimentalReturnPath('/?modulo='+String(params.modulo)+'&escenarioV2='+String(params.escenarioV2));
    redirect(access.status === 401 ? '/api/auth/google?mode=silent'+(destination?'&returnTo='+encodeURIComponent(destination):'') : '/login?error=' + (access.status === 403 ? 'access_denied' : 'verification_unavailable'));
  }

  const localStartup = hybridLocalStartup();
  const localMerrell = localStartup !== null;
  let localStartupError: string | null = null;
  if (localStartup&&!hybridLocalNormalReads()) {
    try { await hybridLocalCacheService().verify(access.user); }
    catch (error) { localStartupError = hybridLocalPublicError(error); }
  }
  if(localStartup?.kind==='merrell'&&hybridFrozenMode()&&hybridLocalNormalReads())localStartupError='La captura congelada y las lecturas normales no pueden activarse simultáneamente.';
  if (localStartup && !canAccessBrand(access.user, localStartup.context.brand)) {
    localStartupError = 'No tienes acceso a ' + localStartup.context.brand + '.';
  }
  const localCaptureId = !hybridLocalNormalReads() && localStartup?.kind === 'merrell' && hybridFrozenMode() ? hybridLocalCacheService().datasetIdentity : null;
  const permissionScope = accessScope(access.user);
  return <DashboardShell localContext={localStartup?.context} localCaptureId={localCaptureId} localMerrell={localMerrell} localStartupError={localStartupError} email={access.user.email} role={access.user.role} permissionScope={permissionScope} scenarioPermissionScope={createHash('sha256').update(hybridLocalScope(permissionScope, localCaptureId)).digest('hex')} />;
}
