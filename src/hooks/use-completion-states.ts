'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef } from 'react';
import { getAreaPreference } from '@/lib/db/area-preferences';
import { setScopedPreference } from '@/lib/db/scoped-preferences';
import {
  defaultTaskCompletionSettings,
  normalizeTaskCompletionSettings,
  type TaskCompletionSettings,
} from '@/lib/domain';
import {
  getAreaPreferenceKey,
  getCompletionStatesPreferenceKey,
} from '@/lib/supabase/account-preferences';
import { useAppContext } from '@/providers';

export function useCompletionStates(
  surface: 'checklist_item' | 'goal_step',
  areaId: string | null = null,
) {
  const { scope } = useAppContext();
  const baseKey = getCompletionStatesPreferenceKey(surface);
  const preferenceKey = areaId
    ? getAreaPreferenceKey(baseKey, areaId)
    : baseKey;
  const storedSettings = useLiveQuery(
    () =>
      scope
        ? getAreaPreference<TaskCompletionSettings>(baseKey, areaId, scope)
        : Promise.resolve(null),
    [baseKey, areaId, scope?.id],
    null,
  );
  const completionSettings =
    storedSettings === null
      ? defaultTaskCompletionSettings
      : normalizeTaskCompletionSettings(storedSettings);

  const latestSettingsRef = useRef(completionSettings);

  useEffect(() => {
    latestSettingsRef.current = completionSettings;
  }, [completionSettings]);

  const setCompletionSettings = useCallback(
    (
      update:
        | TaskCompletionSettings
        | ((current: TaskCompletionSettings) => TaskCompletionSettings),
    ) => {
      if (!scope) {
        return;
      }

      const nextSettings = normalizeTaskCompletionSettings(
        typeof update === 'function'
          ? update(latestSettingsRef.current)
          : update,
      );
      latestSettingsRef.current = nextSettings;

      void setScopedPreference({
        key: preferenceKey,
        scope,
        value: nextSettings,
      });
    },
    [preferenceKey, scope],
  );

  return { completionSettings, setCompletionSettings };
}
