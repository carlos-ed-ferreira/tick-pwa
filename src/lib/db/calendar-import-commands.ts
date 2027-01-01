import type { AppScope, Area, LocalDateString } from '@/lib/domain';
import {
  findImportCategoryTag,
  getCategoryTagNameKey,
  resolveImportArea,
} from '@/lib/domain';
import { builtinAreaNames } from '@/lib/i18n/area-names';
import type { WeekdayIndex } from '@/lib/time';
import { readAreas } from './area-store';
import { createCategoryTag } from './category-commands';
import { getActiveCategoryTags } from './category-area';
import {
  applyChecklistTemplateToDateRange,
  type ChecklistTemplateItem,
} from './checklist-date-commands';

const importCategorySurface = 'checklist_item';
const everyWeekday: readonly WeekdayIndex[] = [0, 1, 2, 3, 4, 5, 6];

export interface CalendarImportCategory {
  name: string;
  colorHex: string;
}

export interface CalendarImportItem {
  id: string;
  parentId: string | null;
  text: string;
  scheduledTime: string | null;
  checked: boolean;
  ignored: boolean;
  markLevel: number;
  bold: boolean;
  priority: boolean;
  collapsed: boolean;
  category: CalendarImportCategory | null;
  areaName?: string | null;
  sortRank: string;
}

export interface CalendarImportDay {
  date: LocalDateString;
  items: CalendarImportItem[];
}

export interface CalendarImportSummary {
  dates: LocalDateString[];
  createdCategoryCount: number;
  itemCount: number;
  unresolvedAreaNames: string[];
}

interface ResolvedImportItem extends CalendarImportItem {
  areaId: string | null;
}

function getCategoryKey(areaId: string | null, name: string): string {
  return `${areaId ?? ''}:${getCategoryTagNameKey(name)}`;
}

async function resolveCategoryTagIds(
  scope: AppScope,
  items: ResolvedImportItem[],
): Promise<{ categoryTagIds: Map<string, string>; createdCount: number }> {
  const existingTags = await getActiveCategoryTags(
    scope,
    importCategorySurface,
  );
  const categoryTagIds = new Map<string, string>();
  let createdCount = 0;

  for (const { areaId, category } of items) {
    const key = category ? getCategoryKey(areaId, category.name) : null;

    if (!category || !key || categoryTagIds.has(key)) {
      continue;
    }

    const existingTag = findImportCategoryTag(
      existingTags,
      category.name,
      areaId,
    );
    const categoryTag =
      existingTag ??
      (await createCategoryTag({
        areaId,
        scope,
        surface: importCategorySurface,
        name: category.name,
        colorHex: category.colorHex,
      }));

    categoryTagIds.set(key, categoryTag.id);
    createdCount += existingTag ? 0 : 1;
  }

  return { categoryTagIds, createdCount };
}

function toTemplateItems(
  items: ResolvedImportItem[],
  categoryTagIds: Map<string, string>,
): ChecklistTemplateItem[] {
  return items.map(({ areaName: ignoredAreaName, category, ...item }) => {
    void ignoredAreaName;

    return {
      ...item,
      categoryTagId: category
        ? (categoryTagIds.get(getCategoryKey(item.areaId, category.name)) ??
          null)
        : null,
    };
  });
}

function resolveItemAreas(
  items: CalendarImportItem[],
  areas: readonly Area[],
  destinationAreaId: string | null,
  unresolvedAreaNames: Set<string>,
): ResolvedImportItem[] {
  return items.map((item) => {
    const { areaId, unresolvedAreaName } = resolveImportArea({
      areas,
      builtinNames: builtinAreaNames,
      destinationAreaId,
      name: item.areaName ?? null,
    });

    if (unresolvedAreaName) {
      unresolvedAreaNames.add(unresolvedAreaName);
    }

    return { ...item, areaId };
  });
}

export async function importCalendarDays({
  areaId = null,
  scope,
  days,
  timezone,
}: {
  areaId?: string | null;
  scope: AppScope;
  days: CalendarImportDay[];
  timezone: string;
}): Promise<CalendarImportSummary> {
  const areas = await readAreas(scope);
  const unresolvedAreaNames = new Set<string>();
  const importableDays = days
    .filter((day) => day.items.length > 0)
    .map((day) => ({
      date: day.date,
      items: resolveItemAreas(day.items, areas, areaId, unresolvedAreaNames),
    }));

  if (importableDays.length === 0) {
    return {
      dates: [],
      createdCategoryCount: 0,
      itemCount: 0,
      unresolvedAreaNames: [],
    };
  }

  const { categoryTagIds, createdCount } = await resolveCategoryTagIds(
    scope,
    importableDays.flatMap((day) => day.items),
  );
  const importedDates = new Set<LocalDateString>();
  let itemCount = 0;

  for (const day of importableDays) {
    await applyChecklistTemplateToDateRange({
      scope,
      startDate: day.date,
      endDate: day.date,
      selectedWeekdays: everyWeekday,
      templateItems: toTemplateItems(day.items, categoryTagIds),
      timezone,
    });

    importedDates.add(day.date);
    itemCount += day.items.length;
  }

  return {
    dates: [...importedDates].sort(),
    createdCategoryCount: createdCount,
    itemCount,
    unresolvedAreaNames: [...unresolvedAreaNames],
  };
}
