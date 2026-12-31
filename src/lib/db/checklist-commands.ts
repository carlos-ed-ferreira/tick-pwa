import type {
  AppScope,
  AreaFilter,
  ChecklistItem,
  TaskCompletionSettings,
} from '@/lib/domain';
import {
  createId,
  createReorderedRank,
  createSortRankBetween,
  defaultTaskCompletionSettings,
  getNextTaskCompletionValues,
  isCategoryAllowedInArea,
} from '@/lib/domain';
import { createAreaItemFilter } from './area-store';
import { alignTreeArea } from './checklist-area-commands';
import {
  addChecklistItem,
  createInsertRank,
  getActiveChecklistItems,
  getScopedChecklistItem,
  getTreeAreaId,
  hasMeaningfulText,
  normalizeScheduledTime,
  persistChecklistItemUpdate,
  sortChecklistItems,
} from './checklist-store';
import { recalculateDailyEntrySummary } from './daily-entry-commands';
import { db } from './database';
import { createTimestamp } from './entity-metadata';
import { touchEntity } from './entity-persistence';

export async function createChecklistItem({
  scope,
  dailyEntryId,
  id = createId(),
  parentId = null,
  afterItemId = null,
  scheduledTime = null,
  bold = false,
  text = '',
  areaId = null,
}: {
  scope: AppScope;
  dailyEntryId: string;
  id?: string;
  parentId?: string | null;
  afterItemId?: string | null;
  scheduledTime?: string | null;
  bold?: boolean;
  text?: string;
  areaId?: string | null;
}): Promise<ChecklistItem> {
  if (!hasMeaningfulText(text)) {
    throw new Error('Checklist items require text before they can be saved.');
  }

  return db.transaction(
    'rw',
    db.syncOutbox,
    db.dailyEntries,
    db.checklistItems,
    async () => {
      const dailyEntry = await db.dailyEntries.get(dailyEntryId);

      if (
        !dailyEntry ||
        dailyEntry.scopeId !== scope.id ||
        dailyEntry.deletedAt
      ) {
        throw new Error(
          'Cannot create checklist item for an unavailable daily entry.',
        );
      }

      const activeItems = await getActiveChecklistItems(scope, dailyEntryId);
      const parentItem = parentId
        ? activeItems.find((item) => item.id === parentId)
        : null;
      const safeParentId = parentItem ? parentItem.id : null;
      const siblings = activeItems.filter(
        (item) => item.parentId === safeParentId,
      );
      const item = await addChecklistItem(
        scope,
        {
          areaId: parentItem ? getTreeAreaId(activeItems, parentItem) : areaId,
          bold,
          categoryTagId: null,
          checked: false,
          collapsed: false,
          dailyEntryId,
          ignored: false,
          markLevel: 0,
          parentId: safeParentId,
          priority: false,
          scheduledTime: normalizeScheduledTime(scheduledTime),
          sortRank: createInsertRank({ siblings, afterItemId }),
          text,
        },
        id,
      );

      if (parentItem && parentItem.collapsed) {
        const updatedParent = touchEntity(scope, {
          ...parentItem,
          collapsed: false,
        });
        await persistChecklistItemUpdate(scope, updatedParent, ['collapsed']);
      }

      await recalculateDailyEntrySummary({ scope, dailyEntryId });

      return item;
    },
  );
}

export async function createChecklistChild({
  scope,
  dailyEntryId,
  parentItemId,
  text,
}: {
  scope: AppScope;
  dailyEntryId: string;
  parentItemId: string;
  text: string;
}): Promise<ChecklistItem> {
  return createChecklistItem({
    scope,
    dailyEntryId,
    parentId: parentItemId,
    text,
  });
}

export async function updateChecklistItemText({
  scope,
  itemId,
  text,
}: {
  scope: AppScope;
  itemId: string;
  text: string;
}): Promise<void> {
  if (!hasMeaningfulText(text)) {
    return;
  }

  await db.transaction(
    'rw',
    db.syncOutbox,
    db.dailyEntries,
    db.checklistItems,
    async () => {
      const item = await getScopedChecklistItem(scope, itemId);

      if (!item || item.text === text) {
        return;
      }

      const updatedItem = touchEntity(scope, { ...item, text });
      await persistChecklistItemUpdate(scope, updatedItem, ['text']);
      await recalculateDailyEntrySummary({
        scope,
        dailyEntryId: item.dailyEntryId,
      });
    },
  );
}

