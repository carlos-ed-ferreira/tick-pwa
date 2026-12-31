'use client';

import {
  CheckCheck,
  CircleHelp,
  Clock3,
  Eraser,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import {
  DatePicker,
  TaskTreeBulkActions,
  TaskTreeEditableRow,
  TaskTreeRowActionsMenu,
  TreeListPanel,
  type TaskTreeRowActionPreferences,
} from '@/components/app';
import { Dialog, IconButton, ModalActionButton, toast } from '@/components/ui';
import { useAreaDestination, useAreas } from '@/features/areas';
import { CategoryAreaScope, useCategoryTags } from '@/features/categories';
import { useTreeSelection } from '@/hooks/use-tree-selection';
import { useCompletionStates } from '@/hooks/use-completion-states';
import { useTaskTreeRowActionPreferences } from '@/hooks/use-task-tree-row-action-visibility';
import {
  applyChecklistTemplateToDateRange,
  clearChecklistItemsFromDateRange,
} from '@/lib/db';
import {
  createId,
  getSelectionCompletionValues,
  type TaskCompletionSettings,
  type TaskCompletionValues,
} from '@/lib/domain';
import { formatSelectionLabel } from '@/lib/i18n';
import type { WeekdayIndex } from '@/lib/time';
import { getDatesInRangeForWeekdays, parseDateInputValue } from '@/lib/time';
import { useAppContext } from '@/providers';
import { BulkAreaDestination, BulkClearDescription } from './bulk-area-fields';
import {
  assignBulkChecklistDraftItemCategory,
  buildVisibleBulkChecklistDraftRows,
  createBulkChecklistDraftChild,
  createBulkChecklistDraftItem,
  deleteBulkChecklistDraftItem,
  filterBulkChecklistDraftItems,
  indentBulkChecklistDraftItem,
  moveBulkChecklistDraftItemToTarget,
  moveBulkChecklistDraftItemToParent,
  outdentBulkChecklistDraftItem,
  reorderBulkChecklistDraftItem,
  reorderBulkChecklistDraftItemsByScheduledTime,
  toggleBulkChecklistDraftItemChecked,
  toggleBulkChecklistDraftItemBold,
  toggleBulkChecklistDraftItemCollapsed,
  toggleBulkChecklistDraftItemPriority,
  updateBulkChecklistDraftItemScheduledTime,
  updateBulkChecklistDraftItemText,
  type BulkChecklistDraftItem,
  type VisibleBulkChecklistDraftRow,
} from './bulk-checklist-draft';

const bulkChecklistInputSelector = '[data-bulk-checklist-input="true"]';
const weekdayOptions: WeekdayIndex[] = [0, 1, 2, 3, 4, 5, 6];
type BulkCalendarEditorMode = 'create' | 'clear';

export function BulkCalendarEditor({
  mode = 'create',
  open,
  onClose,
}: {
  mode?: BulkCalendarEditorMode;
  open: boolean;
  onClose: () => void;
}) {
  const { dictionary, locale, scope, timezonePreference } = useAppContext();
  const { filter } = useAreas();
  const { areaId, resetArea, selectArea } = useAreaDestination();
  const isCreateMode = mode === 'create';
  const [draftItems, setDraftItems] = useState<BulkChecklistDraftItem[]>([]);
  const [startDateInput, setStartDateInput] = useState('');
  const [endDateInput, setEndDateInput] = useState('');
  const [selectedWeekdays, setSelectedWeekdays] = useState<WeekdayIndex[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const sanitizedDraftItems = useMemo(
    () => filterBulkChecklistDraftItems(draftItems),
    [draftItems],
  );

  const resetEditor = useCallback(() => {
    setDraftItems([]);
    setStartDateInput('');
    setEndDateInput('');
    setSelectedWeekdays([]);
    resetArea();
    setIsSubmitting(false);
  }, [resetArea]);

  const handleClose = useCallback(() => {
    resetEditor();
    onClose();
  }, [onClose, resetEditor]);

  const toggleWeekday = useCallback((weekday: WeekdayIndex) => {
    setSelectedWeekdays((currentWeekdays) =>
      currentWeekdays.includes(weekday)
        ? currentWeekdays.filter((currentWeekday) => currentWeekday !== weekday)
        : [...currentWeekdays, weekday].sort(
            (firstDay, secondDay) => firstDay - secondDay,
          ),
    );
  }, []);

  const validateBulkDateRange = useCallback(() => {
    if (!startDateInput.trim() || !endDateInput.trim()) {
      toast.error(dictionary.calendar.bulkRequiredDates);
      return null;
    }

    const startDate = parseDateInputValue(startDateInput, locale);
    const endDate = parseDateInputValue(endDateInput, locale);

    if (!startDate || !endDate) {
      toast.error(dictionary.calendar.bulkInvalidDates);
      return null;
    }

    if (startDate > endDate) {
      toast.error(dictionary.calendar.bulkInvalidRange);
      return null;
    }

    if (
      getDatesInRangeForWeekdays({
        startDate,
        endDate,
        selectedWeekdays,
      }).length === 0
    ) {
      toast.error(dictionary.calendar.bulkNoMatchingDates);
      return null;
    }

    return {
      endDate,
      selectedWeekdays,
      startDate,
    };
  }, [
    locale,
    dictionary.calendar,
    endDateInput,
    selectedWeekdays,
    startDateInput,
  ]);

  const applyBulkRange = useCallback(
    async (closeAfterApply = false) => {
      if (!scope) {
        return;
      }

      const rangeSelection = validateBulkDateRange();

      if (!rangeSelection) {
        return;
      }

      if (sanitizedDraftItems.length === 0) {
        toast.error(dictionary.calendar.bulkRequireItems);
        return;
      }

      setIsSubmitting(true);

      try {
        await applyChecklistTemplateToDateRange({
          areaId,
          scope,
          startDate: rangeSelection.startDate,
          endDate: rangeSelection.endDate,
          selectedWeekdays: rangeSelection.selectedWeekdays,
          templateItems: sanitizedDraftItems,
          timezone: timezonePreference.timezone,
        });
        if (closeAfterApply) {
          handleClose();
        } else {
          toast.success(dictionary.calendar.bulkCreated);
        }
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      areaId,
      dictionary.calendar.bulkCreated,
      dictionary.calendar.bulkRequireItems,
      handleClose,
      sanitizedDraftItems,
      scope,
      timezonePreference.timezone,
      validateBulkDateRange,
    ],
  );

  const clearDraftTasks = useCallback(() => {
    setDraftItems([]);
  }, []);

  const clearBulkRange = useCallback(async () => {
    if (!scope) {
      return;
    }

    const rangeSelection = validateBulkDateRange();

    if (!rangeSelection) {
      return;
    }

    setIsSubmitting(true);

    try {
      await clearChecklistItemsFromDateRange({
        area: filter,
        scope,
        startDate: rangeSelection.startDate,
        endDate: rangeSelection.endDate,
        selectedWeekdays: rangeSelection.selectedWeekdays,
      });
      handleClose();
    } finally {
      setIsSubmitting(false);
    }
  }, [handleClose, scope, validateBulkDateRange, filter]);

  return (
    <Dialog
      closeLabel={dictionary.actions.cancel}
      open={open}
      title={
        isCreateMode
          ? dictionary.calendar.bulkEditorTitle
          : dictionary.calendar.bulkClearEditorTitle
      }
      onClose={handleClose}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <DatePicker
            label={dictionary.calendar.bulkStartDate}
            placeholder={dictionary.calendar.bulkDatePlaceholder}
            value={startDateInput}
            onChange={setStartDateInput}
          />

          <DatePicker
            label={dictionary.calendar.bulkEndDate}
            placeholder={dictionary.calendar.bulkDatePlaceholder}
            value={endDateInput}
            onChange={setEndDateInput}
          />

          <div className="grid gap-2 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="px-1 text-[0.68rem] font-semibold uppercase leading-4 tracking-[0.24em] text-[#fff9f2]/90">
                {dictionary.calendar.bulkWeekdays}
              </span>
              <span
                role="note"
                className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#f0c38e]/14 px-2.5 py-1 text-xs font-medium text-[#f7d7ad]"
              >
                <CircleHelp aria-hidden="true" className="size-3.5 shrink-0" />
                {dictionary.calendar.bulkAllWeekdaysHint}
              </span>
            </div>
            <BulkWeekdays
              selected={selectedWeekdays}
              onToggle={toggleWeekday}
            />
          </div>
        </div>

        {isCreateMode ? (
          <CategoryAreaScope areaId={areaId}>
            <BulkAreaDestination
              areaId={areaId}
              setDraftItems={setDraftItems}
              onSelect={selectArea}
            />
            <BulkChecklistSurface
              draftItems={draftItems}
              setDraftItems={setDraftItems}
            />
          </CategoryAreaScope>
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-center gap-3 rounded-xl bg-rose-400/[0.08] p-6 text-center text-sm font-medium leading-6 text-rose-100">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-rose-300/12 text-rose-100">
              <Trash2 aria-hidden="true" className="size-5" />
            </span>
            <span>
              <BulkClearDescription />
            </span>
          </div>
        )}

        <div
          className={`flex flex-wrap items-center gap-2 ${
            isCreateMode ? 'justify-between' : 'justify-end'
          }`}
        >
          {isCreateMode ? (
            <ModalActionButton
              disabled={draftItems.length === 0 || isSubmitting}
              onClick={clearDraftTasks}
            >
              <Eraser aria-hidden="true" className="size-3.5" />
              {dictionary.calendar.bulkClearTasks}
            </ModalActionButton>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <ModalActionButton onClick={handleClose}>
              <X aria-hidden="true" className="size-3.5" />
              {dictionary.actions.cancel}
            </ModalActionButton>
            {isCreateMode ? (
              <ModalActionButton
                tone="secondary"
                disabled={isSubmitting}
                onClick={() => void applyBulkRange(true)}
              >
                <CheckCheck aria-hidden="true" className="size-3.5" />
                {dictionary.calendar.bulkApplyAndClose}
              </ModalActionButton>
            ) : null}
            <ModalActionButton
              tone={isCreateMode ? 'accent' : 'danger'}
              disabled={isSubmitting}
              onClick={() =>
                void (isCreateMode ? applyBulkRange() : clearBulkRange())
              }
            >
              {isCreateMode ? (
                <Plus aria-hidden="true" className="size-3.5" />
              ) : (
                <Trash2 aria-hidden="true" className="size-3.5" />
              )}
              {isCreateMode
                ? dictionary.calendar.bulkApply
                : dictionary.calendar.bulkClearApply}
            </ModalActionButton>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function BulkWeekdays({
  selected,
  onToggle,
}: {
  selected: WeekdayIndex[];
  onToggle: (weekday: WeekdayIndex) => void;
}) {
  const { dictionary } = useAppContext();

  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
      {weekdayOptions.map((weekday) => {
        const isSelected = selected.includes(weekday);

        return (
          <button
            key={weekday}
            type="button"
            aria-pressed={isSelected}
            className={`h-8 rounded-full px-3 text-sm font-medium shadow-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e] ${
              isSelected
                ? 'bg-[#f0c38e] text-[#253241] shadow-[0_12px_24px_rgba(240,195,142,0.16)]'
                : 'bg-white/8 text-[#aebac8] hover:bg-[#f0c38e]/14 hover:text-[#fff9f2]'
            }`}
            onClick={() => onToggle(weekday)}
          >
            {dictionary.calendar.weekdays[weekday]}
          </button>
        );
      })}
    </div>
  );
}

function BulkChecklistSurface({
  draftItems,
  setDraftItems,
}: {
  draftItems: BulkChecklistDraftItem[];
  setDraftItems: React.Dispatch<React.SetStateAction<BulkChecklistDraftItem[]>>;
}) {
  const { dictionary, scope } = useAppContext();
  const {
    actionPreferences,
    applyActionPreferencesToOtherSurface,
    setActionPreferences,
  } = useTaskTreeRowActionPreferences('checklist_item');
  const { completionSettings } = useCompletionStates('checklist_item');
  const categoryTags = useCategoryTags(scope, 'checklist_item');
  const categoryTagMap = new Map(categoryTags.map((tag) => [tag.id, tag]));
  const rows = useMemo(
    () => buildVisibleBulkChecklistDraftRows(draftItems),
    [draftItems],
  );
  const visibleItemIds = useMemo(() => rows.map((row) => row.item.id), [rows]);
  const {
    clearSelection,
    isSelected,
    isSelectionMode,
    selectedCount,
    selectedIds,
    toggleSelect,
  } = useTreeSelection(visibleItemIds);

  const createRootItem = useCallback(() => {
    const newId = createId();
    setDraftItems((currentItems) =>
      createBulkChecklistDraftItem(currentItems, { id: newId }),
    );
    return newId;
  }, [setDraftItems]);
  const selectedItems = draftItems.filter((item) => selectedIds.has(item.id));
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
    (nextValues: TaskCompletionValues) => {
      setDraftItems((currentItems) =>
        currentItems.map((currentItem) =>
          selectedIds.has(currentItem.id)
            ? {
                ...currentItem,
                checked: nextValues.completed,
                ignored: nextValues.ignored,
                markLevel: nextValues.markLevel,
              }
            : currentItem,
        ),
      );
    },
    [selectedIds, setDraftItems],
  );
  const selectedLabel = formatSelectionLabel({
    count: selectedCount,
    plural: dictionary.dayEditor.itemsSelected,
    singular: dictionary.dayEditor.itemSelected,
  });

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <TreeListPanel
        addLabel={dictionary.dayEditor.addItem}
        clearSelectionLabel={selectedLabel}
        emptyLabel={dictionary.calendar.bulkEmptyChecklist}
        hasRows={rows.length > 0}
        isSelectionMode={isSelectionMode}
        surface="none"
        onAddRoot={createRootItem}
        onClearSelection={clearSelection}
        selectionActions={
          <TaskTreeBulkActions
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
            onAssignCategory={async (categoryTagId) => {
              setDraftItems((currentItems) =>
                currentItems.map((item) =>
                  selectedIds.has(item.id) ? { ...item, categoryTagId } : item,
                ),
              );
            }}
            onDelete={() => {
              setDraftItems((currentItems) =>
                [...selectedIds].reduce(
                  (nextItems, selectedId) =>
                    deleteBulkChecklistDraftItem(nextItems, selectedId),
                  currentItems,
                ),
              );
              clearSelection();
            }}
            onToggleChecked={toggleSelectedItemsChecked}
            onToggleBold={async () => {
              const nextBold = !allSelectedBold;
              setDraftItems((currentItems) =>
                currentItems.map((item) =>
                  selectedIds.has(item.id) ? { ...item, bold: nextBold } : item,
                ),
              );
            }}
            onTogglePriority={async () => {
              const nextPriority = !allSelectedPriority;
              setDraftItems((currentItems) =>
                currentItems.map((item) =>
                  selectedIds.has(item.id)
                    ? { ...item, priority: nextPriority }
                    : item,
                ),
              );
            }}
          />
        }
        toolbarActions={
          <>
            <IconButton
              aria-label={dictionary.calendar.sortByTime}
              size="compact"
              className="rounded-full bg-white/8 text-[#aebac8] hover:bg-white/12 hover:text-[#fff9f2] focus-visible:outline-[#f0c38e]"
              onClick={() =>
                setDraftItems((currentItems) =>
                  reorderBulkChecklistDraftItemsByScheduledTime(currentItems),
                )
              }
            >
              <Clock3 aria-hidden="true" className="size-4" />
            </IconButton>
            <TaskTreeRowActionsMenu
              labels={{
                actions: {
                  add: dictionary.dayEditor.addChild,
                  bold: dictionary.dayEditor.bulkBold,
                  category: dictionary.dayEditor.bulkCategory,
                  clearCategory: dictionary.dayEditor.clearCategory,
                  delete: dictionary.dayEditor.bulkDelete,
                  drag: dictionary.dayEditor.dragAndDrop,
                  indent: dictionary.dayEditor.indentItem,
                  moveDown: dictionary.dayEditor.moveItemDown,
                  moveUp: dictionary.dayEditor.moveItemUp,
                  outdent: dictionary.dayEditor.outdentItem,
                  priority: dictionary.dayEditor.bulkPriority,
                  scheduledTime: dictionary.dayEditor.itemTime,
                  scheduledDate: dictionary.dayEditor.itemDate,
                },
                applyToOtherSurface: dictionary.dayEditor.applyToOtherSurface,
                close: dictionary.actions.cancel,
                configure: dictionary.dayEditor.configurePreferences,
                hidden: dictionary.dayEditor.actionHidden,
                inline: dictionary.dayEditor.actionOnRow,
                menu: dictionary.dayEditor.actionInMenu,
                reset: dictionary.dayEditor.resetPreferences,
                title: dictionary.dayEditor.preferencesTitle,
                visible: dictionary.dayEditor.actionVisible,
              }}
              value={actionPreferences}
              onApplyToOtherSurface={(nextPreferences) =>
                void applyActionPreferencesToOtherSurface(nextPreferences)
              }
              onChange={setActionPreferences}
            />
          </>
        }
      >
        {rows.map((row) => (
          <BulkChecklistRow
            completionSettings={completionSettings}
            key={row.item.id}
            actionPreferences={actionPreferences}
            categoryTagMap={categoryTagMap}
            isSelected={isSelected(row.item.id)}
            isSelectionMode={isSelectionMode}
            row={row}
            rows={rows}
            selectedIds={selectedIds}
            onBulkToggleChecked={toggleSelectedItemsChecked}
            onClearSelection={clearSelection}
            onToggleSelect={toggleSelect}
            setDraftItems={setDraftItems}
          />
        ))}
      </TreeListPanel>
    </section>
  );
}

function BulkChecklistRow({
  actionPreferences,
  categoryTagMap,
  completionSettings,
  isSelected,
  isSelectionMode,
  row,
  rows,
  selectedIds,
  onBulkToggleChecked,
  onClearSelection,
  onToggleSelect,
  setDraftItems,
}: {
  actionPreferences: TaskTreeRowActionPreferences;
  categoryTagMap: Map<string, { colorHex: string; name: string }>;
  completionSettings: TaskCompletionSettings;
  isSelected: boolean;
  isSelectionMode: boolean;
  row: VisibleBulkChecklistDraftRow;
  rows: VisibleBulkChecklistDraftRow[];
  selectedIds: Set<string>;
  onBulkToggleChecked: (nextValues: TaskCompletionValues) => void;
  onClearSelection: () => void;
  onToggleSelect: (id: string, shiftKey: boolean) => void;
  setDraftItems: React.Dispatch<React.SetStateAction<BulkChecklistDraftItem[]>>;
}) {
  const { dictionary } = useAppContext();
  const { item, depth, hasChildren } = row;
  const siblingIds = rows
    .filter((currentRow) => currentRow.item.parentId === item.parentId)
    .map((currentRow) => currentRow.item.id);
  const siblingIndex = siblingIds.indexOf(item.id);

  function moveItemToTarget({
    itemId,
    targetItemId,
    placement,
  }: {
    itemId: string;
    targetItemId: string;
    placement: 'before' | 'child' | 'after';
  }) {
    setDraftItems((currentItems) =>
      placement === 'child'
        ? moveBulkChecklistDraftItemToParent(currentItems, itemId, targetItemId)
        : moveBulkChecklistDraftItemToTarget(
            currentItems,
            itemId,
            targetItemId,
            placement,
          ),
    );
  }

  return (
    <TaskTreeEditableRow
      actionPreferences={actionPreferences}
      bold={item.bold}
      categoryTagId={item.categoryTagId}
      categoryTagMap={categoryTagMap}
      checked={item.checked}
      completionSettings={completionSettings}
      ignored={item.ignored}
      markLevel={item.markLevel}
      collapsed={item.collapsed}
      depth={depth}
      hasChildren={hasChildren}
      inputDataAttribute="data-bulk-checklist-input"
      inputSelector={bulkChecklistInputSelector}
      isFirstSibling={siblingIndex === 0}
      isLastSibling={siblingIndex === siblingIds.length - 1}
      itemId={item.id}
      labels={{
        ...dictionary.dayEditor,
        cancel: dictionary.actions.cancel,
        delete: dictionary.actions.delete,
      }}
      parentId={item.parentId}
      priority={item.priority}
      scheduledTime={item.scheduledTime}
      selection={{
        isSelected,
        isSelectionMode,
        onBulkAssignCategory: async (categoryTagId) => {
          setDraftItems((currentItems) =>
            currentItems.map((currentItem) =>
              selectedIds.has(currentItem.id)
                ? { ...currentItem, categoryTagId }
                : currentItem,
            ),
          );
        },
        onBulkDelete: () => {
          setDraftItems((currentItems) =>
            [...selectedIds].reduce(
              (nextItems, selectedId) =>
                deleteBulkChecklistDraftItem(nextItems, selectedId),
              currentItems,
            ),
          );
          onClearSelection();
        },
        onBulkToggleChecked,
        onToggle: (shiftKey) => onToggleSelect(item.id, shiftKey),
      }}
      siblingIds={siblingIds}
      surface="checklist_item"
      text={item.text}
      showScheduledTime={true}
      isDraft
      onAssignCategory={(categoryTagId) =>
        setDraftItems((currentItems) =>
          assignBulkChecklistDraftItemCategory(
            currentItems,
            item.id,
            categoryTagId,
          ),
        )
      }
      onCreateChild={() => {
        const newId = createId();
        setDraftItems((currentItems) =>
          createBulkChecklistDraftChild(currentItems, item.id, newId),
        );

        return newId;
      }}
      onCreateSibling={() => {
        const newId = createId();
        setDraftItems((currentItems) =>
          createBulkChecklistDraftItem(currentItems, {
            id: newId,
            parentId: item.parentId,
            afterItemId: item.id,
          }),
        );
        return newId;
      }}
      onDelete={() =>
        setDraftItems((currentItems) =>
          deleteBulkChecklistDraftItem(currentItems, item.id),
        )
      }
      onIndent={() =>
        setDraftItems((currentItems) =>
          indentBulkChecklistDraftItem(currentItems, item.id),
        )
      }
      onMoveTo={moveItemToTarget}
      onMoveDown={() =>
        setDraftItems((currentItems) =>
          reorderBulkChecklistDraftItem(currentItems, item.id, 'down'),
        )
      }
      onMoveUp={() =>
        setDraftItems((currentItems) =>
          reorderBulkChecklistDraftItem(currentItems, item.id, 'up'),
        )
      }
      onOutdent={() =>
        setDraftItems((currentItems) =>
          outdentBulkChecklistDraftItem(currentItems, item.id),
        )
      }
      onSaveText={(text) =>
        setDraftItems((currentItems) =>
          updateBulkChecklistDraftItemText(currentItems, item.id, text),
        )
      }
      onTextChange={(text) =>
        setDraftItems((currentItems) =>
          updateBulkChecklistDraftItemText(currentItems, item.id, text),
        )
      }
      onSaveTime={(scheduledTime) =>
        setDraftItems((currentItems) =>
          updateBulkChecklistDraftItemScheduledTime(
            currentItems,
            item.id,
            scheduledTime,
          ),
        )
      }
      onSetCompletion={(nextValues) =>
        setDraftItems((currentItems) =>
          currentItems.map((currentItem) =>
            currentItem.id === item.id
              ? {
                  ...currentItem,
                  checked: nextValues.completed,
                  ignored: nextValues.ignored,
                  markLevel: nextValues.markLevel,
                }
              : currentItem,
          ),
        )
      }
      onToggleChecked={() =>
        setDraftItems((currentItems) =>
          toggleBulkChecklistDraftItemChecked(
            currentItems,
            item.id,
            completionSettings,
          ),
        )
      }
      onToggleBold={() =>
        setDraftItems((currentItems) =>
          toggleBulkChecklistDraftItemBold(currentItems, item.id),
        )
      }
      onToggleCollapsed={() =>
        setDraftItems((currentItems) =>
          toggleBulkChecklistDraftItemCollapsed(currentItems, item.id),
        )
      }
      onTogglePriority={() =>
        setDraftItems((currentItems) =>
          toggleBulkChecklistDraftItemPriority(currentItems, item.id),
        )
      }
    />
  );
}
