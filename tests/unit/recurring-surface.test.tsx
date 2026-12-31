import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createGuestScope,
  type RecurrenceContent,
  type RecurrenceRule,
} from '@/lib/domain';
import {
  createCategoryTag,
  createRecurrence,
  db,
  pauseRecurrence,
  setRecurrenceResponse,
} from '@/lib/db';
import { RecurringSurface } from '@/features/recurring';
import { getDictionary } from '@/lib/i18n/dictionaries';

const today = '2026-11-06' as const;
const scope = createGuestScope('recurring-surface');

const dictionary = getDictionary('en');

vi.mock('@/providers', () => ({
  useAppContext: () => ({
    dictionary,
    locale: 'en',
    scope,
    timezonePreference: { timezone: 'America/Sao_Paulo' },
  }),
}));

const clock = vi.hoisted(() => ({ today: '2026-11-06' }));
const touch = vi.hoisted(() => ({ value: false }));

vi.mock('@/hooks/use-touch-composition', () => ({
  useTouchComposition: () => touch.value,
}));

vi.mock('@/lib/time', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/time')>()),
  getTodayKey: () => clock.today,
}));

const daily: RecurrenceRule = {
  kind: 'interval',
  everyDays: 1,
  anchorDate: '2026-01-01',
};

const content: RecurrenceContent = {
  text: 'Stretch',
  bold: false,
  priority: false,
  categoryTagId: null,
  children: [
    {
      id: 'child-1',
      parentId: null,
      text: 'Warm up',
      bold: false,
      priority: false,
      sortRank: 'a0',
    },
  ],
};

async function renderSurface() {
  render(<RecurringSurface />);
  await screen.findByRole('region', { name: /^(Activities|Day view)$/ });
}

function showView(name: string, tab: string) {
  const current = screen.queryByRole('region', { name });

  if (current) {
    return current;
  }

  fireEvent.click(screen.getByRole('button', { name: tab }));

  return screen.getByRole('region', { name });
}

function daySection() {
  return showView('Day view', dictionary.recurring.viewExecute);
}

function overviewSection() {
  return showView('Activities', dictionary.recurring.viewActivities);
}

function performanceSection() {
  return showView('Performance', dictionary.recurring.viewPerformance);
}

async function backdate(id: string, date: string) {
  await db.recurrences.update(id, { createdAt: `${date}T15:00:00.000Z` });
}

async function answer(
  recurrenceId: string,
  entries: readonly (readonly [string, 'done' | 'not_done', string | null])[],
) {
  for (const [date, status, itemId] of entries) {
    await setRecurrenceResponse({
      scope,
      recurrenceId,
      date: date as typeof today,
      itemId,
      status,
      today,
    });
  }
}

async function findActivity(name = 'Stretch') {
  return within(daySection()).findByRole('group', { name });
}

async function chooseAction(action: string, name = 'Stretch') {
  fireEvent.click(
    await within(overviewSection()).findByRole('button', {
      name: `More actions: ${name}`,
    }),
  );
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
}

function historySection(detail: HTMLElement) {
  return within(detail)
    .getByRole('heading', { name: dictionary.recurring.historyTitle })
    .closest('section') as HTMLElement;
}

