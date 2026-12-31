import {
  isDailyPlan,
  type FlexibleOccurrence,
  type FlexibleRecurrencePlan,
  type LocalDateString,
  type RecurrenceMeasure,
  type RecurrenceTiming,
  type SupportedLocale,
} from '@/lib/domain';
import { formatQuantity } from '@/lib/i18n';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { addLocalDays, formatScheduledTime } from '@/lib/time';

function formatUtcDate(
  date: LocalDateString,
  locale: SupportedLocale,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

export function formatRelativeDay({
  date,
  labels,
  locale,
  today,
}: {
  date: LocalDateString;
  labels: Dictionary['day'];
  locale: SupportedLocale;
  today: LocalDateString;
}): string {
  if (date === today) {
    return labels.today;
  }

  if (date === addLocalDays(today, 1)) {
    return labels.tomorrow;
  }

  return formatUtcDate(date, locale, {
    day: 'numeric',
    month: 'short',
    weekday: 'short',
  }).replaceAll('.', '');
}

export function formatDayTitle(
  date: LocalDateString,
  locale: SupportedLocale,
  today: LocalDateString,
): string {
  return formatUtcDate(date, locale, {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  });
}

export function formatPlanFrequency(
  plan: Pick<FlexibleRecurrencePlan, 'preferredWeekdays' | 'timesPerWeek'>,
  dictionary: Pick<Dictionary, 'calendar' | 'routines'>,
  locale: SupportedLocale,
): string {
  const labels = dictionary.routines;

  if (plan.timesPerWeek === 7) {
    return labels.everyDay;
  }

  const frequency =
    plan.timesPerWeek === 1
      ? labels.timesOne
      : labels.timesMany.replace('{count}', String(plan.timesPerWeek));

  if (plan.preferredWeekdays.length === 0) {
    return frequency;
  }

  const days = [...plan.preferredWeekdays]
    .sort()
    .map((weekday) => dictionary.calendar.weekdays[weekday])
    .map((name) => (locale === 'en' ? name : name.toLocaleLowerCase(locale)));

  return labels.preferring
    .replace('{frequency}', frequency)
    .replace('{days}', new Intl.ListFormat(locale).format(days));
}

export function formatTiming(
  timing: RecurrenceTiming,
  labels: Dictionary['routines'],
  locale: SupportedLocale,
): string {
  switch (timing.kind) {
    case 'none':
      return '';
    case 'exact':
      return formatScheduledTime(timing.time, locale);
    case 'period':
      return labels[timing.period];
    case 'interval':
      return `${formatScheduledTime(timing.start, locale)}–${formatScheduledTime(timing.end, locale)}`;
  }
}

export function formatMeasure(
  measure: RecurrenceMeasure | null | undefined,
  locale: SupportedLocale,
): string {
  return measure
    ? `${formatQuantity(measure.target, locale)} ${measure.unit}`
    : '';
}

export function formatWeekProgress(
  { plan, week }: Pick<FlexibleOccurrence, 'plan' | 'week'>,
  labels: Dictionary['routines'],
): string {
  const unit =
    plan.countLabel ?? (week.target === 1 ? labels.unitOne : labels.unitMany);

  return labels.weekProgress
    .replace('{done}', String(week.done))
    .replace('{target}', String(week.target))
    .replace('{unit}', unit);
}

export function getOccurrenceNote(
  { movedFrom, plan, state }: FlexibleOccurrence,
  labels: Dictionary['routines'],
  locale: SupportedLocale,
): string | null {
  const notes: Partial<Record<FlexibleOccurrence['state'], string>> = {
    available: labels.stateAvailable,
    missed: labels.stateMissed,
    not_done: labels.stateNotDone,
    open: isDailyPlan(plan) ? labels.stateMissed : labels.stateOpen,
    optional: labels.stateOptional,
    skipped: labels.stateSkipped,
  };
  const note = notes[state];

  if (note) {
    return note;
  }

  return movedFrom
    ? labels.movedFrom.replace(
        '{day}',
        formatUtcDate(movedFrom, locale, { weekday: 'long' }),
      )
    : null;
}
