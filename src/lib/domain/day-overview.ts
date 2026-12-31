import {
  ALL_AREAS_FILTER,
  filterByArea,
  filterTreeByArea,
  getRootItem,
  matchesAreaFilter,
  type AreaFilter,
} from './area';
import {
  getFlexibleOccurrencesForDate,
  type FlexibleOccurrence,
} from './flexible-recurrence';
import { getOccurrencesForDate } from './recurrence';
import { sortByRank } from './sort-rank';
import type {
  Area,
  ChecklistItem,
  DailyEntry,
  DailyEntryCategorySummary,
  LocalDateString,
  Recurrence,
  RecurrenceAdjustment,
  RecurrenceOccurrence,
  RecurrenceResponse,
} from './types';

export interface TaskSummary {
  itemCount: number;
  completedCount: number;
  ignoredCount: number;
  categoryTagIds: string[];
  categorySummaries: DailyEntryCategorySummary[];
}

export interface BusySlot {
  start: string;
  end: string | null;
}

export interface UpcomingTask {
  date: LocalDateString;
  item: ChecklistItem;
}

export interface RoutineData {
  adjustments: readonly RecurrenceAdjustment[];
  recurrences: readonly Recurrence[];
  responses: readonly RecurrenceResponse[];
}

export interface DayOverview {
  date: LocalDateString;
  tasks: ChecklistItem[];
  summary: TaskSummary;
  fixed: RecurrenceOccurrence[];
  flexible: FlexibleOccurrence[];
  busySlots: BusySlot[];
}

export function summarizeTasks(items: readonly ChecklistItem[]): TaskSummary {
  const categories = new Map<string, DailyEntryCategorySummary>();
  const categoryTagIds = new Set<string>();
  const countedItems = items.filter((item) => !item.ignored);

  for (const item of sortByRank(items)) {
    if (!item.categoryTagId) {
      continue;
    }

    categoryTagIds.add(item.categoryTagId);

    if (item.ignored) {
      continue;
    }

    const summary = categories.get(item.categoryTagId) ?? {
      categoryTagId: item.categoryTagId,
      completedCount: 0,
      itemCount: 0,
    };

    categories.set(item.categoryTagId, {
      ...summary,
      completedCount: summary.completedCount + Number(item.checked),
      itemCount: summary.itemCount + 1,
    });
  }

  return {
    itemCount: countedItems.length,
    completedCount: countedItems.filter((item) => item.checked).length,
    ignoredCount: items.length - countedItems.length,
    categoryTagIds: [...categoryTagIds],
    categorySummaries: [...categories.values()],
  };
}

function getActiveItems(items: readonly ChecklistItem[]): ChecklistItem[] {
  return items.filter((item) => item.deletedAt === null);
}

export function selectTasks({
  areas,
  categoryTagId,
  filter,
  items,
}: {
  areas: readonly Area[];
  categoryTagId?: string | null;
  filter: AreaFilter;
  items: readonly ChecklistItem[];
}): ChecklistItem[] {
  const visibleItems = filterTreeByArea(getActiveItems(items), areas, filter);

  if (categoryTagId === undefined) {
    return visibleItems;
  }

  const itemsById = new Map(visibleItems.map((item) => [item.id, item]));

  return visibleItems.filter(
    (item) => getRootItem(itemsById, item).categoryTagId === categoryTagId,
  );
}

function isBusyElsewhere(
  areas: readonly Area[],
  filter: AreaFilter,
  areaId: string | null | undefined,
): boolean {
  return (
    matchesAreaFilter(areas, ALL_AREAS_FILTER, areaId) &&
    !matchesAreaFilter(areas, filter, areaId)
  );
}

function getOccurrenceSlot({
  state,
  timing,
}: FlexibleOccurrence): BusySlot | null {
  if (!['pending', 'scheduled'].includes(state)) {
    return null;
  }

  if (timing.kind === 'exact') {
    return { start: timing.time, end: null };
  }

  return timing.kind === 'interval'
    ? { start: timing.start, end: timing.end }
    : null;
}

