'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import {
  filledCompactPillControlClassName,
  filledControlNeutralClassName,
  toast,
} from '@/components/ui';
import { setChecklistItemsArea } from '@/lib/db';
import { ALL_AREAS_FILTER } from '@/lib/domain';
import { useAppContext } from '@/providers';
import { AreaIcon, useAreaName } from './area-identity';
import { AreaOptions, AreaPickMenu } from './area-menu';
import { useAreas } from './area-scope';

function useMoveTasks() {
  const { dictionary, scope } = useAppContext();
  const { areas, filter } = useAreas();
  const getName = useAreaName();

  return async (itemIds: string[], areaId: string | null) => {
    if (!scope) {
      return;
    }

    const labels = dictionary.areas;

    try {
      const { clearedCategories, moved } = await setChecklistItemsArea({
        areaId,
        itemIds,
        scope,
      });
      const area = areas.find((entry) => entry.id === areaId) ?? null;
      const details = clearedCategories > 0 ? [labels.clearedCategories] : [];

      if (moved > 0 && (filter !== ALL_AREAS_FILTER || details.length > 0)) {
        toast.success(
          (moved === 1 ? labels.movedOne : labels.movedMany)
            .replace('{count}', String(moved))
            .replace('{area}', getName(area)),
          { details },
        );
      }
    } catch {
      toast.error(labels.saveFailed);
    }
  };
}

export function TaskAreaMark({
  areaId,
  itemId,
  onPickDraft,
}: {
  areaId: string | null;
  itemId: string;
  onPickDraft?: (areaId: string | null) => void;
}) {
  const labels = useAppContext().dictionary.areas;
  const { filter } = useAreas();
  const moveTasks = useMoveTasks();

  if (filter !== ALL_AREAS_FILTER || (!areaId && !onPickDraft)) {
    return null;
  }

  return (
    <AreaPickMenu
      areaId={areaId}
      label={labels.label}
      variant={onPickDraft ? 'pill' : 'mark'}
      onSelect={onPickDraft ?? ((next) => void moveTasks([itemId], next))}
    />
  );
}

export function TaskAreaLabel({ areaId }: { areaId: string }) {
  const { areas } = useAreas();
  const getName = useAreaName();
  const area = areas.find((entry) => entry.id === areaId) ?? null;

  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-xs text-[#aebac8]">
      <AreaIcon area={area} className="size-3.5 shrink-0" />
      <span className="truncate">{getName(area)}</span>
    </span>
  );
}

export function TaskAreaMenuItem({
  areaId,
  className,
  itemId,
  onDone,
}: {
  areaId: string | null;
  className: string;
  itemId: string;
  onDone: () => void;
}) {
  const labels = useAppContext().dictionary.areas;
  const { areas } = useAreas();
  const getName = useAreaName();
  const moveTasks = useMoveTasks();
  const [isExpanded, setIsExpanded] = useState(false);
  const area = areas.find((entry) => entry.id === areaId) ?? null;

  return (
    <>
      <button
        type="button"
        aria-expanded={isExpanded}
        className={className}
        onClick={() => setIsExpanded((current) => !current)}
      >
        <AreaIcon area={area} />
        <span className="min-w-0 flex-1 truncate">{labels.label}</span>
        <span className="truncate text-xs text-[#aebac8]">{getName(area)}</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 transition ${isExpanded ? 'rotate-180' : ''}`}
        />
      </button>
      {isExpanded ? (
        <div
          role="menu"
          aria-label={labels.label}
          className="grid gap-1 rounded-xl bg-white/[0.035] p-1"
        >
          <AreaOptions
            areaId={areaId}
            onSelect={(next) => {
              onDone();
              void moveTasks([itemId], next);
            }}
          />
        </div>
      ) : null}
    </>
  );
}

export function SelectionAreaMenu({
  areaId,
  itemIds,
}: {
  areaId?: string | null;
  itemIds: string[];
}) {
  const labels = useAppContext().dictionary.areas;
  const moveTasks = useMoveTasks();

  return (
    <AreaPickMenu
      areaId={areaId}
      label={labels.selectionLabel}
      triggerClassName={`${filledCompactPillControlClassName} ${filledControlNeutralClassName}`}
      triggerLabel={labels.label}
      onSelect={(next) => void moveTasks(itemIds, next)}
    />
  );
}
