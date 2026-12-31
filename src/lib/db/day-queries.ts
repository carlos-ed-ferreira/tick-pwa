import type {
  AppScope,
  AreaFilter,
  ChecklistItem,
  DailyEntry,
  DayOverview,
  LocalDateString,
  RoutineData,
  TaskSummary,
  UpcomingTask,
} from '@/lib/domain';
import {
  buildDayOverview,
  buildMonthOverview,
  getUpcomingTasks,
  getWeekDates,
} from '@/lib/domain';
import { readAreas } from './area-store';
import { db } from './database';

export const DEFAULT_UPCOMING_LIMIT = 6;

function readEntries(
  scope: AppScope,
  startDate: LocalDateString,
  endDate: LocalDateString,
): Promise<DailyEntry[]> {
  return db.dailyEntries
    .where('[scopeId+date]')
    .between([scope.id, startDate], [scope.id, endDate], true, true)
    .filter((entry) => entry.deletedAt === null)
    .toArray();
}

function readItems(
  scope: AppScope,
  entries: readonly DailyEntry[],
): Promise<ChecklistItem[]> {
  return db.checklistItems
    .where('[scopeId+dailyEntryId]')
    .anyOf(entries.map((entry) => [scope.id, entry.id]))
    .filter((item) => item.deletedAt === null)
    .toArray();
}

export async function readRoutineData(
  scope: AppScope,
  date: LocalDateString,
): Promise<RoutineData> {
  const week = getWeekDates(date);
  const [adjustments, recurrences, responses] = await Promise.all([
    db.recurrenceAdjustments
      .where('scopeId')
      .equals(scope.id)
      .filter((adjustment) => adjustment.deletedAt === null)
      .toArray(),
    db.recurrences
      .where('scopeId')
      .equals(scope.id)
      .filter((recurrence) => recurrence.deletedAt === null)
      .toArray(),
    db.recurrenceResponses
      .where('[scopeId+date]')
      .between([scope.id, week[0]], [scope.id, week[6]], true, true)
      .filter((response) => response.deletedAt === null)
      .toArray(),
  ]);

  return { adjustments, recurrences, responses };
}

export async function readDayOverview({
  date,
  scope,
  ...options
}: {
  categoryTagId?: string | null;
  date: LocalDateString;
  filter: AreaFilter;
  includeAvailable?: boolean;
  includeBusy?: boolean;
  scope: AppScope;
  today: LocalDateString;
}): Promise<DayOverview> {
  const [areas, entries, routines] = await Promise.all([
    readAreas(scope),
    readEntries(scope, date, date),
    readRoutineData(scope, date),
  ]);

  return buildDayOverview({
    ...options,
    areas,
    date,
    items: await readItems(scope, entries),
    routines,
  });
}

export async function readMonthOverview({
  endDate,
  filter,
  scope,
  startDate,
}: {
  endDate: LocalDateString;
  filter: AreaFilter;
  scope: AppScope;
  startDate: LocalDateString;
}): Promise<Map<LocalDateString, TaskSummary>> {
  const [areas, entries] = await Promise.all([
    readAreas(scope),
    readEntries(scope, startDate, endDate),
  ]);

  return buildMonthOverview({
    areas,
    entries,
    filter,
    items: await readItems(scope, entries),
  });
}

export async function readUpcomingTasks({
  after,
  filter,
  limit = DEFAULT_UPCOMING_LIMIT,
  scope,
  until,
}: {
  after: LocalDateString;
  filter: AreaFilter;
  limit?: number;
  scope: AppScope;
  until: LocalDateString;
}): Promise<UpcomingTask[]> {
  const [areas, entries] = await Promise.all([
    readAreas(scope),
    readEntries(scope, after, until),
  ]);
  const futureEntries = entries.filter((entry) => entry.date > after);

  return getUpcomingTasks({
    areas,
    entries: futureEntries,
    filter,
    items: await readItems(scope, futureEntries),
    limit,
  });
}