export async function updateChecklistItemScheduledTime({
  scope,
  itemId,
  scheduledTime,
}: {
  scope: AppScope;
  itemId: string;
  scheduledTime: string | null;
}): Promise<void> {
  await db.transaction('rw', db.syncOutbox, db.checklistItems, async () => {
    const item = await getScopedChecklistItem(scope, itemId);
    const normalizedTime = normalizeScheduledTime(scheduledTime);

    if (!item || item.scheduledTime === normalizedTime) {
      return;
    }

    const updatedItem = touchEntity(scope, {
      ...item,
      scheduledTime: normalizedTime,
    });
    await persistChecklistItemUpdate(scope, updatedItem, ['scheduledTime']);
  });
}

export async function toggleChecklistItemChecked({
  scope,
  itemId,
  completionSettings = defaultTaskCompletionSettings,
}: {
  scope: AppScope;
  itemId: string;
  completionSettings?: TaskCompletionSettings;
}): Promise<void> {
  await db.transaction(
    'rw',
    db.syncOutbox,
    db.dailyEntries,
    db.checklistItems,
    async () => {
      const item = await getScopedChecklistItem(scope, itemId);

      if (!item) {
        return;
      }

      const nextState = getNextTaskCompletionValues(
        {
          completed: item.checked,
          ignored: item.ignored,
          markLevel: item.markLevel,
        },
        completionSettings,
      );
      const updatedItem = touchEntity(scope, {
        ...item,
        checked: nextState.completed,
        ignored: nextState.ignored,
        markLevel: nextState.markLevel,
      });
      await persistChecklistItemUpdate(scope, updatedItem, [
        'checked',
        'ignored',
        'markLevel',
      ]);
      await recalculateDailyEntrySummary({
        scope,
        dailyEntryId: item.dailyEntryId,
      });
    },
  );
}

export async function setChecklistItemsChecked({
  scope,
  itemIds,
  checked,
  ignored = false,
  markLevel = checked ? 1 : 0,
}: {
  scope: AppScope;
  itemIds: string[];
  checked: boolean;
  ignored?: boolean;
  markLevel?: number;
}): Promise<void> {
  if (itemIds.length === 0) {
    return;
  }

  await db.transaction(
    'rw',
    db.syncOutbox,
    db.dailyEntries,
    db.checklistItems,
    async () => {
      const dailyEntryIds = new Set<string>();

      for (const itemId of itemIds) {
        const item = await getScopedChecklistItem(scope, itemId);

        if (
          !item ||
          (item.checked === checked &&
            Boolean(item.ignored) === ignored &&
            item.markLevel === markLevel)
        ) {
          continue;
        }

        const updatedItem = touchEntity(scope, {
          ...item,
          checked,
          ignored,
          markLevel,
        });
        await persistChecklistItemUpdate(scope, updatedItem, [
          'checked',
          'ignored',
          'markLevel',
        ]);
        dailyEntryIds.add(item.dailyEntryId);
      }

      for (const dailyEntryId of dailyEntryIds) {
        await recalculateDailyEntrySummary({ scope, dailyEntryId });
      }
    },
  );
}

export async function toggleChecklistItemPriority({
  scope,
  itemId,
}: {
  scope: AppScope;
  itemId: string;
}): Promise<void> {
  await db.transaction('rw', db.syncOutbox, db.checklistItems, async () => {
    const item = await getScopedChecklistItem(scope, itemId);

    if (!item) {
      return;
    }

    const updatedItem = touchEntity(scope, {
      ...item,
      priority: !item.priority,
    });
    await persistChecklistItemUpdate(scope, updatedItem, ['priority']);
  });
}

export async function toggleChecklistItemBold({
  scope,
  itemId,
}: {
  scope: AppScope;
  itemId: string;
}): Promise<void> {
  await db.transaction('rw', db.syncOutbox, db.checklistItems, async () => {
    const item = await getScopedChecklistItem(scope, itemId);

    if (!item) {
      return;
    }

    const updatedItem = touchEntity(scope, {
      ...item,
      bold: !item.bold,
    });
    await persistChecklistItemUpdate(scope, updatedItem, ['bold']);
  });
}

export async function toggleChecklistItemCollapsed({
  scope,
  itemId,
}: {
  scope: AppScope;
  itemId: string;
}): Promise<void> {
  await db.transaction('rw', db.syncOutbox, db.checklistItems, async () => {
    const item = await getScopedChecklistItem(scope, itemId);

    if (!item) {
      return;
    }

    const updatedItem = touchEntity(scope, {
      ...item,
      collapsed: !item.collapsed,
    });
    await persistChecklistItemUpdate(scope, updatedItem, ['collapsed']);
  });
}

