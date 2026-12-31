'use client';

import { useId, useMemo } from 'react';
import {
  computeFlexiblePerformance,
  type FlexiblePerformance,
  type FlexiblePerformanceWeek,
  type FlexibleWeekStatus,
  type LocalDateString,
  type Recurrence,
  type RecurrenceResponse,
} from '@/lib/domain';
import { useAppContext } from '@/providers';
import { formatRelativeDay } from './flexible-format';
import {
  PerformanceBar,
  PrimaryMetric,
  QuantitySummaryPanels,
  RateValue,
  performanceMessageClassName,
  performanceStatusAppearance,
  useDayQuantityText,
  useStatusLabel,
} from './recurring-performance-parts';
import {
  RecurrenceIdentity,
  RecurringRowSurface,
  type RecurrenceCategory,
} from './recurring-row';

interface PerformanceRange {
  endDate: LocalDateString;
  startDate: LocalDateString;
}

function useWeeksLabel() {
  const labels = useAppContext().dictionary.routines;

  return ({ metWeeks, unmetWeeks }: FlexiblePerformance) => {
    const total = metWeeks + unmetWeeks;

    return total === 0
      ? labels.noClosedWeeks
      : labels.weeksMet
          .replace('{done}', String(metWeeks))
          .replace('{total}', String(total));
  };
}

function FlexiblePerformanceRow({
  category,
  performance,
  recurrence,
  onOpen,
}: {
  category?: RecurrenceCategory;
  performance: FlexiblePerformance;
  recurrence: Recurrence;
  onOpen: (recurrenceId: string) => void;
}) {
  const { dictionary } = useAppContext();
  const formatWeeks = useWeeksLabel();

  return (
    <RecurringRowSurface isPriority={recurrence.priority}>
      <button
        type="button"
        aria-label={dictionary.recurring.openHistory.replace(
          '{name}',
          recurrence.text,
        )}
        className="flex min-h-11 w-full min-w-0 flex-wrap items-center gap-x-6 gap-y-2 rounded-lg px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
        onClick={() => onOpen(recurrence.id)}
      >
        <span className="flex min-w-0 flex-1 basis-56 touch:basis-full">
          <RecurrenceIdentity category={category} recurrence={recurrence} />
        </span>
        <span className="flex w-96 shrink-0 items-center gap-3 touch:w-full">
          <RateValue
            className="w-12 shrink-0 text-right text-base touch:text-left"
            rate={performance.rate}
          />
          <span className="w-44 shrink-0 text-xs text-[#aebac8] tabular-nums">
            {formatWeeks(performance)}
          </span>
          <PerformanceBar name={recurrence.text} rate={performance.rate} />
        </span>
      </button>
    </RecurringRowSurface>
  );
}

