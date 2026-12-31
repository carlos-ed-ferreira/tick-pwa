'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback } from 'react';
import { getAreaPreference } from '@/lib/db/area-preferences';
import { setScopedPreference } from '@/lib/db/scoped-preferences';
import {
  getAreaPreferenceKey,
  getCategoryViewModePreferenceKey,
} from '@/lib/supabase/account-preferences';
import { useAppContext } from '@/providers';

export type CategoryViewMode = 'list' | 'tabs';

export const defaultCategoryViewMode: CategoryViewMode = 'list';

export function isCategoryViewMode(value: unknown): value is CategoryViewMode {
  return value === 'list' || value === 'tabs';
}

export function useCategoryViewMode(
  surface: 'checklist_item' | 'goal_step',
  areaId: string | null = null,
) {
  const { scope } = useAppContext();
  const baseKey = getCategoryViewModePreferenceKey(surface);
  const preferenceKey = areaId
    ? getAreaPreferenceKey(baseKey, areaId)
    : baseKey;
  const storedViewMode = useLiveQuery(
    () =>
      scope
        ? getAreaPreference<CategoryViewMode>(baseKey, areaId, scope)
        : Promise.resolve(null),
    [baseKey, areaId, scope?.id],
    null,
  );
  const viewMode = isCategoryViewMode(storedViewMode)
    ? storedViewMode
    : defaultCategoryViewMode;

  const setViewMode = useCallback(
    (nextViewMode: CategoryViewMode) => {
      if (!scope) {
        return;
      }

      void setScopedPreference({
        key: preferenceKey,
        scope,
        value: nextViewMode,
      });
    },
    [preferenceKey, scope],
  );

  return { setViewMode, viewMode };
}