async function findAssignableCategoryTagId(
  scope: AppScope,
  item: ChecklistItem,
  categoryTagId: string,
): Promise<string | null> {
  const categoryTag = await db.categoryTags.get(categoryTagId);

  if (
    !categoryTag ||
    categoryTag.scopeId !== scope.id ||
    categoryTag.deletedAt ||
    !['checklist_item', 'calendar'].includes(categoryTag.surface)
  ) {
    return null;
  }

  const activeItems = await getActiveChecklistItems(scope, item.dailyEntryId);

  return isCategoryAllowedInArea(categoryTag, getTreeAreaId(activeItems, item))
    ? categoryTag.id
    : null;
}

export async function assignChecklistItemCategory({
  scope,
  itemId,
  categoryTagId,
}: {
  scope: AppScope;
  itemId: string;
  categoryTagId: string | null;
}): Promise<void> {
  await db.transaction(
    'rw',
    db.syncOutbox,
    db.dailyEntries,
    db.checklistItems,
    db.categoryTags,
    async () => {
      const item = await getScopedChecklistItem(scope, itemId);

      if (!item) {
        return;
      }

      const safeCategoryTagId = categoryTagId
        ? await findAssignableCategoryTagId(scope, item, categoryTagId)
        : null;

      if (categoryTagId && !safeCategoryTagId) {
        return;
      }

      if (item.categoryTagId === safeCategoryTagId) {
        return;
      }

      const updatedItem = touchEntity(scope, {
        ...item,
        categoryTagId: safeCategoryTagId,
      });
      await persistChecklistItemUpdate(scope, updatedItem, ['categoryTagId']);
      await recalculateDailyEntrySummary({
        scope,
        dailyEntryId: item.dailyEntryId,
      });
    },
  );
}

export async function softDeleteChecklistItem({
  scope,
  itemId,
}: {
  scope: AppScope;
  itemId: string;
}): Promise<void> {
  await db.transaction(
    'rw',
    db.syncOutbox,
    db.dailyEntries,
    db.checklistItems,
    async () => {
      const item = await getScopedChecklistItem(scope, itemId);

      if (!item) {
        return;
      }

      const activeItems = await getActiveChecklistItems(
        scope,
        item.dailyEntryId,
      );
      const childrenByParentId = new Map<string, ChecklistItem[]>();

      for (const activeItem of activeItems) {
        if (!activeItem.parentId) {
          continue;
        }

        const children = childrenByParentId.get(activeItem.parentId) ?? [];
        children.push(activeItem);
        childrenByParentId.set(activeItem.parentId, children);
      }

      const idsToDelete = new Set<string>();
      const visit = (parentItemId: string) => {
        idsToDelete.add(parentItemId);

        for (const child of childrenByParentId.get(parentItemId) ?? []) {
          visit(child.id);
        }
      };
      visit(item.id);

      for (const activeItem of activeItems) {
        if (!idsToDelete.has(activeItem.id)) {
          continue;
        }

        const updatedItem = touchEntity(scope, {
          ...activeItem,
          deletedAt: createTimestamp(),
        });
        await persistChecklistItemUpdate(scope, updatedItem, ['deletedAt']);
      }

      await recalculateDailyEntrySummary({
        scope,
        dailyEntryId: item.dailyEntryId,
      });
    },
  );
}

const treeTables = [
  db.syncOutbox,
  db.dailyEntries,
  db.checklistItems,
  db.categoryTags,
];

export async function indentChecklistItem({
  scope,
  itemId,
  area,
}: {
  scope: AppScope;
  itemId: string;
  area?: AreaFilter;
}): Promise<void> {
  const selectVisible = await createAreaItemFilter(scope, area);

  await db.transaction('rw', treeTables, async () => {
    const item = await getScopedChecklistItem(scope, itemId);

    if (!item) {
      return;
    }

    const activeItems = await getActiveChecklistItems(scope, item.dailyEntryId);
    const siblings = sortChecklistItems(
      selectVisible(activeItems).filter(
        (activeItem) => activeItem.parentId === item.parentId,
      ),
    );
    const itemIndex = siblings.findIndex((sibling) => sibling.id === item.id);
    const previousSibling = siblings[itemIndex - 1];

    if (!previousSibling) {
      return;
    }

    const newSiblings = activeItems.filter(
      (activeItem) => activeItem.parentId === previousSibling.id,
    );
    const updatedItem = touchEntity(scope, {
      ...item,
      parentId: previousSibling.id,
      sortRank: createInsertRank({ siblings: newSiblings }),
    });

    await persistChecklistItemUpdate(scope, updatedItem, [
      'parentId',
      'sortRank',
    ]);
    await alignTreeArea(scope, activeItems, item, previousSibling);
  });
}

