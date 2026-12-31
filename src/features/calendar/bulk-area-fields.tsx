'use client';

import type { Dispatch, SetStateAction } from 'react';
import { AreaDestination, useAreaName, useAreas } from '@/features/areas';
import { useCategoryTags } from '@/features/categories';
import { filterCategoryTagsForArea } from '@/lib/domain';
import { useAppContext } from '@/providers';
import type { BulkChecklistDraftItem } from './bulk-checklist-draft';

export function BulkAreaDestination({
  areaId,
  setDraftItems,
  onSelect,
}: {
  areaId: string | null;
  setDraftItems: Dispatch<SetStateAction<BulkChecklistDraftItem[]>>;
  onSelect: (areaId: string | null) => void;
}) {
  const { scope } = useAppContext();
  const categoryTags = useCategoryTags(scope, 'checklist_item');

  return (
    <AreaDestination
      areaId={areaId}
      onSelect={(nextAreaId) => {
        const allowed = new Set(
          filterCategoryTagsForArea(categoryTags, nextAreaId).map(
            (tag) => tag.id,
          ),
        );

        setDraftItems((items) =>
          items.map((item) =>
            item.categoryTagId && !allowed.has(item.categoryTagId)
              ? { ...item, categoryTagId: null }
              : item,
          ),
        );
        onSelect(nextAreaId);
      }}
    />
  );
}

export function BulkClearDescription() {
  const { dictionary } = useAppContext();
  const { areaId, areas, enabled } = useAreas();
  const getName = useAreaName();
  const area = areas.find((candidate) => candidate.id === areaId);

  if (area) {
    return dictionary.areas.clearOne.replace('{area}', getName(area));
  }

  return enabled.length < areas.length
    ? dictionary.areas.clearAll
    : dictionary.calendar.bulkClearDescription;
}
