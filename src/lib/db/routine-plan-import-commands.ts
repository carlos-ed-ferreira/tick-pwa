import type {
  AppScope,
  CategoryTag,
  LocalDateString,
  RoutineImportPreviewItem,
  RoutinePlanImport,
} from '@/lib/domain';
import { findImportCategoryTag, previewRoutinePlanImport } from '@/lib/domain';
import { builtinAreaNames } from '@/lib/i18n/area-names';
import { readAreas } from './area-store';
import { getActiveCategoryTags } from './category-area';
import { createCategoryTag } from './category-commands';
import { db } from './database';
import { createRecurrence } from './recurrence-commands';

export interface RoutinePlanImportSummary {
  createdCategoryCount: number;
  createdRecurrenceIds: string[];
  skippedCount: number;
  unresolvedAreaNames: string[];
}

export async function readRoutinePlanImportPreview({
  areaId,
  plan,
  scope,
}: {
  areaId: string | null;
  plan: RoutinePlanImport;
  scope: AppScope;
}): Promise<RoutineImportPreviewItem[]> {
  const [areas, categoryTags, recurrences] = await Promise.all([
    readAreas(scope),
    getActiveCategoryTags(scope, 'recurrence'),
    db.recurrences.where('scopeId').equals(scope.id).toArray(),
  ]);

  return previewRoutinePlanImport({
    areas,
    builtinNames: builtinAreaNames,
    categoryTags,
    destinationAreaId: areaId,
    plan,
    recurrences,
  });
}

export function importRoutinePlan({
  areaId = null,
  plan,
  scope,
  skipExisting = false,
  today,
}: {
  areaId?: string | null;
  plan: RoutinePlanImport;
  scope: AppScope;
  skipExisting?: boolean;
  today: LocalDateString;
}): Promise<RoutinePlanImportSummary> {
  return db.transaction(
    'rw',
    db.syncOutbox,
    db.areas,
    db.categoryTags,
    db.recurrences,
    async () => {
      const preview = await readRoutinePlanImportPreview({
        areaId,
        plan,
        scope,
      });
      const items = preview.filter(
        (item) => !skipExisting || !item.isDuplicate,
      );
      const categoryTags = await getActiveCategoryTags(scope, 'recurrence');
      const createdTags: CategoryTag[] = [];
      const createdRecurrenceIds: string[] = [];

      for (const item of items) {
        const { category, children, measure, name, plan: rule } = item.routine;
        let categoryTag = category
          ? findImportCategoryTag(
              [...categoryTags, ...createdTags],
              category.name,
              item.areaId,
            )
          : null;

        if (category && !categoryTag) {
          categoryTag = await createCategoryTag({
            areaId: item.areaId,
            colorHex: category.colorHex,
            name: category.name,
            scope,
            surface: 'recurrence',
          });
          createdTags.push(categoryTag);
        }

        const recurrence = await createRecurrence({
          areaId: item.areaId,
          content: {
            bold: false,
            categoryTagId: categoryTag?.id ?? null,
            children,
            measure,
            priority: false,
            text: name,
          },
          rule,
          scope,
          today,
        });

        createdRecurrenceIds.push(recurrence.id);
      }

      return {
        createdCategoryCount: createdTags.length,
        createdRecurrenceIds,
        skippedCount: preview.length - items.length,
        unresolvedAreaNames: [
          ...new Set(preview.flatMap((item) => item.unresolvedAreaName ?? [])),
        ],
      };
    },
  );
}
