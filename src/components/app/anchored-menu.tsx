'use client';

import {
  useCallback,
  useEffect,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@/components/ui';
import { useAnchoredMenu } from '@/hooks/use-anchored-menu';

const menuPadding = 16;
const itemSelector =
  '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])';

export const quietMenuTriggerClassName =
  'touch-target inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[#aebac8] transition hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e] disabled:cursor-not-allowed disabled:opacity-40';

export const menuOptionClassName =
  'flex min-h-10 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-[#e5ebf3] transition hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]';

function moveMenuFocus(event: KeyboardEvent<HTMLDivElement>) {
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>(itemSelector),
  ];
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  const step = event.key === 'ArrowDown' ? 1 : -1;

  event.preventDefault();
  items[(current + step + items.length) % items.length]?.focus();
}

export function AnchoredMenu({
  children,
  contentHeight,
  disabled = false,
  label,
  tooltip,
  trigger,
  triggerClassName = quietMenuTriggerClassName,
  width,
}: {
  children: (close: () => void) => ReactNode;
  contentHeight: number;
  disabled?: boolean;
  label: string;
  tooltip: string;
  trigger: ReactNode;
  triggerClassName?: string;
  width: number;
}) {
  const estimateMenuHeight = useCallback(
    () => menuPadding + contentHeight,
    [contentHeight],
  );
  const {
    closeMenu,
    containerRef,
    isOpen,
    menuRef,
    menuStyle,
    openMenu,
    triggerRef,
  } = useAnchoredMenu<HTMLButtonElement>({
    estimateMenuHeight,
    preferredWidth: width,
  });

  useEffect(() => {
    if (isOpen) {
      menuRef.current?.querySelector<HTMLButtonElement>(itemSelector)?.focus();
    }
  }, [isOpen, menuRef]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      moveMenuFocus(event);
    }
  }

  return (
    <div ref={containerRef} className="inline-flex min-w-0">
      <Tooltip content={tooltip}>
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={isOpen}
          aria-haspopup="menu"
          aria-label={label}
          className={triggerClassName}
          disabled={disabled}
          onClick={() => (isOpen ? closeMenu() : openMenu())}
        >
          {trigger}
        </button>
      </Tooltip>
      {isOpen && menuStyle
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              className="modal-panel modal-panel--flat fixed z-60 grid max-h-[min(28rem,calc(100dvh-2rem))] gap-1 overflow-y-auto p-2 text-sm text-[#fff9f2] shadow-[0_24px_70px_rgba(5,8,13,0.44)]"
              style={menuStyle}
              onKeyDown={handleKeyDown}
            >
              {children(() => closeMenu({ restoreFocus: true }))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
