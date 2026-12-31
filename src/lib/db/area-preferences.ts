import type { AppScope } from '@/lib/domain';
import {
  AREA_BUSY_SLOTS_PREFERENCE_KEY,
  getAreaPreferenceKey,
  type AreaPreferenceBaseKey,
} from '@/lib/supabase/account-preferences';
import { getScopedPreference, setScopedPreference } from './scoped-preferences';

export async function getAreaPreference<TValue>(
  baseKey: string,
  areaId: string | null,
  scope: AppScope,
): Promise<TValue | null> {
  const ownValue = areaId
    ? await getScopedPreference<TValue>(
        getAreaPreferenceKey(baseKey, areaId),
        scope,
      )
    : null;

  return ownValue ?? getScopedPreference<TValue>(baseKey, scope);
}

export function setAreaPreference<TValue>({
  areaId,
  baseKey,
  scope,
  value,
}: {
  areaId: string | null;
  baseKey: AreaPreferenceBaseKey;
  scope: AppScope;
  value: TValue;
}): Promise<void> {
  return setScopedPreference({
    key: areaId ? getAreaPreferenceKey(baseKey, areaId) : baseKey,
    scope,
    value,
  });
}

export async function getAreaBusySlotsEnabled(
  areaId: string,
  scope: AppScope,
): Promise<boolean> {
  return (
    (await getScopedPreference<boolean>(
      getAreaPreferenceKey(AREA_BUSY_SLOTS_PREFERENCE_KEY, areaId),
      scope,
    )) === true
  );
}

export function setAreaBusySlotsEnabled({
  areaId,
  enabled,
  scope,
}: {
  areaId: string;
  enabled: boolean;
  scope: AppScope;
}): Promise<void> {
  return setAreaPreference({
    areaId,
    baseKey: AREA_BUSY_SLOTS_PREFERENCE_KEY,
    scope,
    value: enabled,
  });
}
