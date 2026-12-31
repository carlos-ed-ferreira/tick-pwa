'use client';

import { CalendarClock, LayoutList } from 'lucide-react';
import {
  buildCompletionStateSettings,
  TaskTreeRowActionsMenu,
  type TaskTreePreferenceSetting,
} from '@/components/app';
import { useAreas } from '@/features/areas/area-scope';
import {
  defaultCategoryViewMode,
  useCategoryViewMode,
  type CategoryViewMode,
} from '@/hooks/use-category-view-mode';
import { useCompletionStates } from '@/hooks/use-completion-states';
import { useTaskTreeRowActionPreferences } from '@/hooks/use-task-tree-row-action-visibility';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { useAppContext } from '@/providers';

function buildBusySetting(
  labels: Dictionary['areas'],
  busy: boolean,
  setBusy: (enabled: boolean) => void,
): TaskTreePreferenceSetting {
  return {
    choices: [
      { label: labels.busyHide, value: 'false' },
      { label: labels.busyShow, value: 'true' },
    ],
    defaultValue: 'false',
    icon: CalendarClock,
    key: 'busySlots',
    label: labels.busySetting,
    value: String(busy),
    onChange: (value) => setBusy(value === 'true'),
  };
}

function buildMenuLabels(dictionary: Dictionary) {
  return {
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
  };
}

function useChecklistSettings(): TaskTreePreferenceSetting[] {
  const { dictionary } = useAppContext();
  const { areaId, busy, setBusy } = useAreas();
  const { setViewMode, viewMode } = useCategoryViewMode(
    'checklist_item',
    areaId,
  );
  const { completionSettings, setCompletionSettings } = useCompletionStates(
    'checklist_item',
    areaId,
  );

  return [
    {
      choices: [
        {
          label: dictionary.calendar.viewModeList,
          value: 'list',
        },
        {
          label: dictionary.calendar.viewModeTabs,
          value: 'tabs',
        },
      ],
      defaultValue: defaultCategoryViewMode,
      icon: LayoutList,
      key: 'viewMode',
      label: dictionary.calendar.viewMode,
      value: viewMode,
      onChange: (nextViewMode) => setViewMode(nextViewMode as CategoryViewMode),
    },
    ...(areaId ? [buildBusySetting(dictionary.areas, busy, setBusy)] : []),
    ...buildCompletionStateSettings({
      completionSettings,
      labels: {
        completionIgnoredState: dictionary.dayEditor.completionIgnoredState,
        completionLevels: dictionary.dayEditor.completionLevels,
        settingDisabled: dictionary.dayEditor.settingDisabled,
        settingEnabled: dictionary.dayEditor.settingEnabled,
      },
      onChange: setCompletionSettings,
    }),
  ];
}

export function ChecklistPreferencesMenu() {
  const { dictionary } = useAppContext();
  const { areaId } = useAreas();
  const settings = useChecklistSettings();
  const {
    actionPreferences,
    applyActionPreferencesToOtherSurface,
    setActionPreferences,
  } = useTaskTreeRowActionPreferences('checklist_item', areaId);

  return (
    <TaskTreeRowActionsMenu
      labels={buildMenuLabels(dictionary)}
      settings={settings}
      value={actionPreferences}
      onApplyToOtherSurface={(nextPreferences) =>
        void applyActionPreferencesToOtherSurface(nextPreferences)
      }
      onChange={setActionPreferences}
    />
  );
}
