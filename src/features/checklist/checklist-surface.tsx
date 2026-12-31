'use client';

import { Clock3 } from 'lucide-react';
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import {
  moveTreeItemToTarget,
  TaskTreeBulkActions,
  TaskTreeCategoryTabs,
  TaskTreeEditableRow,
  TreeListPanel,
  type TaskTreeRowActionPreferences,
} from '@/components/app';
import { IconButton } from '@/components/ui';
import { CategoryAreaScope, useCategoryTags } from '@/features/categories';
import { useCategoryViewMode } from '@/hooks/use-category-view-mode';
import { useCompletionStates } from '@/hooks/use-completion-states';
import { useTreeBulkActions } from '@/hooks/use-tree-bulk-actions';
import { useTreeSelection } from '@/hooks/use-tree-selection';
import { useTaskTreeRowActionPreferences } from '@/hooks/use-task-tree-row-action-visibility';
import type {
  AppScope,
  CategoryTag,
  ChecklistItem,
  TaskCompletionSettings,
  TaskCompletionValues,
} from '@/lib/domain';
import {
  assignChecklistItemCategory,
  createChecklistItem,
  indentChecklistItem,
  moveChecklistItemToParent,
  moveChecklistItemToTarget,
  setChecklistItemsChecked,
  outdentChecklistItem,
  reorderChecklistItem,
  reorderChecklistItemsByScheduledTime,
  softDeleteChecklistItem,
  toggleChecklistItemBold,
  toggleChecklistItemChecked,
  toggleChecklistItemCollapsed,
  toggleChecklistItemPriority,
  updateChecklistItemScheduledTime,
  updateChecklistItemText,
} from '@/lib/db';
import {
  ALL_CATEGORY_TAB_ID,
  buildCategoryTabs,
  filterRowsByCategoryTab,
  getSelectionCompletionValues,
  resolveActiveCategoryTab,
} from '@/lib/domain';
import { formatCountLabel, formatSelectionLabel } from '@/lib/i18n';
import { useAppContext } from '@/providers';
import {
  collectChecklistSubtreeRowIds,
  type VisibleChecklistRow,
} from './checklist-tree';
import { SelectionAreaMenu } from '@/features/areas/task-area';
import { useChecklistRowArea } from './use-checklist-row-area';
import { useAreas } from '@/features/areas/area-scope';
import {
  applyPendingChecklistRowState,
  collectPrunedChecklistDraftIds,
  createChecklistDraftItem,
  filterRowCategoryTagMap,
  getSharedAreaId,
  pruneChecklistDraftItems,
  type ChecklistDraftItem,
  type ChecklistSurfaceRow,
} from './checklist-drafts';
import { ChecklistPreferencesMenu } from './checklist-preferences-menu';
import { useChecklistTree } from './use-checklist-tree';

const checklistInputSelector = '[data-checklist-input="true"]';

function findRowSubtreeEndIndex(
  rows: ChecklistSurfaceRow[],
  startIndex: number,
): number {
  const startDepth = rows[startIndex]?.depth ?? 0;
  let index = startIndex + 1;

  while (index < rows.length && rows[index].depth > startDepth) {
    index += 1;
  }

  return index;
}

