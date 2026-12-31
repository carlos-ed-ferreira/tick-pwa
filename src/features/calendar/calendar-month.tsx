'use client';

import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  FileJson,
  MoreHorizontal,
  Plus,
  Trash2,
} from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import {
  BottomSheet,
  BottomSheetAction,
  filledCompactPillControlClassName,
  filledControlAccentClassName,
  filledControlDangerClassName,
  filledControlNeutralClassName,
  IconButton,
} from '@/components/ui';
import { useAreas } from '@/features/areas';
import { useCategoryTags } from '@/features/categories';
import { BulkCalendarEditor } from '@/features/calendar/bulk-calendar-editor';
import { CalendarImportDialog } from '@/features/calendar/calendar-import-dialog';
import { DayDetail } from '@/features/day-editor';
import { useMonthDayPreviews } from '@/features/calendar/use-month-day-previews';
import {
  ALL_AREAS_FILTER,
  type AreaFilter,
  type DailyEntry,
  type LocalDateString,
  type TaskSummary,
} from '@/lib/domain';
import { formatMonthLabel } from '@/lib/i18n';
import {
  createLocalDateKey,
  createMonthGrid,
  getTodayKey,
  parseLocalDateKey,
} from '@/lib/time';
import { useTouchComposition } from '@/hooks/use-touch-composition';
import { useAppContext } from '@/providers';
import { CalendarMonthBody } from './calendar-month-body';
import { CalendarMonthSheet } from './calendar-month-sheet';
import { CalendarWeekView } from './calendar-week-view';
import { MyDayToolbar } from './day-view-switch';
import { useCalendarSelectedDay } from './use-calendar-selected-day';
import { useMonthEntries } from './use-month-entries';
import { useCalendarVisibleMonth } from './use-calendar-visible-month';
import { useMonthStripScroll } from './use-month-strip-scroll';
import { useMyDayLocation } from './use-my-day-location';

const selectedCellSelector = '.calendar-day-cell[aria-pressed="true"]';

function createMonthLabelDate(monthDate: LocalDateString): Date {
  const parsedDate = parseLocalDateKey(monthDate);

  return new Date(
    Date.UTC(parsedDate.getFullYear(), parsedDate.getMonth(), 15, 12),
  );
}

function createMonthKey(year: number, monthIndex: number): LocalDateString {
  return createLocalDateKey(year, monthIndex, 1);
}

function getMonthParts(monthDate: LocalDateString) {
  const parsedDate = parseLocalDateKey(monthDate);

  return {
    year: parsedDate.getFullYear(),
    monthIndex: parsedDate.getMonth(),
  };
}

function formatMonthButtonLabel(
  monthIndex: number,
  locale: string,
  timezone: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    timeZone: timezone,
  })
    .format(new Date(Date.UTC(2026, monthIndex, 15, 12)))
    .replaceAll('.', '')
    .slice(0, 3);
}

function formatPeriodLabel(label: string): string {
  return label ? label.charAt(0).toLocaleUpperCase() + label.slice(1) : label;
}

function summarizeEntries(
  entries: DailyEntry[],
  summaries: Map<LocalDateString, TaskSummary>,
  filter: AreaFilter,
): Map<LocalDateString, DailyEntry> {
  return new Map(
    entries
      .filter(({ date }) => filter === ALL_AREAS_FILTER || summaries.has(date))
      .map((entry) => [entry.date, { ...entry, ...summaries.get(entry.date) }]),
  );
}

