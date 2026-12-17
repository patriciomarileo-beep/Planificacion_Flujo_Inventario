import { createHash } from 'node:crypto';
import { accessScope } from '../../../compartido/company-policy';
import type { CompanyUser } from '../../../compartido/company-policy';

/** Adapt the EXISTING corporate session authorizer. Same opaque scope as hybrid-sources;
 * nothing in request headers, body or archived permissions can grant corporate access. */
export function createHybridPlanAuthorizer(authorize:(request:Request)=>Promise<{user:CompanyUser|null;status:number}>) {
  return async(request:Request)=>{
    const access=await authorize(request);
    return {user:access.user,status:access.status,permissionScope:access.user
      ?createHash('sha256').update(accessScope(access.user)).digest('hex'):''};
  };
}
