import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MyDay } from '@/features/calendar';
import {
  createCategoryTag,
  createChecklistItem,
  createRecurrence,
  db,
  openOrCreateDailyEntry,
  setAreaBusySlotsEnabled,
  setAreaEnabled,
} from '@/lib/db';
import {
  createGuestScope,
  resolveAreas,
  type FlexibleRecurrencePlan,
  type LocalDateString,
} from '@/lib/domain';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { navigate } from '../support/navigation';
import { stubPointerCapability } from '../support/pointer';

const today = '2026-11-05';
const scope = createGuestScope('my-day');
const dictionary = getDictionary('en');
const areaIds = Object.fromEntries(
  resolveAreas(scope.id, []).map((area) => [area.builtinKey, area.id]),
) as Record<'personal' | 'studies' | 'work', string>;

vi.mock(
  'next/navigation',
  async () => (await import('../support/navigation')).navigationMock,
);

vi.mock('@/providers', () => ({
  useAppContext: () => ({
    dictionary,
    locale: 'en',
    scope,
    timezonePreference: { timezone: 'America/Sao_Paulo' },
  }),
}));

vi.mock('@/lib/time', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/time')>()),
  getTodayKey: () => '2026-11-05',
}));

async function addTask(
  text: string,
  areaId: string | null = null,
  {
    date = today,
    ...options
  }: {
    date?: LocalDateString;
    parentId?: string;
    scheduledTime?: string;
  } = {},
) {
  const entry = await openOrCreateDailyEntry({
    date,
    scope,
    timezone: 'America/Sao_Paulo',
  });

  return createChecklistItem({
    areaId,
    dailyEntryId: entry.id,
    scope,
    text,
    ...options,
  });
}

const workoutPlan: FlexibleRecurrencePlan = {
  alternativeOrder: 'first',
  alternatives: [
    {
      children: [],
      id: 'run',
      measure: { target: 30, unit: 'min' },
      name: 'Run',
    },
    {
      children: [
        {
          bold: false,
          id: 'shoes',
          measure: { target: 2, unit: 'laps' },
          parentId: null,
          priority: false,
          sortRank: 'a0',
          text: 'Warm up',
        },
      ],
      id: 'walk',
      measure: { target: 20, unit: 'min' },
      name: 'Walk',
    },
  ],
  countLabel: 'workouts',
  groupName: null,
  kind: 'flexible',
  preferredWeekdays: [2, 4, 6],
  timesPerWeek: 3,
  timing: { kind: 'period', period: 'evening' },
};

function addRoutine(
  text: string,
  areaId: string | null,
  rule: Partial<FlexibleRecurrencePlan> = {},
) {
  return createRecurrence({
    areaId,
    content: {
      bold: false,
      categoryTagId: null,
      children: [],
      priority: false,
      text,
    },
    rule: { ...workoutPlan, ...rule },
    scope,
    today,
  });
}

function pickArea(name: string) {
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Area' })).getByRole('button', {
      name,
    }),
  );
}

async function openMyDay(search = '?view=day') {
  navigate(`/calendar${search}`);
  render(<MyDay />);
  await screen.findByRole('group', { name: 'Area' });
}

async function openAside() {
  return within(await screen.findByTestId('day-aside'));
}

async function openCalendarPreview() {
  await openMyDay('');
  const cell = document.querySelector<HTMLElement>(
    '.calendar-day-cell[aria-pressed="true"]',
  )!;

  fireEvent.click(cell);

  return { cell, preview: within(await screen.findByTestId('day-preview')) };
}

