import type {
  Area,
  CategoryTag,
  CategoryTagSurface,
  LocalDateString,
} from '@/lib/domain';
import {
  buildCategoryAreaResolver,
  compareSortRanks,
  isCategoryAllowedInArea,
  resolveAreas,
  type CategoryAreaResolver,
} from '@/lib/domain';
import { BRAZIL_TIMEZONE, getTodayKey } from '@/lib/time';
import type { AccountStore } from './account-store';
import { ToolInputError } from './tool-errors';

export interface Catalog {
  areas: Area[];
  categoryTags: CategoryTag[];
}

const legacySurfaces: Partial<Record<CategoryTagSurface, CategoryTagSurface>> =
  { calendar: 'checklist_item', goals: 'goal' };

export function getCategorySurface({ surface }: CategoryTag) {
  return legacySurfaces[surface] ?? surface;
}

export async function readCatalog(store: AccountStore): Promise<Catalog> {
  const [areas, categoryTags] = await Promise.all([
    store.list('area', { includeDeleted: true }),
    store.list('categoryTag'),
  ]);

  return {
    areas: resolveAreas(store.scope.id, areas),
    categoryTags: categoryTags.sort((left, right) =>
      compareSortRanks(left.position, right.position),
    ),
  };
}

export async function readTimezone(store: AccountStore): Promise<string> {
  const [entry] = await store.list('dailyEntry', { newestFirst: 1 });

  return entry?.timezone || BRAZIL_TIMEZONE;
}

export async function readToday(store: AccountStore): Promise<LocalDateString> {
  return getTodayKey(await readTimezone(store));
}

export function requireArea(
  { areas }: Catalog,
  areaId: string | null,
): string | null {
  if (areaId !== null && !areas.some(({ id }) => id === areaId)) {
    throw new ToolInputError(
      `Unknown area_id: ${areaId}. Use get_overview to list areas.`,
    );
  }

  return areaId;
}

export function requireCategory(
  { categoryTags }: Catalog,
  categoryId: string | null,
  surface: CategoryTagSurface,
  areaId: string | null = null,
): string | null {
  if (categoryId === null) {
    return null;
  }

  const categoryTag = categoryTags.find(({ id }) => id === categoryId);

  if (!categoryTag || getCategorySurface(categoryTag) !== surface) {
    throw new ToolInputError(
      `category_id ${categoryId} is not a category for ${surface}. Use get_overview to list categories by kind.`,
    );
  }

  if (!isCategoryAllowedInArea(categoryTag, areaId)) {
    throw new ToolInputError(
      `category_id ${categoryId} belongs to another area.`,
    );
  }

  return categoryTag.id;
}

export function createCategoryResolver(
  { categoryTags }: Catalog,
  surface: CategoryTagSurface,
  areaId: string | null,
): CategoryAreaResolver {
  return buildCategoryAreaResolver(
    categoryTags.filter((tag) => getCategorySurface(tag) === surface),
    areaId,
  );
}
