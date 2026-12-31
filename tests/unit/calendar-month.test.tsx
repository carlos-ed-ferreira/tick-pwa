import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enDictionary } from '@/lib/i18n/dictionaries/en';
import { CalendarMonth, MyDay } from '@/features/calendar';
import { stubPointerCapability } from '../support/pointer';

const scope = {
  id: 'guest:test',
  kind: 'guest' as const,
  ownerId: 'test',
};

const {
  pushAddressMock,
  getLocalPreferenceMock,
  setLocalPreferenceMock,
  useDayEntryMock,
  useMonthDayPreviewsMock,
  useMonthEntriesMock,
} = vi.hoisted(() => ({
  pushAddressMock: vi.fn(),
  getLocalPreferenceMock: vi.fn(),
  setLocalPreferenceMock: vi.fn(),
  useDayEntryMock: vi.fn(),
  useMonthDayPreviewsMock: vi.fn(),
  useMonthEntriesMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/calendar',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock('@/lib/db', () => ({
  getAreaBusySlotsEnabled: async () => false,
  db: {
    areas: { where: () => ({ equals: () => ({ toArray: async () => [] }) }) },
  },
  readDayOverview: vi.fn(async ({ date }) => ({
    date,
    summary: { completedCount: 0, itemCount: 0 },
    tasks: [],
  })),
  duplicateChecklistItemsToDate: vi.fn().mockResolvedValue(undefined),
  getLocalPreference: getLocalPreferenceMock,
  moveChecklistItemsToDate: vi.fn().mockResolvedValue(undefined),
  setLocalPreference: setLocalPreferenceMock,
}));

vi.mock('@/providers', () => ({
  useAppContext: () => ({
    dictionary: {
      areas: enDictionary.areas,
      day: enDictionary.day,
      routines: enDictionary.routines,
      actions: {
        back: 'Back',
        cancel: 'Cancel',
      },
      calendar: {
        ...enDictionary.calendar,
        today: 'Today',
        week: 'Week',
        previousWeek: 'Previous week',
        nextWeek: 'Next week',
        openMonth: 'Open month view',
        monthGridTitle: 'Month view',
        moreActions: 'Calendar options',
        ignoredItem: '{count} ignored',
        ignoredItems: '{count} ignored',
        previousYear: 'Previous year',
        nextYear: 'Next year',
        bulkCreate: 'Plan period',
        bulkClear: 'Clear period',
        importCreate: 'Import JSON',
        sortByTime: 'Sort by time',
        weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      },

      recurring: enDictionary.recurring,
      dayEditor: {
        title: 'Day editor',
      },
      navigation: {
        categories: 'Categories',
      },
    },
    locale: 'en',
    scope,
    timezonePreference: { timezone: 'America/Sao_Paulo' },
  }),
}));

vi.mock('@/features/recurring/day-routines', () => ({
  DayRoutines: ({ date }: { date: string }) => (
    <div data-testid="routines">{date}</div>
  ),
}));

vi.mock('@/features/categories', () => ({
  CategoryManagerAction: () => null,
  useCategoryTags: () => [
    { id: 'category-1', colorHex: '#f43f5e' },
    { id: 'category-2', colorHex: '#22c55e' },
    { id: 'category-3', colorHex: '#3b82f6' },
    { id: 'category-4', colorHex: '#a855f7' },
    { id: 'category-5', colorHex: '#f59e0b' },
  ],
}));

vi.mock('@/features/calendar/use-month-entries', () => ({
  useMonthEntries: useMonthEntriesMock,
}));

vi.mock('@/features/calendar/use-month-day-previews', () => ({
  useMonthDayPreviews: useMonthDayPreviewsMock,
}));

vi.mock('@/features/calendar/bulk-calendar-editor', () => ({
  BulkCalendarEditor: () => null,
}));

vi.mock('@/features/calendar/calendar-import-dialog', () => ({
  CalendarImportDialog: () => null,
}));

