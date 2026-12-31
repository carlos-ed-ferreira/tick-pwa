import type {
  AppScope,
  AreaFilter,
  ChecklistItem,
  LocalDateString,
} from '@/lib/domain';
import { createSortRankBetween, sortByRank } from '@/lib/domain';
import { getDatesInRangeForWeekdays, type WeekdayIndex } from '@/lib/time';
import { createAreaItemFilter } from './area-store';
import { createCategoryAreaResolver } from './category-area';
import {
  addChecklistItem,
  createInsertRank,
  getActiveChecklistItems,
  getChecklistSubtreeItems,
  getScopedChecklistItem,
  hasMeaningfulText,
  pickChecklistItemContent,
  persistChecklistItemUpdate,
  sortChecklistItems,
} from './checklist-store';
import {
  openOrCreateDailyEntry,
  recalculateDailyEntrySummary,
} from './daily-entry-commands';
import { db } from './database';
import { createTimestamp } from './entity-metadata';
import { touchEntity } from './entity-persistence';

const checklistTables = [db.syncOutbox, db.dailyEntries, db.checklistItems];

function getSortedTemplateChildren(
  templateItems: ChecklistTemplateItem[],
  parentId: string | null,
): ChecklistTemplateItem[] {
  return sortByRank(templateItems.filter((item) => item.parentId === parentId));
}

export interface ChecklistTemplateItem {
  id: string;
  parentId: string | null;
  text: string;
  scheduledTime?: string | null;
  checked: boolean;
  markLevel: number;
  ignored: boolean;
  bold: boolean;
  priority: boolean;
  collapsed: boolean;
  categoryTagId: string | null;
  sortRank: string;
  areaId?: string | null;
}

export function filterChecklistTemplateItems(
  templateItems: ChecklistTemplateItem[],
): ChecklistTemplateItem[] {
  const filteredItems: ChecklistTemplateItem[] = [];

  function visit(parentId: string | null) {
    for (const item of getSortedTemplateChildren(templateItems, parentId)) {
      if (!hasMeaningfulText(item.text)) {
        continue;
      }

      filteredItems.push(item);
      visit(item.id);
    }
  }

  visit(null);

  return filteredItems;
}

async function moveChecklistChildrenToDailyEntry({
  scope,
  sourceItems,
  targetDailyEntryId,
  sourceParentId,
  previousSortRank,
}: {
  scope: AppScope;
  sourceItems: ChecklistItem[];
  targetDailyEntryId: string;
  sourceParentId: string | null;
  previousSortRank: string | null;
}): Promise<string | null> {
  let nextSortRank = previousSortRank;

  for (const sourceItem of sortChecklistItems(
    sourceItems.filter((item) => item.parentId === sourceParentId),
  )) {
    const currentSortRank = createSortRankBetween(nextSortRank, null);
    const updatedItem = touchEntity(scope, {
      ...sourceItem,
      dailyEntryId: targetDailyEntryId,
      sortRank: currentSortRank,
    });

    await persistChecklistItemUpdate(scope, updatedItem, [
      'dailyEntryId',
      'sortRank',
    ]);

    nextSortRank =
      (await moveChecklistChildrenToDailyEntry({
        scope,
        sourceItems,
        targetDailyEntryId,
        sourceParentId: sourceItem.id,
        previousSortRank: currentSortRank,
      })) ?? currentSortRank;
  }

  return nextSortRank;
}

async function cloneChecklistChildren({
  previousSortRank,
  scope,
  sourceItems,
  sourceParentId,
  targetDailyEntryId,
  targetParentId,
}: {
  previousSortRank: string | null;
  scope: AppScope;
  sourceItems: ChecklistItem[];
  sourceParentId: string | null;
  targetDailyEntryId: string;
  targetParentId: string | null;
}): Promise<string | null> {
  let nextSortRank = previousSortRank;

  for (const sourceItem of sortChecklistItems(
    sourceItems.filter((item) => item.parentId === sourceParentId),
  )) {
    const clonedItem = await addChecklistItem(scope, {
      ...pickChecklistItemContent(sourceItem),
      dailyEntryId: targetDailyEntryId,
      parentId: targetParentId,
      sortRank: createSortRankBetween(nextSortRank, null),
    });

    nextSortRank = await cloneChecklistChildren({
      previousSortRank: clonedItem.sortRank,
      scope,
      sourceItems,
      sourceParentId: sourceItem.id,
      targetDailyEntryId,
      targetParentId: clonedItem.id,
    });
  }

  return nextSortRank;
}

