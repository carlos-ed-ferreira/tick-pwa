'use client';

import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from '@/components/ui';
import { toAlphaColor } from '@/lib/color';
import {
  buildVisibleTreeRows,
  getFlexibleItemMeasure,
  type RecurrenceContent,
  type RecurrenceQuantity,
  type RecurrenceResponseStatus,
} from '@/lib/domain';
import { useAppContext } from '@/providers';
import { RoutineItemLine } from './routine-item-line';

export type RoutineCategoryMap = ReadonlyMap<
  string,
  { colorHex: string; name: string }
>;

export function RoutineRowShell({
  children,
  colorHex,
  isMuted = false,
  isPriority = false,
}: {
  children: ReactNode;
  colorHex?: string;
  isMuted?: boolean;
  isPriority?: boolean;
}) {
  return (
    <div
      className={`relative min-w-0 rounded-lg transition hover:bg-white/[0.055] ${isMuted ? 'opacity-75 hover:opacity-100 focus-within:opacity-100' : ''}`}
      style={{
        backgroundColor: colorHex
          ? toAlphaColor(colorHex, 0.1)
          : 'rgba(255,255,255,0.03)',
        boxShadow: isPriority
          ? 'inset 4px 0 0 0 rgba(240, 195, 142, 1)'
          : undefined,
      }}
    >
      {children}
    </div>
  );
}

export function RoutineExpander({
  collapseLabel,
  expandLabel,
  isOpen,
  onToggle,
}: {
  collapseLabel: string;
  expandLabel: string;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const Icon = isOpen ? ChevronDown : ChevronRight;

  return (
    <IconButton
      aria-expanded={isOpen}
      aria-label={isOpen ? collapseLabel : expandLabel}
      size="dense"
      className="-ml-2 rounded-full text-[#aebac8] hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-[#f0c38e]"
      onClick={onToggle}
    >
      <Icon aria-hidden="true" className="size-4" />
    </IconButton>
  );
}

export function useExpanderLabels(name: string) {
  const labels = useAppContext().dictionary.routines;

  return {
    collapseLabel: labels.collapseComponents.replace('{name}', name),
    expandLabel: labels.expandComponents.replace('{name}', name),
  };
}

export function RoutineChildLines({
  canAnswer,
  content,
  quantities,
  statuses,
  onAnswer,
  onRecord,
}: {
  canAnswer: boolean;
  content: RecurrenceContent;
  quantities: Record<string, RecurrenceQuantity>;
  statuses: Record<string, RecurrenceResponseStatus>;
  onAnswer: (itemId: string, status: RecurrenceResponseStatus | null) => void;
  onRecord: (itemId: string, value: number | null) => void;
}) {
  const rows = buildVisibleTreeRows(
    content.children.map((child) => ({ ...child, collapsed: false })),
  );

  return rows.map(({ depth, item }) => (
    <RoutineItemLine
      key={item.id}
      bold={item.bold}
      canAnswer={canAnswer}
      depth={depth + 1}
      measure={getFlexibleItemMeasure(content, item.id)}
      name={item.text}
      quantity={quantities[item.id] ?? null}
      status={statuses[item.id] ?? null}
      onAnswer={(status) => onAnswer(item.id, status)}
      onRecord={(value) => onRecord(item.id, value)}
    />
  ));
}
