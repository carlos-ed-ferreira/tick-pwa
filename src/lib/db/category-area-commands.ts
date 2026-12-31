import type {
  AppScope,
  CategoryTag,
  ChecklistItem,
  Recurrence,
} from '@/lib/domain';
import { findImportCategoryTag, getRootItem } from '@/lib/domain';
import { getActiveCategoryTags } from './category-area';
import { persistChecklistItemUpdate } from './checklist-store';
import { recalculateDailyEntrySummary } from './daily-entry-commands';
import { db } from './database';
import { persistEntity, touchEntity } from './entity-persistence';

type CategoryReplacement = (itemAreaId: string | null) => {
  areaId: string | null;
  categoryTagId: string | null;
};

function createReplacement(
  categoryTag: CategoryTag,
  siblings: CategoryTag[],
  areaId: string | null,
): CategoryReplacement {
  return (itemAreaId) => {
    if (areaId === null || itemAreaId === null || itemAreaId === areaId) {
      return {
        areaId: itemAreaId ?? areaId,
        categoryTagId: categoryTag.id,
      };
    }

    return {
      areaId: itemAreaId,
      categoryTagId: categoryTag.useOwnName
        ? null
        : (findImportCategoryTag(siblings, categoryTag.name, itemAreaId)?.id ??
          null),
    };
  };
}

function getAffectedRootAreas(
  items: ChecklistItem[],
  itemsById: ReadonlyMap<string, ChecklistItem>,
  categoryTagId: string,
  replace: CategoryReplacement,
): Map<string, string | null> {
  return new Map(
    items
      .filter((item) => item.categoryTagId === categoryTagId)
      .map((item) => getRootItem(itemsById, item))
      .map((root) => [root.id, replace(root.areaId ?? null).areaId]),
  );
}

async function updateChecklistItems(
  scope: AppScope,
  categoryTagId: string,
  replace: CategoryReplacement,
): Promise<void> {
  const items = await db.checklistItems
    .where('scopeId')
    .equals(scope.id)
    .filter((item) => item.deletedAt === null)
    .toArray();
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const rootAreas = getAffectedRootAreas(
    items,
    itemsById,
    categoryTagId,
    replace,
  );
  const changedEntryIds = new Set<string>();

  for (const item of items) {
    const root = getRootItem(itemsById, item);
    const areaId = rootAreas.get(root.id);

    if (areaId === undefined) {
      continue;
    }

    const nextCategoryTagId =
      item.categoryTagId === categoryTagId
        ? replace(areaId).categoryTagId
        : item.categoryTagId;

    if (
      (item.areaId ?? null) === areaId &&
      nextCategoryTagId === item.categoryTagId
    ) {
      continue;
    }

    await persistChecklistItemUpdate(
      scope,
      touchEntity(scope, { ...item, areaId, categoryTagId: nextCategoryTagId }),
      ['areaId', 'categoryTagId'],
    );
    changedEntryIds.add(item.dailyEntryId);
  }

  for (const dailyEntryId of changedEntryIds) {
    await recalculateDailyEntrySummary({ scope, dailyEntryId });
  }
}

function usesCategory(recurrence: Recurrence, categoryTagId: string): boolean {
  return (
    recurrence.categoryTagId === categoryTagId ||
    recurrence.contentHistory.some(
      (snapshot) => snapshot.categoryTagId === categoryTagId,
    )
  );
}

async function updateRecurrences(
  scope: AppScope,
  categoryTagId: string,
  replace: CategoryReplacement,
): Promise<void> {
  const recurrences = await db.recurrences
    .where('scopeId')
    .equals(scope.id)
    .filter(
      (recurrence) =>
        recurrence.deletedAt === null &&
        usesCategory(recurrence, categoryTagId),
    )
    .toArray();

  for (const recurrence of recurrences) {
    const next = replace(recurrence.areaId ?? null);
    const swap = (current: string | null) =>
      current === categoryTagId ? next.categoryTagId : current;

    await persistEntity(
      scope,
      'recurrence',
      touchEntity(scope, {
        ...recurrence,
        areaId: next.areaId,
        categoryTagId: swap(recurrence.categoryTagId),
        contentHistory: recurrence.contentHistory.map((snapshot) => ({
          ...snapshot,
          categoryTagId: swap(snapshot.categoryTagId),
        })),
      }),
      ['areaId', 'categoryTagId', 'contentHistory'],
    );
  }
}

export function assignCategoryTagArea({
  areaId,
  categoryTagId,
  scope,
}: {
  areaId: string | null;
  categoryTagId: string;
  scope: AppScope;
}): Promise<boolean> {
  return db.transaction(
    'rw',
    [
      db.syncOutbox,
      db.categoryTags,
      db.dailyEntries,
      db.checklistItems,
      db.recurrences,
    ],
    async () => {
      const categoryTag = await db.categoryTags.get(categoryTagId);

      if (
        categoryTag?.scopeId !== scope.id ||
        categoryTag.deletedAt ||
        !['checklist_item', 'calendar', 'recurrence'].includes(
          categoryTag.surface,
        )
      ) {
        return false;
      }

      if ((categoryTag.areaId ?? null) === areaId) {
        return true;
      }

      const siblings = (
        await getActiveCategoryTags(scope, categoryTag.surface)
      ).filter((tag) => tag.id !== categoryTag.id);
      const replace = createReplacement(categoryTag, siblings, areaId);

      await persistEntity(
        scope,
        'categoryTag',
        touchEntity(scope, { ...categoryTag, areaId }),
        ['areaId'],
      );

      if (categoryTag.surface === 'recurrence') {
        await updateRecurrences(scope, categoryTag.id, replace);
      } else {
        await updateChecklistItems(scope, categoryTag.id, replace);
      }

      return true;
    },
  );
}
