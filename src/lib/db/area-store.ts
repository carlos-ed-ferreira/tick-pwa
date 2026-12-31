import type { AppScope, Area, AreaFilter } from '@/lib/domain';
import {
  filterTreeByArea,
  resolveAreaFilter,
  resolveAreas,
  type ChecklistItem,
} from '@/lib/domain';
import { db } from './database';

export async function readAreas(scope: AppScope): Promise<Area[]> {
  return resolveAreas(
    scope.id,
    await db.areas.where('scopeId').equals(scope.id).toArray(),
  );
}

export async function createAreaItemFilter(
  scope: AppScope,
  area: AreaFilter | undefined,
): Promise<(items: ChecklistItem[]) => ChecklistItem[]> {
  if (area === undefined) {
    return (items) => items;
  }

  const areas = await readAreas(scope);
  const filter = resolveAreaFilter(areas, area);

  return (items) => filterTreeByArea(items, areas, filter);
}
