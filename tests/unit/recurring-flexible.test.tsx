import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecurringSurface } from '@/features/recurring';
import {
  completeRecurrence,
  createRecurrence,
  db,
  setRecurrenceQuantity,
} from '@/lib/db';
import {
  createGuestScope,
  parseRoutinePlanPayload,
  resolveAreas,
  type LocalDateString,
} from '@/lib/domain';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getRoutinePlanExample } from '@/lib/i18n/routine-plan-example';
import { createAlternative, createPlan } from './flexible-fixtures';

const today: LocalDateString = '2026-11-05';
const scope = createGuestScope('recurring-flexible');
const dictionary = getDictionary('en');
const { recurring, routines } = dictionary;
const personalId = resolveAreas(scope.id, []).find(
  (area) => area.builtinKey === 'personal',
)!.id;

vi.mock('@/providers', () => ({
  useAppContext: () => ({
    dictionary,
    locale: 'en',
    scope,
    timezonePreference: { timezone: 'America/Sao_Paulo' },
  }),
}));

vi.mock('@/hooks/use-touch-composition', () => ({
  useTouchComposition: () => false,
}));

vi.mock('@/lib/time', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/time')>()),
  getTodayKey: () => '2026-11-05',
}));

async function renderSurface() {
  render(<RecurringSurface />);
  await screen.findByRole('group', { name: 'Area' });
}

