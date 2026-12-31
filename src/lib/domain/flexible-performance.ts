import { getWeekDates, getWeekStart, shiftDate } from './calendar-date';
import { getFlexibleWeekProgress } from './flexible-recurrence';
import { getPlanAt } from './recurrence';
import {
  summarizeQuantities,
  type RecurrenceQuantitySummary,
} from './recurrence-quantity';
import type { LocalDateString, Recurrence, RecurrenceResponse } from './types';

export type FlexibleWeekStatus = 'met' | 'unmet' | 'open' | 'not_counted';

export interface FlexiblePerformanceWeek {
  weekStart: LocalDateString;
  weekEnd: LocalDateString;
  target: number;
  done: number;
  partial: number;
  status: FlexibleWeekStatus;
}

export interface FlexibleAlternativeUsage {
  alternativeId: string | null;
  count: number;
  name: string;
}

export interface FlexiblePerformance {
  weeks: FlexiblePerformanceWeek[];
  metWeeks: number;
  unmetWeeks: number;
  done: number;
  partial: number;
  rate: number | null;
  alternatives: FlexibleAlternativeUsage[];
  quantities: RecurrenceQuantitySummary[];
}

function getWeekStatus({
  activeDays,
  done,
  isReachable,
  target,
}: {
  activeDays: number;
  done: number;
  isReachable: boolean;
  target: number;
}): FlexibleWeekStatus {
  if (done >= target) {
    return 'met';
  }

  if (activeDays < target) {
    return 'not_counted';
  }

  return isReachable ? 'open' : 'unmet';
}

function describeWeek(
  recurrence: Recurrence,
  responses: readonly RecurrenceResponse[],
  weekStart: LocalDateString,
  today: LocalDateString,
): FlexiblePerformanceWeek | null {
  const activeDates = getWeekDates(weekStart).filter((date) =>
    getPlanAt(recurrence.schedule, date),
  );
  const lastActiveDate = activeDates.at(-1);

  if (!lastActiveDate) {
    return null;
  }

  const { done, isReachable, partial, target, weekEnd } =
    getFlexibleWeekProgress({
      date: lastActiveDate,
      recurrence,
      responses,
      today,
    });

  return {
    weekStart,
    weekEnd,
    target,
    done,
    partial,
    status: getWeekStatus({
      activeDays: activeDates.length,
      done,
      isReachable,
      target,
    }),
  };
}

function summarizeAlternatives(
  responses: readonly RecurrenceResponse[],
): FlexibleAlternativeUsage[] {
  const usage = new Map<string | null, FlexibleAlternativeUsage>();

  for (const response of responses) {
    const alternative = response.execution?.alternative ?? null;
    const alternativeId = alternative?.id ?? null;
    const count = (usage.get(alternativeId)?.count ?? 0) + 1;

    usage.set(alternativeId, {
      alternativeId,
      count,
      name: alternative?.name ?? '',
    });
  }

  return [...usage.values()].sort((left, right) => right.count - left.count);
}

export function computeFlexiblePerformance({
  endDate,
  recurrence,
  responses,
  startDate,
  today,
}: {
  endDate: LocalDateString;
  recurrence: Recurrence;
  responses: readonly RecurrenceResponse[];
  startDate: LocalDateString;
  today: LocalDateString;
}): FlexiblePerformance {
  const lastDate = endDate < today ? endDate : today;
  const weeks: FlexiblePerformanceWeek[] = [];

  for (
    let weekStart = getWeekStart(startDate);
    weekStart <= lastDate;
    weekStart = shiftDate(weekStart, 7)
  ) {
    const week = describeWeek(recurrence, responses, weekStart, today);

    if (week) {
      weeks.push(week);
    }
  }

  const executions = responses.filter(
    (response) =>
      response.recurrenceId === recurrence.id &&
      response.itemId === null &&
      response.deletedAt === null &&
      Boolean(response.execution) &&
      response.date >= startDate &&
      response.date <= lastDate,
  );
  const completed = executions.filter((response) => response.status === 'done');
  const metWeeks = weeks.filter((week) => week.status === 'met').length;
  const unmetWeeks = weeks.filter((week) => week.status === 'unmet').length;
  const closedWeeks = metWeeks + unmetWeeks;
  const quantities = summarizeQuantities(
    executions.flatMap((response) =>
      response.quantity ? [response.quantity] : [],
    ),
  );

  return {
    weeks,
    metWeeks,
    unmetWeeks,
    done: completed.length,
    partial: quantities.reduce((total, entry) => total + entry.partial, 0),
    rate: closedWeeks === 0 ? null : (metWeeks / closedWeeks) * 100,
    alternatives: summarizeAlternatives(completed),
    quantities,
  };
}
