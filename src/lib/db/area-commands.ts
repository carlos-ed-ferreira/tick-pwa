import type { AppScope, Area, AreaNameError } from '@/lib/domain';
import {
  createId,
  createReorderedRank,
  createSortRankBetween,
  normalizeAreaName,
  validateAreaName,
} from '@/lib/domain';
import { builtinAreaNames } from '@/lib/i18n/area-names';
import { readAreas } from './area-store';
import { db } from './database';
import { createSyncMetadata, createTimestamp } from './entity-metadata';
import { persistEntity, touchEntity } from './entity-persistence';

export const DEFAULT_AREA_ICON = 'shapes';

export type AreaCommandResult =
  | { ok: true; area: Area }
  | { ok: false; error: AreaNameError | 'not_found' };

function findNameError(
  areas: readonly Area[],
  name: string,
  areaId: string | null = null,
): AreaNameError | null {
  for (const builtinNames of builtinAreaNames) {
    const error = validateAreaName({ areaId, areas, builtinNames, name });

    if (error) {
      return error;
    }
  }

  return null;
}

export function createArea({
  icon = DEFAULT_AREA_ICON,
  name,
  scope,
}: {
  icon?: string;
  name: string;
  scope: AppScope;
}): Promise<AreaCommandResult> {
  return db.transaction(
    'rw',
    db.syncOutbox,
    db.areas,
    async (): Promise<AreaCommandResult> => {
      const areas = await readAreas(scope);
      const error = findNameError(areas, name);

      if (error) {
        return { ok: false, error };
      }

      const now = createTimestamp();
      const area: Area = {
        id: createId(),
        scopeId: scope.id,
        builtinKey: null,
        name: normalizeAreaName(name),
        icon,
        position: createSortRankBetween(areas.at(-1)?.position ?? null, null),
        enabled: true,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        ...createSyncMetadata(scope, now),
      };

      await persistEntity(scope, 'area', area, ['created']);

      return { ok: true, area };
    },
  );
}

function changeArea(
  scope: AppScope,
  areaId: string,
  change: (area: Area, areas: Area[]) => Partial<Area> | AreaNameError,
): Promise<AreaCommandResult> {
  return db.transaction(
    'rw',
    db.syncOutbox,
    db.areas,
    async (): Promise<AreaCommandResult> => {
      const areas = await readAreas(scope);
      const area = areas.find(({ id }) => id === areaId);

      if (!area) {
        return { ok: false, error: 'not_found' };
      }

      const changes = change(area, areas);

      if (typeof changes === 'string') {
        return { ok: false, error: changes };
      }

      const next = { ...area, ...changes };

      if (JSON.stringify(next) === JSON.stringify(area)) {
        return { ok: true, area };
      }

      const updated = touchEntity(scope, next);

      await persistEntity(scope, 'area', updated, Object.keys(changes));

      return { ok: true, area: updated };
    },
  );
}

export function updateArea({
  areaId,
  icon,
  name,
  scope,
}: {
  areaId: string;
  icon?: string;
  name?: string;
  scope: AppScope;
}): Promise<AreaCommandResult> {
  return changeArea(scope, areaId, (area, areas) => {
    const isBuiltinName =
      name !== undefined &&
      area.builtinKey !== null &&
      builtinAreaNames.some(
        (names) =>
          names[area.builtinKey as keyof typeof names] ===
          normalizeAreaName(name),
      );
    const error =
      name === undefined ? null : findNameError(areas, name, areaId);

    if (error) {
      return error;
    }

    return {
      icon: icon ?? area.icon,
      name:
        name === undefined
          ? area.name
          : isBuiltinName
            ? ''
            : normalizeAreaName(name),
    };
  });
}

export function setAreaEnabled({
  areaId,
  enabled,
  scope,
}: {
  areaId: string;
  enabled: boolean;
  scope: AppScope;
}): Promise<AreaCommandResult> {
  return changeArea(scope, areaId, () => ({ enabled }));
}

export function reorderArea({
  areaId,
  direction,
  scope,
}: {
  areaId: string;
  direction: 'up' | 'down';
  scope: AppScope;
}): Promise<AreaCommandResult> {
  return changeArea(scope, areaId, (area, areas) => ({
    position:
      createReorderedRank({
        direction,
        itemId: area.id,
        items: areas.map(({ id, position }) => ({ id, sortRank: position })),
      }) ?? area.position,
  }));
}
