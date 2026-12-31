'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { getLocalPreference, setLocalPreference } from '@/lib/db';
import { useAppContext } from '@/providers';

export function useLocalPreference<TValue>(
  key: string,
  fallback: TValue,
): [TValue, (value: TValue) => void] {
  const { scope } = useAppContext();
  const stored = useLiveQuery(
    () =>
      scope ? getLocalPreference<TValue>(key, scope) : Promise.resolve(null),
    [key, scope?.id],
    null,
  );

  return [
    stored ?? fallback,
    (value) => {
      if (scope) {
        void setLocalPreference(key, value, scope);
      }
    },
  ];
}