describe('MyDay', () => {
  beforeEach(async () => {
    stubPointerCapability(false);
    await db.delete();
    await db.open();
  });

  afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    await db.delete();
  });

  describe('day', () => {
    it('opens today and keeps the date while the area changes', async () => {
      await addTask('Send proposal', areaIds.work, { date: '2026-11-06' });
      await addTask('Buy groceries', areaIds.personal, { date: '2026-11-06' });
      await openMyDay();

      expect(
        screen.getByRole('button', { name: 'Thursday, November 5' }),
      ).toBeVisible();

      fireEvent.click(
        screen.getByRole('button', { name: dictionary.recurring.nextDay }),
      );
      expect(await screen.findByDisplayValue('Send proposal')).toBeVisible();

      pickArea('Work');
      await waitFor(() =>
        expect(screen.queryByDisplayValue('Buy groceries')).toBeNull(),
      );
      expect(await screen.findByDisplayValue('Send proposal')).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Friday, November 6' }),
      ).toBeVisible();

      fireEvent.click(screen.getByRole('button', { name: 'Go to today' }));
      expect(
        screen.getByRole('button', { name: 'Thursday, November 5' }),
      ).toBeVisible();
    });

    it('returns to today through the section link after moving to another day', async () => {
      await openMyDay();
      fireEvent.click(
        screen.getByRole('button', { name: dictionary.recurring.nextDay }),
      );
      act(() => navigate('/calendar?view=day'));

      expect(
        screen.getByRole('button', { name: 'Thursday, November 5' }),
      ).toBeVisible();
    });

    it('changes the area of one task and clears the foreign category', async () => {
      const category = await createCategoryTag({
        areaId: areaIds.work,
        colorHex: '#2563eb',
        name: 'Clients',
        scope,
        surface: 'checklist_item',
      });
      const task = await addTask('Send proposal', areaIds.work);
      await db.checklistItems.update(task.id, { categoryTagId: category.id });
      await openMyDay();

      fireEvent.click(
        await screen.findByRole('button', { name: 'Area: Work' }),
      );
      fireEvent.click(
        await screen.findByRole('menuitemradio', { name: 'Studies' }),
      );

      expect(
        await screen.findByRole('button', { name: 'Area: Studies' }),
      ).toBeVisible();
      expect(await db.checklistItems.get(task.id)).toMatchObject({
        areaId: areaIds.studies,
        categoryTagId: null,
      });
    });

    it('changes the area of several tasks at once', async () => {
      await addTask('Send proposal');
      await addTask('Plan sprint');
      await openMyDay();

      await screen.findByDisplayValue('Send proposal');

      for (const checkbox of screen.getAllByLabelText('Select task')) {
        fireEvent.click(checkbox);
      }

      fireEvent.click(
        await screen.findByRole('button', {
          name: /^Area of the selected tasks/,
        }),
      );
      fireEvent.click(
        await screen.findByRole('menuitemradio', { name: 'Work' }),
      );
      await waitFor(async () =>
        expect(
          (await db.checklistItems.toArray()).map(({ areaId }) => areaId),
        ).toEqual([areaIds.work, areaIds.work]),
      );
    });

    it('creates the task in the area being viewed', async () => {
      await openMyDay();
      pickArea('Work');
      fireEvent.click(
        await screen.findByRole('button', {
          name: dictionary.dayEditor.emptyChecklist,
        }),
      );
      const input = await screen.findByPlaceholderText(
        dictionary.dayEditor.itemPlaceholder,
      );
      fireEvent.change(input, { target: { value: 'Plan sprint' } });
      fireEvent.blur(input);

      await waitFor(async () =>
        expect(await db.checklistItems.toArray()).toMatchObject([
          { areaId: areaIds.work, text: 'Plan sprint' },
        ]),
      );
    });

    it('collapses the side column and remembers it', async () => {
      await openMyDay();
      await openAside();
      fireEvent.click(
        screen.getByRole('button', { name: 'Collapse routines' }),
      );
      await waitFor(() => expect(screen.queryByTestId('day-aside')).toBeNull());
      cleanup();
      render(<MyDay />);
      fireEvent.click(
        await screen.findByRole('button', { name: 'Show routines' }),
      );
      expect(await screen.findByTestId('day-aside')).toBeVisible();
    });

    it('shows busy times of other areas without revealing what they are', async () => {
      await addTask('Therapy', areaIds.personal, { scheduledTime: '14:00' });
      await setAreaBusySlotsEnabled({
        areaId: areaIds.work,
        enabled: true,
        scope,
      });
      await openMyDay();
      expect(
        screen.queryByRole('region', { name: 'Busy in another area' }),
      ).toBeNull();
      pickArea('Work');

      const strip = await screen.findByRole('region', {
        name: 'Busy in another area',
      });

      expect(strip.textContent).toMatch(/2:00 PM|14:00/);
      expect(document.body.textContent).not.toContain('Therapy');
      expect(screen.queryByDisplayValue('Therapy')).toBeNull();
    });

    it('lists upcoming tasks of the area and opens their day', async () => {
      await addTask('Send invoice', areaIds.work, { date: '2026-11-09' });
      await addTask('Dentist', areaIds.personal, { date: '2026-11-09' });
      await openMyDay();
      pickArea('Work');

      const aside = await openAside();
      fireEvent.click(
        await aside.findByRole('button', { name: /Send invoice/ }),
      );

      expect(aside.queryByText('Dentist')).toBeNull();
      expect(
        await screen.findByRole('button', { name: 'Monday, November 9' }),
      ).toBeVisible();
    });
  });

  describe('flexible routines', () => {
    it('swaps the alternative only for this occurrence', async () => {
      const routine = await addRoutine('Workout', areaIds.personal);
      await openMyDay();
      const aside = await openAside();

      fireEvent.click(
        await aside.findByRole('button', { name: 'Swap activity: Workout' }),
      );
      fireEvent.click(
        await screen.findByRole('menuitemradio', { name: /Walk/ }),
      );

      expect(await aside.findByText('Just this once')).toBeVisible();
      expect(await aside.findByText(/Walk · 20 min/)).toBeVisible();
      expect((await db.recurrences.get(routine.id))?.schedule).toEqual(
        routine.schedule,
      );

      fireEvent.click(
        screen.getByRole('button', { name: dictionary.recurring.nextDay }),
      );
      fireEvent.click(
        screen.getByRole('button', { name: dictionary.recurring.nextDay }),
      );
      expect(await aside.findByText(/Run · 30 min/)).toBeVisible();
    });

    it('completes, corrects the quantity and undoes the record', async () => {
      await addRoutine('Workout', areaIds.personal);
      await openMyDay();
      const aside = await openAside();
      const row = within(await aside.findByRole('group', { name: 'Workout' }));

      fireEvent.click(row.getByRole('button', { name: /^Complete/ }));
      expect(await aside.findByText('1 of 3 workouts this week')).toBeVisible();
      expect(await db.recurrenceResponses.toArray()).toMatchObject([
        { quantity: { target: 30, unit: 'min', value: 30 }, status: 'done' },
      ]);

      fireEvent.click(await row.findByRole('button', { name: /^Undo record/ }));
      expect(await aside.findByText('0 of 3 workouts this week')).toBeVisible();
    });

    it('moves an occurrence without leaving a duplicate behind', async () => {
      await addRoutine('Workout', areaIds.personal);
      await openMyDay();
      const aside = await openAside();

      fireEvent.click(
        await aside.findByRole('button', { name: 'More actions: Workout' }),
      );
      fireEvent.click(
        await screen.findByRole('menuitem', { name: 'Move to another day' }),
      );
      const dialog = within(await screen.findByRole('dialog'));
      const save = () =>
        fireEvent.click(
          dialog.getByRole('button', { name: 'Save just this once' }),
        );
      const day = dialog.getByRole('textbox', { name: 'Day' });

      fireEvent.change(day, { target: { value: '99' } });
      fireEvent.change(dialog.getByRole('textbox', { name: 'Time' }), {
        target: { value: '9' },
      });
      save();
      expect(await dialog.findByText('Enter a valid date.')).toBeVisible();
      expect(dialog.getByText('Enter a valid time.')).toBeVisible();

      fireEvent.change(dialog.getByRole('textbox', { name: 'Time' }), {
        target: { value: '' },
      });
      fireEvent.change(day, { target: { value: '11/01/2026' } });
      save();
      expect(
        await dialog.findByText('Choose today or a future day.'),
      ).toBeVisible();

      fireEvent.change(day, { target: { value: '11/06/2026' } });
      save();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() =>
        expect(aside.queryByRole('group', { name: 'Workout' })).toBeNull(),
      );

      fireEvent.click(
        screen.getByRole('button', { name: dictionary.recurring.nextDay }),
      );
      expect(await aside.findByText('Moved from Thursday')).toBeVisible();
      expect(aside.getAllByRole('group', { name: 'Workout' })).toHaveLength(1);
      expect(await db.recurrenceAdjustments.count()).toBe(1);
    });

    it('skips an occurrence and brings it back', async () => {
      await addRoutine('Workout', areaIds.personal);
      await openMyDay();
      const aside = await openAside();
      const choose = async (name: string) => {
        fireEvent.click(
          await aside.findByRole('button', { name: 'More actions: Workout' }),
        );
        fireEvent.click(await screen.findByRole('menuitem', { name }));
      };

      await choose('Skip this time');
      expect(await aside.findByText('Skipped this time')).toBeVisible();
      await choose('Bring back');
      await waitFor(() =>
        expect(aside.queryByText('Skipped this time')).toBeNull(),
      );
    });

    it('shows the components of an alternative in the details', async () => {
      await addRoutine('Workout', areaIds.personal);
      await openMyDay();
      const aside = await openAside();

      fireEvent.click(await aside.findByRole('button', { name: /^Workout/ }));
      const dialog = within(await screen.findByRole('dialog'));

      fireEvent.click(
        dialog.getByRole('button', { name: 'Components of Walk' }),
      );
      expect(dialog.getByText('Warm up')).toBeVisible();
      expect(dialog.getByText('2 laps')).toBeVisible();
      fireEvent.click(dialog.getByRole('radio', { name: /Walk/ }));
      fireEvent.click(
        dialog.getByRole('button', { name: 'Save just this once' }),
      );
      fireEvent.click(
        await aside.findByRole('button', {
          name: 'Show components of Workout',
        }),
      );
      expect(await aside.findByText('Warm up')).toBeVisible();
    });

    it('edits the plan from my day and keeps the earlier record', async () => {
      const routine = await addRoutine('Workout', areaIds.personal);
      await openMyDay();
      const aside = await openAside();
      const row = within(await aside.findByRole('group', { name: 'Workout' }));

      fireEvent.click(row.getByRole('button', { name: /^Complete/ }));
      await aside.findByText('1 of 3 workouts this week');
      fireEvent.click(
        aside.getByRole('button', { name: 'More actions: Workout' }),
      );
      fireEvent.click(
        await screen.findByRole('menuitem', { name: 'Edit plan' }),
      );
      const dialog = within(await screen.findByRole('dialog'));

      expect(
        dialog.getByText(
          'Plan changes apply from tomorrow. The earlier record stays as it is.',
        ),
      ).toBeVisible();
      fireEvent.click(dialog.getByRole('radio', { name: '4×' }));
      fireEvent.click(
        dialog.getByRole('button', { name: dictionary.recurring.save }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      const saved = await db.recurrences.get(routine.id);
      expect(saved?.schedule.map((segment) => segment.from)).toEqual([
        expect.anything(),
        '2026-11-06',
      ]);
      expect(await db.recurrenceResponses.toArray()).toMatchObject([
        { date: today, quantity: { value: 30 } },
      ]);
    });

    it('groups meals and shows only the next one in the consolidated view', async () => {
      const meal = {
        countLabel: null,
        groupName: 'Meals',
        preferredWeekdays: [],
        timesPerWeek: 7,
      };
      await addRoutine('Breakfast', areaIds.personal, {
        ...meal,
        timing: { end: '09:00', kind: 'interval', start: '07:00' },
      });
      await addRoutine('Lunch', areaIds.personal, {
        ...meal,
        timing: { end: '13:00', kind: 'interval', start: '12:00' },
      });
      await openMyDay();
      const aside = await openAside();

      expect(await aside.findByText('0 of 2')).toBeVisible();
      expect(aside.queryByRole('group', { name: 'Lunch' })).toBeNull();
      fireEvent.click(aside.getByRole('button', { name: /Meals/ }));
      expect(await aside.findByRole('group', { name: 'Lunch' })).toBeVisible();
    });
  });

  describe('calendar', () => {
    it('previews a day, completes a task and updates the grid', async () => {
      const parent = await addTask('Send proposal', areaIds.work, {
        scheduledTime: '09:30',
      });
      await addTask('Attach budget', areaIds.work, { parentId: parent.id });
      await addTask('Buy groceries', areaIds.personal);
      const { cell, preview } = await openCalendarPreview();

      expect(await preview.findByText('0 of 3 completed')).toBeVisible();
      expect(
        preview.getByText('0 of 1 subtasks completed'),
      ).toBeInTheDocument();
      expect(
        preview.getByRole('button', { name: 'Area: Personal' }),
      ).toBeVisible();

      fireEvent.click(
        preview.getByRole('checkbox', { name: /: Buy groceries$/ }),
      );
      expect(await preview.findByText('1 of 3 completed')).toBeVisible();
      await waitFor(() => expect(cell.textContent).toContain('1/3'));

      pickArea('Personal');
      expect(await preview.findByText('1 of 1 completed')).toBeVisible();
      await waitFor(() => expect(cell.textContent).toContain('1/1'));
    });

    it('adds a task to the previewed day in the chosen area', async () => {
      const { preview } = await openCalendarPreview();

      expect(await preview.findByText('No tasks on this day.')).toBeVisible();
      fireEvent.submit(
        preview
          .getByRole('textbox', { name: 'Add a task to this day' })
          .closest('form')!,
      );
      fireEvent.click(preview.getByRole('button', { name: 'Area: No area' }));
      fireEvent.click(
        await screen.findByRole('menuitemradio', { name: 'Work' }),
      );
      fireEvent.change(
        preview.getByRole('textbox', { name: 'Add a task to this day' }),
        { target: { value: 'Call client' } },
      );
      fireEvent.click(preview.getByRole('button', { name: 'Add' }));

      expect(await preview.findByText('Call client')).toBeVisible();
      expect(await db.checklistItems.toArray()).toMatchObject([
        { areaId: areaIds.work, text: 'Call client' },
      ]);
    });

    it('closes with Escape and opens the full day on the same date', async () => {
      const { cell } = await openCalendarPreview();

      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(screen.queryByTestId('day-preview')).toBeNull();
      expect(cell).toHaveFocus();

      fireEvent.click(cell);
      fireEvent.click(screen.getByRole('button', { name: 'Open full day' }));
      expect(
        await screen.findByRole('button', { name: 'Thursday, November 5' }),
      ).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
      expect(await screen.findByTestId('day-preview')).toBeVisible();
    });

    it('opens the first clicked day on a double click even if the grid moves', async () => {
      await openMyDay('');
      const cells =
        document.querySelectorAll<HTMLElement>('.calendar-day-cell');
      const point = { clientX: 10, clientY: 10 };

      fireEvent.click(cells[9], { ...point, detail: 1 });
      fireEvent.click(cells[10], { ...point, detail: 2 });
      fireEvent.doubleClick(cells[10], point);

      expect(
        await screen.findByRole('button', { name: 'Tuesday, November 10' }),
      ).toBeVisible();
    });
  });

  describe('areas', () => {
    async function openSettings() {
      await openMyDay();
      fireEvent.click(screen.getByRole('button', { name: 'Set up areas' }));

      return within(await screen.findByRole('dialog', { name: 'Areas' }));
    }

    it('creates, renames, orders and hides areas', async () => {
      const dialog = await openSettings();
      const add = (name: string) => {
        fireEvent.change(dialog.getByRole('textbox', { name: 'New area' }), {
          target: { value: name },
        });
        fireEvent.click(dialog.getByRole('button', { name: 'Add area' }));
      };

      add('');
      expect(
        await dialog.findByText('Enter a name for the area.'),
      ).toBeVisible();
      add('Work');
      expect(
        await dialog.findByText('There is already an area with this name.'),
      ).toBeVisible();
      add('Volunteering');
      const field = await dialog.findByRole('textbox', {
        name: 'Name of area Volunteering',
      });
      fireEvent.change(field, { target: { value: 'Community' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      fireEvent.blur(field);
      fireEvent.click(
        await dialog.findByRole('button', { name: 'Move Community up' }),
      );
      await waitFor(() =>
        expect(
          dialog
            .getAllByRole('textbox', { name: /^Name of area/ })
            .map((input) => (input as HTMLInputElement).value),
        ).toEqual(['Personal', 'Work', 'Community', 'Studies']),
      );
      fireEvent.click(dialog.getByRole('button', { name: 'Hide Studies' }));
      await waitFor(() =>
        expect(
          within(screen.getByRole('group', { name: 'Area' })).queryByRole(
            'button',
            { name: 'Studies' },
          ),
        ).toBeNull(),
      );
    });

    it('keeps tasks of a hidden area out of view without deleting them', async () => {
      await addTask('Read chapter', areaIds.studies);
      await addTask('Loose task');
      await setAreaEnabled({ areaId: areaIds.studies, enabled: false, scope });
      const dialog = await openSettings();

      fireEvent.click(
        dialog.getByRole('button', { name: 'View items with no area' }),
      );
      expect(await screen.findByDisplayValue('Loose task')).toBeVisible();
      expect(screen.queryByDisplayValue('Read chapter')).toBeNull();
      expect(await db.checklistItems.count()).toBe(2);
    });
  });
});
