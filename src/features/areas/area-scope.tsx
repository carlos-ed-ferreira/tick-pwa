'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { toast } from '@/components/ui';
import {
  db,
  getAreaBusySlotsEnabled,
  getLocalPreference,
  setAreaBusySlotsEnabled,
  setLocalPreference,
} from '@/lib/db';
import {
  ALL_AREAS_FILTER,
  getEnabledAreas,
  resolveAreaFilter,
  resolveAreas,
  resolveCreationAreaId,
  type AppScope,
  type Area,
  type AreaFilter,
} from '@/lib/domain';
import { useAppContext } from '@/providers';

interface AreaPreferences {
  filter: AreaFilter;
  lastAreaId: string | null;
}

interface AreaState {
  areaId: string | null;
  areas: Area[];
  busy: boolean;
  creationAreaId: string | null;
  enabled: Area[];
  filter: AreaFilter;
  setBusy: (enabled: boolean) => void;
  update: (change: Partial<AreaPreferences>) => void;
}

const preferenceKey = 'dayAreaFilter';
const initialPreferences: AreaPreferences = {
  filter: ALL_AREAS_FILTER,
  lastAreaId: null,
};
const emptyState: AreaState = {
  areaId: null,
  areas: [],
  busy: false,
  creationAreaId: null,
  enabled: [],
  filter: ALL_AREAS_FILTER,
  setBusy: () => undefined,
  update: () => undefined,
};

const AreaContext = createContext<AreaState>(emptyState);

export function useAreas(): AreaState {
  return useContext(AreaContext);
}

function useStoredAreas(scope: AppScope) {
  return useLiveQuery(async () => {
    const [stored, preferences] = await Promise.all([
      db.areas.where('scopeId').equals(scope.id).toArray(),
      getLocalPreference<AreaPreferences>(preferenceKey, scope),
    ]);

    return { areas: resolveAreas(scope.id, stored), preferences };
  }, [scope.id]);
}

function useBusyPreference(scope: AppScope, areaId: string | null) {
  return useLiveQuery(
    () =>
      areaId ? getAreaBusySlotsEnabled(areaId, scope) : Promise.resolve(false),
    [areaId, scope.id],
    false,
  );
}

function ScopedAreas({
  children,
  fallback,
  scope,
}: {
  children: ReactNode;
  fallback: ReactNode;
  scope: AppScope;
}) {
  const { dictionary } = useAppContext();
  const [override, setOverride] = useState<AreaPreferences | null>(null);
  const snapshot = useStoredAreas(scope);
  const areas = snapshot?.areas ?? [];
  const preferences = override ?? snapshot?.preferences ?? initialPreferences;
  const filter = resolveAreaFilter(areas, preferences.filter);
  const enabled = getEnabledAreas(areas);
  const areaId = enabled.find((area) => area.id === filter)?.id ?? null;
  const busy = useBusyPreference(scope, areaId);

  if (!snapshot) {
    return fallback;
  }

  const reportFailure = () => toast.error(dictionary.day.saveFailed);

  return (
    <AreaContext.Provider
      value={{
        areaId,
        areas,
        busy,
        creationAreaId: resolveCreationAreaId({
          areas,
          filter,
          lastAreaId: preferences.lastAreaId,
        }),
        enabled,
        filter,
        setBusy: (isEnabled) => {
          if (areaId) {
            void setAreaBusySlotsEnabled({
              areaId,
              enabled: isEnabled,
              scope,
            }).catch(reportFailure);
          }
        },
        update: (change) => {
          const next = { ...preferences, ...change };

          setOverride(next);
          void setLocalPreference(preferenceKey, next, scope).catch(
            reportFailure,
          );
        },
      }}
    >
      {children}
    </AreaContext.Provider>
  );
}

export function useAreaDestination() {
  const { creationAreaId } = useAreas();
  const [selected, setSelected] = useState<string | null | undefined>();

  const resetArea = useCallback(() => setSelected(undefined), []);

  return {
    areaId: selected === undefined ? creationAreaId : selected,
    resetArea,
    selectArea: setSelected as (areaId: string | null) => void,
  };
}

export function AreaScope({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { scope } = useAppContext();

  return scope ? (
    <ScopedAreas key={scope.id} fallback={fallback} scope={scope}>
      {children}
    </ScopedAreas>
  ) : (
    children
  );
}
