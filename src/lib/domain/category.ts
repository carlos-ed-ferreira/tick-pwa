import { isCategoryAllowedInArea } from './area';
import { findImportCategoryTag } from './routine-plan-import';
import type { CategoryTag } from './types';

export const DEFAULT_CATEGORY_COLOR = '#71717a';

export type CategoryAreaResolver = (
  categoryTagId: string | null,
) => string | null;

export function normalizeCategoryColor(colorHex: string): string {
  const normalizedHex = colorHex.trim();

  return /^#[0-9a-fA-F]{6}$/.test(normalizedHex)
    ? normalizedHex.toLowerCase()
    : DEFAULT_CATEGORY_COLOR;
}

export function normalizeCategoryTagName(name: string): string {
  return name.normalize('NFC').trim();
}

export function getCategoryTagNameKey(name: string): string {
  return normalizeCategoryTagName(name).toLocaleUpperCase();
}

export function buildCategoryAreaResolver(
  categoryTags: readonly CategoryTag[],
  areaId: string | null,
): CategoryAreaResolver {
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
