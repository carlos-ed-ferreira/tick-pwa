import type { AppScope, ChecklistItem } from '@/lib/domain';
import {
  createId,
  createRankAfter,
  getRootItem,
  sortByRank,
} from '@/lib/domain';
import { db } from './database';
import { createSyncMetadata, createTimestamp } from './entity-metadata';
import { persistEntity } from './entity-persistence';

export function sortChecklistItems(items: ChecklistItem[]): ChecklistItem[] {
  return sortByRank(items);
}

export async function getActiveChecklistItems(
  scope: AppScope,
  dailyEntryId: string,
): Promise<ChecklistItem[]> {
  return db.checklistItems
    .where('[scopeId+dailyEntryId]')
    .equals([scope.id, dailyEntryId])
    .filter((item) => item.deletedAt === null)
    .toArray();
}

export function createInsertRank({
  siblings,
  afterItemId,
}: {
  siblings: ChecklistItem[];
  afterItemId?: string | null;
}): string {
  return createRankAfter({ items: siblings, afterItemId });
}

export function persistChecklistItemUpdate(
  scope: AppScope,
  item: ChecklistItem,
  changedFields: string[],
): Promise<void> {
  return persistEntity(scope, 'checklistItem', item, changedFields);
}

export function hasMeaningfulText(text: string): boolean {
  return text.trim().length > 0;
}

export function getChecklistSubtreeItems(
  items: ChecklistItem[],
  rootItemId: string,
): ChecklistItem[] {
  const itemMap = new Map(items.map((item) => [item.id, item]));
  const childrenByParentId = new Map<string, ChecklistItem[]>();

  for (const item of items) {
    if (!item.parentId) {
      continue;
    }

    const children = childrenByParentId.get(item.parentId) ?? [];
    children.push(item);
    childrenByParentId.set(item.parentId, children);
  }

  const subtreeItems: ChecklistItem[] = [];

  function visit(parentItemId: string) {
    const item = itemMap.get(parentItemId);

    if (!item) {
      return;
    }

    subtreeItems.push(item);

    for (const child of sortChecklistItems(
      childrenByParentId.get(parentItemId) ?? [],
    )) {
      visit(child.id);
    }
  }

  visit(rootItemId);

  return subtreeItems;
}

export async function getScopedChecklistItem(
  scope: AppScope,
  itemId: string,
): Promise<ChecklistItem | null> {
  const item = await db.checklistItems.get(itemId);

  if (!item || item.scopeId !== scope.id || item.deletedAt) {
    return null;
  }

  return item;
}

export function normalizeScheduledTime(
  scheduledTime: string | null,
): string | null {
  if (!scheduledTime) {
    return null;
  }

  if (!/^\d{2}:\d{2}$/.test(scheduledTime)) {
    return null;
  }

  const [hourText, minuteText] = scheduledTime.split(':');
  const hour = Number(hourText);
  const minute = Number(minuteText);

  if (hour > 23 || minute > 59) {
    return null;
  }

  return scheduledTime;
}

export type ChecklistItemContent = Pick<
  ChecklistItem,
  | 'areaId'
  | 'bold'
  | 'categoryTagId'
  | 'checked'
  | 'collapsed'
  | 'dailyEntryId'
  | 'ignored'
  | 'markLevel'
  | 'parentId'
  | 'priority'
  | 'scheduledTime'
  | 'sortRank'
  | 'text'
>;

export async function addChecklistItem(
  scope: AppScope,
  content: ChecklistItemContent,
  id: string = createId(),
): Promise<ChecklistItem> {
  const now = createTimestamp();
  const item: ChecklistItem = {
    id,
    scopeId: scope.id,
    ...content,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...createSyncMetadata(scope, now),
  };

  await db.checklistItems.add(item);
  await persistChecklistItemUpdate(scope, item, ['created']);

  return item;
}

export function pickChecklistItemContent(
  item: ChecklistItem,
): Omit<ChecklistItemContent, 'dailyEntryId' | 'parentId' | 'sortRank'> {
  return {
    areaId: item.areaId,
    bold: item.bold,
    categoryTagId: item.categoryTagId,
    checked: item.checked,
    collapsed: item.collapsed,
    ignored: item.ignored,
    markLevel: item.markLevel,
    priority: item.priority,
    scheduledTime: item.scheduledTime,
    text: item.text,
  };
}

export function getTreeAreaId(
  items: readonly ChecklistItem[],
  item: ChecklistItem,
): string | null {
  const itemsById = new Map(items.map((entry) => [entry.id, entry]));

  return getRootItem(itemsById, item).areaId ?? null;
}
