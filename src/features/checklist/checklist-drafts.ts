import {
  createId,
  isCategoryAllowedInArea,
  type AppScopeId,
  type CategoryTag,
  type ChecklistItem,
} from '@/lib/domain';
import type { VisibleChecklistRow } from './checklist-tree';

export interface ChecklistDraftItem extends ChecklistItem {
  beforeItemId: string | null;
  isDraft: true;
  afterItemId: string | null;
  isPersisting?: boolean;
}

export type ChecklistSurfaceRow = VisibleChecklistRow & {
  item: VisibleChecklistRow['item'] | ChecklistDraftItem;
};

export function createChecklistDraftItem({
  categoryTagId = null,
  areaId = null,
  dailyEntryId,
  parentId,
  scopeId,
  afterItemId = null,
}: {
  categoryTagId?: string | null;
  areaId?: string | null;
  dailyEntryId: string;
  parentId: string | null;
  scopeId: AppScopeId;
  afterItemId?: string | null;
}): ChecklistDraftItem {
  const now = new Date().toISOString();

  return {
    id: createId(),
    scopeId,
    dailyEntryId,
    parentId,
    text: '',
    scheduledTime: null,
    checked: false,
    ignored: false,
    markLevel: 0,
    bold: false,
    priority: false,
    collapsed: false,
    categoryTagId,
    areaId,
    sortRank: 'draft',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    remoteRevision: null,
    clientUpdatedAt: now,
    isDraft: true,
    afterItemId,
    beforeItemId: null,
  };
}

export function pruneChecklistDraftItems(
  drafts: ChecklistDraftItem[],
  deletedIds: ReadonlySet<string>,
): ChecklistDraftItem[] {
  const prunedIds = collectPrunedChecklistDraftIds(drafts, deletedIds);

  return drafts.filter((draft) => !prunedIds.has(draft.id));
}

export function collectPrunedChecklistDraftIds(
  drafts: ChecklistDraftItem[],
  deletedIds: ReadonlySet<string>,
): Set<string> {
  const prunedIds = new Set(deletedIds);
  let didAddPrunedDraft = true;

  while (didAddPrunedDraft) {
    didAddPrunedDraft = false;

    for (const draft of drafts) {
      if (
        !prunedIds.has(draft.id) &&
        (prunedIds.has(draft.parentId ?? '') ||
          prunedIds.has(draft.afterItemId ?? '') ||
          prunedIds.has(draft.beforeItemId ?? ''))
      ) {
        prunedIds.add(draft.id);
        didAddPrunedDraft = true;
      }
    }
  }

  return new Set(
    drafts.filter((draft) => prunedIds.has(draft.id)).map((draft) => draft.id),
  );
}

export function applyPendingChecklistRowState(
  rows: ChecklistSurfaceRow[],
  pendingDeletedItemIds: ReadonlySet<string>,
  pendingCollapsedItemIds: ReadonlySet<string>,
): ChecklistSurfaceRow[] {
  const nextRows: ChecklistSurfaceRow[] = [];
  let hiddenBelowDepth: number | null = null;

  for (const row of rows) {
    if (hiddenBelowDepth !== null && row.depth > hiddenBelowDepth) {
      continue;
    }

    hiddenBelowDepth = null;

    if (pendingDeletedItemIds.has(row.item.id)) {
      hiddenBelowDepth = row.depth;
      continue;
    }

    if (pendingCollapsedItemIds.has(row.item.id)) {
      nextRows.push({
        ...row,
        item: { ...row.item, collapsed: true },
      });
      hiddenBelowDepth = row.depth;
      continue;
    }

    nextRows.push(row);
  }

  return nextRows;
}

export function assignChecklistDraftArea({
  areaId,
  categoryTagMap,
  draft,
}: {
  areaId: string | null;
  categoryTagMap: ReadonlyMap<string, CategoryTag>;
  draft: ChecklistDraftItem;
}): ChecklistDraftItem {
  const categoryTag = categoryTagMap.get(draft.categoryTagId ?? '');

  return {
    ...draft,
    areaId,
    categoryTagId:
      categoryTag && isCategoryAllowedInArea(categoryTag, areaId)
        ? categoryTag.id
        : null,
  };
}

export function filterRowCategoryTagMap(
  categoryTagMap: ReadonlyMap<string, CategoryTag>,
  item: Pick<ChecklistItem, 'areaId' | 'categoryTagId'>,
): Map<string, CategoryTag> {
  return new Map(
    [...categoryTagMap].filter(
      ([id, tag]) =>
        id === item.categoryTagId || isCategoryAllowedInArea(tag, item.areaId),
    ),
  );
}

export function getSharedAreaId(
  items: readonly Pick<ChecklistItem, 'areaId'>[],
): string | null {
  const areaIds = new Set(items.map((item) => item.areaId ?? null));

  return areaIds.size === 1 ? [...areaIds][0] : null;
}
