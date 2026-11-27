'use client';

import { useLayoutEffect, useRef } from 'react';
import styles from '../compartido/flujo-inventario.module.css';

export function PlanningFitNumber({ text, className }: { text: string; className?: string }) {
  const container = useRef<HTMLSpanElement>(null);
  const number = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const host = container.current, value = number.current;
    if (!host || !value) return;
    let active = true;
    const fit = () => {
      if (!active) return;
      value.style.fontSize = '';
      const available = host.clientWidth;
      const natural = value.scrollWidth;
      const fontSize = Number.parseFloat(getComputedStyle(host).fontSize);
      if (available > 0 && natural > available && Number.isFinite(fontSize)) {
        value.style.fontSize = `${Math.floor(fontSize * (available - 1) / natural * 100) / 100}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    void document.fonts.ready.then(fit);
    return () => { active = false; observer.disconnect(); };
  }, [text]);

  return <span ref={container} className={styles.planFittedNumber}>
    <span ref={number} className={className}>{text}</span>
  </span>;
}