export function getBusySlots({
  areas,
  date,
  filter,
  items,
  routines,
  today,
}: {
  areas: readonly Area[];
  date: LocalDateString;
  filter: AreaFilter;
  items: readonly ChecklistItem[];
  routines: RoutineData;
  today: LocalDateString;
}): BusySlot[] {
  if (filter === ALL_AREAS_FILTER) {
    return [];
  }

  const activeItems = getActiveItems(items);
  const itemsById = new Map(activeItems.map((item) => [item.id, item]));
  const taskSlots = activeItems.flatMap((item): BusySlot[] =>
    item.scheduledTime &&
    !item.checked &&
    !item.ignored &&
    isBusyElsewhere(areas, filter, getRootItem(itemsById, item).areaId)
      ? [{ start: item.scheduledTime, end: null }]
      : [],
  );
  const routineSlots = getFlexibleOccurrencesForDate({
    ...routines,
    date,
    recurrences: routines.recurrences.filter((recurrence) =>
      isBusyElsewhere(areas, filter, recurrence.areaId),
    ),
    today,
  }).flatMap((occurrence) => getOccurrenceSlot(occurrence) ?? []);
  const slots = new Map(
    [...taskSlots, ...routineSlots].map((slot) => [
      `${slot.start}-${slot.end ?? ''}`,
      slot,
    ]),
  );

  return [...slots]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, slot]) => slot);
}

export function buildDayOverview({
  areas,
  categoryTagId,
  date,
  filter,
  includeAvailable = false,
  includeBusy = false,
  items,
  routines,
  today,
}: {
  areas: readonly Area[];
  categoryTagId?: string | null;
  date: LocalDateString;
  filter: AreaFilter;
  includeAvailable?: boolean;
  includeBusy?: boolean;
  items: readonly ChecklistItem[];
  routines: RoutineData;
  today: LocalDateString;
}): DayOverview {
  const tasks = selectTasks({ areas, categoryTagId, filter, items });
  const recurrences = filterByArea(routines.recurrences, areas, filter);

  return {
    date,
    tasks,
    summary: summarizeTasks(tasks),
    fixed: getOccurrencesForDate({
      date,
      recurrences,
      responses: routines.responses,
    }),
    flexible: getFlexibleOccurrencesForDate({
      ...routines,
      date,
      includeAvailable,
      recurrences,
      today,
    }),
    busySlots: includeBusy
      ? getBusySlots({ areas, date, filter, items, routines, today })
      : [],
  };
}

function groupItemsByEntry(
  items: readonly ChecklistItem[],
): Map<string, ChecklistItem[]> {
  const itemsByEntryId = new Map<string, ChecklistItem[]>();

  for (const item of items) {
    const group = itemsByEntryId.get(item.dailyEntryId);

    if (group) {
      group.push(item);
    } else {
      itemsByEntryId.set(item.dailyEntryId, [item]);
    }
  }

  return itemsByEntryId;
}

export function buildMonthOverview({
  areas,
  entries,
  filter,
  items,
}: {
  areas: readonly Area[];
  entries: readonly DailyEntry[];
  filter: AreaFilter;
  items: readonly ChecklistItem[];
}): Map<LocalDateString, TaskSummary> {
  const itemsByEntryId = groupItemsByEntry(items);
  const overview = new Map<LocalDateString, TaskSummary>();

  for (const entry of entries) {
    const tasks = selectTasks({
      areas,
      filter,
      items: itemsByEntryId.get(entry.id) ?? [],
    });

    if (entry.deletedAt === null && tasks.length > 0) {
      overview.set(entry.date, summarizeTasks(tasks));
    }
  }

  return overview;
}

export function getUpcomingTasks({
  areas,
  entries,
  filter,
  items,
  limit,
}: {
  areas: readonly Area[];
  entries: readonly DailyEntry[];
  filter: AreaFilter;
  items: readonly ChecklistItem[];
  limit: number;
}): UpcomingTask[] {
  const dates = new Map(
    entries
      .filter((entry) => entry.deletedAt === null)
      .map((entry) => [entry.id, entry.date]),
  );

  return sortByRank(selectTasks({ areas, filter, items }))
    .flatMap((item): UpcomingTask[] => {
      const date = dates.get(item.dailyEntryId);

      return date && !item.parentId && !item.checked && !item.ignored
        ? [{ date, item }]
        : [];
    })
    .sort(
      (left, right) =>
        left.date.localeCompare(right.date) ||
        (left.item.scheduledTime ?? '99:99').localeCompare(
          right.item.scheduledTime ?? '99:99',
        ),
    )
    .slice(0, limit);
}