vi.mock('@/features/calendar/calendar-task-transfer-action', () => ({
  CalendarTaskTransferAction: () => <button type="button">Transfer day</button>,
}));

vi.mock('@/features/day-editor/use-day-entry', () => ({
  useDayEntry: useDayEntryMock,
}));

vi.mock('@/features/checklist', () => ({
  ChecklistSurface: ({ dailyEntryId }: { dailyEntryId: string }) => (
    <div data-testid="checklist-surface">{dailyEntryId}</div>
  ),
}));

function getDayCells(container: HTMLElement) {
  return Array.from(container.querySelectorAll('.calendar-day-cell'));
}

describe('CalendarMonth', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-20T12:00:00-03:00'));
    window.history.replaceState({}, '', '/calendar');
    pushAddressMock.mockClear();
    vi.spyOn(window.history, 'pushState').mockImplementation(
      (_state, _title, address) => pushAddressMock(address),
    );
    getLocalPreferenceMock.mockReset();
    getLocalPreferenceMock.mockResolvedValue(null);
    setLocalPreferenceMock.mockReset();
    setLocalPreferenceMock.mockResolvedValue(undefined);
    useDayEntryMock.mockImplementation(({ date }) => ({ id: 'entry-1', date }));
    useMonthEntriesMock.mockReturnValue([]);
    useMonthDayPreviewsMock.mockReturnValue(new Map());
    stubPointerCapability(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('orders the period actions as import, plan and clear', () => {
    render(<CalendarMonth />);

    const labels = ['Import JSON', 'Plan period', 'Clear period'];
    const buttons = labels.map((name) => screen.getByRole('button', { name }));

    expect(buttons.map((button) => button.textContent)).toEqual(labels);
    expect(
      buttons[0].compareDocumentPosition(buttons[1]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(
      buttons[1].compareDocumentPosition(buttons[2]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });

  it('orders the period actions as import, plan and clear in the touch sheet', () => {
    stubPointerCapability(true);
    render(<CalendarMonth />);

    fireEvent.click(screen.getByRole('button', { name: 'Calendar options' }));

    expect(
      within(screen.getByRole('dialog', { name: 'Calendar options' }))
        .getAllByRole('button')
        .map((button) => button.textContent)
        .filter((text) =>
          ['Import JSON', 'Plan period', 'Clear period'].includes(text ?? ''),
        ),
    ).toEqual(['Import JSON', 'Plan period', 'Clear period']);
  });

  it('replaces the month grid with the week composition on touch', () => {
    stubPointerCapability(true);

    const { container } = render(<CalendarMonth />);

    expect(getDayCells(container)).toHaveLength(0);
    expect(screen.getAllByTestId('calendar-week-day')).toHaveLength(7);
    expect(screen.getByTestId('checklist-surface')).toBeTruthy();
  });

  it('selects a day from the week strip without navigating', () => {
    stubPointerCapability(true);

    render(<CalendarMonth />);

    const days = screen.getAllByTestId('calendar-week-day');

    fireEvent.click(days[1]);

    expect(pushAddressMock).not.toHaveBeenCalled();
    expect(days[1].getAttribute('aria-selected')).toBe('true');
  });

  it('persists the day selected on the week strip', async () => {
    stubPointerCapability(true);

    render(<CalendarMonth />);

    fireEvent.click(screen.getAllByTestId('calendar-week-day')[0]);

    await waitFor(() => {
      expect(setLocalPreferenceMock).toHaveBeenCalledWith(
        'calendarSelectedDay',
        '2026-08-16',
        scope,
      );
    });
  });

  it('moves the week by seven days', () => {
    stubPointerCapability(true);

    render(<CalendarMonth />);

    expect(screen.getAllByTestId('calendar-week-day')[0].textContent).toContain(
      '16',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));

    expect(screen.getAllByTestId('calendar-week-day')[0].textContent).toContain(
      '23',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));

    expect(screen.getAllByTestId('calendar-week-day')[0].textContent).toContain(
      '9',
    );
  });

  it('follows the visible month when the week crosses it', async () => {
    stubPointerCapability(true);

    render(<CalendarMonth />);

    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));

    await waitFor(() => {
      expect(setLocalPreferenceMock).toHaveBeenCalledWith(
        'calendarVisibleMonth',
        '2026-09-01',
        scope,
      );
    });
  });

  it('opens the month grid in a sheet and closes it after picking a day', () => {
    stubPointerCapability(true);

    render(<CalendarMonth />);

    fireEvent.click(screen.getByRole('button', { name: 'Open month view' }));

    const dayCell = getDayCells(document.body).find((cell) =>
      cell.textContent?.trim().startsWith('11'),
    );

    expect(dayCell).toBeTruthy();

    fireEvent.click(dayCell as Element);

    expect(getDayCells(document.body)).toHaveLength(0);
    expect(pushAddressMock).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('calendar-week-day')[0].textContent).toContain(
      '9',
    );
  });

  it('still opens the full day editor from the day query parameter', () => {
    stubPointerCapability(true);
    window.history.replaceState({}, '', '/calendar?day=2026-08-18');

    render(<CalendarMonth />);

    expect(screen.queryAllByTestId('calendar-week-day')).toHaveLength(0);
    expect(screen.getByText('Back')).toBeTruthy();
  });

  it('keeps the double click to open on a fine pointer', () => {
    const { container } = render(<CalendarMonth />);
    const dayCell = getDayCells(container).find((cell) =>
      cell.textContent?.trim().startsWith('15'),
    );

    fireEvent.click(dayCell as Element);

    expect(pushAddressMock).not.toHaveBeenCalled();

    fireEvent.doubleClick(dayCell as Element);

    expect(pushAddressMock).toHaveBeenCalledWith(
      expect.stringContaining('day=2026-08-15'),
    );
  });

  it('shows the ignored count when every task of the day is ignored', () => {
    useMonthEntriesMock.mockReturnValue([
      {
        id: 'entry-1',
        date: '2026-08-15',
        itemCount: 0,
        completedCount: 0,
        categoryTagIds: [],
        categorySummaries: [],
      },
    ]);
    useMonthDayPreviewsMock.mockReturnValue(
      new Map([['2026-08-15', { categoryTagIds: [], ignoredCount: 3 }]]),
    );

    render(<CalendarMonth />);

    expect(screen.getByText('3 ignored')).toBeInTheDocument();
    expect(screen.queryByText('0/0')).toBeNull();
    expect(screen.queryByTestId('calendar-day-progress-fill')).toBeNull();
    expect(
      screen.getByTestId('calendar-day-progress-track'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('calendar-day-progress-ignored-segment'),
    ).toHaveStyle({ flexGrow: '3' });
  });

  it('shows the ignored count when no task of the day is completed', () => {
    useMonthEntriesMock.mockReturnValue([
      {
        id: 'entry-1',
        date: '2026-08-15',
        itemCount: 4,
        completedCount: 0,
        categoryTagIds: [],
        categorySummaries: [],
      },
    ]);
    useMonthDayPreviewsMock.mockReturnValue(
      new Map([['2026-08-15', { categoryTagIds: [], ignoredCount: 2 }]]),
    );

    render(<CalendarMonth />);

    expect(screen.getByText('0/4')).toBeInTheDocument();
    expect(screen.getByText('2 ignored')).toBeInTheDocument();
    expect(screen.getByTestId('calendar-day-progress-fill')).toHaveStyle({
      width: '0%',
    });
    expect(
      screen.getByTestId('calendar-day-progress-counted-segment'),
    ).toHaveStyle({ flexGrow: '4' });
    expect(
      screen.getByTestId('calendar-day-progress-ignored-segment'),
    ).toHaveStyle({ flexGrow: '2' });
  });

  it('splits the day progress between counted and ignored tasks', () => {
    useMonthEntriesMock.mockReturnValue([
      {
        id: 'entry-1',
        date: '2026-08-15',
        itemCount: 5,
        completedCount: 3,
        categoryTagIds: [],
        categorySummaries: [],
      },
    ]);
    useMonthDayPreviewsMock.mockReturnValue(
      new Map([['2026-08-15', { categoryTagIds: [], ignoredCount: 5 }]]),
    );

    render(<CalendarMonth />);

    const countedSegment = screen.getByTestId(
      'calendar-day-progress-counted-segment',
    );
    const ignoredSegment = screen.getByTestId(
      'calendar-day-progress-ignored-segment',
    );

    expect(screen.getByText('3/5')).toBeInTheDocument();
    expect(screen.getByText('5 ignored')).toBeInTheDocument();
    expect(countedSegment).toHaveStyle({ flexGrow: '5' });
    expect(ignoredSegment).toHaveStyle({ flexGrow: '5' });
    expect(screen.getByTestId('calendar-day-progress-fill')).toHaveStyle({
      width: '60%',
    });
    expect(ignoredSegment).toHaveStyle({
      backgroundColor: 'rgba(192, 199, 209, 0.46)',
    });
    expect(countedSegment.compareDocumentPosition(ignoredSegment)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('keeps the day progress bar at 100% and shows the ignored task count', () => {
    useMonthEntriesMock.mockReturnValue([
      {
        id: 'entry-1',
        date: '2026-08-15',
        itemCount: 14,
        completedCount: 14,
        categoryTagIds: ['category-1'],
        categorySummaries: [
          { categoryTagId: 'category-1', itemCount: 14, completedCount: 14 },
        ],
      },
    ]);
    useMonthDayPreviewsMock.mockReturnValue(
      new Map([
        ['2026-08-15', { categoryTagIds: ['category-1'], ignoredCount: 2 }],
      ]),
    );

    render(<CalendarMonth />);

    expect(screen.getByText('14/14')).toBeInTheDocument();
    expect(screen.getByText('2 ignored')).toBeInTheDocument();
    expect(screen.getByTestId('calendar-day-progress-fill')).toHaveStyle({
      width: '100%',
    });
    expect(
      screen.getByTestId('calendar-day-progress-counted-segment'),
    ).toHaveStyle({ flexGrow: '14' });
    expect(
      screen.getByTestId('calendar-day-progress-ignored-segment'),
    ).toHaveStyle({ flexGrow: '2' });
  });

  it('previews every distinct category of the day', () => {
    useMonthEntriesMock.mockReturnValue([
      {
        id: 'entry-1',
        date: '2026-08-15',
        itemCount: 5,
        completedCount: 1,
        categoryTagIds: ['category-1', 'category-2'],
        categorySummaries: [
          { categoryTagId: 'category-1', itemCount: 1, completedCount: 1 },
        ],
      },
    ]);
    useMonthDayPreviewsMock.mockReturnValue(
      new Map([
        [
          '2026-08-15',
          {
            categoryTagIds: [
              'category-1',
              'category-2',
              'category-3',
              'category-4',
              'category-5',
            ],
            ignoredCount: 0,
          },
        ],
      ]),
    );

    render(<CalendarMonth />);

    expect(screen.getByTestId('calendar-day-categories').children).toHaveLength(
      5,
    );
  });

  it('renders the month grid with 42 day cells when no day is open', () => {
    const { container } = render(<CalendarMonth />);

    expect(getDayCells(container)).toHaveLength(42);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('checklist-surface')).not.toBeInTheDocument();
  });

  it('stores the selected month locally for the current scope', () => {
    render(<CalendarMonth />);

    fireEvent.click(screen.getByRole('tab', { name: 'Jan' }));

    expect(setLocalPreferenceMock).toHaveBeenCalledWith(
      'calendarVisibleMonth',
      '2026-01-01',
      scope,
    );
  });

  it('restores the locally stored month and year for the current scope', async () => {
    getLocalPreferenceMock.mockResolvedValue('2025-03-01');

    render(<CalendarMonth />);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Mar' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });
    expect(screen.getByText('2025')).toBeInTheDocument();
  });

  it('marks today with a hairline ring instead of a fading 1px ring', () => {
    const { container } = render(<CalendarMonth />);

    const otherDay = getDayCells(container).find(
      (cell) => cell.getAttribute('aria-pressed') === 'false',
    ) as HTMLButtonElement;
    fireEvent.click(otherDay);

    const dayNumbers = Array.from(
      container.querySelectorAll('.calendar-day-number'),
    );
    const todayNumbers = dayNumbers.filter((dayNumber) =>
      dayNumber.classList.contains('inset-ring-hairline'),
    );

    expect(todayNumbers).toHaveLength(1);
    expect(todayNumbers[0]).toHaveClass('inset-ring-[#f7e1bc]/35');
    expect(
      dayNumbers.some((dayNumber) => dayNumber.classList.contains('ring-1')),
    ).toBe(false);
  });

  it('selects a day on single click without opening it', () => {
    const { container } = render(<CalendarMonth />);
    const dayCell = getDayCells(container)[10] as HTMLButtonElement;

    fireEvent.click(dayCell);

    expect(dayCell).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('complementary', { name: /^Preview/ }),
    ).toBeVisible();
    expect(getDayCells(container)).toHaveLength(42);
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(pushAddressMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId('checklist-surface')).not.toBeInTheDocument();
  });

  it('opens the day view on double click', () => {
    const { container } = render(<CalendarMonth />);
    const dayCell = getDayCells(container)[10] as HTMLButtonElement;

    fireEvent.doubleClick(dayCell);

    expect(pushAddressMock).toHaveBeenCalledTimes(1);
    expect(String(pushAddressMock.mock.calls[0]?.[0])).toMatch(
      /^\/calendar\?day=\d{4}-\d{2}-\d{2}$/,
    );
  });

  it('keeps out-of-month days dimmed but still openable', () => {
    const { container } = render(<CalendarMonth />);
    const outOfMonthCell = getDayCells(container).find((cell) =>
      cell.className.includes('opacity-40'),
    ) as HTMLButtonElement | undefined;

    expect(outOfMonthCell).toBeDefined();

    fireEvent.doubleClick(outOfMonthCell as HTMLButtonElement);

    expect(pushAddressMock).toHaveBeenCalledTimes(1);
    expect(String(pushAddressMock.mock.calls[0]?.[0])).toMatch(
      /^\/calendar\?day=\d{4}-\d{2}-\d{2}$/,
    );
  });

  it('keeps the chosen date while switching the area', async () => {
    const { container } = render(<MyDay />);

    await waitFor(() => expect(getDayCells(container)).toHaveLength(42));
    fireEvent.click(getDayCells(container)[12]);
    const selected = screen.getByTestId('routines').textContent;

    fireEvent.click(screen.getByRole('button', { name: 'Work' }));

    expect(screen.getByTestId('routines')).toHaveTextContent(selected!);
    expect(screen.getByRole('button', { name: 'Work' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('renders the day detail view instead of the grid when a day is open', () => {
    window.history.replaceState({}, '', '/calendar?day=2026-05-21');

    const { container } = render(<CalendarMonth />);

    expect(getDayCells(container)).toHaveLength(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('checklist-surface')).toHaveTextContent(
      'entry-1',
    );
    expect(
      screen.queryByRole('button', { name: 'Sort by time' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Transfer day' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Calendar' }),
    ).toBeInTheDocument();
  });

  it('navigates back to the calendar from the day detail view', () => {
    window.history.replaceState({}, '', '/calendar?day=2026-05-21');

    render(<CalendarMonth />);

    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));

    expect(pushAddressMock).toHaveBeenCalledWith('/calendar');
  });
});
