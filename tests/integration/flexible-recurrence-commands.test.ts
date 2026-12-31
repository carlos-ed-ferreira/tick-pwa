import { afterEach, describe, expect, it } from 'vitest';
import {
  createGuestScope,
  getFlexibleOccurrencesForDate,
  getPlanAt,
  type FlexibleRecurrencePlan,
  type LocalDateString,
  type RecurrenceContent,
} from '@/lib/domain';
import {
  adjustFlexibleOccurrence,
  completeRecurrence,
  createRecurrence,
  db,
  pauseRecurrence,
  resetFlexibleOccurrence,
  resumeRecurrence,
  setRecurrenceQuantity,
  setRecurrenceResponse,
  softDeleteRecurrence,
  updateRecurrence,
} from '@/lib/db';
import { createAlternative, createPlan } from '../unit/flexible-fixtures';

const scope = createGuestScope('flexible-commands');
const monday = '2026-11-09' as const;
const tuesday = '2026-11-10' as const;
const wednesday = '2026-11-11' as const;
const thursday = '2026-11-12' as const;
const saturday = '2026-11-14' as const;

const content: RecurrenceContent = {
  text: 'Training',
  bold: false,
  priority: false,
  categoryTagId: null,
  children: [],
  measure: null,
};

const meal = createAlternative('meal', 1, {
  measure: null,
  children: [
    {
      id: 'rice',
      parentId: null,
      text: 'Rice',
      bold: false,
      priority: false,
      sortRank: 'U',
      measure: { target: 100, unit: 'g' },
    },
  ],
});

async function createTraining(plan: FlexibleRecurrencePlan = createPlan()) {
  const recurrence = await createRecurrence({
    content,
    rule: plan,
    scope,
    today: monday,
  });

  return { recurrenceId: recurrence.id, scope };
}

async function list(
  date: LocalDateString,
  today: LocalDateString = tuesday,
  includeAvailable = false,
) {
  return getFlexibleOccurrencesForDate({
    adjustments: await db.recurrenceAdjustments.toArray(),
    date,
    includeAvailable,
    recurrences: await db.recurrences.toArray(),
    responses: await db.recurrenceResponses.toArray(),
    today,
  });
}