async function getLastRootRank(
  scope: AppScope,
  dailyEntryId: string,
): Promise<string> {
  const items = await getActiveChecklistItems(scope, dailyEntryId);

  return createInsertRank({
    siblings: items.filter((item) => item.parentId === null),
  });
}

type TransferMode = 'duplicate' | 'move';

interface DateTarget {
  scope: AppScope;
  targetDate: LocalDateString;
  timezone: string;
}

async function getActiveEntry(scope: AppScope, dailyEntryId: string) {
  const entry = await db.dailyEntries.get(dailyEntryId);

  return entry && entry.scopeId === scope.id && !entry.deletedAt ? entry : null;
}

async function transferToDate({
  dailyEntryId,
  mode,
  scope,
  selectItems,
  targetDate,
  timezone,
}: DateTarget & {
  dailyEntryId: string;
  mode: TransferMode;
  selectItems: (items: ChecklistItem[]) => ChecklistItem[];
}): Promise<void> {
  const targetEntry = await openOrCreateDailyEntry({
    scope,
    date: targetDate,
    timezone,
  });

  await db.transaction('rw', checklistTables, async () => {
    const target = {
      previousSortRank: await getLastRootRank(scope, targetEntry.id),
      scope,
      sourceItems: selectItems(
        await getActiveChecklistItems(scope, dailyEntryId),
      ),
      sourceParentId: null,
      targetDailyEntryId: targetEntry.id,
    };

    if (mode === 'move') {
      await moveChecklistChildrenToDailyEntry(target);
      await recalculateDailyEntrySummary({ scope, dailyEntryId });
    } else {
      await cloneChecklistChildren({ ...target, targetParentId: null });
    }

    await recalculateDailyEntrySummary({ scope, dailyEntryId: targetEntry.id });
  });
}

async function transferItemToDate(
  { itemId, ...target }: DateTarget & { itemId: string },
  mode: TransferMode,
): Promise<void> {
  const item = await getScopedChecklistItem(target.scope, itemId);
  const entry =
    item?.parentId === null
      ? await getActiveEntry(target.scope, item.dailyEntryId)
      : null;

  if (!entry || (mode === 'move' && entry.date === target.targetDate)) {
    return;
  }

  await transferToDate({
    ...target,
    dailyEntryId: entry.id,
    mode,
    selectItems: (items) => getChecklistSubtreeItems(items, itemId),
  });
}

async function transferDayToDate(
  {
    area,
    sourceDailyEntryId,
    ...target
  }: DateTarget & { area?: AreaFilter; sourceDailyEntryId: string },
  mode: TransferMode,
): Promise<void> {
  const entry = await getActiveEntry(target.scope, sourceDailyEntryId);

  if (!entry || entry.date === target.targetDate) {
    return;
  }

  await transferToDate({
    ...target,
    dailyEntryId: entry.id,
    mode,
    selectItems: await createAreaItemFilter(target.scope, area),
  });
}

export function duplicateChecklistItemToDate(
  target: DateTarget & { itemId: string },
): Promise<void> {
  return transferItemToDate(target, 'duplicate');
}

export function moveChecklistItemToDate(
  target: DateTarget & { itemId: string },
): Promise<void> {
  return transferItemToDate(target, 'move');
}

export function duplicateChecklistItemsToDate(
  target: DateTarget & { area?: AreaFilter; sourceDailyEntryId: string },
): Promise<void> {
  return transferDayToDate(target, 'duplicate');
}

export function moveChecklistItemsToDate(
  target: DateTarget & { area?: AreaFilter; sourceDailyEntryId: string },
): Promise<void> {
  return transferDayToDate(target, 'move');
}

async function resolveTemplateAreas(
  scope: AppScope,
  templateItems: ChecklistTemplateItem[],
  areaId: string | null,
): Promise<ChecklistTemplateItem[]> {
  const resolvedItems = new Map<string, ChecklistTemplateItem>();
  const resolvers = new Map<
    string | null,
    Awaited<ReturnType<typeof createCategoryAreaResolver>>
  >();

  for (const item of templateItems) {
    const parent = item.parentId ? resolvedItems.get(item.parentId) : undefined;
    const itemAreaId = (parent ? parent.areaId : item.areaId) ?? null;
    const nextAreaId = parent ? itemAreaId : (itemAreaId ?? areaId);
    const resolveCategory =
      resolvers.get(nextAreaId) ??
      (await createCategoryAreaResolver(scope, 'checklist_item', nextAreaId));

    resolvers.set(nextAreaId, resolveCategory);
    resolvedItems.set(item.id, {
      ...item,
      areaId: nextAreaId,
      categoryTagId: resolveCategory(item.categoryTagId),
    });
  }

  return [...resolvedItems.values()];
}

