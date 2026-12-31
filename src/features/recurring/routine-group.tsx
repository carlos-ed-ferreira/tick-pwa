'use client';

import { ChevronDown, ChevronRight } from 'lucide-react';
import { useLocalPreference } from '@/hooks/use-local-preference';
import type { FlexibleOccurrence } from '@/lib/domain';
import { useAppContext } from '@/providers';
import { FlexibleRow } from './flexible-row';
import type { RoutineCategoryMap } from './routine-row-shell';

export function RoutineGroup({
  categoryTagMap,
  defaultOpen,
  id,
  name,
  occurrences,
}: {
  categoryTagMap: RoutineCategoryMap;
  defaultOpen: boolean;
  id: string;
  name: string;
  occurrences: FlexibleOccurrence[];
}) {
  const labels = useAppContext().dictionary.routines;
  const [openGroups, setOpenGroups] = useLocalPreference<
    Record<string, boolean>
  >('routineGroupsOpen', {});
  const isOpen = openGroups[id] ?? defaultOpen;
  const Icon = isOpen ? ChevronDown : ChevronRight;
  const done = occurrences.filter(({ state }) => state === 'done').length;
  const next = occurrences.find(
    ({ response, state }) => !response && state !== 'skipped',
  );
  const visible = isOpen ? occurrences : next ? [next] : [];

  return (
    <section aria-label={name} className="grid gap-1">
      <button
        type="button"
        aria-expanded={isOpen}
        className="touch-target flex min-h-9 items-center gap-2 rounded-lg px-2 text-left text-sm text-[#fff9f2] transition hover:bg-white/[0.055] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
        onClick={() => setOpenGroups({ ...openGroups, [id]: !isOpen })}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 text-[#aebac8]" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="text-xs text-[#aebac8] tabular-nums">
          {labels.groupCount
            .replace('{done}', String(done))
            .replace('{total}', String(occurrences.length))}
        </span>
      </button>
      {visible.map((occurrence) => (
        <FlexibleRow
          key={occurrence.id}
          categoryTagMap={categoryTagMap}
          isCompact
          occurrence={occurrence}
        />
      ))}
    </section>
  );
}