export function CalendarMonth() {
  const { dictionary, locale, scope, timezonePreference } = useAppContext();
  const todayKey = getTodayKey(timezonePreference.timezone);
  const { year: todayYear, monthIndex: todayMonthIndex } =
    getMonthParts(todayKey);
  const [bulkEditorMode, setBulkEditorMode] = useState<
    'create' | 'clear' | null
  >(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isMonthSheetOpen, setIsMonthSheetOpen] = useState(false);
  const [isActionsSheetOpen, setIsActionsSheetOpen] = useState(false);
  const currentMonth = createMonthKey(todayYear, todayMonthIndex);
  const { selectVisibleMonth, visibleMonth } = useCalendarVisibleMonth(
    scope,
    currentMonth,
  );
  const { year: visibleYear, monthIndex: visibleMonthIndex } =
    getMonthParts(visibleMonth);
  const [selectedDay, setSelectedDay] = useState<LocalDateString | null>(null);
  const isTouchComposition = useTouchComposition();
  const { selectPersistedDay, selectedDay: persistedDay } =
    useCalendarSelectedDay(scope, todayKey);
  const { go, openDayDate } = useMyDayLocation({
    defaultsToDay: !isTouchComposition,
    today: todayKey,
  });
  const activeDay =
    openDayDate ??
    (isTouchComposition ? persistedDay : (selectedDay ?? todayKey));
  const { filter } = useAreas();
  const entries = useMonthEntries(openDayDate ? null : scope, visibleMonth);
  const dayPreviews = useMonthDayPreviews(openDayDate ? null : scope, entries);
  const categoryTags = useCategoryTags(scope, 'checklist_item');
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const monthStripRef = useMonthStripScroll(visibleMonthIndex);
  const entryMap = useMemo(
    () => summarizeEntries(entries, dayPreviews, filter),
    [entries, dayPreviews, filter],
  );
  const categoryTagMap = useMemo(
    () => new Map(categoryTags.map((tag) => [tag.id, tag])),
    [categoryTags],
  );
  const monthGrid = useMemo(
    () => createMonthGrid(visibleMonth),
    [visibleMonth],
  );
  const monthLabel = formatMonthLabel(
    createMonthLabelDate(visibleMonth),
    locale,
    timezonePreference.timezone,
  );
  const periodLabel = formatPeriodLabel(monthLabel);
  const monthOptions = useMemo(
    () =>
      Array.from({ length: 12 }, (_, monthIndex) => ({
        monthIndex,
        label: formatMonthButtonLabel(
          monthIndex,
          locale,
          timezonePreference.timezone,
        ),
      })),
    [locale, timezonePreference.timezone],
  );
  const closePreview = useCallback(() => {
    setIsPreviewOpen(false);
    document.querySelector<HTMLElement>(selectedCellSelector)?.focus();
  }, []);

  function showMonthOf(date: LocalDateString) {
    const { year, monthIndex } = getMonthParts(date);
    const month = createMonthKey(year, monthIndex);

    if (month !== visibleMonth) {
      selectVisibleMonth(month);
    }
  }

  function closeDay() {
    setSelectedDay(activeDay);
    showMonthOf(activeDay);
    go(null);
  }

  function openDay(date: LocalDateString) {
    setSelectedDay(date);
    showMonthOf(date);
    go(date);
  }

  function selectDay(date: LocalDateString) {
    setSelectedDay(date);

    if (isTouchComposition) {
      showMonthOf(date);
      selectPersistedDay(date);
    } else {
      setIsPreviewOpen(true);
    }
  }

  const toolbar = (
    <MyDayToolbar
      isDay={openDayDate !== null}
      onChange={(isDay) => (isDay ? openDay(activeDay) : closeDay())}
    />
  );

  if (openDayDate) {
    return (
      <>
        {toolbar}
        <DayDetail
          date={openDayDate}
          navigation={
            isTouchComposition
              ? undefined
              : { onChange: openDay, today: todayKey }
          }
          onBack={closeDay}
        />
      </>
    );
  }

  return (
    <>
      {toolbar}
      <section className="calendar-shell flex min-h-[70vh] flex-col overflow-hidden lg:min-h-0 lg:flex-1">
        <header className="calendar-header-panel flex flex-col gap-2.5 px-4 py-2.5 sm:px-5 lg:px-6">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full touch:hidden bg-[#f0c38e]/14 text-[#f0c38e] shadow-sm shadow-[#253241]/10">
                <CalendarDays aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold sm:text-xl">
                  {periodLabel}
                </h2>
              </div>
              <span className="hidden shrink-0 touch:inline-flex">
                <IconButton
                  aria-label={dictionary.calendar.openMonth}
                  size="compact"
                  className="rounded-full text-[#cbd5e0] hover:bg-white/8 hover:text-[#fff9f2] focus-visible:outline-[#f7d9b0]"
                  onClick={() => setIsMonthSheetOpen(true)}
                >
                  <CalendarRange aria-hidden="true" className="size-4" />
                </IconButton>
              </span>
              <span className="ml-auto hidden shrink-0 touch:inline-flex">
                <IconButton
                  aria-label={dictionary.calendar.moreActions}
                  size="compact"
                  className="rounded-full text-[#cbd5e0] hover:bg-white/8 hover:text-[#fff9f2] focus-visible:outline-[#f7d9b0]"
                  onClick={() => setIsActionsSheetOpen(true)}
                >
                  <MoreHorizontal aria-hidden="true" className="size-4" />
                </IconButton>
              </span>
            </div>

            <div
              aria-label={dictionary.calendar.today}
              className="flex h-8 w-fit items-center gap-1 rounded-full touch:hidden bg-white/6 px-1 shadow-sm shadow-[#253241]/10"
            >
              <button
                type="button"
                className="inline-flex h-7 items-center rounded-full px-3 text-sm font-medium text-[#cbd5e0] transition hover:bg-white/8 hover:text-[#fff9f2] active:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7d9b0]"
                onClick={() => {
                  selectVisibleMonth(currentMonth);
                  selectDay(todayKey);
                }}
              >
                {dictionary.calendar.today}
              </button>
              <span aria-hidden="true" className="h-5 w-px bg-white/10" />
              <IconButton
                aria-label={dictionary.calendar.previousYear}
                size="dense"
                className="rounded-full text-[#cbd5e0] hover:bg-white/8 hover:text-[#fff9f2] active:bg-white/12 focus-visible:outline-[#f7d9b0]"
                onClick={() =>
                  selectVisibleMonth(
                    createMonthKey(visibleYear - 1, visibleMonthIndex),
                  )
                }
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </IconButton>
              <span className="min-w-14 px-1 text-center text-sm font-semibold tabular-nums text-[#fff9f2]">
                {visibleYear}
              </span>
              <IconButton
                aria-label={dictionary.calendar.nextYear}
                size="dense"
                className="rounded-full text-[#cbd5e0] hover:bg-white/8 hover:text-[#fff9f2] active:bg-white/12 focus-visible:outline-[#f7d9b0]"
                onClick={() =>
                  selectVisibleMonth(
                    createMonthKey(visibleYear + 1, visibleMonthIndex),
                  )
                }
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </IconButton>
            </div>
          </div>

          <div className="flex flex-col gap-2 touch:hidden xl:flex-row xl:items-center xl:justify-between">
            <div
              ref={monthStripRef}
              role="tablist"
              aria-label={periodLabel}
              className="calendar-month-strip flex flex-1 items-center gap-1 overflow-x-auto rounded-full bg-white/6 p-0.5 shadow-sm shadow-[#253241]/10 sm:justify-between"
            >
              {monthOptions.map((monthOption) => (
                <button
                  key={monthOption.monthIndex}
                  type="button"
                  role="tab"
                  aria-selected={visibleMonthIndex === monthOption.monthIndex}
                  className={`inline-flex h-7 shrink-0 items-center justify-center rounded-full px-2.5 text-xs font-medium uppercase leading-none tracking-[0.16em] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7d9b0] ${
                    visibleMonthIndex === monthOption.monthIndex
                      ? 'bg-[#f0c38e] font-semibold text-[#253241] shadow-[0_12px_30px_rgba(240,195,142,0.16)]'
                      : 'bg-transparent text-[#98a6b5] hover:bg-white/8 hover:text-[#fff9f2] active:bg-white/12'
                  }`}
                  onClick={() =>
                    selectVisibleMonth(
                      createMonthKey(visibleYear, monthOption.monthIndex),
                    )
                  }
                >
                  {monthOption.label}
                </button>
              ))}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 touch:hidden">
              <button
                type="button"
                className={`${filledCompactPillControlClassName} ${filledControlNeutralClassName}`}
                onClick={() => setIsImportOpen(true)}
              >
                <FileJson aria-hidden="true" className="size-4" />
                {dictionary.calendar.importCreate}
              </button>
              <button
                type="button"
                className={`${filledCompactPillControlClassName} ${filledControlAccentClassName}`}
                onClick={() => setBulkEditorMode('create')}
              >
                <Plus aria-hidden="true" className="size-4" />
                {dictionary.calendar.bulkCreate}
              </button>
              <button
                type="button"
                className={`${filledCompactPillControlClassName} ${filledControlDangerClassName}`}
                onClick={() => setBulkEditorMode('clear')}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                {dictionary.calendar.bulkClear}
              </button>
            </div>
          </div>
        </header>

        {isTouchComposition ? (
          <CalendarWeekView
            activeDay={activeDay}
            categoryTagMap={categoryTagMap}
            dayPreviews={dayPreviews}
            entryMap={entryMap}
            todayKey={todayKey}
            visibleMonth={visibleMonth}
            onSelectDay={selectDay}
          />
        ) : (
          <CalendarMonthBody
            activeDay={activeDay}
            categoryTagMap={categoryTagMap}
            dayPreviews={dayPreviews}
            entryMap={entryMap}
            isPreviewOpen={isPreviewOpen}
            monthGrid={monthGrid}
            todayKey={todayKey}
            onClosePreview={closePreview}
            onOpenDay={openDay}
            onSelectDay={selectDay}
          />
        )}
      </section>
      <CalendarMonthSheet
        activeDay={activeDay}
        categoryTagMap={categoryTagMap}
        dayPreviews={dayPreviews}
        entryMap={entryMap}
        monthGrid={monthGrid}
        open={isMonthSheetOpen}
        periodLabel={periodLabel}
        todayKey={todayKey}
        onClose={() => setIsMonthSheetOpen(false)}
        onSelectDay={(date) => {
          selectDay(date);
          setIsMonthSheetOpen(false);
        }}
        onSelectMonthOffset={(monthOffset) =>
          selectVisibleMonth(
            createMonthKey(visibleYear, visibleMonthIndex + monthOffset),
          )
        }
      />
      <BottomSheet
        closeLabel={dictionary.actions.cancel}
        open={isActionsSheetOpen}
        title={dictionary.calendar.moreActions}
        onClose={() => setIsActionsSheetOpen(false)}
      >
        <BottomSheetAction
          icon={<FileJson aria-hidden="true" className="size-4" />}
          onSelect={() => {
            setIsActionsSheetOpen(false);
            setIsImportOpen(true);
          }}
        >
          {dictionary.calendar.importCreate}
        </BottomSheetAction>
        <BottomSheetAction
          icon={<Plus aria-hidden="true" className="size-4 text-[#f0c38e]" />}
          onSelect={() => {
            setIsActionsSheetOpen(false);
            setBulkEditorMode('create');
          }}
        >
          {dictionary.calendar.bulkCreate}
        </BottomSheetAction>
        <BottomSheetAction
          icon={<Trash2 aria-hidden="true" className="size-4 text-rose-300" />}
          onSelect={() => {
            setIsActionsSheetOpen(false);
            setBulkEditorMode('clear');
          }}
        >
          {dictionary.calendar.bulkClear}
        </BottomSheetAction>
      </BottomSheet>
      <BulkCalendarEditor
        mode={bulkEditorMode ?? 'create'}
        open={bulkEditorMode !== null}
        onClose={() => setBulkEditorMode(null)}
      />
      <CalendarImportDialog
        open={isImportOpen}
        onClose={() => setIsImportOpen(false)}
      />
    </>
  );
}
