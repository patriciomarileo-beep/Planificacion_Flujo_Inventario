'use client';

import { Activity, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

interface InventoryModuleViewsProps {
  active: 'v1' | 'gtc' | null;
  original: ReactNode;
  second: ReactNode;
}

/** Retain each visited tree independently; pause effects while it is hidden. */
export function InventoryModuleViews({ active, original, second }: InventoryModuleViewsProps) {
  const [visited, setVisited] = useState({ v1: false, gtc: false });
  useEffect(() => {
    if (active) setVisited(previous => previous[active] ? previous : { ...previous, [active]: true });
  }, [active]);
  return <>
    <Activity mode={active === 'v1' ? 'visible' : 'hidden'}>
      {(active === 'v1' || visited.v1) && <div data-inventory-instance="v1">{original}</div>}
    </Activity>
    <Activity mode={active === 'gtc' ? 'visible' : 'hidden'}>
      {(active === 'gtc' || visited.gtc) && <div data-inventory-instance="gtc">{second}</div>}
    </Activity>
  </>;
}