describe('flexible recurrence commands', () => {
  afterEach(async () => {
    await Promise.all(db.tables.map((table) => table.clear()));
  });

  it('starts a flexible plan on its creation date', async () => {
    const { recurrenceId } = await createTraining();

    await expect(db.recurrences.get(recurrenceId)).resolves.toMatchObject({
      schedule: [{ from: monday, rule: { kind: 'flexible' } }],
    });
    await expect(
      createRecurrence({
        content,
        rule: createPlan({ timesPerWeek: 0 }),
        scope,
        today: monday,
      }),
    ).rejects.toThrow('invalid_recurrence_plan');
  });

  it('swaps today only and leaves the plan and the next days alone', async () => {
    const training = await createTraining();
    const before = await db.recurrences.get(training.recurrenceId);

    await expect(
      adjustFlexibleOccurrence({
        ...training,
        changes: {
          alternativeId: 'walk',
          timing: { kind: 'exact', time: '19:00' },
        },
        date: tuesday,
        today: tuesday,
      }),
    ).resolves.toEqual({ ok: true });

    expect((await list(tuesday))[0]).toMatchObject({
      alternative: { id: 'walk' },
      timing: { kind: 'exact', time: '19:00' },
    });
    expect((await list(thursday))[0].alternative?.id).toBe('run');
    await expect(db.recurrences.get(training.recurrenceId)).resolves.toEqual(
      before,
    );
  });

  it('drops the adjustment when it returns to the plan', async () => {
    const training = await createTraining();
    const adjust = (alternativeId: string) =>
      adjustFlexibleOccurrence({
        ...training,
        changes: { alternativeId },
        date: tuesday,
        today: tuesday,
      });

    await adjust('run');
    await expect(db.recurrenceAdjustments.count()).resolves.toBe(0);
    await adjust('walk');
    await adjust('run');
    await expect(db.recurrenceAdjustments.toArray()).resolves.toEqual([
      expect.objectContaining({ deletedAt: expect.any(String) }),
    ]);
    await adjust('home');
    await expect(db.recurrenceAdjustments.toArray()).resolves.toEqual([
      expect.objectContaining({ alternativeId: 'home', deletedAt: null }),
    ]);
  });

  it('moves an occurrence repeatedly through a single record', async () => {
    const training = await createTraining();
    const move = (from: LocalDateString, to: LocalDateString) =>
      adjustFlexibleOccurrence({
        ...training,
        changes: { date: to },
        date: from,
        today: tuesday,
      });

    await expect(move(tuesday, wednesday)).resolves.toEqual({ ok: true });
    await expect(list(tuesday)).resolves.toEqual([]);
    await expect(list(wednesday)).resolves.toHaveLength(1);
    await expect(move(wednesday, thursday)).resolves.toEqual({
      ok: false,
      error: 'occupied',
    });
    await expect(move(wednesday, '2026-11-13')).resolves.toEqual({ ok: true });
    await expect(list(wednesday)).resolves.toEqual([]);
    await expect(db.recurrenceAdjustments.count()).resolves.toBe(1);

    await resetFlexibleOccurrence({
      ...training,
      date: '2026-11-13',
      today: tuesday,
    });
    await expect(list(tuesday)).resolves.toHaveLength(1);
    await expect(list('2026-11-13')).resolves.toEqual([]);
  });

  it('refuses adjustments that would not be valid', async () => {
    const training = await createTraining();
    const adjust = (changes: object, date: LocalDateString = tuesday) =>
      adjustFlexibleOccurrence({
        ...training,
        changes,
        date,
        today: tuesday,
      });

    await expect(adjust({ alternativeId: 'gone' })).resolves.toMatchObject({
      error: 'invalid_alternative',
    });
    await expect(
      adjust({ timing: { kind: 'exact', time: '99:00' } }),
    ).resolves.toMatchObject({ error: 'invalid_timing' });
    await expect(adjust({ date: monday })).resolves.toMatchObject({
      error: 'past',
    });
    await expect(adjust({}, '2026-01-01')).resolves.toMatchObject({
      error: 'not_found',
    });

    await completeRecurrence({ ...training, date: tuesday, today: tuesday });
    await expect(adjust({ skipped: true })).resolves.toMatchObject({
      error: 'recorded',
    });
    await expect(
      resetFlexibleOccurrence({ ...training, date: tuesday, today: tuesday }),
    ).resolves.toMatchObject({ error: 'recorded' });
    await expect(
      adjustFlexibleOccurrence({
        ...training,
        scope: createGuestScope('other'),
        changes: { skipped: true },
        date: thursday,
        today: tuesday,
      }),
    ).resolves.toMatchObject({ error: 'not_found' });
  });

  it('records the target of the alternative and keeps it after a plan edit', async () => {
    const training = await createTraining();

    await expect(
      completeRecurrence({ ...training, date: tuesday, today: tuesday }),
    ).resolves.toBe(true);
    await updateRecurrence({
      ...training,
      rule: createPlan({
        alternatives: [createAlternative('swim', 50)],
        preferredWeekdays: [3, 6],
      }),
      today: tuesday,
    });

    const recurrence = await db.recurrences.get(training.recurrenceId);

    expect(getPlanAt(recurrence!.schedule, tuesday)?.preferredWeekdays).toEqual(
      [2, 4, 6],
    );
    expect((await list(tuesday))[0]).toMatchObject({
      alternative: { id: 'run' },
      response: { quantity: { target: 30, unit: 'min', value: 30 } },
      state: 'done',
    });
    expect((await list(wednesday))[0].alternative?.id).toBe('swim');
    await expect(list(thursday)).resolves.toEqual([]);

    await setRecurrenceQuantity({
      ...training,
      date: tuesday,
      itemId: null,
      today: tuesday,
      value: 45,
    });
    expect((await list(tuesday))[0].response).toMatchObject({
      execution: { alternative: { id: 'run' } },
      quantity: { target: 30, unit: 'min', value: 45 },
    });
  });

  it('applies a plan edit today when nothing was recorded', async () => {
    const training = await createTraining();

    await updateRecurrence({
      ...training,
      rule: createPlan({ preferredWeekdays: [2] }),
      today: tuesday,
    });

    const recurrence = await db.recurrences.get(training.recurrenceId);

    expect(recurrence?.schedule.map((segment) => segment.from)).toEqual([
      monday,
      tuesday,
    ]);
  });

  it('records an available day without creating a second occurrence', async () => {
    const training = await createTraining();

    expect((await list(wednesday, wednesday, true))[0].state).toBe('available');
    await completeRecurrence({
      ...training,
      alternativeId: 'walk',
      date: wednesday,
      today: wednesday,
    });

    const occurrences = await list(wednesday, wednesday, true);

    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({
      alternative: { id: 'walk' },
      state: 'done',
      week: { done: 1, target: 3 },
    });
  });

  it('turns a skipped occurrence back on when it is executed', async () => {
    const training = await createTraining();

    await adjustFlexibleOccurrence({
      ...training,
      changes: { skipped: true },
      date: tuesday,
      today: tuesday,
    });
    expect((await list(tuesday))[0].state).toBe('skipped');
    await completeRecurrence({ ...training, date: tuesday, today: tuesday });
    await setRecurrenceResponse({
      ...training,
      date: tuesday,
      itemId: null,
      status: null,
      today: tuesday,
    });
    expect((await list(tuesday))[0].state).toBe('pending');
  });

  it('never records in the future or in an unknown alternative', async () => {
    const training = await createTraining();

    await expect(
      completeRecurrence({ ...training, date: thursday, today: tuesday }),
    ).resolves.toBe(false);
    await expect(
      completeRecurrence({
        ...training,
        alternativeId: 'gone',
        date: tuesday,
        today: tuesday,
      }),
    ).resolves.toBe(false);
    await expect(db.recurrenceResponses.count()).resolves.toBe(0);
  });

  it('replaces the components recorded for another alternative', async () => {
    const training = await createTraining(
      createPlan({ alternatives: [meal, createAlternative('soup', 1)] }),
    );
    const target = { ...training, date: tuesday, today: tuesday } as const;

    await expect(
      setRecurrenceQuantity({ ...target, itemId: 'rice', value: 80 }),
    ).resolves.toBe(true);
    expect((await list(tuesday))[0]).toMatchObject({
      childQuantities: { rice: { target: 100, value: 80 } },
      state: 'pending',
    });
    await completeRecurrence(target);
    expect((await list(tuesday))[0].childQuantities.rice.value).toBe(80);
    await completeRecurrence({ ...target, alternativeId: 'soup' });

    const active = (await db.recurrenceResponses.toArray()).filter(
      (response) => response.deletedAt === null,
    );

    expect(active).toEqual([
      expect.objectContaining({
        execution: expect.objectContaining({
          alternative: expect.objectContaining({ id: 'soup' }),
        }),
        itemId: null,
      }),
    ]);
  });

  it('pauses, resumes and deletes with its adjustments', async () => {
    const training = await createTraining();

    await adjustFlexibleOccurrence({
      ...training,
      changes: { alternativeId: 'walk' },
      date: thursday,
      today: tuesday,
    });
    await pauseRecurrence({ ...training, today: tuesday });
    await expect(list(thursday)).resolves.toEqual([]);
    await resumeRecurrence({ ...training, today: wednesday });
    expect((await list(thursday, wednesday))[0].alternative?.id).toBe('walk');
    await softDeleteRecurrence(training);
    await expect(list(saturday)).resolves.toEqual([]);
    expect(
      (await db.recurrenceAdjustments.toArray()).every(
        (adjustment) => adjustment.deletedAt !== null,
      ),
    ).toBe(true);
  });

  it('turns a fixed activity into a flexible one without losing records', async () => {
    const recurrence = await createRecurrence({
      content: { ...content, measure: { target: 2, unit: 'l' } },
      rule: { kind: 'interval', everyDays: 1, anchorDate: monday },
      scope,
    });
    const target = { recurrenceId: recurrence.id, scope };

    await completeRecurrence({ ...target, date: monday, today: tuesday });
    await updateRecurrence({
      ...target,
      rule: createPlan({ alternatives: [] }),
      today: tuesday,
    });

    const [response] = await db.recurrenceResponses.toArray();

    expect(response).toMatchObject({
      date: monday,
      quantity: { target: 2, unit: 'l', value: 2 },
    });
    expect(response.execution).toBeUndefined();
    expect((await list(tuesday))[0].content.measure).toEqual({
      target: 2,
      unit: 'l',
    });
  });
});
