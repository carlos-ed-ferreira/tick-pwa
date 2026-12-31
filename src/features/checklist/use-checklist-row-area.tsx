'use client';

import type { Dispatch, SetStateAction } from 'react';
import { useAreas } from '@/features/areas/area-scope';
import {
  TaskAreaLabel,
  TaskAreaMark,
  TaskAreaMenuItem,
} from '@/features/areas/task-area';
import { useTouchComposition } from '@/hooks/use-touch-composition';
import {
  ALL_AREAS_FILTER,
  type CategoryTag,
  type ChecklistItem,
} from '@/lib/domain';
import {
  assignChecklistDraftArea,
  type ChecklistDraftItem,
} from './checklist-drafts';

export function useChecklistRowArea({
  categoryTagMap,
  isRoot,
  item,
  setDraftItems,
}: {
  categoryTagMap: Map<string, CategoryTag>;
  isRoot: boolean;
  item: ChecklistDraftItem | ChecklistItem;
  setDraftItems: Dispatch<SetStateAction<ChecklistDraftItem[]>>;
}) {
  const { filter, update } = useAreas();
  const isTouchComposition = useTouchComposition();
  const areaId = item.areaId ?? null;

  function pickDraftArea(nextAreaId: string | null) {
    update({ lastAreaId: nextAreaId });
    setDraftItems((currentDrafts) =>
      currentDrafts.map((draft) =>
        draft.id === item.id
          ? assignChecklistDraftArea({
              areaId: nextAreaId,
              categoryTagMap,
              draft,
            })
          : draft,
      ),
    );
  }

  if (!isRoot) {
    return {};
  }

  const isDraft = 'isDraft' in item && item.isDraft;
  const touchLabel =
    areaId && filter === ALL_AREAS_FILTER ? (
      <TaskAreaLabel areaId={areaId} />
    ) : null;

  return {
    areaMark: isTouchComposition ? (
      touchLabel
    ) : (
      <TaskAreaMark
        areaId={areaId}
        itemId={item.id}
        onPickDraft={isDraft ? pickDraftArea : undefined}
      />
    ),
    renderExtraMenuItem: isDraft
      ? undefined
      : (props: { className: string; onDone: () => void }) => (
          <TaskAreaMenuItem areaId={areaId} itemId={item.id} {...props} />
        ),
  };
}
