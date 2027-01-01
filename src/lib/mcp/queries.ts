import type { ChecklistItem, LocalDateString } from '@/lib/domain';
import {
  getDateRange,
  getFlexibleOccurrencesForDate,
  getOccurrencesForDate,
  getWeekDates,
  sortByRank,
} from '@/lib/domain';
import { getTodayKey } from '@/lib/time';
import type { AccountStore } from './account-store';
import { readCatalog, readTimezone } from './catalog';
import { ToolInputError } from './tool-errors';
import {
  buildTreeView,
  toAreaView,
  toCategoryView,
  toFlexibleOccurrenceView,
  toGoalGroupView,
  toGoalStepView,
  toGoalView,
  toOccurrenceView,
  toRecurrenceView,
  toTaskView,
} from './views';

export const MAX_RANGE_DAYS = 62;
export const MAX_SEARCH_RESULTS = 50;

interface DateRangeInput {
  end_date?: LocalDateString;
  start_date: LocalDateString;
}

function readDates({
  end_date: endDate,
  start_date: startDate,
}: DateRangeInput): LocalDateString[] {
  const lastDate = endDate ?? startDate;

  if (lastDate < startDate) {
    throw new ToolInputError('end_date must not be before start_date.');
  }

  const dates = getDateRange(startDate, lastDate);

  if (dates.length > MAX_RANGE_DAYS) {
    throw new ToolInputError(`Read at most ${MAX_RANGE_DAYS} days at a time.`);
  }

  return dates;
}

export async function getOverview(store: AccountStore) {
  const [{ areas, categoryTags }, timezone] = await Promise.all([
    readCatalog(store),
    readTimezone(store),
  ]);

  return {
    today: getTodayKey(timezone),
    timezone,
    areas: areas.map(toAreaView),
    categories: categoryTags.map(toCategoryView),
  };
}

export async function listTasks(store: AccountStore, range: DateRangeInput) {
  const dates = readDates(range);
  const entries = await store.list('dailyEntry', {
    filters: [{ column: 'date', from: dates[0], to: dates.at(-1) }],
  });
  const items = await store.list('checklistItem', {
    filters: [
      { column: 'daily_entry_id', values: entries.map(({ id }) => id) },
    ],
  });

  return {
    days: entries
      .sort((left, right) => left.date.localeCompare(right.date))
      .map((entry) => ({
        date: entry.date,
        tasks: buildTreeView(
          items.filter((item) => item.dailyEntryId === entry.id),
          toTaskView,
        ),
      }))
      .filter(({ tasks }) => tasks.length > 0),
  };
}

export async function searchTasks(
  store: AccountStore,
  { query }: { query: string },
) {
  const items: ChecklistItem[] = await store.list('checklistItem', {
    filters: [{ column: 'text', contains: query }],
    newestFirst: MAX_SEARCH_RESULTS,
  });
  const entries = await store.list('dailyEntry', {
    filters: [
      {
        column: 'id',
        values: [...new Set(items.map((item) => item.dailyEntryId))],
      },
    ],
  });
  const dates = new Map(entries.map(({ date, id }) => [id, date]));

  return {
    tasks: items.flatMap((item) => {
      const date = dates.get(item.dailyEntryId);

      return date
        ? [{ ...toTaskView(item), date, parent_id: item.parentId }]
        : [];
    }),
    limit: MAX_SEARCH_RESULTS,
  };
}

export async function listGoals(
  store: AccountStore,
  {
    include_completed: includeCompleted = false,
  }: { include_completed?: boolean },
) {
  const [groups, allGoals] = await Promise.all([
    store.list('goalGroup'),
    store.list('goal'),
  ]);
  const goals = allGoals.filter(
    (goal) => includeCompleted || goal.completedAt === null,
  );
  const steps = await store.list('goalStep', {
    filters: [{ column: 'goal_id', values: goals.map(({ id }) => id) }],
  });

  return {
    groups: sortByRank(groups).map(toGoalGroupView),
    goals: sortByRank(goals).map((goal) => ({
      ...toGoalView(goal),
      steps: buildTreeView(
        steps.filter((step) => step.goalId === goal.id),
        toGoalStepView,
      ),
    })),
  };
}

export async function listRecurrences(store: AccountStore) {
  const recurrences = await store.list('recurrence');

  return {
    recurrences: recurrences
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(toRecurrenceView),
  };
}

export async function listRecurrenceDays(
  store: AccountStore,
  range: DateRangeInput,
) {
  const dates = readDates(range);
  const [recurrences, adjustments, responses, timezone] = await Promise.all([
    store.list('recurrence'),
    store.list('recurrenceAdjustment'),
    store.list('recurrenceResponse', {
      filters: [
        {
          column: 'date',
          from: getWeekDates(dates[0])[0],
          to: getWeekDates(dates[dates.length - 1]).at(-1),
        },
      ],
    }),
    readTimezone(store),
  ]);
  const today = getTodayKey(timezone);

  return {
    today,
    days: dates.map((date) => ({
      date,
      fixed: getOccurrencesForDate({ date, recurrences, responses }).map(
        toOccurrenceView,
      ),
      flexible: getFlexibleOccurrencesForDate({
        adjustments,
        date,
        includeAvailable: true,
        recurrences,
        responses,
        today,
      }).map(toFlexibleOccurrenceView),
    })),
  };
}
