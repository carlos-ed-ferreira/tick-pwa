'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useMemo } from 'react';
import {
  copyTaskTreeRowActionPreferences,
  defaultTaskTreeRowActionPreferences,
  taskTreeRowPlacementActions,
  type TaskTreeRowActionPlacement,
  type TaskTreeRowActionPreferences,
} from '@/components/app/task-tree-row-action-visibility';
import { getAreaPreference } from '@/lib/db/area-preferences';
import {
  getScopedPreference,
  setScopedPreference,
} from '@/lib/db/scoped-preferences';
import {
  getAreaPreferenceKey,
  getTaskTreeRowActionsPreferenceKey,
} from '@/lib/supabase/account-preferences';
import { useAppContext } from '@/providers';

function isPlacement(value: unknown): value is TaskTreeRowActionPlacement {
  return value === 'hidden' || value === 'inline' || value === 'menu';
}

function normalizePreferences(
  value: Partial<TaskTreeRowActionPreferences> | null,
): TaskTreeRowActionPreferences {
  const normalized = { ...defaultTaskTreeRowActionPreferences };

  for (const action of taskTreeRowPlacementActions) {
    if (isPlacement(value?.[action])) {
      normalized[action] = value[action];
    }
  }

  normalized.drag =
    typeof value?.drag === 'boolean' ? value.drag : normalized.drag;
  normalized.scheduledTime =
    typeof value?.scheduledTime === 'boolean'
      ? value.scheduledTime
      : normalized.scheduledTime;
  normalized.scheduledDate =
    typeof value?.scheduledDate === 'boolean'
      ? value.scheduledDate
      : normalized.scheduledDate;

  return normalized;
}

export function useTaskTreeRowActionPreferences(
  surface: 'checklist_item' | 'goal_step',
  areaId: string | null = null,
) {
  const { scope } = useAppContext();
  const baseKey = getTaskTreeRowActionsPreferenceKey(surface);
  const preferenceKey = areaId
    ? getAreaPreferenceKey(baseKey, areaId)
    : baseKey;
  const otherPreferenceKey = getTaskTreeRowActionsPreferenceKey(
    surface === 'checklist_item' ? 'goal_step' : 'checklist_item',
  );
  const storedPreferences = useLiveQuery(
    () =>
      scope
        ? getAreaPreference<Partial<TaskTreeRowActionPreferences>>(
            baseKey,
            areaId,
            scope,
          )
        : Promise.resolve(null),
    [baseKey, areaId, scope?.id],
    null,
  );
  const actionPreferences = useMemo(
    () => normalizePreferences(storedPreferences),
    [storedPreferences],
  );

  const setActionPreferences = useCallback(
    (nextPreferences: TaskTreeRowActionPreferences) => {
      if (!scope) {
        return;
      }

      void setScopedPreference({
        key: preferenceKey,
        scope,
        value: normalizePreferences(nextPreferences),
      });
    },
    [preferenceKey, scope],
  );

  const applyActionPreferencesToOtherSurface = useCallback(
    async (nextPreferences: TaskTreeRowActionPreferences) => {
      if (!scope) {
        return;
      }

      const storedTargetPreferences = await getScopedPreference<
        Partial<TaskTreeRowActionPreferences>
      >(otherPreferenceKey, scope);
      const targetPreferences = normalizePreferences(storedTargetPreferences);

      await setScopedPreference({
        key: otherPreferenceKey,
        scope,
        value: copyTaskTreeRowActionPreferences({
          source: normalizePreferences(nextPreferences),
          target: targetPreferences,
        }),
      });
    },
    [otherPreferenceKey, scope],
  );

  return {
    actionPreferences,
    applyActionPreferencesToOtherSurface,
    setActionPreferences,
  };
}
