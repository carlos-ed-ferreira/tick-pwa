'use client';

import { useEffect, useRef } from 'react';

export function useMonthStripScroll(visibleMonthIndex: number) {
  const monthStripRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const strip = monthStripRef.current;

    if (!strip || strip.scrollWidth <= strip.clientWidth) {
      return;
    }

    const activeTab = strip.querySelector<HTMLElement>(
      '[aria-selected="true"]',
    );

    if (!activeTab) {
      return;
    }

    const left = Math.max(
      0,
      activeTab.offsetLeft - (strip.clientWidth - activeTab.offsetWidth) / 2,
    );

    if (typeof strip.scrollTo === 'function') {
      strip.scrollTo({ behavior: 'smooth', left });
      return;
    }

    strip.scrollLeft = left;
  }, [visibleMonthIndex]);

  return monthStripRef;
}