function insertChecklistDraftRow(
  currentRows: ChecklistSurfaceRow[],
  draft: ChecklistDraftItem,
): ChecklistSurfaceRow[] {
  const nextRows = [...currentRows];

  if (nextRows.some((row) => row.item.id === draft.id)) {
    return nextRows;
  }

  if (draft.beforeItemId) {
    const nextSiblingIndex = nextRows.findIndex(
      (row) => row.item.id === draft.beforeItemId,
    );

    if (nextSiblingIndex !== -1) {
      const nextSibling = nextRows[nextSiblingIndex];
      nextRows.splice(nextSiblingIndex, 0, {
        item: draft,
        depth: nextSibling.depth,
        childCount: 0,
        hasChildren: false,
        isFirstSibling: nextSibling.isFirstSibling,
        isLastSibling: false,
      });
      return nextRows;
    }
  }

  if (draft.parentId === null && draft.afterItemId === null) {
    return nextRows.concat({
      item: draft,
      depth: 0,
      childCount: 0,
      hasChildren: false,
      isFirstSibling: nextRows.filter((row) => row.depth === 0).length === 0,
      isLastSibling: true,
    });
  }

  if (draft.afterItemId) {
    let previousSiblingIndex = -1;

    for (const [index, row] of nextRows.entries()) {
      const rowItem = row.item;

      if (
        rowItem.id === draft.afterItemId ||
        ('isDraft' in rowItem &&
          rowItem.afterItemId === draft.afterItemId &&
          rowItem.parentId === draft.parentId)
      ) {
        previousSiblingIndex = index;
      }
    }

    if (previousSiblingIndex !== -1) {
      const previousSibling = nextRows[previousSiblingIndex];

      nextRows.splice(
        findRowSubtreeEndIndex(nextRows, previousSiblingIndex),
        0,
        {
          item: draft,
          depth: previousSibling.depth,
          childCount: 0,
          hasChildren: false,
          isFirstSibling: false,
          isLastSibling: previousSibling.isLastSibling,
        },
      );

      return nextRows;
    }
  }

  if (draft.parentId) {
    const parentIndex = nextRows.findIndex(
      (row) => row.item.id === draft.parentId,
    );

    if (parentIndex !== -1) {
      const parentRow = nextRows[parentIndex];
      const isFirstChild = !parentRow.hasChildren;

      nextRows[parentIndex] = {
        ...parentRow,
        childCount: parentRow.childCount + 1,
        hasChildren: true,
      };

      if (parentRow.item.collapsed) {
        return nextRows;
      }

      const insertIndex = findRowSubtreeEndIndex(nextRows, parentIndex);

      nextRows.splice(insertIndex, 0, {
        item: draft,
        depth: parentRow.depth + 1,
        childCount: 0,
        hasChildren: false,
        isFirstSibling: isFirstChild,
        isLastSibling: true,
      });
    }
  }

  return nextRows;
}

function insertChecklistDraftRows(
  rows: VisibleChecklistRow[],
  drafts: ChecklistDraftItem[],
): ChecklistSurfaceRow[] {
  const persistedIds = new Set(rows.map((row) => row.item.id));
  const pendingDrafts = drafts.filter((draft) => !persistedIds.has(draft.id));

  return pendingDrafts.reduce<ChecklistSurfaceRow[]>(
    (currentRows, draft) => insertChecklistDraftRow(currentRows, draft),
    rows.map((row) => ({ ...row })) as ChecklistSurfaceRow[],
  );
}