function openTab(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function addWorkout(createdOn = today, areaId: string | null = personalId) {
  return createRecurrence({
    areaId,
    content: {
      bold: false,
      categoryTagId: null,
      children: [],
      priority: false,
      text: 'Workout',
    },
    rule: createPlan({
      alternatives: [
        createAlternative('run', 30, { name: 'Run' }),
        createAlternative('walk', 20, { name: 'Walk' }),
      ],
    }),
    scope,
    today: createdOn,
  });
}

async function openCreation() {
  fireEvent.click(
    (await screen.findAllByRole('button', { name: recurring.emptyCreate }))[0],
  );
  const dialog = within(await screen.findByRole('dialog'));

  fireEvent.change(dialog.getByRole('textbox', { name: recurring.nameLabel }), {
    target: { value: 'Study' },
  });
  fireEvent.click(dialog.getByRole('button', { name: routines.flexible }));

  return dialog;
}

type DialogQueries = Awaited<ReturnType<typeof openCreation>>;

function type(dialog: DialogQueries, name: string, value: string) {
  fireEvent.change(dialog.getByRole('textbox', { name }), {
    target: { value },
  });
}

function save(dialog: DialogQueries) {
  fireEvent.click(dialog.getByRole('button', { name: recurring.save }));
}

async function openImport(payload: string) {
  await renderSurface();

  if (await db.recurrences.count()) {
    openTab(recurring.viewActivities);
  }

  fireEvent.click(
    (await screen.findAllByRole('button', { name: routines.importPlan }))[0],
  );
  const dialog = within(await screen.findByRole('dialog'));

  type(dialog, routines.importField, payload);

  return dialog;
}

describe('flexible routines in Recurring', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  afterEach(async () => {
    cleanup();
    await db.delete();
  });

  it('creates a flexible routine with preferred days, a time range and options', async () => {
    await renderSurface();
    const dialog = await openCreation();

    fireEvent.click(dialog.getByRole('radio', { name: '4×' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Tue' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Thu' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Tue' }));
    fireEvent.click(dialog.getByRole('radio', { name: routines.interval }));
    type(dialog, 'From', '7:00 PM');
    type(dialog, 'To', '9:00 PM');
    type(dialog, 'Name of option 1', 'Reading');
    type(dialog, 'Quantity of Reading', '40');
    type(dialog, 'Unit of Reading', 'min');
    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const [saved] = await db.recurrences.toArray();

    expect(saved.schedule.at(-1)?.rule).toMatchObject({
      alternatives: [{ measure: { target: 40, unit: 'min' }, name: 'Reading' }],
      kind: 'flexible',
      preferredWeekdays: [4],
      timesPerWeek: 4,
      timing: { end: '21:00', kind: 'interval', start: '19:00' },
    });
  });

  it('adds and removes components and options of a flexible routine', async () => {
    await renderSurface();
    const dialog = await openCreation();
    const press = (name: string) =>
      fireEvent.click(dialog.getByRole('button', { name }));

    type(dialog, 'Name of option 1', 'Reading');
    press('Components of Reading');
    press('Add component');
    type(dialog, 'Component 1 of Reading', 'Take notes');
    press('Add component');
    press('Remove component 2 of Reading');
    press('Add option');
    type(dialog, 'Name of option 2', 'Review');
    press('Add option');
    press('Remove Option 3');
    press('More options');
    fireEvent.click(
      dialog.getByRole('radio', { name: routines.suggestRotate }),
    );
    type(dialog, 'Count as', 'sessions');
    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const [saved] = await db.recurrences.toArray();

    expect(saved.schedule.at(-1)?.rule).toMatchObject({
      alternativeOrder: 'rotate',
      alternatives: [
        { children: [{ text: 'Take notes' }], name: 'Reading' },
        { measure: null, name: 'Review' },
      ],
      countLabel: 'sessions',
    });
  });

  it('explains what is wrong in the plan before saving', async () => {
    await renderSurface();
    const dialog = await openCreation();

    fireEvent.click(dialog.getByRole('radio', { name: routines.interval }));
    type(dialog, 'From', '9:00 PM');
    type(dialog, 'To', '7:00 PM');
    type(dialog, 'Quantity of Option 1', '40');
    save(dialog);
    expect(await dialog.findByText(routines.optionNameRequired)).toBeVisible();
    expect(dialog.getByText(routines.intervalInvalid)).toBeVisible();

    type(dialog, 'Name of option 1', 'Reading');
    fireEvent.click(dialog.getByRole('radio', { name: routines.exactTime }));
    save(dialog);
    expect(
      await dialog.findByText(/Fill in quantity and unit in “Reading”/),
    ).toBeVisible();
    expect(dialog.getByText(routines.timeInvalid)).toBeVisible();

    type(dialog, 'Quantity of Reading', '');
    fireEvent.click(dialog.getByRole('radio', { name: routines.noTime }));
    fireEvent.click(
      dialog.getByRole('button', { name: 'Components of Reading' }),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Add component' }));
    type(dialog, 'Quantity of Component 1 of Reading', '2');
    save(dialog);
    expect(
      await dialog.findByText(/Name every component of “Reading”/),
    ).toBeVisible();
    expect(await db.recurrences.count()).toBe(0);
  });

  it('changes the plan from today and keeps the earlier records', async () => {
    const workout = await addWorkout('2026-11-03');
    await completeRecurrence({
      date: '2026-11-03',
      recurrenceId: workout.id,
      scope,
      today,
    });
    await renderSurface();
    openTab(recurring.viewActivities);
    fireEvent.click(
      await screen.findByRole('button', { name: 'More actions: Workout' }),
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: recurring.actionEdit }),
    );
    const dialog = within(await screen.findByRole('dialog'));

    expect(
      dialog.getByText(
        'Plan changes apply from today. The earlier record stays as it is.',
      ),
    ).toBeVisible();
    type(dialog, 'Quantity of Run', '45');
    fireEvent.click(dialog.getByRole('button', { name: 'Sat' }));
    save(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const saved = await db.recurrences.get(workout.id);

    expect(saved?.schedule).toHaveLength(2);
    expect(saved?.schedule[1]).toMatchObject({
      from: today,
      rule: {
        alternatives: [{ measure: { target: 45 } }, {}],
        preferredWeekdays: [2, 4],
      },
    });
    expect(await db.recurrenceResponses.toArray()).toMatchObject([
      { date: '2026-11-03', quantity: { target: 30, value: 30 } },
    ]);
  });

  it('shows what was done each week in performance', async () => {
    const workout = await addWorkout('2026-10-26');
    await db.recurrences.update(workout.id, {
      createdAt: '2026-10-26T15:00:00.000Z',
    });

    for (const date of ['2026-10-27', '2026-10-29', '2026-10-31'] as const) {
      await completeRecurrence({
        date,
        recurrenceId: workout.id,
        scope,
        today,
      });
    }

    await setRecurrenceQuantity({
      date: '2026-11-03',
      itemId: null,
      recurrenceId: workout.id,
      scope,
      today,
      value: 10,
    });
    await renderSurface();
    openTab(recurring.viewPerformance);
    fireEvent.click(
      await screen.findByRole('button', {
        name: recurring.openHistory.replace('{name}', 'Workout'),
      }),
    );

    const current = within(
      await screen.findByRole('region', { name: 'This week' }),
    );

    expect(current.getByText(/0 of 3 · In progress/)).toBeVisible();
    expect(current.getByText('Run')).toBeVisible();
    expect(screen.getByText(/3 of 3 · /)).toBeVisible();
    expect(screen.getByText('Run (3)')).toBeVisible();
  });

  it('previews a plan, warns about duplicates and imports the rest', async () => {
    await addWorkout(today, null);
    const dialog = await openImport(
      JSON.stringify({
        area: 'Garden',
        routines: [
          { name: 'Workout', timesPerWeek: 2 },
          {
            alternatives: [
              {
                components: [{ name: 'Oats', quantity: 40, unit: 'g' }],
                name: 'Porridge',
              },
            ],
            name: 'Breakfast',
            timesPerWeek: 7,
            when: { time: '07:30' },
          },
        ],
        type: 'tick.routine-plan',
        version: 1,
      }),
    );

    expect(await dialog.findByText('2 activities found')).toBeVisible();
    expect(dialog.getByText('Already exists')).toBeVisible();
    expect(dialog.getByText('Porridge: Oats 40 g')).toBeVisible();
    expect(
      dialog.getAllByText(/Area “Garden” not found/).length,
    ).toBeGreaterThan(0);

    fireEvent.click(dialog.getByRole('button', { name: routines.importPlan }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      (await db.recurrences.toArray()).map(({ text }) => text).sort(),
    ).toEqual(['Breakfast', 'Workout']);
  });

  it.each(['pt-BR', 'en'] as const)(
    'ships a valid example plan in %s',
    (locale) => {
      expect(
        parseRoutinePlanPayload(getRoutinePlanExample(locale)),
      ).toMatchObject({ ok: true });
    },
  );

  it('refuses an invalid plan and offers a valid example', async () => {
    const dialog = await openImport(
      '{"type":"tick.routine-plan","version":1,"routines":[{"name":"A","timesPerWeek":9}]}',
    );
    const confirm = dialog.getByRole('button', { name: routines.importPlan });

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'use a number from 1 to 7.',
    );
    expect(confirm).toBeDisabled();
    type(dialog, routines.importField, '{');
    expect(dialog.getByRole('alert')).toHaveTextContent(
      routines.importErrors.invalidJson,
    );

    fireEvent.click(dialog.getByRole('button', { name: routines.useExample }));
    expect(await dialog.findByText('Stretching')).toBeVisible();
    await waitFor(() => expect(confirm).toBeEnabled());
  });
});