export function FlexiblePerformanceList({
  categoryTagMap,
  range,
  recurrences,
  responsesByRecurrence,
  today,
  onOpen,
}: {
  categoryTagMap: Map<string, RecurrenceCategory>;
  range: PerformanceRange;
  recurrences: readonly Recurrence[];
  responsesByRecurrence: Map<string, RecurrenceResponse[]>;
  today: LocalDateString;
  onOpen: (recurrenceId: string) => void;
}) {
  const labels = useAppContext().dictionary.routines;
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h2 id={headingId} className="text-sm font-semibold text-[#fff9f2]">
          {labels.sectionTitle}
        </h2>
        <p className="text-xs text-[#aebac8]">{labels.performanceHint}</p>
      </div>
      <ul className="grid grid-cols-1 gap-1.5">
        {recurrences.map((recurrence) => (
          <FlexiblePerformanceRow
            key={recurrence.id}
            category={categoryTagMap.get(recurrence.categoryTagId ?? '')}
            performance={computeFlexiblePerformance({
              ...range,
              recurrence,
              responses: responsesByRecurrence.get(recurrence.id) ?? [],
              today,
            })}
            recurrence={recurrence}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  );
}

function getRecordStatus({ quantity, status }: RecurrenceResponse) {
  const isPartial =
    quantity && quantity.value > 0 && quantity.value < quantity.target;

  return isPartial ? 'partial' : status;
}

function WeekRecord({
  recurrence,
  response,
  today,
}: {
  recurrence: Recurrence;
  response: RecurrenceResponse;
  today: LocalDateString;
}) {
  const { dictionary, locale } = useAppContext();
  const quantityText = useDayQuantityText()(response.quantity ?? null);
  const status = getRecordStatus(response);
  const statusLabel = useStatusLabel()(status);
  const { Icon, className } = performanceStatusAppearance[status];

  return (
    <li
      className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-white/[0.035] px-3 py-1.5 text-sm"
      data-history-date={response.date}
    >
      <span className="w-28 shrink-0 text-[#aebac8] first-letter:uppercase tabular-nums">
        {formatRelativeDay({
          date: response.date,
          labels: dictionary.day,
          locale,
          today,
        })}
      </span>
      <span className="min-w-0 flex-1 wrap-anywhere text-[#fff9f2]">
        {response.execution?.alternative?.name ?? recurrence.text}
      </span>
      {quantityText ? (
        <span className="text-xs text-[#cbd5e0] tabular-nums">
          {quantityText}
        </span>
      ) : null}
      <span
        className={`flex shrink-0 items-center gap-1.5 text-xs ${className}`}
      >
        <Icon aria-hidden="true" className="size-4" />
        {statusLabel}
      </span>
    </li>
  );
}

function WeekSection({
  recurrence,
  responses,
  today,
  week,
}: {
  recurrence: Recurrence;
  responses: readonly RecurrenceResponse[];
  today: LocalDateString;
  week: FlexiblePerformanceWeek;
}) {
  const { dictionary, locale } = useAppContext();
  const labels = dictionary.routines;
  const statusLabels: Record<FlexibleWeekStatus, string> = {
    met: labels.weekMet,
    not_counted: labels.weekNotCounted,
    open: labels.weekOpen,
    unmet: labels.weekUnmet,
  };
  const formatDay = (date: LocalDateString) =>
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    })
      .format(new Date(`${date}T12:00:00Z`))
      .replaceAll('.', '');
  const isCurrent = week.weekStart <= today && today <= week.weekEnd;
  const title = isCurrent
    ? labels.thisWeek
    : labels.weekRange
        .replace('{start}', formatDay(week.weekStart))
        .replace('{end}', formatDay(week.weekEnd));

  return (
    <section aria-label={title} className="grid gap-1.5">
      <h3 className="flex flex-wrap justify-between gap-x-3 px-1 text-sm font-medium text-[#fff9f2]">
        {title}
        <span className="text-[#aebac8] tabular-nums">
          {labels.weekCount
            .replace('{done}', String(week.done))
            .replace('{target}', String(week.target))}
          {' · '}
          {statusLabels[week.status]}
        </span>
      </h3>
      {responses.length > 0 ? (
        <ul className="grid gap-1">
          {responses.map((response) => (
            <WeekRecord
              key={response.id}
              recurrence={recurrence}
              response={response}
              today={today}
            />
          ))}
        </ul>
      ) : (
        <p className="px-1 text-sm text-[#aebac8]">{labels.weekEmpty}</p>
      )}
    </section>
  );
}

function FlexibleSummary({
  performance,
  recurrence,
}: {
  performance: FlexiblePerformance;
  recurrence: Recurrence;
}) {
  const { dictionary } = useAppContext();
  const labels = dictionary.routines;
  const formatWeeks = useWeeksLabel();
  const usage = performance.alternatives
    .filter((alternative) => alternative.name)
    .map(({ count, name }) =>
      labels.usage.replace('{name}', name).replace('{count}', String(count)),
    );

  return (
    <>
      <div className="grid grid-cols-2 gap-2 touch:grid-cols-1">
        <PrimaryMetric
          hint={formatWeeks(performance)}
          label={dictionary.recurring.rateTitle}
        >
          <span className="flex items-center gap-3">
            <RateValue className="text-3xl" rate={performance.rate} />
            <PerformanceBar name={recurrence.text} rate={performance.rate} />
          </span>
        </PrimaryMetric>
        <QuantitySummaryPanels
          name={recurrence.text}
          summaries={performance.quantities}
        />
      </div>
      {usage.length > 0 ? (
        <p className="px-1 text-sm text-[#cbd5e0]">
          <span className="text-[#aebac8]">{labels.mostDone}: </span>
          {usage.join(' · ')}
        </p>
      ) : null}
    </>
  );
}

export function FlexiblePerformanceDetail({
  range,
  recurrence,
  responses,
  today,
}: {
  range: PerformanceRange;
  recurrence: Recurrence;
  responses: readonly RecurrenceResponse[];
  today: LocalDateString;
}) {
  const labels = useAppContext().dictionary.routines;
  const performance = useMemo(
    () =>
      computeFlexiblePerformance({ ...range, recurrence, responses, today }),
    [range, recurrence, responses, today],
  );
  const records = responses
    .filter((response) => response.itemId === null && response.execution)
    .sort((left, right) => right.date.localeCompare(left.date));

  return (
    <>
      <FlexibleSummary performance={performance} recurrence={recurrence} />
      {performance.weeks.length === 0 ? (
        <p className={performanceMessageClassName}>{labels.weeksEmpty}</p>
      ) : (
        <div className="grid gap-4">
          {[...performance.weeks].reverse().map((week) => (
            <WeekSection
              key={week.weekStart}
              recurrence={recurrence}
              responses={records.filter(
                ({ date }) => date >= week.weekStart && date <= week.weekEnd,
              )}
              today={today}
              week={week}
            />
          ))}
        </div>
      )}
    </>
  );
}
