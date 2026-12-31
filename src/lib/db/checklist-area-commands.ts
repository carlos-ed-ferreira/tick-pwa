import type { AppScope, ChecklistItem } from '@/lib/domain';
import { getRootItem } from '@/lib/domain';
import { createCategoryAreaResolver } from './category-area';
import {
  getActiveChecklistItems,
  getChecklistSubtreeItems,
  getScopedChecklistItem,
  getTreeAreaId,
  persistChecklistItemUpdate,
} from './checklist-store';
import { recalculateDailyEntrySummary } from './daily-entry-commands';
import { db } from './database';
import { touchEntity } from './entity-persistence';

export interface AreaTransferSummary {
  clearedCategories: number;
  moved: number;
}

async function assignTreeArea({
  areaId,
  itemId,
  items,
  scope,
}: {
  areaId: string | null;
  itemId: string;
  items: ChecklistItem[];
  scope: AppScope;
}): Promise<number> {
  const resolveCategory = await createCategoryAreaResolver(
    scope,
    'checklist_item',
    areaId,
  );
  let clearedCategories = 0;

  for (const { id } of getChecklistSubtreeItems(items, itemId)) {
    const item = await getScopedChecklistItem(scope, id);

    if (!item) {
      continue;
    }

    const categoryTagId = resolveCategory(item.categoryTagId);

    if (
      (item.areaId ?? null) === areaId &&
      item.categoryTagId === categoryTagId
    ) {
      continue;
    }

    await persistChecklistItemUpdate(
      scope,
      touchEntity(scope, { ...item, areaId, categoryTagId }),
      ['areaId', 'categoryTagId'],
    );
    clearedCategories += item.categoryTagId && !categoryTagId ? 1 : 0;
  }

  return clearedCategories;
}

export async function alignTreeArea(
  scope: AppScope,
  items: ChecklistItem[],
  item: ChecklistItem,
  parent: ChecklistItem | null,
): Promise<void> {
  const areaId = getTreeAreaId(items, parent ?? item);
  const isAligned = getChecklistSubtreeItems(items, item.id).every(
    (entry) => (entry.areaId ?? null) === areaId,
  );

  if (isAligned) {
    return;
  }

  await assignTreeArea({ areaId, itemId: item.id, items, scope });
  await recalculateDailyEntrySummary({
    scope,
    dailyEntryId: item.dailyEntryId,
  });
}

export async function setChecklistItemsArea({
  areaId,
  itemIds,
  scope,
}: {
  areaId: string | null;
  itemIds: readonly string[];
  scope: AppScope;
}): Promise<AreaTransferSummary> {
  return db.transaction(
    'rw',
    [db.syncOutbox, db.dailyEntries, db.checklistItems, db.categoryTags],
    async () => {
      const summary = { clearedCategories: 0, moved: 0 };
      const changedEntryIds = new Set<string>();
      const visitedRootIds = new Set<string>();

      for (const itemId of itemIds) {
        const item = await getScopedChecklistItem(scope, itemId);

        if (!item) {
          continue;
        }

        const items = await getActiveChecklistItems(scope, item.dailyEntryId);
        const root = getRootItem(
          new Map(items.map((entry) => [entry.id, entry])),
          item,
        );

        if (visitedRootIds.has(root.id) || (root.areaId ?? null) === areaId) {
          continue;
        }

        visitedRootIds.add(root.id);
        summary.moved += 1;
        summary.clearedCategories += await assignTreeArea({
          areaId,
          itemId: root.id,
          items,
          scope,
        });
        changedEntryIds.add(root.dailyEntryId);
      }

      for (const dailyEntryId of changedEntryIds) {
        await recalculateDailyEntrySummary({ scope, dailyEntryId });
      }

      return summary;
    },
  );
}