describe('RecurringSurface', () => {
  beforeEach(async () => {
    clock.today = '2026-11-06';
    touch.value = false;
    window.history.replaceState(null, '', '/recurring');
    await db.delete();
    await db.open();
  });

  afterEach(async () => {
    cleanup();
    await db.delete();
  });

  it('configures a flexible schedule and keeps a weekly target', async () => {
    await renderSurface();
    fireEvent.click(
      screen.getByRole('button', { name: dictionary.recurring.emptyCreate }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Flexible' }));
    fireEvent.change(
      dialog.getByRole('textbox', { name: dictionary.recurring.nameLabel }),
      { target: { value: 'Read fiction' } },
    );
    fireEvent.click(dialog.getByRole('radio', { name: '3×' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Mon' }));
    fireEvent.click(
      dialog.getByRole('button', { name: dictionary.recurring.save }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Read fiction')).toBeVisible();
    expect(await db.recurrences.toArray()).toMatchObject([
      {
        schedule: [
          {
            rule: { kind: 'flexible', timesPerWeek: 3, preferredWeekdays: [1] },
          },
        ],
      },
    ]);
  });

  describe('loading and empty states', () => {
    it('shows only the large create action without activities', async () => {
      await renderSurface();

      const create = within(overviewSection()).getByRole('button', {
        name: dictionary.recurring.emptyCreate,
      });

      expect(screen.queryByRole('region', { name: 'Day view' })).toBeNull();
      expect(
        within(overviewSection()).queryByRole('button', {
          name: dictionary.recurring.newActivity,
        }),
      ).toBeNull();
      expect(
        within(overviewSection()).getByRole('button', {
          name: dictionary.navigation.categories,
        }),
      ).toBeTruthy();

      fireEvent.click(create);

      expect(await screen.findByRole('dialog')).toBeTruthy();
    });

    it('announces the initial loading', () => {
      render(<RecurringSurface />);

      expect(
        screen.getAllByText(dictionary.recurring.loading).length,
      ).toBeGreaterThan(0);
    });
  });

  describe('day view', () => {
    it('lists only what is scheduled on the selected date', async () => {
      await createRecurrence({
        scope,
        content: { ...content, text: 'First of month' },
        rule: { kind: 'monthly_day', day: 1 },
      });
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      await findActivity();

      expect(
        within(daySection()).queryByRole('group', { name: 'First of month' }),
      ).toBeNull();
    });

    it('records, swaps and clears an answer only on that date', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const activity = await findActivity();
      const done = within(activity).getByRole('button', {
        name: 'Done: Stretch',
      });
      const notDone = within(activity).getByRole('button', {
        name: 'Not done: Stretch',
      });

      fireEvent.click(done);
      await waitFor(() =>
        expect(done.getAttribute('aria-pressed')).toBe('true'),
      );

      fireEvent.click(notDone);
      await waitFor(() =>
        expect(notDone.getAttribute('aria-pressed')).toBe('true'),
      );
      expect(done.getAttribute('aria-pressed')).toBe('false');

      fireEvent.click(notDone);
      await waitFor(() =>
        expect(notDone.getAttribute('aria-pressed')).toBe('false'),
      );

      const rows = await db.recurrenceResponses
        .where('[scopeId+recurrenceId]')
        .equals([scope.id, id])
        .toArray();

      expect(rows).toHaveLength(1);
      expect(rows[0].date).toBe(today);
      expect(rows[0].deletedAt).not.toBeNull();
    });

    it('answers a child separately and shows it read-only', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const activity = await findActivity();

      expect(within(activity).queryByRole('textbox')).toBeNull();

      const childDone = within(activity).getByRole('button', {
        name: 'Done: Warm up',
      });
      fireEvent.click(childDone);

      await waitFor(() =>
        expect(childDone.getAttribute('aria-pressed')).toBe('true'),
      );
      expect(
        within(activity)
          .getByRole('button', { name: 'Done: Stretch' })
          .getAttribute('aria-pressed'),
      ).toBe('false');
    });

    it('collapses and expands the children', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const activity = await findActivity();
      fireEvent.click(
        within(activity).getAllByRole('button', {
          name: dictionary.dayEditor.collapseItem,
        })[0],
      );

      await waitFor(() =>
        expect(within(activity).queryByText('Warm up')).toBeNull(),
      );

      fireEvent.click(
        within(activity).getByRole('button', {
          name: dictionary.dayEditor.expandItem,
        }),
      );

      await within(activity).findByText('Warm up');
    });

    it('collapses a nested subtask on its own', async () => {
      await createRecurrence({
        scope,
        content: {
          ...content,
          children: [
            ...content.children,
            {
              id: 'grandchild',
              parentId: 'child-1',
              text: 'Neck',
              bold: false,
              priority: false,
              sortRank: 'a0',
            },
          ],
        },
        rule: daily,
      });
      await renderSurface();

      const activity = await findActivity();

      await within(activity).findByText('Neck');
      fireEvent.click(
        within(activity).getAllByRole('button', {
          name: dictionary.dayEditor.collapseItem,
        })[1],
      );

      await waitFor(() =>
        expect(within(activity).queryByText('Neck')).toBeNull(),
      );
      expect(within(activity).getByText('Warm up')).toBeTruthy();

      fireEvent.click(
        within(activity).getByRole('button', {
          name: dictionary.dayEditor.expandItem,
        }),
      );
      await within(activity).findByText('Neck');
    });

    it('keeps every activity in one container', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await createRecurrence({
        scope,
        content: { ...content, text: 'Read', children: [] },
        rule: daily,
      });
      await renderSurface();

      const panel =
        await within(daySection()).findByTestId('task-list-surface');

      expect(
        within(panel).getByRole('group', { name: 'Stretch' }),
      ).toBeTruthy();
      expect(within(panel).getByRole('group', { name: 'Read' })).toBeTruthy();
      expect(panel.querySelector('.card-surface-soft')).toBeNull();
    });

    it('shows the empty message inside the container', async () => {
      await createRecurrence({
        scope,
        content,
        rule: { kind: 'monthly_day', day: 1 },
      });
      await renderSurface();

      const panel =
        await within(daySection()).findByTestId('task-list-surface');

      expect(
        within(panel).getByText(dictionary.recurring.dayEmpty),
      ).toBeTruthy();
    });

    it('moves between days and returns to today', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      await findActivity();
      const section = daySection();

      fireEvent.click(
        within(section).getByRole('button', { name: 'Previous day' }),
      );
      await within(section).findByText(/November 5, 2026/);

      fireEvent.click(
        within(section).getByRole('button', {
          name: dictionary.recurring.chooseDate,
        }),
      );
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', {
          name: 'Today',
        }),
      );
      await within(section).findByText(/November 6, 2026/);
    });

    it('keeps future dates visible but not answerable', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      await findActivity();
      fireEvent.click(
        within(daySection()).getByRole('button', { name: 'Next day' }),
      );

      await within(daySection()).findByText(dictionary.recurring.futureHint);

      const activity = await findActivity();
      const done = within(activity).getByRole('button', {
        name: 'Done: Stretch',
      }) as HTMLButtonElement;

      expect(done.disabled).toBe(true);
    });

    it('follows the day turning while on today', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      await within(daySection()).findByText(/November 6, 2026/);

      clock.today = '2026-11-07';
      fireEvent(document, new Event('visibilitychange'));

      await within(daySection()).findByText(/November 7, 2026/);
    });

    it('keeps a chosen date when the day turns', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      fireEvent.click(
        within(daySection()).getByRole('button', { name: 'Previous day' }),
      );
      await within(daySection()).findByText(/November 5, 2026/);

      clock.today = '2026-11-07';
      fireEvent(document, new Event('visibilitychange'));

      expect(within(daySection()).getByText(/November 5, 2026/)).toBeTruthy();
    });

    it('applies the picked date at once, without a modal or confirmation', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const section = daySection();

      fireEvent.click(
        within(section).getByRole('button', {
          name: dictionary.recurring.chooseDate,
        }),
      );

      const picker = await screen.findByRole('dialog');

      expect(picker.getAttribute('aria-modal')).toBeNull();
      expect(
        within(picker).queryByRole('button', { name: 'Confirm' }),
      ).toBeNull();

      fireEvent.click(
        within(picker).getByRole('button', { name: 'November 20, 2026' }),
      );

      await within(section).findByText(/November 20, 2026/);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('closes the picker with Escape keeping the date', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const section = daySection();

      fireEvent.click(
        within(section).getByRole('button', {
          name: dictionary.recurring.chooseDate,
        }),
      );
      await screen.findByRole('dialog');
      fireEvent.keyDown(document, { key: 'Escape' });

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(within(section).getByText(/November 6, 2026/)).toBeTruthy();
    });

    it('offers the date picker after the day, and no separate today button', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const section = daySection();

      expect(
        within(section)
          .getByRole('button', { name: 'Next day' })
          .compareDocumentPosition(
            within(section).getByRole('button', {
              name: dictionary.recurring.chooseDate,
            }),
          ),
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(
        within(section).queryByRole('button', { name: 'Today' }),
      ).toBeNull();
    });
  });

  describe('overview', () => {
    it('lists the activity without any metric', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await answer(id, [['2026-11-01', 'done', null]]);
      await renderSurface();

      const overview = overviewSection();

      await within(overview).findByText('Stretch');
      expect(within(overview).getByText('Every day')).toBeTruthy();
      expect(within(overview).queryByText(/%/)).toBeNull();
      expect(within(overview).queryByRole('progressbar')).toBeNull();
    });

    it('filters by status and name and clears the filters', async () => {
      await createRecurrence({ scope, content, rule: daily });
      const { id } = await createRecurrence({
        scope,
        content: { ...content, text: 'Read', children: [] },
        rule: daily,
      });
      await pauseRecurrence({ scope, recurrenceId: id, today });
      await renderSurface();

      const overview = overviewSection();
      const status = within(overview).getByRole('group', {
        name: dictionary.recurring.statusFilterLabel,
      });

      await within(overview).findByText('Read');
      fireEvent.click(within(status).getByRole('button', { name: 'Paused' }));
      expect(within(overview).queryByText('Stretch')).toBeNull();
      expect(within(overview).getByText('Read')).toBeTruthy();

      fireEvent.click(within(status).getByRole('button', { name: 'Active' }));
      expect(within(overview).getByText('Stretch')).toBeTruthy();
      expect(within(overview).queryByText('Read')).toBeNull();

      fireEvent.change(
        within(overview).getByRole('searchbox', {
          name: dictionary.recurring.searchLabel,
        }),
        { target: { value: 'zzz' } },
      );
      expect(
        within(overview).getByText(dictionary.recurring.noMatches),
      ).toBeTruthy();

      fireEvent.click(
        within(overview).getByRole('button', {
          name: dictionary.recurring.clearFilters,
        }),
      );
      expect(within(overview).getByText('Stretch')).toBeTruthy();
      expect(within(overview).getByText('Read')).toBeTruthy();
    });

    it('searches ignoring case', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const overview = overviewSection();

      await within(overview).findByText('Stretch');
      fireEvent.change(
        within(overview).getByRole('searchbox', {
          name: dictionary.recurring.searchLabel,
        }),
        { target: { value: 'STRE' } },
      );
      expect(within(overview).getByText('Stretch')).toBeTruthy();
    });

    it('pauses and reactivates an activity', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const list = () => within(overviewSection()).getByRole('list');

      await chooseAction(dictionary.recurring.actionPause);
      await within(list()).findByText('Paused');
      expect(within(overviewSection()).getByText('Every day')).toBeTruthy();
      expect(
        within(daySection()).queryByRole('group', { name: 'Stretch' }),
      ).toBeNull();

      await chooseAction(dictionary.recurring.actionResume);
      await waitFor(() =>
        expect(within(list()).queryByText('Paused')).toBeNull(),
      );
    });

    it('keeps every activity in one container', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await createRecurrence({
        scope,
        content: { ...content, text: 'Read', children: [] },
        rule: daily,
      });
      await renderSurface();

      const overview = overviewSection();
      const panel = await within(overview).findByTestId('task-list-surface');

      expect(await within(panel).findAllByRole('listitem')).toHaveLength(2);
      expect(panel.querySelector('.card-surface-soft')).toBeNull();
    });

    it('groups the actions of each row in a menu', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const overview = overviewSection();
      const trigger = await within(overview).findByRole('button', {
        name: 'More actions: Stretch',
      });

      expect(
        within(overview).queryByRole('button', {
          name: `${dictionary.recurring.actionEdit}: Stretch`,
        }),
      ).toBeNull();

      fireEvent.click(trigger);

      const menu = await screen.findByRole('menu', {
        name: 'More actions: Stretch',
      });

      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((item) => item.textContent),
      ).toEqual([
        dictionary.recurring.actionEdit,
        dictionary.recurring.actionPause,
        dictionary.recurring.actionDelete,
      ]);
    });

    it('states what deleting removes and requires confirmation', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await setRecurrenceResponse({
        scope,
        recurrenceId: id,
        date: today,
        itemId: null,
        status: 'done',
        today,
      });
      await renderSurface();

      await chooseAction(dictionary.recurring.actionDelete);

      const dialog = await screen.findByRole('dialog');

      expect(within(dialog).getByText(/1 recorded answer/)).toBeTruthy();
      await expect(db.recurrences.get(id)).resolves.toMatchObject({
        deletedAt: null,
      });

      fireEvent.click(
        within(dialog).getByRole('button', {
          name: dictionary.actions.delete,
        }),
      );

      await waitFor(async () =>
        expect((await db.recurrences.get(id))?.deletedAt).not.toBeNull(),
      );
    });
  });

  describe('performance', () => {
    it('shows no data instead of zero without answers', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await backdate(id, '2026-11-04');
      await renderSurface();

      const performance = performanceSection();

      await within(performance).findByText('Stretch');
      expect(
        within(performance).getAllByRole('img', { name: 'No data' }),
      ).toHaveLength(2);
      expect(within(performance).getByText('0 done, 0 not done')).toBeTruthy();
      expect(within(performance).queryByRole('progressbar')).toBeNull();
      expect(
        within(performance).getByText(dictionary.recurring.rateHint),
      ).toBeTruthy();
      expect(within(performance).getByText('0%')).toBeTruthy();
      expect(
        within(performance).getByText('0 of 2 occurrences recorded'),
      ).toBeTruthy();
    });

    it('counts the main answers and ignores the children', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await answer(id, [
        ['2026-11-01', 'done', null],
        ['2026-11-02', 'not_done', null],
        ['2026-11-03', 'done', 'child-1'],
      ]);
      await renderSurface();

      const performance = performanceSection();
      const metric = (label: string) =>
        within(performance).getByText(label).nextElementSibling?.textContent;

      await within(performance).findAllByText('50%');
      expect(within(performance).getByText('1 done, 1 not done')).toBeTruthy();
      expect(
        within(performance).getByText('1 of 2 recorded runs completed'),
      ).toBeTruthy();
      expect(
        within(performance).getByRole('heading', {
          name: dictionary.recurring.performanceByActivity,
        }),
      ).toBeTruthy();
      expect(metric('Not recorded')).toBe('3');
      expect(metric('Pending today')).toBe('1');
      expect(
        within(performance)
          .getByRole('progressbar', { name: 'Completion rate: Stretch' })
          .getAttribute('aria-valuenow'),
      ).toBe('50');
    });

    it('sorts by rate leaving activities without data last', async () => {
      const stretch = await createRecurrence({ scope, content, rule: daily });
      const read = await createRecurrence({
        scope,
        content: { ...content, text: 'Read', children: [] },
        rule: daily,
      });
      const walk = await createRecurrence({
        scope,
        content: { ...content, text: 'Walk', children: [] },
        rule: daily,
      });
      await backdate(walk.id, '2026-11-01');
      await answer(stretch.id, [['2026-11-01', 'not_done', null]]);
      await answer(read.id, [['2026-11-01', 'done', null]]);
      await renderSurface();

      const performance = performanceSection();
      const order = () =>
        within(performance)
          .getAllByRole('button', { name: /^View history: / })
          .map((button) => button.getAttribute('aria-label'));

      await within(performance).findByText('Walk');
      expect(order()).toEqual([
        'View history: Read',
        'View history: Stretch',
        'View history: Walk',
      ]);

      fireEvent.click(
        within(performance).getByRole('button', { name: 'Lowest rate' }),
      );
      expect(order()).toEqual([
        'View history: Stretch',
        'View history: Read',
        'View history: Walk',
      ]);

      fireEvent.click(
        within(performance).getByRole('button', { name: 'Highest rate' }),
      );
      expect(order()[2]).toBe('View history: Walk');
    });

    it('validates a custom period and recalculates it', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await answer(id, [
        ['2026-10-01', 'done', null],
        ['2026-10-20', 'done', null],
        ['2026-11-01', 'not_done', null],
      ]);
      await renderSurface();

      const performance = performanceSection();

      await within(performance).findAllByText('50%');
      fireEvent.click(
        within(performance).getByRole('button', { name: 'Last 7 days' }),
      );
      expect(within(performance).getAllByText('0%')).toHaveLength(2);

      fireEvent.click(
        within(performance).getByRole('button', { name: 'Custom' }),
      );

      const start = within(performance).getByRole('textbox', {
        name: 'Start date',
      }) as HTMLInputElement;
      const end = within(performance).getByRole('textbox', {
        name: 'End date',
      });

      expect(start.value).toBe('10/31/2026');
      fireEvent.change(start, { target: { value: '11/07/2026' } });
      expect(within(performance).getByRole('alert').textContent).toBe(
        dictionary.recurring.rangeOrder,
      );

      fireEvent.change(start, { target: { value: '09/30/2026' } });
      fireEvent.change(end, { target: { value: '10/01/2026' } });
      expect(within(performance).queryByRole('alert')).toBeNull();
      expect(within(performance).getAllByText('100%')).toHaveLength(3);
    });

    it('opens the history with the same period and returns', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await answer(id, [
        ['2026-11-04', 'done', null],
        ['2026-11-05', 'not_done', null],
      ]);
      await renderSurface();

      fireEvent.click(
        await within(performanceSection()).findByRole('button', {
          name: 'Last 7 days',
        }),
      );
      fireEvent.click(
        within(performanceSection()).getByRole('button', {
          name: 'View history: Stretch',
        }),
      );

      const detail = performanceSection();
      const history = within(historySection(detail)).getAllByRole('listitem');

      expect(window.location.search).toBe(
        `?view=performance&activity=${encodeURIComponent(id)}`,
      );
      expect(
        within(detail)
          .getByRole('button', { name: 'Last 7 days' })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      expect(history.map((item) => item.textContent)).toEqual([
        'Friday, November 6, 2026Pending',
        'Thursday, November 5, 2026Not done',
        'Wednesday, November 4, 2026Done',
      ]);

      expect(
        within(detail).getByRole('heading', { level: 2, name: 'Stretch' }),
      ).toBeTruthy();
      expect(within(detail).getByText('Every day')).toBeTruthy();
      expect(
        within(detail).getByRole('button', { name: 'Back' }).textContent,
      ).toBe('Back');

      fireEvent.click(within(detail).getByRole('button', { name: 'Back' }));

      expect(
        await within(performanceSection()).findByRole('button', {
          name: 'View history: Stretch',
        }),
      ).toBeTruthy();
      expect(window.location.search).toBe('?view=performance');
    });

    it('shows the month with scheduled results and selects a day', async () => {
      const weekly: RecurrenceRule = {
        kind: 'weekly',
        everyWeeks: 1,
        weekdays: [1, 3, 5],
        anchorDate: null,
      };
      const { id } = await createRecurrence({ scope, content, rule: weekly });
      await backdate(id, '2026-11-01');
      await answer(id, [
        ['2026-11-02', 'done', null],
        ['2026-11-04', 'not_done', null],
      ]);
      window.history.replaceState(
        null,
        '',
        `/recurring?view=performance&activity=${id}`,
      );
      render(<RecurringSurface />);

      const calendar = await screen.findByRole('region', {
        name: dictionary.recurring.calendarLabel,
      });
      const day = (label: string) =>
        within(calendar).getByRole('button', { name: label });

      expect(within(calendar).getByText('November 2026')).toBeTruthy();
      expect(day('Monday, November 2, 2026: Done')).toBeTruthy();
      expect(day('Tuesday, November 3, 2026: Not scheduled')).toBeTruthy();
      expect(day('Wednesday, November 4, 2026: Not done')).toBeTruthy();
      expect(day('Friday, November 6, 2026: Pending')).toBeTruthy();
      expect(
        (
          day(
            'Monday, November 9, 2026: Outside the period',
          ) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      expect(
        (
          within(calendar).getByRole('button', {
            name: 'Next month',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);

      fireEvent.click(
        within(calendar).getByRole('button', { name: 'Previous month' }),
      );
      expect(within(calendar).getByText('October 2026')).toBeTruthy();
      fireEvent.click(
        within(calendar).getByRole('button', { name: 'Next month' }),
      );
      fireEvent.click(day('Wednesday, November 4, 2026: Not done'));

      expect(
        day('Wednesday, November 4, 2026: Not done').getAttribute(
          'aria-pressed',
        ),
      ).toBe('true');
      expect(
        within(calendar).getByText('Wednesday, November 4, 2026: Not done'),
      ).toBeTruthy();

      const selected = within(
        historySection(screen.getByRole('region', { name: 'Performance' })),
      )
        .getAllByRole('listitem')
        .find((item) => item.getAttribute('aria-current') === 'date');

      expect(selected?.textContent).toBe('Wednesday, November 4, 2026Not done');
    });

    it('restores the view and activity from the address', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      window.history.replaceState(
        null,
        '',
        `/recurring?view=performance&activity=${id}`,
      );
      render(<RecurringSurface />);

      const detail = await screen.findByRole('region', { name: 'Performance' });

      expect(
        await within(detail).findByText(dictionary.recurring.historyTitle),
      ).toBeTruthy();

      fireEvent.click(
        screen.getByRole('button', { name: dictionary.recurring.viewExecute }),
      );
      expect(window.location.search).toBe('');

      window.history.replaceState(null, '', '/recurring?view=activities');
      fireEvent.popState(window);

      expect(
        await screen.findByRole('region', { name: 'Activities' }),
      ).toBeTruthy();
    });
  });

  describe('activity history details', () => {
    function openDetail(id: string) {
      window.history.replaceState(
        null,
        '',
        `/recurring?view=performance&activity=${id}`,
      );
      render(<RecurringSurface />);

      return screen.findByRole('region', { name: 'Performance' });
    }

    it('identifies the activity with priority, category and pause', async () => {
      const category = await createCategoryTag({
        scope,
        surface: 'recurrence',
        name: 'Health',
        colorHex: '#16a34a',
      });
      const { id } = await createRecurrence({
        scope,
        content: {
          ...content,
          bold: true,
          categoryTagId: category.id,
          priority: true,
        },
        rule: daily,
      });
      await pauseRecurrence({ scope, recurrenceId: id, today });

      const detail = await openDetail(id);
      const heading = await within(detail).findByRole('heading', {
        level: 2,
        name: 'Stretch',
      });

      expect(heading.className).toContain('font-bold');
      expect(
        within(detail).getByRole('img', {
          name: dictionary.recurring.priority,
        }),
      ).toBeTruthy();
      expect(await within(detail).findByText('Health')).toBeTruthy();
      expect(within(detail).getByText('Paused')).toBeTruthy();
      expect(within(detail).getByText('Every day')).toBeTruthy();
    });

    it('pages a long history', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await backdate(id, '2026-01-01');

      const detail = await openDetail(id);

      fireEvent.click(
        await within(detail).findByRole('button', { name: 'Last 90 days' }),
      );

      const items = () =>
        within(historySection(detail)).getAllByRole('listitem');

      expect(items()).toHaveLength(30);
      fireEvent.click(
        within(detail).getByRole('button', {
          name: dictionary.recurring.showMore,
        }),
      );
      expect(items()).toHaveLength(60);
    });

    it('shows upcoming days and hides the calendar on an invalid period', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      const detail = await openDetail(id);

      fireEvent.click(
        await within(detail).findByRole('button', { name: 'Custom' }),
      );
      fireEvent.change(
        within(detail).getByRole('textbox', { name: 'End date' }),
        { target: { value: '12/15/2026' } },
      );

      const calendar = within(detail).getByRole('region', {
        name: dictionary.recurring.calendarLabel,
      });

      expect(within(calendar).getByText('November 2026')).toBeTruthy();
      fireEvent.click(
        within(calendar).getByRole('button', { name: 'Next month' }),
      );
      expect(
        within(calendar).getByRole('button', {
          name: 'Tuesday, December 15, 2026: Upcoming',
        }),
      ).toBeTruthy();

      fireEvent.change(
        within(detail).getByRole('textbox', { name: 'End date' }),
        { target: { value: '99' } },
      );

      expect(within(detail).getByRole('alert')).toBeTruthy();
      expect(
        within(detail).queryByRole('region', {
          name: dictionary.recurring.calendarLabel,
        }),
      ).toBeNull();
    });

    it('filters the performance by category', async () => {
      for (const [text, name] of [
        ['Run', 'Health'],
        ['Report', 'Work'],
      ]) {
        const category = await createCategoryTag({
          scope,
          surface: 'recurrence',
          name,
          colorHex: '#2563eb',
        });

        const created = await createRecurrence({
          scope,
          content: {
            ...content,
            text,
            children: [],
            categoryTagId: category.id,
          },
          rule: daily,
        });

        await backdate(created.id, '2026-11-01');
      }
      await renderSurface();

      const performance = performanceSection();

      fireEvent.click(
        await within(performance).findByRole('tab', { name: /Work/ }),
      );

      expect(within(performance).queryByText('Run')).toBeNull();
      expect(within(performance).getByText('Report')).toBeTruthy();
    });
  });

  describe('actions menu', () => {
    it('moves between the options with the arrow keys', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      fireEvent.click(
        await within(overviewSection()).findByRole('button', {
          name: 'More actions: Stretch',
        }),
      );

      const menu = await screen.findByRole('menu');
      const items = within(menu).getAllByRole('menuitem');

      await waitFor(() => expect(document.activeElement).toBe(items[0]));
      fireEvent.keyDown(menu, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(items[1]);
      fireEvent.keyDown(menu, { key: 'ArrowUp' });
      fireEvent.keyDown(menu, { key: 'ArrowUp' });
      expect(document.activeElement).toBe(items[2]);
      fireEvent.keyDown(menu, { key: 'Tab' });
      expect(document.activeElement).toBe(items[2]);
    });

    it('opens the actions in a sheet on touch', async () => {
      touch.value = true;
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      fireEvent.click(
        await within(overviewSection()).findByRole('button', {
          name: 'More actions: Stretch',
        }),
      );

      const sheet = await screen.findByRole('dialog', { name: 'Stretch' });

      fireEvent.click(
        within(sheet).getByRole('button', {
          name: dictionary.recurring.actionPause,
        }),
      );

      expect(
        await within(within(overviewSection()).getByRole('list')).findByText(
          'Paused',
        ),
      ).toBeTruthy();
    });
  });

  it('keeps the activity when an action fails', async () => {
    await createRecurrence({ scope, content, rule: daily });
    const failure = vi
      .spyOn(db.recurrences, 'put')
      .mockRejectedValueOnce(new Error('storage unavailable'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderSurface();
    await chooseAction(dictionary.recurring.actionPause);

    await waitFor(() => expect(logged).toHaveBeenCalled());
    expect(within(overviewSection()).getByText('Every day')).toBeTruthy();

    failure.mockRestore();
    logged.mockRestore();
  });

  describe('views', () => {
    it('starts on Execute and switches to Activities', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const execute = screen.getByRole('button', {
        name: dictionary.recurring.viewExecute,
      });
      const manage = screen.getByRole('button', {
        name: dictionary.recurring.viewActivities,
      });

      expect(screen.getByRole('region', { name: 'Day view' })).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Activities' })).toBeNull();
      expect(execute.getAttribute('aria-pressed')).toBe('true');
      expect(
        screen.queryByRole('button', {
          name: dictionary.recurring.newActivity,
        }),
      ).toBeNull();

      fireEvent.click(manage);

      expect(screen.getByRole('region', { name: 'Activities' })).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Day view' })).toBeNull();
      expect(manage.getAttribute('aria-pressed')).toBe('true');
      expect(
        screen.getByRole('button', { name: dictionary.recurring.newActivity }),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: dictionary.navigation.categories }),
      ).toBeTruthy();
    });

    it('keeps the selected date when switching views', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      fireEvent.click(
        within(daySection()).getByRole('button', { name: 'Previous day' }),
      );
      await within(daySection()).findByText(/November 5, 2026/);

      overviewSection();

      expect(within(daySection()).getByText(/November 5, 2026/)).toBeTruthy();
    });

    it('keeps the view when the date changes', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      fireEvent.click(
        within(daySection()).getByRole('button', { name: 'Next day' }),
      );

      expect(
        screen
          .getByRole('button', { name: dictionary.recurring.viewExecute })
          .getAttribute('aria-pressed'),
      ).toBe('true');
    });
  });

  describe('category tabs', () => {
    async function createInCategory(text: string, name: string | null) {
      const category = name
        ? await createCategoryTag({
            scope,
            surface: 'recurrence',
            name,
            colorHex: '#2563eb',
          })
        : null;

      await createRecurrence({
        scope,
        content: {
          ...content,
          text,
          children: [],
          categoryTagId: category?.id ?? null,
        },
        rule: daily,
      });
    }

    it('filters the day by category with more than one category', async () => {
      await createInCategory('Run', 'Health');
      await createInCategory('Report', 'Work');
      await renderSurface();

      const section = daySection();
      const tabs = await within(section).findByRole('tablist', {
        name: dictionary.calendar.categoryTabs,
      });

      await within(tabs).findByRole('tab', { name: 'Work' });
      expect(within(section).getByRole('group', { name: 'Run' })).toBeTruthy();
      expect(
        within(section).getByRole('group', { name: 'Report' }),
      ).toBeTruthy();

      fireEvent.click(within(tabs).getByRole('tab', { name: 'Work' }));

      await waitFor(() =>
        expect(
          within(section).queryByRole('group', { name: 'Run' }),
        ).toBeNull(),
      );
      expect(
        within(section).getByRole('group', { name: 'Report' }),
      ).toBeTruthy();

      fireEvent.click(
        within(tabs).getByRole('tab', {
          name: dictionary.calendar.categoryTabAll,
        }),
      );

      await within(section).findByRole('group', { name: 'Run' });
    });

    it('shows the tabs with one category and items outside it', async () => {
      await createInCategory('Run', 'Health');
      await createInCategory('Loose', null);
      await renderSurface();

      const section = daySection();
      const tabs = await within(section).findByRole('tablist');

      await within(tabs).findByRole('tab', { name: 'Health' });
      fireEvent.click(
        within(tabs).getByRole('tab', {
          name: dictionary.calendar.categoryTabUncategorized,
        }),
      );

      await waitFor(() =>
        expect(
          within(section).queryByRole('group', { name: 'Run' }),
        ).toBeNull(),
      );
      expect(
        within(section).getByRole('group', { name: 'Loose' }),
      ).toBeTruthy();
    });

    it('hides the tabs when every item shares the category', async () => {
      await createInCategory('Run', 'Health');
      await renderSurface();

      const section = daySection();

      await within(section).findByText('Health');
      expect(within(section).queryByRole('tablist')).toBeNull();
    });

    it('hides the tabs without categories', async () => {
      await createInCategory('Loose', null);
      await renderSurface();

      const section = daySection();

      await within(section).findByRole('group', { name: 'Loose' });
      expect(within(section).queryByRole('tablist')).toBeNull();
    });

    it('does not offer view preferences', async () => {
      await createInCategory('Run', 'Health');
      await createInCategory('Report', 'Work');
      await renderSurface();

      await within(daySection()).findByRole('tablist');
      expect(
        screen.queryByRole('button', {
          name: dictionary.dayEditor.configurePreferences,
        }),
      ).toBeNull();
    });
  });

  describe('answer buttons', () => {
    it('shows icons only, keeping accessible names', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const activity = await findActivity();
      const done = within(activity).getByRole('button', {
        name: 'Done: Stretch',
      });

      expect(done.textContent).toBe('');
      expect(done.querySelector('svg')).not.toBeNull();
    });
  });

  describe('category presentation', () => {
    async function createCategorized() {
      const category = await createCategoryTag({
        scope,
        surface: 'recurrence',
        name: 'Health',
        colorHex: '#2563eb',
      });

      await createRecurrence({
        scope,
        content: { ...content, categoryTagId: category.id },
        rule: daily,
      });
    }

    it('keeps the badge outside the name, next to the actions', async () => {
      await createCategorized();
      await renderSurface();

      const activity = await findActivity();
      const chip = await within(activity).findByText('Health');
      const name = within(activity).getByText('Stretch');

      expect(name.contains(chip)).toBe(false);
      expect(name.compareDocumentPosition(chip)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });

    it('tints the row of a categorized activity and not its subtasks', async () => {
      await createCategorized();
      await renderSurface();

      const activity = await findActivity();

      await within(activity).findByText('Health');

      const [main, child] = within(activity)
        .getAllByRole('button', { name: /^Done: / })
        .map((button) => button.closest<HTMLElement>('[data-tree-row]'));

      expect(main?.style.backgroundColor).not.toBe('');
      expect(child?.style.backgroundColor).toBe('');
    });

    it('keeps the neutral background without a category', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const activity = await findActivity();
      const row = within(activity)
        .getByRole('button', { name: 'Done: Stretch' })
        .closest<HTMLElement>('[data-tree-row]');

      expect(row?.style.backgroundColor).toBe('');
    });
  });

  describe('editor', () => {
    function openCreate() {
      fireEvent.click(
        within(overviewSection()).getByRole('button', {
          name: new RegExp(
            `^(${dictionary.recurring.newActivity}|${dictionary.recurring.emptyCreate})$`,
          ),
        }),
      );

      return screen.findByRole('dialog');
    }

    async function openEdit() {
      await chooseAction(dictionary.recurring.actionEdit);

      return screen.findByRole('dialog');
    }

    function save(dialog: HTMLElement) {
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: dictionary.recurring.save,
        }),
      );
    }

    it('assigns a category of its own surface', async () => {
      const category = await createCategoryTag({
        scope,
        surface: 'recurrence',
        name: 'Health',
        colorHex: '#2563eb',
      });
      await renderSurface();

      const dialog = await openCreate();
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.nameLabel),
        { target: { value: 'Categorized' } },
      );

      const trigger = await within(dialog).findByRole('button', {
        name: dictionary.dayEditor.assignCategory,
      });

      await waitFor(() =>
        expect((trigger as HTMLButtonElement).disabled).toBe(false),
      );
      fireEvent.click(trigger);
      fireEvent.click(await screen.findByRole('button', { name: /HEALTH/i }));
      save(dialog);

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await expect(db.recurrences.toArray()).resolves.toMatchObject([
        { categoryTagId: category.id },
      ]);
    });

    it('switches the category straight from the selector', async () => {
      const work = await createCategoryTag({
        scope,
        surface: 'recurrence',
        name: 'Work',
        colorHex: '#2563eb',
      });
      await createCategoryTag({
        scope,
        surface: 'recurrence',
        name: 'Health',
        colorHex: '#16a34a',
      });
      await renderSurface();

      const dialog = await openCreate();
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.nameLabel),
        { target: { value: 'Categorized' } },
      );

      const trigger = await within(dialog).findByRole('button', {
        name: dictionary.dayEditor.assignCategory,
      });

      expect(trigger.textContent).toBe(dictionary.recurring.categoryField);
      expect(
        within(dialog).queryByRole('button', {
          name: dictionary.dayEditor.clearCategory,
        }),
      ).toBeNull();

      await waitFor(() =>
        expect((trigger as HTMLButtonElement).disabled).toBe(false),
      );
      fireEvent.click(trigger);
      fireEvent.click(await screen.findByRole('button', { name: 'Health' }));

      const selected = await within(dialog).findByRole('button', {
        name: `${dictionary.dayEditor.assignCategory}: Health`,
      });

      expect(selected.textContent).toBe('Health');
      fireEvent.focus(selected);
      expect((await screen.findByRole('tooltip')).textContent).toBe(
        dictionary.dayEditor.assignCategory,
      );
      fireEvent.blur(selected);
      expect(
        within(dialog).getByRole('button', {
          name: dictionary.dayEditor.clearCategory,
        }).textContent,
      ).toBe(dictionary.dayEditor.clearCategory);

      fireEvent.click(
        within(dialog).getByRole('button', {
          name: dictionary.dayEditor.clearCategory,
        }),
      );
      expect(
        await within(dialog).findByRole('button', {
          name: dictionary.dayEditor.assignCategory,
        }),
      ).toBeTruthy();
      expect(
        within(dialog).queryByRole('button', {
          name: dictionary.dayEditor.clearCategory,
        }),
      ).toBeNull();

      fireEvent.click(
        within(dialog).getByRole('button', {
          name: dictionary.dayEditor.assignCategory,
        }),
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Health' }));
      await within(dialog).findByRole('button', {
        name: `${dictionary.dayEditor.assignCategory}: Health`,
      });

      fireEvent.click(
        within(dialog).getByRole('button', {
          name: `${dictionary.dayEditor.assignCategory}: Health`,
        }),
      );
      fireEvent.click(
        (await screen.findAllByRole('button', { name: 'Work' })).at(-1)!,
      );
      await within(dialog).findByRole('button', {
        name: `${dictionary.dayEditor.assignCategory}: Work`,
      });
      save(dialog);

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await expect(db.recurrences.toArray()).resolves.toMatchObject([
        { categoryTagId: work.id },
      ]);
    });

    it('offers managing categories inside the editor', async () => {
      await renderSurface();

      const dialog = await openCreate();

      expect(
        within(dialog).getByRole('button', {
          name: dictionary.navigation.categories,
        }),
      ).toBeTruthy();
    });

    it('names the subtask action', async () => {
      await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const dialog = await openEdit();

      expect(
        within(dialog).getByRole('button', {
          name: dictionary.recurring.addSubtask,
        }),
      ).toBeTruthy();
    });

    it('requires a name', async () => {
      await renderSurface();

      const dialog = await openCreate();
      save(dialog);

      await within(dialog).findByText(dictionary.recurring.nameRequired);
      await expect(db.recurrences.count()).resolves.toBe(0);
    });

    it('creates a weekly activity on the chosen weekdays', async () => {
      await renderSurface();

      const dialog = await openCreate();
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.nameLabel),
        { target: { value: 'Run' } },
      );
      fireEvent.click(
        within(dialog).getByRole('radio', {
          name: dictionary.recurring.kindWeekly,
        }),
      );
      save(dialog);

      await within(dialog).findByText(dictionary.recurring.errorWeekdays);

      fireEvent.click(within(dialog).getByRole('button', { name: 'Mon' }));
      save(dialog);

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      const [recurrence] = await db.recurrences.toArray();

      expect(recurrence.text).toBe('Run');
      expect(recurrence.schedule).toEqual([
        {
          from: null,
          rule: {
            kind: 'weekly',
            everyWeeks: 1,
            weekdays: [1],
            anchorDate: null,
          },
        },
      ]);
    });

    it('does not ask how to apply without answers', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await renderSurface();

      const dialog = await openEdit();
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.nameLabel),
        { target: { value: 'Renamed' } },
      );
      save(dialog);

      await waitFor(async () =>
        expect((await db.recurrences.get(id))?.text).toBe('Renamed'),
      );
      expect(screen.queryByText(dictionary.recurring.applyTitle)).toBeNull();
    });

    it('does not ask how to apply when only the frequency changes', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await setRecurrenceResponse({
        scope,
        recurrenceId: id,
        date: today,
        itemId: null,
        status: 'done',
        today,
      });
      await renderSurface();

      const dialog = await openEdit();
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.everyDaysLabel),
        { target: { value: '2' } },
      );
      save(dialog);

      await waitFor(async () =>
        expect((await db.recurrences.get(id))?.schedule).toHaveLength(2),
      );
      expect(screen.queryByText(dictionary.recurring.applyTitle)).toBeNull();
    });

    it.each([
      ['applyAll', 'Renamed', 0],
      ['applyForward', 'Stretch', 1],
    ] as const)(
      'asks how to apply with answers: %s',
      async (option, past, history) => {
        const { id } = await createRecurrence({ scope, content, rule: daily });
        await setRecurrenceResponse({
          scope,
          recurrenceId: id,
          date: '2026-11-01',
          itemId: null,
          status: 'done',
          today,
        });
        await renderSurface();

        const dialog = await openEdit();
        fireEvent.change(
          within(dialog).getByLabelText(dictionary.recurring.nameLabel),
          { target: { value: 'Renamed' } },
        );
        save(dialog);

        fireEvent.click(
          await screen.findByRole('button', {
            name: dictionary.recurring[option],
          }),
        );

        await waitFor(async () =>
          expect((await db.recurrences.get(id))?.text).toBe('Renamed'),
        );

        const updated = await db.recurrences.get(id);

        expect(updated?.contentHistory).toHaveLength(history);
        expect(updated?.contentHistory[0]?.text ?? 'Renamed').toBe(past);
      },
    );

    it.each([
      [
        'the last day of the month',
        'monthlyLastDay',
        [],
        { kind: 'monthly_last_day' },
      ],
      ['a specific day', 'monthlyDay', [], { kind: 'monthly_day', day: 6 }],
      [
        'a weekday by position',
        'monthlyWeekday',
        [
          ['Position in the month', 'Last'],
          ['Weekdays', 'Mon'],
        ],
        { kind: 'monthly_weekday', ordinal: 'last', weekday: 1 },
      ],
    ] as const)(
      'creates a monthly activity on %s',
      async (_label, mode, picks, rule) => {
        await renderSurface();

        const dialog = await openCreate();
        fireEvent.change(
          within(dialog).getByLabelText(dictionary.recurring.nameLabel),
          { target: { value: 'Monthly' } },
        );
        fireEvent.click(
          within(dialog).getByRole('radio', {
            name: dictionary.recurring.kindMonthly,
          }),
        );
        fireEvent.click(
          within(dialog).getByRole('radio', {
            name: dictionary.recurring[mode],
          }),
        );

        for (const [group, option] of picks) {
          fireEvent.click(
            within(
              within(dialog).getByRole('radiogroup', { name: group }),
            ).getByRole('radio', { name: option }),
          );
        }

        save(dialog);

        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        const [recurrence] = await db.recurrences.toArray();

        expect(recurrence.schedule[0].rule).toEqual(rule);
      },
    );

    it('rejects an out of range day and keeps only digits', async () => {
      await renderSurface();

      const dialog = await openCreate();
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.nameLabel),
        { target: { value: 'Monthly' } },
      );
      fireEvent.click(
        within(dialog).getByRole('radio', {
          name: dictionary.recurring.kindMonthly,
        }),
      );

      const day = within(dialog).getByLabelText(
        dictionary.recurring.dayOfMonthLabel,
      ) as HTMLInputElement;

      fireEvent.change(day, { target: { value: '4a5' } });
      expect(day.value).toBe('45');

      save(dialog);

      await within(dialog).findByText(dictionary.recurring.errorDay);
      await expect(db.recurrences.count()).resolves.toBe(0);
    });

    it('only asks for the reference week above one week', async () => {
      await renderSurface();

      const dialog = await openCreate();
      fireEvent.click(
        within(dialog).getByRole('radio', {
          name: dictionary.recurring.kindWeekly,
        }),
      );

      expect(
        within(dialog).queryByLabelText(dictionary.recurring.anchorLabel),
      ).toBeNull();

      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.everyWeeksLabel),
        { target: { value: '2' } },
      );

      const anchor = within(dialog).getByLabelText(
        dictionary.recurring.anchorLabel,
      );

      fireEvent.change(anchor, { target: { value: '' } });
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.nameLabel),
        { target: { value: 'Biweekly' } },
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Tue' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Mon' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Tue' }));
      save(dialog);

      await within(dialog).findByText(dictionary.recurring.errorAnchor);

      fireEvent.change(anchor, { target: { value: '11/02/2026' } });
      save(dialog);

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      const [recurrence] = await db.recurrences.toArray();

      expect(recurrence.schedule[0].rule).toEqual({
        kind: 'weekly',
        everyWeeks: 2,
        weekdays: [1],
        anchorDate: '2026-11-02',
      });
    });

    it('applies the bold and priority formatting', async () => {
      await renderSurface();

      const dialog = await openCreate();
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.nameLabel),
        { target: { value: 'Formatted' } },
      );
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: dictionary.recurring.bold,
        }),
      );
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: dictionary.recurring.priority,
        }),
      );
      save(dialog);

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await expect(db.recurrences.toArray()).resolves.toMatchObject([
        { bold: true, priority: true },
      ]);
    });

    it('keeps the editor open when saving fails', async () => {
      const failure = vi
        .spyOn(db.recurrences, 'put')
        .mockRejectedValueOnce(new Error('storage unavailable'));
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      await renderSurface();

      const dialog = await openCreate();
      fireEvent.change(
        within(dialog).getByLabelText(dictionary.recurring.nameLabel),
        { target: { value: 'Fails' } },
      );
      save(dialog);

      await waitFor(() => expect(failure).toHaveBeenCalled());
      await waitFor(() => expect(logged).toHaveBeenCalled());

      expect(screen.getByRole('dialog')).toBeTruthy();
      expect(
        (
          within(dialog).getByRole('button', {
            name: dictionary.recurring.save,
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);

      failure.mockRestore();
      logged.mockRestore();
    });

    it('locks the frequency of a paused activity', async () => {
      const { id } = await createRecurrence({ scope, content, rule: daily });
      await pauseRecurrence({ scope, recurrenceId: id, today });
      await renderSurface();

      const dialog = await openEdit();

      expect(
        within(dialog).getByText(dictionary.recurring.pausedFrequencyHint),
      ).toBeTruthy();
      expect(
        (
          within(dialog).getByLabelText(
            dictionary.recurring.everyDaysLabel,
          ) as HTMLInputElement
        ).disabled,
      ).toBe(true);
    });
  });
});