export function ChecklistSurface({ dailyEntryId }: { dailyEntryId: string }) {
  const { dictionary, scope } = useAppContext();
  const rows = useChecklistTree(scope, dailyEntryId);
  const { areaId, creationAreaId, filter } = useAreas();
  const [draftItems, setDraftItems] = useState<ChecklistDraftItem[]>([]);
  const { actionPreferences } = useTaskTreeRowActionPreferences(
    'checklist_item',
    areaId,
  );
  const deletedDraftItemIdsRef = useRef(new Set<string>());
  const [pendingCollapsedItemIds, setPendingCollapsedItemIds] = useState(
    () => new Set<string>(),
  );
  const [pendingDeletedItemIds, setPendingDeletedItemIds] = useState(
    () => new Set<string>(),
  );
  const categoryTags = useCategoryTags(scope, 'checklist_item');
  const categoryTagMap = new Map(categoryTags.map((tag) => [tag.id, tag]));
  const rowsWithDrafts = useMemo(
    () => insertChecklistDraftRows(rows, draftItems),
    [draftItems, rows],
  );
  const displayRows = useMemo(
    () =>
      applyPendingChecklistRowState(
        rowsWithDrafts,
        pendingDeletedItemIds,
        pendingCollapsedItemIds,
      ),
    [pendingCollapsedItemIds, pendingDeletedItemIds, rowsWithDrafts],
  );
  const { viewMode } = useCategoryViewMode('checklist_item', areaId);
  const { completionSettings } = useCompletionStates('checklist_item', areaId);
  const [requestedCategoryTabId, setRequestedCategoryTabId] =
    useState(ALL_CATEGORY_TAB_ID);
  const categoryTabs = useMemo(
    () =>
      buildCategoryTabs({
        allLabel: dictionary.calendar.categoryTabAll,
        categoryTags,
        getCategoryTagId: (row: ChecklistSurfaceRow) => row.item.categoryTagId,
        rows: displayRows,
        uncategorizedLabel: dictionary.calendar.categoryTabUncategorized,
      }),
    [
      categoryTags,
      dictionary.calendar.categoryTabAll,
      dictionary.calendar.categoryTabUncategorized,
      displayRows,
    ],
  );
  const isTabView = viewMode === 'tabs' && categoryTabs.length > 1;
  const activeCategoryTab = isTabView
    ? resolveActiveCategoryTab(categoryTabs, requestedCategoryTabId)
    : null;
  const visibleRows = useMemo(
    () =>
      activeCategoryTab
        ? filterRowsByCategoryTab({
            activeTabId: activeCategoryTab.id,
            getCategoryTagId: (row: ChecklistSurfaceRow) =>
              row.item.categoryTagId,
            rows: displayRows,
            tabs: categoryTabs,
          })
        : displayRows,
    [activeCategoryTab, categoryTabs, displayRows],
  );
  const visibleItemIds = useMemo(
    () =>
      visibleRows
        .filter((row) => !('isDraft' in row.item))
        .map((row) => row.item.id),
    [visibleRows],
  );
  const {
    clearSelection,
    isSelected,
    isSelectionMode,
    selectedCount,
    selectedIds,
    toggleSelect,
  } = useTreeSelection(visibleItemIds);

  const deleteSelectedItem = useCallback(
    async (itemId: string) => {
      if (!scope) return;
      const deletedIds = collectChecklistSubtreeRowIds(rowsWithDrafts, itemId);
      const prunedDraftIds = collectPrunedChecklistDraftIds(
        draftItems,
        deletedIds,
      );
      for (const draftId of prunedDraftIds) {
        deletedDraftItemIdsRef.current.add(draftId);
      }

      setPendingDeletedItemIds((currentIds) => {
        const nextIds = new Set(currentIds);
        deletedIds.forEach((id) => nextIds.add(id));
        return nextIds;
      });

      try {
        await softDeleteChecklistItem({ scope, itemId });
        await Promise.all(
          [...prunedDraftIds].map((draftId) =>
            softDeleteChecklistItem({ scope, itemId: draftId }),
          ),
        );
        setDraftItems((currentDrafts) =>
          pruneChecklistDraftItems(currentDrafts, deletedIds),
        );
        window.setTimeout(() => {
          setPendingDeletedItemIds((currentIds) => {
            const nextIds = new Set(currentIds);
            deletedIds.forEach((id) => nextIds.delete(id));
            return nextIds;
          });
        }, 0);
      } catch (error) {
        prunedDraftIds.forEach((id) =>
          deletedDraftItemIdsRef.current.delete(id),
        );
        setPendingDeletedItemIds((currentIds) => {
          const nextIds = new Set(currentIds);
          deletedIds.forEach((id) => nextIds.delete(id));
          return nextIds;
        });
        throw error;
      }
    },
    [draftItems, rowsWithDrafts, scope],
  );
  const toggleCollapsedItem = useCallback(
    async (item: ChecklistItem) => {
      if (!scope) return;

      if (!item.collapsed) {
        setPendingCollapsedItemIds((currentIds) => {
          const nextIds = new Set(currentIds);
          nextIds.add(item.id);
          return nextIds;
        });
      }

      try {
        await toggleChecklistItemCollapsed({ scope, itemId: item.id });
        window.setTimeout(() => {
          setPendingCollapsedItemIds((currentIds) => {
            const nextIds = new Set(currentIds);
            nextIds.delete(item.id);
            return nextIds;
          });
        }, 0);
      } catch (error) {
        setPendingCollapsedItemIds((currentIds) => {
          const nextIds = new Set(currentIds);
          nextIds.delete(item.id);
          return nextIds;
        });
        throw error;
      }
    },
    [scope],
  );
  const assignSelectedItemCategory = useCallback(
    async (itemId: string, categoryTagId: string | null) => {
      if (!scope) return;
      await assignChecklistItemCategory({ scope, itemId, categoryTagId });
    },
    [scope],
  );
  const {
    assignBulkCategory,
    closeBulkDeleteDialog,
    confirmBulkDelete,
    isBulkDeleteDialogOpen,
    openBulkDeleteDialog,
  } = useTreeBulkActions({
    assignSelectedItemCategory,
    clearSelection,
    deleteSelectedItem,
    selectedIds,
  });

  const createRootItem = useCallback(async () => {
    if (!scope) {
      return null;
    }

    const nextDraft = createChecklistDraftItem({
      categoryTagId: activeCategoryTab?.categoryTagId ?? null,
      areaId:
        categoryTags.find((tag) => tag.id === activeCategoryTab?.categoryTagId)
          ?.areaId ?? creationAreaId,
      dailyEntryId,
      parentId: null,
      scopeId: scope.id,
    });
    setDraftItems((currentDrafts) => [...currentDrafts, nextDraft]);
    return nextDraft.id;
  }, [activeCategoryTab, categoryTags, dailyEntryId, scope, creationAreaId]);
  const selectedItems = rows
    .map((row) => row.item)
    .filter((item) => selectedIds.has(item.id));
  const allSelectedPriority =
    selectedItems.length > 0 && selectedItems.every((item) => item.priority);
  const allSelectedBold =
    selectedItems.length > 0 && selectedItems.every((item) => item.bold);
  const selectedCompletionValues = getSelectionCompletionValues(
    selectedItems.map((item) => ({
      completed: item.checked,
      ignored: item.ignored,
      markLevel: item.markLevel,
    })),
  );
  const toggleSelectedItemsChecked = useCallback(
    async (nextValues: TaskCompletionValues) => {
      if (!scope) {
        return;
      }

      await setChecklistItemsChecked({
        scope,
        itemIds: [...selectedIds],
        checked: nextValues.completed,
        ignored: nextValues.ignored,
        markLevel: nextValues.markLevel,
      });
    },
    [scope, selectedIds],
  );
  const selectedLabel = formatSelectionLabel({
    count: selectedCount,
    plural: dictionary.dayEditor.itemsSelected,
    singular: dictionary.dayEditor.itemSelected,
  });

  if (!scope) {
    return null;
  }

  return (
    <section className="flex min-h-0 flex-col gap-2">
      {isTabView ? (
        <TaskTreeCategoryTabs
          activeTabId={activeCategoryTab?.id ?? null}
          label={dictionary.calendar.categoryTabs}
          tabs={categoryTabs}
          onSelect={setRequestedCategoryTabId}
        />
      ) : null}
      <TreeListPanel
        addLabel={dictionary.dayEditor.addItem}
        surface="none"
        bulkDeleteDialog={{
          cancelLabel: dictionary.actions.cancel,
          confirmLabel: dictionary.actions.delete,
          description: formatCountLabel({
            count: selectedCount,
            plural: dictionary.dayEditor.confirmBulkDeleteItems,
            singular: dictionary.dayEditor.confirmBulkDeleteItem,
          }),
          open: isBulkDeleteDialogOpen,
          title: dictionary.dayEditor.bulkDeleteItems,
          onClose: closeBulkDeleteDialog,
          onConfirm: () => void confirmBulkDelete(),
        }}
        clearSelectionLabel={dictionary.dayEditor.clearSelection}
        emptyLabel={dictionary.dayEditor.emptyChecklist}
        hasRows={visibleRows.length > 0}
        isSelectionMode={isSelectionMode}
        onAddRoot={createRootItem}
        onClearSelection={clearSelection}
        selectionActions={
          <CategoryAreaScope areaId={getSharedAreaId(selectedItems)}>
            <TaskTreeBulkActions
              areaAction={
                <SelectionAreaMenu
                  areaId={getSharedAreaId(selectedItems)}
                  itemIds={[...selectedIds]}
                />
              }
              actionPreferences={actionPreferences}
              allBold={allSelectedBold}
              allPriority={allSelectedPriority}
              completionSettings={completionSettings}
              completionValues={selectedCompletionValues}
              labels={{
                bold: dictionary.dayEditor.bulkBold,
                category: dictionary.dayEditor.bulkCategory,
                clearCategory: dictionary.dayEditor.clearCategory,
                delete: dictionary.dayEditor.bulkDelete,
                priority: dictionary.dayEditor.bulkPriority,
                selected: selectedLabel,
                mark: dictionary.dayEditor.bulkMark,
              }}
              surface="checklist_item"
              onAssignCategory={assignBulkCategory}
              onDelete={openBulkDeleteDialog}
              onToggleChecked={toggleSelectedItemsChecked}
              onToggleBold={async () => {
                const nextBold = !allSelectedBold;
                await Promise.all(
                  selectedItems
                    .filter((item) => item.bold !== nextBold)
                    .map((item) =>
                      toggleChecklistItemBold({ scope, itemId: item.id }),
                    ),
                );
              }}
              onTogglePriority={async () => {
                const nextPriority = !allSelectedPriority;
                await Promise.all(
                  selectedItems
                    .filter((item) => item.priority !== nextPriority)
                    .map((item) =>
                      toggleChecklistItemPriority({ scope, itemId: item.id }),
                    ),
                );
              }}
            />
          </CategoryAreaScope>
        }
        toolbarActions={
          <>
            <IconButton
              aria-label={dictionary.calendar.sortByTime}
              title={dictionary.calendar.sortByTime}
              className="rounded-full bg-white/8 text-[#aebac8] hover:bg-white/12 hover:text-[#fff9f2] focus-visible:outline-[#f0c38e]"
              onClick={() =>
                void reorderChecklistItemsByScheduledTime({
                  scope,
                  dailyEntryId,
                  area: filter,
                })
              }
            >
              <Clock3 aria-hidden="true" className="size-4" />
            </IconButton>
            <ChecklistPreferencesMenu />
          </>
        }
      >
        {visibleRows.map((row) => (
          <ChecklistRow
            key={row.item.id}
            actionPreferences={actionPreferences}
            categoryTagMap={categoryTagMap}
            completionSettings={completionSettings}
            dailyEntryId={dailyEntryId}
            deletedDraftItemIdsRef={deletedDraftItemIdsRef}
            isSelected={isSelected(row.item.id)}
            isSelectionMode={isSelectionMode}
            row={row}
            rows={visibleRows}
            onBulkAssignCategory={assignBulkCategory}
            onBulkDelete={openBulkDeleteDialog}
            onBulkToggleChecked={toggleSelectedItemsChecked}
            onToggleSelect={toggleSelect}
            onDeleteItem={deleteSelectedItem}
            onToggleCollapsedItem={toggleCollapsedItem}
            setDraftItems={setDraftItems}
          />
        ))}
      </TreeListPanel>
    </section>
  );
}