export async function moveChecklistItemToParent({
  scope,
  itemId,
  parentItemId,
}: {
  scope: AppScope;
  itemId: string;
  parentItemId: string;
}): Promise<void> {
  await db.transaction('rw', treeTables, async () => {
    const item = await getScopedChecklistItem(scope, itemId);

    if (!item || item.id === parentItemId) {
      return;
    }

    const activeItems = await getActiveChecklistItems(scope, item.dailyEntryId);
    const parentItem = activeItems.find(
      (activeItem) => activeItem.id === parentItemId,
    );

    if (!parentItem) {
      return;
    }

    let ancestor: ChecklistItem | undefined = parentItem;

    while (ancestor) {
      if (ancestor.id === item.id) {
        return;
      }

      ancestor = ancestor.parentId
        ? activeItems.find((activeItem) => activeItem.id === ancestor?.parentId)
        : undefined;
    }

    const newSiblings = activeItems.filter(
      (activeItem) => activeItem.parentId === parentItem.id,
    );
    const updatedItem = touchEntity(scope, {
      ...item,
      parentId: parentItem.id,
      sortRank: createInsertRank({ siblings: newSiblings }),
    });
    await persistChecklistItemUpdate(scope, updatedItem, [
      'parentId',
      'sortRank',
    ]);
    await alignTreeArea(scope, activeItems, item, parentItem);

    if (parentItem.collapsed) {
      await persistChecklistItemUpdate(
        scope,
        touchEntity(scope, { ...parentItem, collapsed: false }),
        ['collapsed'],
      );
    }
  });
}

function findItem(
  items: readonly ChecklistItem[],
  itemId: string | null,
): ChecklistItem | null {
  return items.find((item) => item.id === itemId) ?? null;
}

function isInsideTree(
  items: readonly ChecklistItem[],
  item: ChecklistItem,
  rootItemId: string,
): boolean {
  let ancestor = findItem(items, item.parentId);

  while (ancestor && ancestor.id !== rootItemId) {
    ancestor = findItem(items, ancestor.parentId);
  }

  return ancestor !== null;
}

export async function moveChecklistItemToTarget({
  scope,
  itemId,
  targetItemId,
  placement,
}: {
  scope: AppScope;
  itemId: string;
  targetItemId: string;
  placement: 'before' | 'after';
}): Promise<void> {
  await db.transaction('rw', treeTables, async () => {
    const item = await getScopedChecklistItem(scope, itemId);

    if (!item || item.id === targetItemId) return;

    const activeItems = await getActiveChecklistItems(scope, item.dailyEntryId);
    const targetItem = activeItems.find(
      (activeItem) => activeItem.id === targetItemId,
    );
    const targetParentId = targetItem?.parentId ?? null;

    if (!targetItem) return;

    if (isInsideTree(activeItems, targetItem, item.id)) return;

    const siblings = sortChecklistItems(
      activeItems.filter(
        (activeItem) =>
          activeItem.parentId === targetParentId && activeItem.id !== item.id,
      ),
    );
    const targetIndex = siblings.findIndex(
      (sibling) => sibling.id === targetItem.id,
    );

    if (targetIndex === -1) return;

    const updatedItem = touchEntity(scope, {
      ...item,
      parentId: targetParentId,
      sortRank:
        placement === 'before'
          ? createSortRankBetween(
              siblings[targetIndex - 1]?.sortRank ?? null,
              targetItem.sortRank,
            )
          : createSortRankBetween(
              targetItem.sortRank,
              siblings[targetIndex + 1]?.sortRank ?? null,
            ),
    });
    await persistChecklistItemUpdate(scope, updatedItem, [
      'parentId',
      'sortRank',
    ]);
    await alignTreeArea(
      scope,
      activeItems,
      item,
      findItem(activeItems, targetParentId),
    );
  });
}

