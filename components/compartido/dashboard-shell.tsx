'use client';
import { HYBRID_FROZEN_LABEL, HYBRID_LOCAL_CONTEXT, HYBRID_ROCKFORD_PREPARATION_LABEL, hybridLocalScope } from '@/lib/compartido/hybrid-local-mode';

import { useEffect, useState } from 'react';
import type { HybridLocalContext } from '@/lib/compartido/hybrid-local-mode';
import Image from 'next/image';
import { LayoutDashboard, LogOut, ShieldCheck, UserRound, Warehouse } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CompanyRole } from '@/lib/compartido/company-policy';
import { canEditCompanyData } from '@/lib/compartido/company-policy';
import { UserAdministration } from '@/components/menus/usuarios-y-permisos/user-administration';
import { FlujoInventario } from '@/components/menus/flujo-inventario/flujo-inventario';
import { preloadInventoryEntry } from '@/components/menus/flujo-inventario/compartido/planning-preload';
import { ResumenEjecutivo } from '@/components/menus/resumen-ejecutivo/resumen-ejecutivo';

import { FlujoInventarioGtc } from '@/components/menus/flujo-inventario-gtc/flujo-inventario-gtc';
import { PlanningScenarioRuntimeProvider } from '@/components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-provider';
import { InventoryModuleViews } from '@/components/menus/flujo-inventario-gtc/compartido/inventory-module-views';

type ActiveMenu = 'resumen' | 'flujo-inventario' | 'flujo-inventario-gtc' | 'administracion';

interface DashboardShellProps {
  localMerrell?: boolean;
  localContext?: HybridLocalContext;
  localCaptureId?: string | null;
  localStartupError?: string | null;
  role: CompanyRole;
  permissionScope: string;
  scenarioPermissionScope: string;
  email: string;
}

const MENU_ITEMS: Array<{ id: ActiveMenu; label: string; icon: LucideIcon }> = [
  { id: 'administracion', label: 'Usuarios y permisos', icon: ShieldCheck },
  { id: 'resumen', label: 'Resumen ejecutivo', icon: LayoutDashboard },
  { id: 'flujo-inventario', label: 'Flujo Inventario', icon: Warehouse },
  { id: 'flujo-inventario-gtc', label: 'Flujo Inventario (Género, Tipo, Colección)', icon: Warehouse },
];
export function DashboardShell({ email, role, permissionScope, scenarioPermissionScope, localMerrell = false, localContext = HYBRID_LOCAL_CONTEXT, localCaptureId = null, localStartupError = null }: DashboardShellProps) {
  const [activeMenu, setActiveMenu] = useState<ActiveMenu>(localMerrell ? 'flujo-inventario-gtc' : 'flujo-inventario');
  const readOnly = !canEditCompanyData({ role });

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/login?signed_out=1');
  }

  useEffect(() => {
    let disposed = false;
    let pending = false;
    async function checkAccess() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch('/api/auth/access', { cache: 'no-store' });
        const body = await response.json();
        if (disposed) return;
        if (response.status === 401 || response.status === 403) { window.location.assign('/login?error=access_denied'); return; }
        if (response.ok && body.scope !== permissionScope) window.location.reload();
      } catch { /* Every server operation independently checks current authorization. */ }
      finally { pending = false; }
    }
    const timer = window.setInterval(checkAccess, 30_000);
    window.addEventListener('focus', checkAccess);
    return () => { disposed = true; window.clearInterval(timer); window.removeEventListener('focus', checkAccess); };
  }, [permissionScope]);

  useEffect(() => {
    if (localMerrell) return;
    const requestedModule = new URLSearchParams(window.location.search).get('modulo');
    if (requestedModule === 'flujo-inventario' || (requestedModule === 'flujo-inventario-gtc' && !readOnly) || (requestedModule === 'administracion' && role === 'ADMINISTRADOR')) {
      setActiveMenu(requestedModule);
      return;
    }
    if (requestedModule === 'resumen' && role === 'EJECUTIVO COMERCIAL') {
      setActiveMenu('resumen');
    }
  }, [readOnly, role, localMerrell]);

  return (
    <div className="app-shell">
      <header className="portal-header">
        <div className="portal-masthead">
          <div className="brand">
            <span className="brand-company">
              <Image className="brand-logo" src="/compartido/images/forus-logo.jpg" alt="FORUS · Consumer Fanatic" width={1352} height={610} sizes="(max-width: 720px) 96px, 132px" loading="eager" />
            </span>
            <div>
              <strong>Plan Flujo Financiero</strong>
              <span>Planificación y control de inventario</span>
            </div>
          </div>
          <div className="portal-user">
            <span className="portal-user-icon" aria-hidden="true"><UserRound size={18} /></span>
            <div className="portal-user-details">
              <span>{role.toLocaleLowerCase('es-CL')}</span>
              <strong title={email}>{email}</strong>
            </div>
            <button className="portal-signout" type="button" onClick={handleLogout} aria-label="Cerrar sesión" title="Cerrar sesión">
              <LogOut size={16} aria-hidden="true" />Salir
            </button>
          </div>
        </div>

        <nav className="menu" aria-label="Menú principal">
          {MENU_ITEMS.filter(item => (item.id !== 'administracion' || role === 'ADMINISTRADOR')
            && (item.id !== 'resumen' || role === 'EJECUTIVO COMERCIAL')
            && (item.id !== 'flujo-inventario-gtc' || !readOnly)).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-button ${activeMenu === item.id ? 'active' : ''}`}
                aria-current={activeMenu === item.id ? 'page' : undefined}
                disabled={localMerrell && item.id !== 'flujo-inventario-gtc'}
                onMouseEnter={() => { if (!localMerrell && item.id === 'flujo-inventario') void preloadInventoryEntry(); }}
                onFocus={() => { if (!localMerrell && item.id === 'flujo-inventario') void preloadInventoryEntry(); }}
                onClick={() => {
                  setActiveMenu(item.id);
                }}
              >
                <Icon size={16} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <PlanningScenarioRuntimeProvider key={hybridLocalScope(permissionScope, localCaptureId)} permissionScope={scenarioPermissionScope} localMerrell={localMerrell} canPersist={canEditCompanyData({role})}><main className="main">
        {localMerrell && localCaptureId && <p role="status" className="session-banner" data-local-capture={localCaptureId}>{localContext.brand === 'ROCKFORD' ? HYBRID_ROCKFORD_PREPARATION_LABEL : HYBRID_FROZEN_LABEL}</p>}
        <ResumenEjecutivo active={activeMenu === 'resumen'} readOnly={readOnly} />
        {activeMenu !== 'resumen' && <div className="content">
          {activeMenu === 'administracion' && role === 'ADMINISTRADOR'
            ? <UserAdministration currentEmail={email} />
            : null}
          {localStartupError ? <p role="alert">{localStartupError}</p> : <InventoryModuleViews key={hybridLocalScope(permissionScope, localCaptureId)} active={activeMenu === 'flujo-inventario' ? 'v1' : activeMenu === 'flujo-inventario-gtc' && !readOnly ? 'gtc' : null}
            original={<FlujoInventario readOnly={readOnly} />} second={!readOnly && <FlujoInventarioGtc localContext={localContext} localMerrell={localMerrell} allowAllBrands={!localMerrell && role !== 'ANALISTA COMERCIAL'} />} />}
        </div>}
      </main></PlanningScenarioRuntimeProvider>
    </div>
  );
}
