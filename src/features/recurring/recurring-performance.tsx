'use client';

import { useId, useMemo, type ComponentProps } from 'react';
import { TaskTreeCategoryTabs } from '@/components/app';
import { taskListSurfaceClassName } from '@/components/ui';
import {
  computeRecurrencePerformance,
  getLatestPlan,
  sortRecurrencePerformance,
  summarizeRecurrencePerformance,
  type LocalDateString,
  type Recurrence,
  type RecurrencePerformance,
  type RecurrenceResponse,
} from '@/lib/domain';
import { toLocalDateKey } from '@/lib/time';
import { useAppContext } from '@/providers';
import { FlexiblePerformanceList } from './flexible-performance';
import {
  RecurrenceIdentity,
  RecurringRowSurface,
  type RecurrenceCategory,
} from './recurring-row';
import { useRecurrenceCategoryFilter } from './use-recurrence-category-filter';
import {
  PerformanceBar,
  PerformancePeriodFilter,
  PerformanceSortFilter,
  PerformanceSummary,
  RateValue,
  performanceMessageClassName,
  useCountsLabel,
} from './recurring-performance-parts';
import type { PerformanceFilters } from './use-performance-filters';

export interface PerformanceEntry {
  name: string;
  performance: RecurrencePerformance;
  recurrence: Recurrence;
}

export function useRecurrencePerformance({
  range,
  recurrences,
  responsesByRecurrence,
  today,
}: {
  range: PerformanceFilters['range'];
  recurrences: readonly Recurrence[];
  responsesByRecurrence: Map<string, RecurrenceResponse[]>;
  today: LocalDateString;
}): PerformanceEntry[] {
  const { timezone } = useAppContext().timezonePreference;

  return useMemo(
    () =>
      range
        ? recurrences.map((recurrence) => ({
            name: recurrence.text,
            performance: computeRecurrencePerformance({
              createdDate: toLocalDateKey(
                new Date(recurrence.createdAt),
                timezone,
              ),
              endDate: range.endDate,
              recurrence,
              responses: responsesByRecurrence.get(recurrence.id) ?? [],
              startDate: range.startDate,
              today,
            }),
            recurrence,
          }))
        : [],
    [range, recurrences, responsesByRecurrence, timezone, today],
  );
}

function PerformanceRow({
  category,
  entry,
  onOpen,
}: {
  category?: RecurrenceCategory;
  entry: PerformanceEntry;
  onOpen: (recurrenceId: string) => void;
}) {
  const { dictionary } = useAppContext();
  const labels = dictionary.recurring;
  const formatCounts = useCountsLabel();
  const { performance, recurrence } = entry;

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
        <span className="flex w-96 shrink-0 flex-col gap-1 touch:w-full">
          <span className="flex items-center gap-3">
            <RateValue
              className="w-12 shrink-0 text-right text-base touch:text-left"
              rate={performance.rate}
            />
            <span className="w-44 shrink-0 text-xs whitespace-nowrap text-[#aebac8] tabular-nums">
              {formatCounts({
                ...performance,
                quantitative: performance.quantities.length > 0,
              })}
            </span>
            <PerformanceBar name={recurrence.text} rate={performance.rate} />
          </span>
          {performance.quantities.map((summary) => (
            <span key={summary.unit} className="flex items-center gap-3">
              <RateValue
                className="w-12 shrink-0 text-right text-xs touch:text-left"
                rate={summary.progress}
              />
              <span className="w-44 shrink-0 truncate text-xs text-[#aebac8]">
                {labels.quantityProgressTitle}
              </span>
              <PerformanceBar
                label={labels.quantityProgressLabel.replace(
                  '{name}',
                  recurrence.text,
                )}
                name={recurrence.text}
                rate={summary.progress}
              />
            </span>
          ))}
        </span>
      </button>
    </RecurringRowSurface>
  );
}

function PerformanceList({
  categoryTagMap,
  entries,
  filters,
  onOpen,
}: {
  categoryTagMap: Map<string, RecurrenceCategory>;
  entries: PerformanceEntry[];
  filters: PerformanceFilters;
  onOpen: (recurrenceId: string) => void;
}) {
  const labels = useAppContext().dictionary.recurring;
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id={headingId}
          className="px-1 text-sm font-semibold text-[#fff9f2]"
        >
          {labels.performanceByActivity}
        </h2>
        <PerformanceSortFilter sort={filters.sort} onChange={filters.setSort} />
      </div>
      <ul className="grid grid-cols-1 gap-1.5">
        {sortRecurrencePerformance(entries, filters.sort).map((entry) => (
          <PerformanceRow
            key={entry.recurrence.id}
            category={categoryTagMap.get(entry.recurrence.categoryTagId ?? '')}
            entry={entry}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  );
}

function FixedPerformance(props: ComponentProps<typeof PerformanceList>) {
  const labels = useAppContext().dictionary.recurring;

  return (
    <>
      <PerformanceSummary
        name={labels.rateTitle}
        totals={summarizeRecurrencePerformance(
          props.entries.map((entry) => entry.performance),
        )}
      />
      <PerformanceList {...props} />
    </>
  );
}

export function RecurringPerformanceView({
  filters,
  recurrences,
  responsesByRecurrence,
  today,
  onOpen,
}: {
  filters: PerformanceFilters;
  recurrences: Recurrence[];
  responsesByRecurrence: Map<string, RecurrenceResponse[]>;
  today: LocalDateString;
  onOpen: (recurrenceId: string) => void;
}) {
  const { dictionary } = useAppContext();
  const categories = useRecurrenceCategoryFilter(
    recurrences,
    filters.categoryTabId,
  );
  const entries = useRecurrencePerformance({
    range: filters.range,
    recurrences: categories.visible,
    responsesByRecurrence,
    today,
  }).filter(
    ({ performance, recurrence }) =>
      performance.days.length > 0 || !getLatestPlan(recurrence.schedule),
  );
  const flexible = categories.visible.filter(
    (recurrence) => getLatestPlan(recurrence.schedule) !== null,
  );
  const hasOccurrences = entries.some(
    (entry) => entry.performance.days.length > 0,
  );

  return (
    <div
      data-testid="task-list-surface"
      className={`flex flex-col gap-3 ${taskListSurfaceClassName}`}
    >
      <div className="flex flex-col gap-2 pb-1">
        <PerformancePeriodFilter filters={filters} />
        {categories.tabs.length > 0 ? (
          <TaskTreeCategoryTabs
            activeTabId={categories.activeTabId}
            label={dictionary.calendar.categoryTabs}
            tabs={categories.tabs}
            onSelect={filters.setCategoryTabId}
          />
        ) : null}
      </div>
      {filters.range && hasOccurrences ? (
        <FixedPerformance
          categoryTagMap={categories.categoryTagMap}
          entries={entries}
          filters={filters}
          onOpen={onOpen}
        />
      ) : filters.range && flexible.length === 0 ? (
        <p className={performanceMessageClassName}>
          {dictionary.recurring.performanceEmpty}
        </p>
      ) : null}
      {filters.range && flexible.length > 0 ? (
        <FlexiblePerformanceList
          categoryTagMap={categories.categoryTagMap}
          range={filters.range}
          recurrences={flexible}
          responsesByRecurrence={responsesByRecurrence}
          today={today}
          onOpen={onOpen}
        />
      ) : null}
    </div>
  );
}