export async function outdentChecklistItem({
  scope,
  itemId,
}: {
  scope: AppScope;
  itemId: string;
}): Promise<void> {
  await db.transaction('rw', treeTables, async () => {
    const item = await getScopedChecklistItem(scope, itemId);

    if (!item?.parentId) {
      return;
    }

    const activeItems = await getActiveChecklistItems(scope, item.dailyEntryId);
    const parentItem = activeItems.find(
      (activeItem) => activeItem.id === item.parentId,
    );

    if (!parentItem) {
      return;
    }

    const newSiblings = sortChecklistItems(
      activeItems.filter(
        (activeItem) => activeItem.parentId === parentItem.parentId,
      ),
    );
    const parentIndex = newSiblings.findIndex(
      (sibling) => sibling.id === parentItem.id,
    );
    const updatedItem = touchEntity(scope, {
      ...item,
      parentId: parentItem.parentId,
      sortRank: createSortRankBetween(
        parentItem.sortRank,
        newSiblings[parentIndex + 1]?.sortRank ?? null,
      ),
    });

    await persistChecklistItemUpdate(scope, updatedItem, [
      'parentId',
      'sortRank',
    ]);
    await alignTreeArea(scope, activeItems, item, null);
  });
}

export async function reorderChecklistItem({
  scope,
  itemId,
  direction,
  area,
}: {
  scope: AppScope;
  itemId: string;
  direction: 'up' | 'down';
  area?: AreaFilter;
}): Promise<void> {
  const selectVisible = await createAreaItemFilter(scope, area);

  await db.transaction(
    'rw',
    db.syncOutbox,
    db.dailyEntries,
    db.checklistItems,
    async () => {
      const item = await getScopedChecklistItem(scope, itemId);

      if (!item) {
        return;
      }

      const activeItems = await getActiveChecklistItems(
        scope,
        item.dailyEntryId,
      );
      const siblings = selectVisible(activeItems).filter(
        (activeItem) => activeItem.parentId === item.parentId,
      );
      const sortRank = createReorderedRank({
        items: siblings,
        itemId: item.id,
        direction,
      });

      if (!sortRank) {
        return;
      }

      const updatedItem = touchEntity(scope, {
        ...item,
        sortRank,
      });
      await persistChecklistItemUpdate(scope, updatedItem, ['sortRank']);
      await recalculateDailyEntrySummary({
        scope,
        dailyEntryId: item.dailyEntryId,
      });
    },
  );
}

function compareByScheduledTime(
  firstItem: ChecklistItem,
  secondItem: ChecklistItem,
): number {
  const firstTime = firstItem.scheduledTime;
  const secondTime = secondItem.scheduledTime;

  if (firstTime && secondTime) {
    return firstTime.localeCompare(secondTime);
  }

  if (firstTime) {
    return -1;
  }

  if (secondTime) {
    return 1;
  }

  return 0;
}

export async function reorderChecklistItemsByScheduledTime({
  scope,
  dailyEntryId,
  area,
}: {
  scope: AppScope;
  dailyEntryId: string;
  area?: AreaFilter;
}): Promise<void> {
  const selectVisible = await createAreaItemFilter(scope, area);

  await db.transaction(
    'rw',
    db.syncOutbox,
    db.dailyEntries,
    db.checklistItems,
    async () => {
      const dailyEntry = await db.dailyEntries.get(dailyEntryId);

      if (
        !dailyEntry ||
        dailyEntry.scopeId !== scope.id ||
        dailyEntry.deletedAt
      ) {
        return;
      }

      const activeItems = await getActiveChecklistItems(scope, dailyEntryId);
      const rootItems = sortChecklistItems(
        activeItems.filter((item) => item.parentId === null),
      );
      const visibleRoots = new Set(selectVisible(rootItems));
      const sortedVisibleRoots = [...visibleRoots].sort(compareByScheduledTime);
      let previousSortRank: string | null = null;

      for (const slot of rootItems) {
        const item = visibleRoots.has(slot)
          ? (sortedVisibleRoots.shift() ?? slot)
          : slot;
        const nextSortRank = createSortRankBetween(previousSortRank, null);
        previousSortRank = nextSortRank;

        if (item.sortRank === nextSortRank) {
          continue;
        }

        await persistChecklistItemUpdate(
          scope,
          touchEntity(scope, { ...item, sortRank: nextSortRank }),
          ['sortRank'],
        );
      }

      await recalculateDailyEntrySummary({ scope, dailyEntryId });
    },
  );
}
