import { sortByRank } from './sort-rank';
import { isTimeOfDay } from './recurrence-plan';
import type { ChecklistItem, DailyEntryCategorySummary } from './types';

interface RankedTreeItem {
  id: string;
  parentId: string | null;
  sortRank: string;
}

export interface DailyEntrySummary {
  categorySummaries: DailyEntryCategorySummary[];
  categoryTagIds: string[];
  completedCount: number;
  itemCount: number;
  previewText: string;
}

export function hasMeaningfulText(text: string): boolean {
  return text.trim().length > 0;
}

export function normalizeScheduledTime(
  scheduledTime: string | null,
): string | null {
  return isTimeOfDay(scheduledTime) ? scheduledTime : null;
}

function groupByParent<T extends RankedTreeItem>(
  items: readonly T[],
): Map<string | null, T[]> {
  const childrenByParentId = new Map<string | null, T[]>();

  for (const item of sortByRank(items)) {
    const siblings = childrenByParentId.get(item.parentId);

    if (siblings) {
      siblings.push(item);
    } else {
      childrenByParentId.set(item.parentId, [item]);
    }
  }

  return childrenByParentId;
}

function collectDescendants<T extends RankedTreeItem>(
  childrenByParentId: ReadonlyMap<string | null, T[]>,
  parentId: string | null,
): T[] {
  return (childrenByParentId.get(parentId) ?? []).flatMap((child) => [
    child,
    ...collectDescendants(childrenByParentId, child.id),
  ]);
}

export function getSubtreeItems<T extends RankedTreeItem>(
  items: readonly T[],
  rootItemId: string,
): T[] {
  const root = items.find((item) => item.id === rootItemId);

  return root
    ? [root, ...collectDescendants(groupByParent(items), rootItemId)]
    : [];
}

export function summarizeDailyEntry(
  items: readonly ChecklistItem[],
): DailyEntrySummary {
  const sortedItems = collectDescendants(groupByParent(items), null);
  const countedItems = items.filter((item) => !item.ignored);
  const summaries = new Map<string, DailyEntryCategorySummary>();

  for (const { categoryTagId, checked, ignored } of sortedItems) {
    if (!categoryTagId || ignored) {
      continue;
    }

    const summary = summaries.get(categoryTagId);

    summaries.set(categoryTagId, {
      categoryTagId,
      itemCount: (summary?.itemCount ?? 0) + 1,
      completedCount: (summary?.completedCount ?? 0) + Number(checked),
    });
  }

  return {
    categorySummaries: [...summaries.values()],
    categoryTagIds: [...summaries.keys()],
    completedCount: countedItems.filter((item) => item.checked).length,
    itemCount: countedItems.length,
    previewText:
      sortedItems.find((item) => hasMeaningfulText(item.text))?.text.trim() ??
      '',
  };
}