async function saveChecklistDraft({
  dailyEntryId,
  deletedDraftItemIds,
  draft,
  scope,
  text,
}: {
  dailyEntryId: string;
  deletedDraftItemIds: ReadonlySet<string>;
  draft: ChecklistDraftItem;
  scope: AppScope;
  text: string;
}) {
  await createChecklistItem({
    scope,
    dailyEntryId,
    id: draft.id,
    parentId: draft.parentId,
    afterItemId: draft.afterItemId,
    scheduledTime: draft.scheduledTime,
    areaId: draft.areaId,
    bold: draft.bold,
    text,
  });

  if (draft.categoryTagId) {
    await assignChecklistItemCategory({
      scope,
      itemId: draft.id,
      categoryTagId: draft.categoryTagId,
    });
  }

  if (draft.beforeItemId) {
    await moveChecklistItemToTarget({
      scope,
      itemId: draft.id,
      targetItemId: draft.beforeItemId,
      placement: 'before',
    });
  }

  if (deletedDraftItemIds.has(draft.id)) {
    await softDeleteChecklistItem({ scope, itemId: draft.id });
  }
}

function ChecklistRow({
  actionPreferences,
  categoryTagMap,
  completionSettings,
  dailyEntryId,
  deletedDraftItemIdsRef,
  isSelected,
  isSelectionMode,
  row,
  rows,
  onBulkAssignCategory,
  onBulkDelete,
  onBulkToggleChecked,
  onDeleteItem,
  onToggleCollapsedItem,
  onToggleSelect,
  setDraftItems,
}: {
  actionPreferences: TaskTreeRowActionPreferences;
  categoryTagMap: Map<string, CategoryTag>;
  completionSettings: TaskCompletionSettings;
  dailyEntryId: string;
  deletedDraftItemIdsRef: MutableRefObject<Set<string>>;
  isSelected: boolean;
  isSelectionMode: boolean;
  row: ChecklistSurfaceRow;
  rows: ChecklistSurfaceRow[];
  onBulkAssignCategory: (categoryTagId: string | null) => Promise<void>;
  onBulkDelete: () => void;
  onBulkToggleChecked: (nextValues: TaskCompletionValues) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onToggleCollapsedItem: (item: ChecklistItem) => Promise<void>;
  onToggleSelect: (id: string, shiftKey: boolean) => void;
  setDraftItems: Dispatch<SetStateAction<ChecklistDraftItem[]>>;
}) {
  const { dictionary, scope } = useAppContext();
  const { item, depth, hasChildren } = row;
  const { filter } = useAreas();
  const areaProps = useChecklistRowArea({
    categoryTagMap,
    isRoot: depth === 0 && !isSelectionMode,
    item,
    setDraftItems,
  });

  if (!scope) {
    return null;
  }

  const isDraft = 'isDraft' in item && item.isDraft;
  const siblingIds = rows
    .filter((currentRow) => currentRow.item.parentId === item.parentId)
    .map((currentRow) => currentRow.item.id);
  const siblingIndex = siblingIds.indexOf(item.id);
  const isFirstVisibleSibling = siblingIndex === 0;
  const isLastVisibleSibling = siblingIndex === siblingIds.length - 1;

  async function moveItemToTarget({
    itemId,
    targetItemId,
    placement,
  }: {
    itemId: string;
    targetItemId: string;
    placement: 'before' | 'child' | 'after';
  }) {
    if (!scope) {
      return;
    }

    const movingItem = rows.find((row) => row.item.id === itemId)?.item;
    const targetItem = rows.find((row) => row.item.id === targetItemId)?.item;

    if (
      movingItem &&
      'isDraft' in movingItem &&
      movingItem.isDraft &&
      targetItem
    ) {
      const targetAncestors = new Set<string>();
      let currentParentId = targetItem.parentId;

      while (currentParentId) {
        targetAncestors.add(currentParentId);
        currentParentId =
          rows.find((row) => row.item.id === currentParentId)?.item.parentId ??
          null;
      }

      if (placement === 'child' && targetAncestors.has(itemId)) {
        return;
      }

      setDraftItems((currentDrafts) =>
        currentDrafts.map((draft) =>
          draft.id !== itemId
            ? draft
            : placement === 'child'
              ? {
                  ...draft,
                  afterItemId: null,
                  beforeItemId: null,
                  parentId: targetItemId,
                }
              : {
                  ...draft,
                  afterItemId: placement === 'after' ? targetItemId : null,
                  beforeItemId: placement === 'before' ? targetItemId : null,
                  parentId: targetItem.parentId,
                },
        ),
      );
      return;
    }

    await moveTreeItemToTarget({
      canMove: (candidate) => !('isDraft' in candidate && candidate.isDraft),
      itemId,
      items: rows.map((currentRow) => currentRow.item),
      placement,
      targetItemId,
      onMoveAsChild: (movingItemId, parentItemId) =>
        moveChecklistItemToParent({
          scope,
          itemId: movingItemId,
          parentItemId,
        }),
      onMoveAdjacent: (movingItemId, targetItemId, placement) =>
        moveChecklistItemToTarget({
          scope,
          itemId: movingItemId,
          targetItemId,
          placement,
        }),
      onReorder: (movingItemId, direction) =>
        reorderChecklistItem({
          scope,
          itemId: movingItemId,
          direction,
          area: filter,
        }),
    });
  }

  async function persistDraftItem(text: string) {
    if (!isDraft || !scope) {
      return;
    }

    if (item.isPersisting) {
      return;
    }

    setDraftItems((currentDrafts) =>
      currentDrafts.map((draft) =>
        draft.id === item.id ? { ...draft, text, isPersisting: true } : draft,
      ),
    );

    try {
      await saveChecklistDraft({
        dailyEntryId,
        deletedDraftItemIds: deletedDraftItemIdsRef.current,
        draft: item,
        scope,
        text,
      });
    } catch (error) {
      setDraftItems((currentDrafts) =>
        currentDrafts.map((draft) =>
          draft.id === item.id ? { ...draft, isPersisting: false } : draft,
        ),
      );
      throw error;
    }
  }

  function indentItem() {
    if (!scope) {
      return;
    }

    if (!isDraft) {
      return indentChecklistItem({ scope, itemId: item.id, area: filter });
    }

    const currentSiblingIndex = siblingIds.indexOf(item.id);
    const previousSiblingId = siblingIds[currentSiblingIndex - 1];

    if (!previousSiblingId) {
      return;
    }

    return moveItemToTarget({
      itemId: item.id,
      placement: 'child',
      targetItemId: previousSiblingId,
    });
  }

  function outdentItem() {
    if (!scope) {
      return;
    }

    if (!isDraft) {
      return outdentChecklistItem({ scope, itemId: item.id });
    }

    if (!item.parentId) {
      return;
    }

    return moveItemToTarget({
      itemId: item.id,
      placement: 'after',
      targetItemId: item.parentId,
    });
  }

  function moveItem(direction: 'down' | 'up') {
    if (!scope) {
      return;
    }

    const targetItemId =
      siblingIds[siblingIndex + (direction === 'up' ? -1 : 1)];

    if (!targetItemId) {
      return;
    }

    const targetItem = rows.find(
      (currentRow) => currentRow.item.id === targetItemId,
    )?.item;

    if (
      !isDraft &&
      targetItem &&
      'isDraft' in targetItem &&
      targetItem.isDraft
    ) {
      return moveItemToTarget({
        itemId: targetItem.id,
        placement: direction === 'up' ? 'after' : 'before',
        targetItemId: item.id,
      });
    }

    return moveItemToTarget({
      itemId: item.id,
      placement: direction === 'up' ? 'before' : 'after',
      targetItemId,
    });
  }

  function toggleCollapsed() {
    if (!scope) {
      return;
    }

    if (!isDraft) {
      return onToggleCollapsedItem(item);
    }

    setDraftItems((currentDrafts) =>
      currentDrafts.map((draft) =>
        draft.id === item.id
          ? { ...draft, collapsed: !draft.collapsed }
          : draft,
      ),
    );
  }

  function addDraft(placement: {
    afterItemId?: string;
    parentId: string | null;
  }) {
    if (!scope) {
      return null;
    }

    const newDraft = createChecklistDraftItem({
      areaId: item.areaId,
      dailyEntryId,
      scopeId: scope.id,
      ...placement,
    });

    setDraftItems((currentDrafts) => [...currentDrafts, newDraft]);

    return newDraft.id;
  }

  return (
    <CategoryAreaScope areaId={item.areaId ?? null}>
      <TaskTreeEditableRow
        {...areaProps}
        actionPreferences={actionPreferences}
        bold={item.bold}
        categoryTagId={item.categoryTagId}
        categoryTagMap={filterRowCategoryTagMap(categoryTagMap, item)}
        checked={item.checked}
        completionSettings={completionSettings}
        ignored={item.ignored}
        markLevel={item.markLevel}
        collapsed={item.collapsed}
        depth={depth}
        hasChildren={hasChildren}
        inputDataAttribute="data-checklist-input"
        inputSelector={checklistInputSelector}
        isFirstSibling={isFirstVisibleSibling}
        isLastSibling={isLastVisibleSibling}
        itemId={item.id}
        labels={{
          ...dictionary.dayEditor,
          cancel: dictionary.actions.cancel,
          delete: dictionary.actions.delete,
        }}
        parentId={item.parentId}
        priority={item.priority}
        scheduledTime={item.scheduledTime}
        selection={
          isDraft
            ? undefined
            : {
                isSelected,
                isSelectionMode,
                onBulkAssignCategory,
                onBulkDelete,
                onBulkToggleChecked,
                onToggle: (shiftKey) => onToggleSelect(item.id, shiftKey),
              }
        }
        siblingIds={siblingIds}
        surface="checklist_item"
        text={item.text}
        showScheduledTime={true}
        isDraft={isDraft}
        onAssignCategory={(categoryTagId) =>
          assignChecklistItemCategory({
            scope,
            itemId: item.id,
            categoryTagId,
          })
        }
        onCreateChild={async () => addDraft({ parentId: item.id })}
        onCreateSibling={async () =>
          addDraft({ afterItemId: item.id, parentId: item.parentId })
        }
        onDelete={() =>
          isDraft
            ? setDraftItems((currentDrafts) =>
                currentDrafts.filter((draft) => draft.id !== item.id),
              )
            : onDeleteItem(item.id)
        }
        onIndent={indentItem}
        onMoveTo={moveItemToTarget}
        onMoveDown={() => moveItem('down')}
        onMoveUp={() => moveItem('up')}
        onOutdent={outdentItem}
        onSaveText={(text) =>
          isDraft
            ? persistDraftItem(text)
            : updateChecklistItemText({ scope, itemId: item.id, text })
        }
        onSaveTime={(scheduledTime) =>
          isDraft
            ? setDraftItems((currentDrafts) =>
                currentDrafts.map((draft) =>
                  draft.id === item.id ? { ...draft, scheduledTime } : draft,
                ),
              )
            : updateChecklistItemScheduledTime({
                scope,
                itemId: item.id,
                scheduledTime,
              })
        }
        onSetCompletion={(nextValues) =>
          isDraft
            ? Promise.resolve()
            : setChecklistItemsChecked({
                scope,
                itemIds: [item.id],
                checked: nextValues.completed,
                ignored: nextValues.ignored,
                markLevel: nextValues.markLevel,
              })
        }
        onToggleChecked={() =>
          isDraft
            ? Promise.resolve()
            : toggleChecklistItemChecked({
                scope,
                itemId: item.id,
                completionSettings,
              })
        }
        onToggleBold={() =>
          isDraft
            ? setDraftItems((currentDrafts) =>
                currentDrafts.map((draft) =>
                  draft.id === item.id
                    ? { ...draft, bold: !draft.bold }
                    : draft,
                ),
              )
            : toggleChecklistItemBold({ scope, itemId: item.id })
        }
        onToggleCollapsed={toggleCollapsed}
        onTogglePriority={() =>
          toggleChecklistItemPriority({ scope, itemId: item.id })
        }
      />
    </CategoryAreaScope>
  );
}
