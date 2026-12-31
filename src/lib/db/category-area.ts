import type { AppScope, CategoryTag, CategoryTagSurface } from '@/lib/domain';
import {
  compareSortRanks,
  findImportCategoryTag,
  isCategoryAllowedInArea,
} from '@/lib/domain';
import { db } from './database';

export type CategoryAreaResolver = (
  categoryTagId: string | null,
) => string | null;

export async function getActiveCategoryTags(
  scope: AppScope,
  surface: CategoryTagSurface,
): Promise<CategoryTag[]> {
  const categoryTags = await db.categoryTags
    .where('[scopeId+surface]')
    .equals([scope.id, surface])
    .filter((tag) => tag.deletedAt === null)
    .toArray();

  return categoryTags.sort((firstTag, secondTag) =>
    compareSortRanks(firstTag.position, secondTag.position),
  );
}

export async function createCategoryAreaResolver(
  scope: AppScope,
  surface: CategoryTagSurface,
  areaId: string | null,
): Promise<CategoryAreaResolver> {
  const categoryTags = [
    ...(await getActiveCategoryTags(scope, surface)),
    ...(surface === 'checklist_item'
      ? await getActiveCategoryTags(scope, 'calendar')
      : []),
  ];
  const tagsById = new Map(categoryTags.map((tag) => [tag.id, tag]));

  return (categoryTagId) => {
    const categoryTag = categoryTagId ? tagsById.get(categoryTagId) : undefined;

    if (!categoryTag) {
      return null;
    }

    if (isCategoryAllowedInArea(categoryTag, areaId)) {
      return categoryTag.id;
    }

    return categoryTag.useOwnName
      ? null
      : (findImportCategoryTag(categoryTags, categoryTag.name, areaId)?.id ??
          null);
  };
}
