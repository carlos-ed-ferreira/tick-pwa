'use client';

import { ArrowLeft, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useLayoutEffect } from 'react';
import {
  filledPillControlClassName,
  IconButton,
  taskListSurfaceClassName,
} from '@/components/ui';
import { useAreas } from '@/features/areas';
import { ChecklistSurface } from '@/features/checklist';
import { formatDayTitle } from '@/features/recurring/flexible-format';
import { useLocalPreference } from '@/hooks/use-local-preference';
import {
  duplicateChecklistItemsToDate,
  moveChecklistItemsToDate,
} from '@/lib/db';
import type { DailyEntry, LocalDateString } from '@/lib/domain';
import { formatLocalDateLabel } from '@/lib/i18n';
import { parseLocalDateKey } from '@/lib/time';
import { useAppContext } from '@/providers';
import { BusyStrip } from './busy-strip';
import { DayActions } from './day-actions';
import { DayAside } from './day-aside';
import { DayHeading, dayArrowClassName } from './day-heading';
import { useDayEntry } from './use-day-entry';

export interface DayNavigation {
  today: LocalDateString;
  onChange: (date: LocalDateString) => void;
}

function createDateLabelDate(date: LocalDateString): Date {
  const parsedDate = parseLocalDateKey(date);

  return new Date(
    Date.UTC(
      parsedDate.getFullYear(),
      parsedDate.getMonth(),
      parsedDate.getDate(),
      12,
    ),
  );
}

function useDayTransfer(entry: DailyEntry | null) {
  const { scope, timezonePreference } = useAppContext();
  const { filter } = useAreas();
  const createTransfer =
    (
      command:
        | typeof duplicateChecklistItemsToDate
        | typeof moveChecklistItemsToDate,
    ) =>
    async (targetDate: LocalDateString) => {
      if (!entry || !scope) {
        return;
      }

      await command({
        area: filter,
        scope,
        sourceDailyEntryId: entry.id,
        targetDate,
        timezone: timezonePreference.timezone,
      });
    };

  return {
    duplicateDay: createTransfer(duplicateChecklistItemsToDate),
    moveDay: createTransfer(moveChecklistItemsToDate),
  };
}

function DayTasks({
  date,
  entry,
  title,
  today,
}: {
  date: LocalDateString;
  entry: DailyEntry | null;
  title: string;
  today?: LocalDateString;
}) {
  const { dictionary } = useAppContext();
  const { filter } = useAreas();

  return (
    <section
      aria-label={title}
      data-testid="task-list-surface"
      className={`flex min-h-0 min-w-0 flex-col gap-3 ${taskListSurfaceClassName}`}
    >
      {today ? <BusyStrip date={date} today={today} /> : null}
      {entry ? (
        <ChecklistSurface
          key={`${entry.id}:${filter}`}
          dailyEntryId={entry.id}
        />
      ) : (
        <div className="flex min-h-36 items-center justify-center text-sm text-[#aebac8]">
          {dictionary.dayEditor.title}
        </div>
      )}
    </section>
  );
}

function AsideToggle({
  isOpen,
  onToggle,
}: {
  isOpen: boolean;
  onToggle: () => void;
}) {
  const labels = useAppContext().dictionary.day;
  const Icon = isOpen ? PanelRightClose : PanelRightOpen;

  return (
    <IconButton
      aria-expanded={isOpen}
      aria-label={isOpen ? labels.hideAside : labels.showAside}
      className={dayArrowClassName}
      onClick={onToggle}
    >
      <Icon aria-hidden="true" className="size-4" />
    </IconButton>
  );
}

function NavigableDay({
  date,
  entry,
  navigation,
}: {
  date: LocalDateString;
  entry: DailyEntry | null;
  navigation: DayNavigation;
}) {
  const { locale } = useAppContext();
  const [isAsideOpen, setIsAsideOpen] = useLocalPreference(
    'dayAsideOpen',
    true,
  );
  const { duplicateDay, moveDay } = useDayTransfer(entry);
  const { today, onChange } = navigation;
  const title = formatDayTitle(date, locale, today);

  useLayoutEffect(() => {
    window.dispatchEvent(new Event('resize'));
  }, [isAsideOpen]);

  return (
    <section className="grid min-w-0 gap-4">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <DayHeading
          date={date}
          title={title}
          today={today}
          onChange={onChange}
        />
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {entry ? (
            <DayActions
              date={date}
              onDuplicateToDate={duplicateDay}
              onMoveToDate={moveDay}
            />
          ) : null}
          <AsideToggle
            isOpen={isAsideOpen}
            onToggle={() => setIsAsideOpen(!isAsideOpen)}
          />
        </div>
      </header>
      <div
        className={`grid min-w-0 items-start gap-4 ${isAsideOpen ? 'lg:grid-cols-[minmax(0,1fr)_20.5rem]' : ''}`}
      >
        <DayTasks date={date} entry={entry} title={title} today={today} />
        {isAsideOpen ? (
          <DayAside date={date} today={today} onOpenDay={onChange} />
        ) : null}
      </div>
    </section>
  );
}

function PlainDay({
  date,
  entry,
  onBack,
}: {
  date: LocalDateString;
  entry: DailyEntry | null;
  onBack?: () => void;
}) {
  const { dictionary, locale, timezonePreference } = useAppContext();
  const { duplicateDay, moveDay } = useDayTransfer(entry);
  const title = formatLocalDateLabel(
    createDateLabelDate(date),
    locale,
    timezonePreference.timezone,
  );

  return (
    <section className="grid gap-5 pt-4 touch:gap-3 touch:pt-2 sm:pt-5 lg:pt-6">
      <header className="flex flex-wrap items-center justify-between gap-3 px-1 sm:px-0">
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <h2 className="min-w-0 text-2xl font-semibold touch:text-lg">
            {title}
          </h2>
          {entry ? (
            <DayActions
              date={date}
              onDuplicateToDate={duplicateDay}
              onMoveToDate={moveDay}
            />
          ) : null}
        </div>
        {onBack ? (
          <button
            type="button"
            className={`${filledPillControlClassName} w-fit`}
            onClick={onBack}
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {dictionary.actions.back}
          </button>
        ) : null}
      </header>
      <DayTasks date={date} entry={entry} title={title} />
    </section>
  );
}

export function DayDetail({
  date,
  navigation,
  showBackAction = true,
  onBack,
}: {
  date: LocalDateString;
  navigation?: DayNavigation;
  showBackAction?: boolean;
  onBack?: () => void;
}) {
  const { scope, timezonePreference } = useAppContext();
  const storedEntry = useDayEntry({
    date,
    scope,
    timezone: timezonePreference.timezone,
  });
  const entry = storedEntry?.date === date ? storedEntry : null;

  return navigation ? (
    <NavigableDay date={date} entry={entry} navigation={navigation} />
  ) : (
    <PlainDay
      date={date}
      entry={entry}
      onBack={showBackAction ? onBack : undefined}
    />
  );
}
