import { compareSortRanks } from './sort-rank';
import type {
  AppScopeId,
  Area,
  AreaMember,
  BuiltinAreaKey,
  CategoryTag,
} from './types';

export const ALL_AREAS_FILTER = 'all';
export const UNASSIGNED_AREA_FILTER = 'unassigned';
export const MAX_AREA_NAME_LENGTH = 40;

export type AreaFilter = string;
export type AreaNameLookup = Readonly<Record<BuiltinAreaKey, string>>;
export type AreaNameError = 'required' | 'too_long' | 'duplicate';

export const builtinAreaKeys: readonly BuiltinAreaKey[] = [
  'personal',
  'work',
  'studies',
];

const builtinAreaPositions: Record<BuiltinAreaKey, string> = {
  personal: 'A',
  work: 'K',
  studies: 'U',
};

const BUILTIN_AREA_TIMESTAMP = '1970-01-01T00:00:00.000Z';

export function buildBuiltinAreaId(
  scopeId: AppScopeId,
  key: BuiltinAreaKey,
): string {
  return `area:${scopeId}:${key}`;
}

export function createBuiltinArea(
  scopeId: AppScopeId,
  key: BuiltinAreaKey,
): Area {
  return {
    id: buildBuiltinAreaId(scopeId, key),
    scopeId,
    builtinKey: key,
    name: '',
    icon: key,
    position: builtinAreaPositions[key],
    enabled: true,
    createdAt: BUILTIN_AREA_TIMESTAMP,
    updatedAt: BUILTIN_AREA_TIMESTAMP,
    deletedAt: null,
    syncStatus: scopeId.startsWith('guest:') ? 'local' : 'synced',
    remoteRevision: null,
    clientUpdatedAt: BUILTIN_AREA_TIMESTAMP,
  };
}

export function sortAreas(areas: readonly Area[]): Area[] {
  return [...areas].sort(
    (left, right) =>
      compareSortRanks(left.position, right.position) ||
      left.id.localeCompare(right.id),
  );
}

export function resolveAreas(
  scopeId: AppScopeId,
  storedAreas: readonly Area[],
): Area[] {
  const stored = new Map(storedAreas.map((area) => [area.id, area]));
  const builtins = builtinAreaKeys.map((key) =>
    createBuiltinArea(scopeId, key),
  );

  return sortAreas([
    ...builtins.filter((area) => !stored.has(area.id)),
    ...storedAreas.filter((area) => area.deletedAt === null),
  ]);
}

export function getEnabledAreas(areas: readonly Area[]): Area[] {
  return areas.filter((area) => area.enabled);
}

export function normalizeAreaName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

export function getAreaNameKey(name: string): string {
  return normalizeAreaName(name).toLocaleLowerCase();
}

export function getAreaName(area: Area, builtinNames: AreaNameLookup): string {
  return area.name || (area.builtinKey ? builtinNames[area.builtinKey] : '');
}

export function validateAreaName({
  areaId = null,
  areas,
  builtinNames,
  name,
}: {
  areaId?: string | null;
  areas: readonly Area[];
  builtinNames: AreaNameLookup;
  name: string;
}): AreaNameError | null {
  const normalized = normalizeAreaName(name);

  if (!normalized) {
    return 'required';
  }

  if (normalized.length > MAX_AREA_NAME_LENGTH) {
    return 'too_long';
  }

  const key = getAreaNameKey(normalized);
  const isTaken = areas.some(
    (area) =>
      area.id !== areaId &&
      getAreaNameKey(getAreaName(area, builtinNames)) === key,
  );

  return isTaken ? 'duplicate' : null;
}

export function resolveMemberArea(
  areas: readonly Area[],
  areaId: string | null | undefined,
): Area | null {
  return areaId ? (areas.find((area) => area.id === areaId) ?? null) : null;
}

export function resolveAreaFilter(
  areas: readonly Area[],
  filter: string | null | undefined,
): AreaFilter {
  if (filter === UNASSIGNED_AREA_FILTER) {
    return filter;
  }

  return resolveMemberArea(areas, filter)?.enabled
    ? (filter as string)
    : ALL_AREAS_FILTER;
}

export function matchesAreaFilter(
  areas: readonly Area[],
  filter: AreaFilter,
  areaId: string | null | undefined,
): boolean {
  const area = resolveMemberArea(areas, areaId);

  if (filter === UNASSIGNED_AREA_FILTER) {
    return area === null;
  }

  return filter === ALL_AREAS_FILTER
    ? area === null || area.enabled
    : area?.id === filter;
}

export function filterByArea<T extends AreaMember>(
  items: readonly T[],
  areas: readonly Area[],
  filter: AreaFilter,
): T[] {
  return items.filter((item) => matchesAreaFilter(areas, filter, item.areaId));
}

interface AreaTreeItem extends AreaMember {
  id: string;
  parentId: string | null;
}

export function getRootItem<T extends AreaTreeItem>(
  itemsById: ReadonlyMap<string, T>,
  item: T,
): T {
  const visited = new Set([item.id]);
  let current = item;

  while (current.parentId) {
    const parent = itemsById.get(current.parentId);

    if (!parent || visited.has(parent.id)) {
      break;
    }

    visited.add(parent.id);
    current = parent;
  }

  return current;
}

export function filterTreeByArea<T extends AreaTreeItem>(
  items: readonly T[],
  areas: readonly Area[],
  filter: AreaFilter,
): T[] {
  const itemsById = new Map(items.map((item) => [item.id, item]));

  return items.filter((item) =>
    matchesAreaFilter(areas, filter, getRootItem(itemsById, item).areaId),
  );
}

export function resolveCreationAreaId({
  areas,
  filter,
  lastAreaId,
}: {
  areas: readonly Area[];
  filter: AreaFilter;
  lastAreaId: string | null;
}): string | null {
  if (filter === UNASSIGNED_AREA_FILTER) {
    return null;
  }

  const candidate = filter === ALL_AREAS_FILTER ? lastAreaId : filter;

  return resolveMemberArea(areas, candidate)?.enabled ? candidate : null;
}

export function isCategoryAllowedInArea(
  categoryTag: AreaMember,
  areaId: string | null | undefined,
): boolean {
  return !categoryTag.areaId || categoryTag.areaId === (areaId ?? null);
}

export function filterCategoryTagsForArea(
  categoryTags: readonly CategoryTag[],
  areaId: string | null | undefined,
): CategoryTag[] {
  return categoryTags.filter((tag) => isCategoryAllowedInArea(tag, areaId));
}
