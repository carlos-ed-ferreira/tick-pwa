'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { isCategoryAllowedInArea, type CategoryTag } from '@/lib/domain';

const CategoryAreaContext = createContext<string | null | undefined>(undefined);

export function CategoryAreaScope({
  areaId,
  children,
}: {
  areaId: string | null | undefined;
  children: ReactNode;
}) {
  return (
    <CategoryAreaContext.Provider value={areaId}>
      {children}
    </CategoryAreaContext.Provider>
  );
}

export function useAreaCategoryTags(
  categoryTags: readonly CategoryTag[],
  selectedCategoryTagId: string | null,
): CategoryTag[] {
  const areaId = useContext(CategoryAreaContext);

  return categoryTags.filter(
    (tag) =>
      areaId === undefined ||
      tag.id === selectedCategoryTagId ||
      isCategoryAllowedInArea(tag, areaId),
  );
}