async function addTemplateChildren({
  dailyEntryId,
  previousSortRank,
  scope,
  sourceParentId,
  targetParentId,
  templateItems,
}: {
  dailyEntryId: string;
  previousSortRank: string | null;
  scope: AppScope;
  sourceParentId: string | null;
  targetParentId: string | null;
  templateItems: ChecklistTemplateItem[];
}): Promise<void> {
  let nextSortRank = previousSortRank;

  for (const templateItem of getSortedTemplateChildren(
    templateItems,
    sourceParentId,
  )) {
    const item = await addChecklistItem(scope, {
      areaId: templateItem.areaId,
      bold: templateItem.bold,
      categoryTagId: templateItem.categoryTagId,
      checked: templateItem.checked,
      collapsed: templateItem.collapsed,
      dailyEntryId,
      ignored: templateItem.ignored,
      markLevel: templateItem.markLevel,
      parentId: targetParentId,
      priority: templateItem.priority,
      scheduledTime: templateItem.scheduledTime ?? null,
      sortRank: createSortRankBetween(nextSortRank, null),
      text: templateItem.text,
    });

    nextSortRank = item.sortRank;
    await addTemplateChildren({
      dailyEntryId,
      previousSortRank: null,
      scope,
      sourceParentId: templateItem.id,
      targetParentId: item.id,
      templateItems,
    });
  }
}

export async function applyChecklistTemplateToDateRange({
  areaId = null,
  scope,
  startDate,
  endDate,
  selectedWeekdays,
  templateItems,
  timezone,
}: {
  areaId?: string | null;
  scope: AppScope;
  startDate: LocalDateString;
  endDate: LocalDateString;
  selectedWeekdays: readonly WeekdayIndex[];
  templateItems: ChecklistTemplateItem[];
  timezone: string;
}): Promise<LocalDateString[]> {
  const filteredTemplateItems = await resolveTemplateAreas(
    scope,
    filterChecklistTemplateItems(templateItems),
    areaId,
  );

  if (filteredTemplateItems.length === 0) {
    return [];
  }

  const matchingDates = getDatesInRangeForWeekdays({
    startDate,
    endDate,
    selectedWeekdays,
  });

  for (const date of matchingDates) {
    const dailyEntry = await openOrCreateDailyEntry({ scope, date, timezone });

    await db.transaction('rw', checklistTables, async () => {
      const rootItems = (
        await getActiveChecklistItems(scope, dailyEntry.id)
      ).filter((item) => item.parentId === null);

      await addTemplateChildren({
        dailyEntryId: dailyEntry.id,
        previousSortRank:
          sortChecklistItems(rootItems).at(-1)?.sortRank ?? null,
        scope,
        sourceParentId: null,
        targetParentId: null,
        templateItems: filteredTemplateItems,
      });
      await recalculateDailyEntrySummary({
        scope,
        dailyEntryId: dailyEntry.id,
      });
    });
  }

  return matchingDates;
}

export async function clearChecklistItemsFromDateRange({
  area,
  scope,
  startDate,
  endDate,
  selectedWeekdays,
}: {
  area?: AreaFilter;
  scope: AppScope;
  startDate: LocalDateString;
  endDate: LocalDateString;
  selectedWeekdays: readonly WeekdayIndex[];
}): Promise<LocalDateString[]> {
  const matchingDates = getDatesInRangeForWeekdays({
    startDate,
    endDate,
    selectedWeekdays,
  });

  if (matchingDates.length === 0) {
    return [];
  }

  const selectVisible = await createAreaItemFilter(scope, area);
  const matchingDateSet = new Set(matchingDates);
  const clearedDates = new Set<LocalDateString>();

  await db.transaction('rw', checklistTables, async () => {
    const entries = await db.dailyEntries
      .where('scopeId')
      .equals(scope.id)
      .filter(
        (entry) => entry.deletedAt === null && matchingDateSet.has(entry.date),
      )
      .toArray();

    for (const entry of entries) {
      const visibleItems = selectVisible(
        await getActiveChecklistItems(scope, entry.id),
      );

      if (visibleItems.length === 0) {
        continue;
      }

      for (const item of visibleItems) {
        await persistChecklistItemUpdate(
          scope,
          touchEntity(scope, { ...item, deletedAt: createTimestamp() }),
          ['deletedAt'],
        );
      }

      await recalculateDailyEntrySummary({ scope, dailyEntryId: entry.id });
      clearedDates.add(entry.date);
    }
  });

  return matchingDates.filter((date) => clearedDates.has(date));
}
