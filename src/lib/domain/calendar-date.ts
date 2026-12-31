import { toDayNumber } from './recurrence';
import type { LocalDateString, RecurrenceWeekday } from './types';

const MILLISECONDS_PER_DAY = 86_400_000;
export const DAYS_IN_WEEK = 7;

export function shiftDate(
  date: LocalDateString,
  days: number,
): LocalDateString {
  return new Date((toDayNumber(date) + days) * MILLISECONDS_PER_DAY)
    .toISOString()
    .slice(0, 10) as LocalDateString;
}

export function getDateWeekday(date: LocalDateString): RecurrenceWeekday {
  return new Date(
    toDayNumber(date) * MILLISECONDS_PER_DAY,
  ).getUTCDay() as RecurrenceWeekday;
}

export function getWeekStart(date: LocalDateString): LocalDateString {
  return shiftDate(date, -getDateWeekday(date));
}

export function getWeekDates(date: LocalDateString): LocalDateString[] {
  const weekStart = getWeekStart(date);

  return Array.from({ length: DAYS_IN_WEEK }, (_unused, offset) =>
    shiftDate(weekStart, offset),
  );
}

export function getDateRange(
  startDate: LocalDateString,
  endDate: LocalDateString,
): LocalDateString[] {
  const length = Math.max(0, toDayNumber(endDate) - toDayNumber(startDate) + 1);

  return Array.from({ length }, (_unused, offset) =>
    shiftDate(startDate, offset),
  );
}
