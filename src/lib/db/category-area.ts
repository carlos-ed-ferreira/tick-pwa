import type {
  AppScope,
  CategoryAreaResolver,
  CategoryTag,
  CategoryTagSurface,
} from '@/lib/domain';
import { buildCategoryAreaResolver, compareSortRanks } from '@/lib/domain';
import { db } from './database';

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

  return buildCategoryAreaResolver(categoryTags, areaId);
}
