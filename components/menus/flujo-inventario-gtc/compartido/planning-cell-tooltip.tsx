'use client';

import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import styles from './flujo-inventario-gtc.module.css';

interface TooltipPresentation { content: ReactNode; className?: string }
interface ActiveCell { anchor: HTMLTableCellElement; key: string; description: string; presentation?: TooltipPresentation }
interface CellTooltipControl {
  id: string; enabled: boolean; activeKey?: string;
  show: (anchor: HTMLTableCellElement, key: string, description: string, presentation?: TooltipPresentation) => void;
  leave: () => void; dismiss: () => void; scroll: (key: string) => void;
}
const CellTooltipContext = createContext<CellTooltipControl | null>(null);
export const usePlanningCellTooltip = () => useContext(CellTooltipContext);
/** One provenance tooltip per opted-in grid, using the existing chart tooltip style and interaction pattern. */
export function PlanningCellTooltipProvider({ enabled, available = true, children }: { enabled: boolean; available?: boolean; children: ReactNode }) {
  const [active, setActive] = useState<ActiveCell | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const tooltip = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const cancel = useCallback(() => { if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; } }, []);
  const dismiss = useCallback(() => { cancel(); setActive(null); setPosition(null); }, [cancel]);
  const show = useCallback((anchor: HTMLTableCellElement, key: string, description: string, presentation?: TooltipPresentation) => {
    if (!enabled || !available) return;
    cancel(); setPosition(null); setActive({ anchor, key, description, presentation });
  }, [cancel, enabled, available]);
  const leave = useCallback(() => {
    cancel(); timer.current = setTimeout(() => {
      if (active && document.activeElement !== active.anchor && !tooltip.current?.matches(':hover')) dismiss();
    }, 180);
  }, [active, cancel, dismiss]);
  const scroll = useCallback((key: string) => {
    const el = tooltip.current; if (!el) return;
    if (key === 'Home') el.scrollTop = 0;
    else if (key === 'End') el.scrollTop = el.scrollHeight;
    else el.scrollBy({ top: (key === 'ArrowUp' || key === 'PageUp' ? -1 : 1) * (key.startsWith('Page') ? el.clientHeight * 0.8 : 40) });
  }, []);
  // A context, source or precision update must never retain another cell's old explanation.
  useLayoutEffect(dismiss, [children, dismiss]);
  useLayoutEffect(() => {
    if (!active || !enabled) return;
    const update = () => {
      const a = active.anchor.getBoundingClientRect(), tip = tooltip.current;
      if (!active.anchor.isConnected || a.bottom < 0 || a.top > innerHeight || a.right < 0 || a.left > innerWidth) { dismiss(); return; }
      if (!tip) return;
      const b = tip.getBoundingClientRect(), gap = 8;
      const left = Math.max(gap, Math.min(a.left + a.width / 2 - b.width / 2, innerWidth - b.width - gap));
      const below = a.bottom + gap, above = a.top - b.height - gap;
      const top = Math.max(gap, Math.min(below + b.height <= innerHeight - gap ? below : above, innerHeight - b.height - gap));
      setPosition({ left, top });
    };
    update(); window.addEventListener('resize', update); window.addEventListener('scroll', update, true);
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [active, enabled, dismiss]);
  useEffect(() => {
    if (!active || !enabled) return;
    const outside = (e: PointerEvent) => { if (!active.anchor.contains(e.target as Node) && !tooltip.current?.contains(e.target as Node)) dismiss(); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss(); };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [active, enabled, dismiss]);
  useLayoutEffect(() => { if (!enabled || !available) dismiss(); }, [enabled, available, dismiss]);
  useEffect(() => cancel, [cancel]);
  return <CellTooltipContext.Provider value={available ? { id, enabled, activeKey: enabled ? active?.key : undefined, show, leave, dismiss, scroll } : null}>
    {children}
    {enabled && available && active && createPortal(<div id={id} ref={tooltip} role="tooltip" data-planning-cell-tooltip
      className={[styles.chartTooltip, styles.planningCellTooltip, active.presentation?.className].filter(Boolean).join(' ')}
      style={position ?? { visibility: 'hidden' }} onPointerEnter={cancel} onPointerLeave={leave}>
      {active.presentation?.content ?? active.description}
    </div>, document.body)}
  </CellTooltipContext.Provider>;
}
