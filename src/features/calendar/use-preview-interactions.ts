'use client';

import { useEffect, useRef, type MouseEvent } from 'react';
import type { LocalDateString } from '@/lib/domain';

const doubleClickWindow = 400;
const doubleClickDistance = 8;
const overlaySelector = '[role="dialog"], [role="menu"], [role="listbox"]';

function hasOpenOverlay(): boolean {
  return [...document.querySelectorAll(overlaySelector)].some(
    (element) => element.getClientRects().length > 0,
  );
}

export function usePreviewEscape(isOpen: boolean, onClose: () => void) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !hasOpenOverlay()) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);
}

export function useStableDoubleClick(
  onOpenDay: (date: LocalDateString) => void,
) {
  const firstClick = useRef<{
    date: LocalDateString | null;
    time: number;
    x: number;
    y: number;
  }>({ date: null, time: 0, x: 0, y: 0 });
  const wasHandled = useRef(false);

  return {
    rememberDay: (date: LocalDateString) => {
      firstClick.current.date = date;
    },
    onClickCapture: (event: MouseEvent) => {
      const { date, time, x, y } = firstClick.current;
      const isRepeat =
        event.detail > 0 &&
        event.timeStamp - time < doubleClickWindow &&
        Math.hypot(event.clientX - x, event.clientY - y) < doubleClickDistance;

      wasHandled.current = isRepeat && date !== null;

      if (isRepeat && date) {
        event.stopPropagation();
        onOpenDay(date);
        return;
      }

      firstClick.current = {
        date: null,
        time: event.timeStamp,
        x: event.clientX,
        y: event.clientY,
      };
    },
    onDoubleClickCapture: (event: MouseEvent) => {
      if (wasHandled.current) {
        event.stopPropagation();
      }
    },
  };
}
