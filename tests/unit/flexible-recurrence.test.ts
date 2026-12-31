import { describe, expect, it } from 'vitest';
import {
  appendScheduleSegment,
  computeFlexiblePerformance,
  describeFlexibleOccurrence,
  getFlexibleItemMeasure,
  getFlexibleOccurrencesForDate,
  getFlexibleWeekProgress,
  getLatestPlan,
  getLatestRule,
  getOccurrencesForDate,
  getPlanAt,
  getRuleAt,
  getSuggestedAlternative,
  groupFlexibleOccurrences,
  isRecurrencePaused,
  pauseSchedule,
  resumeSchedule,
  validateFlexibleMove,
  type LocalDateString,
  type Recurrence,
  type RecurrenceAdjustment,
  type RecurrenceResponse,
} from '@/lib/domain';
import {
  createAdjustment,
  createAlternative,
  createExecution,
  createPlan,
  createRecurrenceFixture,
} from './flexible-fixtures';

const sunday = '2026-11-08' as const;
const monday = '2026-11-09' as const;
const tuesday = '2026-11-10' as const;
const wednesday = '2026-11-11' as const;
const thursday = '2026-11-12' as const;
const friday = '2026-11-13' as const;
const saturday = '2026-11-14' as const;

function list(
  date: LocalDateString,
  {
    adjustments = [],
    includeAvailable = false,
    recurrence = createRecurrenceFixture(),
    responses = [],
    today = tuesday,
  }: {
    adjustments?: RecurrenceAdjustment[];
    includeAvailable?: boolean;
    recurrence?: Recurrence;
    responses?: RecurrenceResponse[];
    today?: LocalDateString;
  } = {},
) {
  return getFlexibleOccurrencesForDate({
    adjustments,
    date,
    includeAvailable,
    recurrences: [recurrence],
    responses,
    today,
  });
}

const states = (occurrences: ReturnType<typeof list>) =>
  occurrences.map((occurrence) => occurrence.state);

describe('flexible planning', () => {
  it('suggests the preferred days and leaves the other days empty', () => {
    expect(states(list(tuesday))).toEqual(['pending']);
    expect(states(list(thursday))).toEqual(['scheduled']);
    expect(list(wednesday)).toEqual([]);
  });

  it('offers a non preferred day until the weekly frequency is met', () => {
    const responses = [
      createExecution(sunday),
      createExecution(monday),
      createExecution(tuesday),
    ];

    expect(
      states(list(wednesday, { includeAvailable: true, today: wednesday })),
    ).toEqual(['available']);
    expect(
      list(wednesday, { includeAvailable: true, responses, today: wednesday }),
    ).toEqual([]);
    expect(list(friday, { includeAvailable: true })).toEqual([]);
  });

  it('turns remaining suggestions optional after the frequency is met', () => {
    const responses = [
      createExecution(sunday),
      createExecution(monday),
      createExecution(tuesday),
    ];

    expect(states(list(thursday, { responses }))).toEqual(['optional']);
    expect(states(list(saturday, { responses }))).toEqual(['optional']);
  });

  it('keeps an unused preferred day open while the week can be met', () => {
    expect(states(list(tuesday, { today: thursday }))).toEqual(['open']);
    expect(states(list(tuesday, { today: friday }))).toEqual(['missed']);
  });

  it('expects every day from a daily plan', () => {
    const recurrence = createRecurrenceFixture({
      schedule: [
        {
          from: null,
          rule: createPlan({ preferredWeekdays: [], timesPerWeek: 7 }),
        },
      ],
    });

    expect(states(list(wednesday, { recurrence }))).toEqual(['scheduled']);
    expect(states(list(monday, { recurrence }))).toEqual(['missed']);
  });

  it('ignores paused periods, deleted routines and fixed rules', () => {
    const paused = createRecurrenceFixture({
      schedule: [
        { from: null, rule: createPlan() },
        { from: thursday, rule: null },
      ],
    });
    const fixed = createRecurrenceFixture({
      schedule: [{ from: null, rule: { kind: 'monthly_day', day: 10 } }],
    });

    expect(list(thursday, { recurrence: paused })).toEqual([]);
    expect(list(tuesday, { recurrence: fixed })).toEqual([]);
    expect(
      list(tuesday, {
        recurrence: createRecurrenceFixture({ deletedAt: 'now' }),
      }),
    ).toEqual([]);
    expect(
      describeFlexibleOccurrence({
        adjustments: [],
        date: tuesday,
        recurrence: fixed,
        responses: [],
        today: tuesday,
      }),
    ).toBeNull();
  });

  it('keeps a recorded execution visible after a pause on the same day', () => {
    const recurrence = createRecurrenceFixture({
      schedule: [
        { from: monday, rule: createPlan() },
        { from: tuesday, rule: null },
      ],
    });

    expect(
      states(
        list(tuesday, { recurrence, responses: [createExecution(tuesday)] }),
      ),
    ).toEqual(['done']);
  });

  it('orders by time and groups occurrences by the plan group', () => {
    const meal = (id: string, start: string) =>
      createRecurrenceFixture({
        id,
        schedule: [
          {
            from: null,
            rule: createPlan({
              groupName: 'Meals',
              timesPerWeek: 7,
              timing: { kind: 'interval', start, end: '23:00' },
            }),
          },
        ],
      });
    const occurrences = getFlexibleOccurrencesForDate({
      adjustments: [],
      date: tuesday,
      recurrences: [
        createRecurrenceFixture(),
        meal('dinner', '20:00'),
        meal('lunch', '12:00'),
      ],
      responses: [],
      today: tuesday,
    });
    const { groups, single } = groupFlexibleOccurrences(occurrences);

    expect(occurrences.map((entry) => entry.recurrence.id)).toEqual([
      'lunch',
      'training',
      'dinner',
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].occurrences.map((entry) => entry.recurrence.id)).toEqual([
      'lunch',
      'dinner',
    ]);
    expect(single.map((entry) => entry.recurrence.id)).toEqual(['training']);
  });
});

describe('flexible adjustments', () => {
  it('swaps the alternative of a single occurrence', () => {
    const adjustments = [createAdjustment(tuesday, { alternativeId: 'walk' })];

    expect(list(tuesday, { adjustments })[0]).toMatchObject({
      alternative: { id: 'walk' },
      suggestedAlternativeId: 'run',
      content: { measure: { target: 20, unit: 'min' } },
    });
    expect(list(thursday, { adjustments })[0].alternative?.id).toBe('run');
  });

  it('falls back to the suggestion when the chosen alternative is gone', () => {
    const adjustments = [createAdjustment(tuesday, { alternativeId: 'gone' })];

    expect(list(tuesday, { adjustments })[0].alternative?.id).toBe('run');
  });

  it('moves an occurrence without leaving a duplicate behind', () => {
    const adjustments = [createAdjustment(tuesday, { movedTo: wednesday })];

    expect(list(tuesday, { adjustments })).toEqual([]);
    expect(list(wednesday, { adjustments })).toEqual([
      expect.objectContaining({
        id: `training:${tuesday}`,
        movedFrom: tuesday,
        plannedDate: tuesday,
        state: 'scheduled',
      }),
    ]);
  });

  it('counts a move to the next week only in the week of its execution', () => {
    const nextWednesday = '2026-11-18' as const;
    const adjustments = [createAdjustment(tuesday, { movedTo: nextWednesday })];
    const responses = [
      createExecution(nextWednesday, {
        execution: {
          plannedDate: tuesday,
          alternative: null,
          timing: { kind: 'none' },
        },
      }),
    ];
    const recurrence = createRecurrenceFixture();
    const progress = (date: LocalDateString) =>
      getFlexibleWeekProgress({
        date,
        recurrence,
        responses,
        today: nextWednesday,
      });

    expect(progress(tuesday)).toMatchObject({ done: 0, target: 3 });
    expect(progress(nextWednesday)).toMatchObject({ done: 1, target: 3 });
    expect(
      list(nextWednesday, { adjustments, responses, today: nextWednesday }),
    ).toHaveLength(1);
  });

  it('resolves two moves to the same day without losing or doubling', () => {
    const adjustments = [
      createAdjustment(tuesday, { movedTo: wednesday }),
      createAdjustment(thursday, { movedTo: wednesday }),
    ];

    expect(list(wednesday, { adjustments })).toHaveLength(1);
    expect(list(wednesday, { adjustments })[0].plannedDate).toBe(tuesday);
    expect(list(thursday, { adjustments })[0].plannedDate).toBe(thursday);
  });

  it('keeps the day owner when another occurrence moves onto it', () => {
    const adjustments = [createAdjustment(tuesday, { movedTo: thursday })];

    expect(list(thursday, { adjustments })[0].plannedDate).toBe(thursday);
    expect(list(tuesday, { adjustments })[0].plannedDate).toBe(tuesday);
  });

  it('swaps two occurrences', () => {
    const adjustments = [
      createAdjustment(tuesday, { movedTo: thursday }),
      createAdjustment(thursday, { movedTo: tuesday }),
    ];

    expect(list(thursday, { adjustments })[0].plannedDate).toBe(tuesday);
    expect(list(tuesday, { adjustments })[0].plannedDate).toBe(thursday);
  });

  it('returns a move to its origin when the target gets paused', () => {
    const recurrence = createRecurrenceFixture({
      schedule: [
        { from: null, rule: createPlan() },
        { from: friday, rule: null },
      ],
    });
    const adjustments = [createAdjustment(tuesday, { movedTo: friday })];

    expect(list(tuesday, { adjustments, recurrence })).toHaveLength(1);
    expect(list(friday, { adjustments, recurrence })).toEqual([]);
  });

  it('skips one occurrence and shows an extra one', () => {
    const adjustments = [
      createAdjustment(tuesday, { skipped: true }),
      createAdjustment(wednesday, {
        extra: true,
        timing: { kind: 'exact', time: '07:00' },
      }),
      createAdjustment(friday, { deletedAt: 'now', extra: true }),
    ];

    expect(states(list(tuesday, { adjustments }))).toEqual(['skipped']);
    expect(list(wednesday, { adjustments })[0]).toMatchObject({
      state: 'scheduled',
      timing: { kind: 'exact', time: '07:00' },
    });
    expect(list(friday, { adjustments })).toEqual([]);
  });

  it('validates the target day of a move', () => {
    const occurrence = list(tuesday)[0];
    const validate = (targetDate: string, recurrence = occurrence.recurrence) =>
      validateFlexibleMove({
        adjustments: [],
        occurrence: { ...occurrence, recurrence },
        responses: [],
        targetDate: targetDate as LocalDateString,
        today: tuesday,
      });

    expect(validate(wednesday)).toBeNull();
    expect(validate(tuesday)).toBeNull();
    expect(validate(monday)).toBe('past');
    expect(validate(thursday)).toBe('occupied');
    expect(validate('2026-02-30')).toBe('invalid_date');
    expect(
      validate(
        wednesday,
        createRecurrenceFixture({
          schedule: pauseSchedule(
            createRecurrenceFixture().schedule,
            wednesday,
          ),
        }),
      ),
    ).toBe('paused');
  });
});

describe('flexible executions', () => {
  it('preserves the recorded alternative after the plan changes', () => {
    const recurrence = createRecurrenceFixture({
      schedule: [
        {
          from: null,
          rule: createPlan({ alternatives: [createAlternative('swim', 50)] }),
        },
      ],
    });
    const responses = [
      createExecution(tuesday, {
        quantity: { target: 30, unit: 'min', value: 40 },
      }),
    ];

    expect(list(tuesday, { recurrence, responses })[0]).toMatchObject({
      alternative: { id: 'run' },
      response: { quantity: { target: 30, unit: 'min', value: 40 } },
      state: 'done',
    });
  });

  it('distinguishes partial and refused executions from done ones', () => {
    const partial = createExecution(tuesday, {
      quantity: { target: 30, unit: 'min', value: 10 },
      status: 'not_done',
    });
    const refused = createExecution(tuesday, { status: 'not_done' });

    expect(list(tuesday, { responses: [partial] })[0]).toMatchObject({
      state: 'partial',
      week: { done: 0, partial: 1 },
    });
    expect(states(list(tuesday, { responses: [refused] }))).toEqual([
      'not_done',
    ]);
  });

  it('collects the answers of the components of the alternative', () => {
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
    const recurrence = createRecurrenceFixture({
      schedule: [{ from: null, rule: createPlan({ alternatives: [meal] }) }],
    });
    const responses = [
      createExecution(tuesday, {
        itemId: 'rice',
        quantity: { target: 100, unit: 'g', value: 120 },
      }),
      createExecution(tuesday, { itemId: 'removed' }),
    ];
    const [occurrence] = list(tuesday, { recurrence, responses });

    expect(occurrence.childStatuses).toEqual({ rice: 'done' });
    expect(occurrence.childQuantities.rice.value).toBe(120);
    expect(getFlexibleItemMeasure(occurrence.content, 'rice')).toEqual({
      target: 100,
      unit: 'g',
    });
    expect(getFlexibleItemMeasure(occurrence.content, null)).toBeNull();
  });

  it('uses the recurrence content when there are no alternatives', () => {
    const recurrence = createRecurrenceFixture({
      measure: { target: 2, unit: 'l' },
      schedule: [{ from: null, rule: createPlan({ alternatives: [] }) }],
    });

    expect(list(tuesday, { recurrence })[0]).toMatchObject({
      alternative: null,
      content: { measure: { target: 2, unit: 'l' } },
    });
  });

  it('never lists a flexible day among the fixed occurrences', () => {
    expect(
      getOccurrencesForDate({
        date: tuesday,
        recurrences: [createRecurrenceFixture()],
        responses: [createExecution(tuesday)],
      }),
    ).toEqual([]);
  });
});

describe('alternative rotation', () => {
  it('cycles through the alternatives across days and weeks', () => {
    const plan = createPlan({ alternativeOrder: 'rotate' });
    const dates: LocalDateString[] = [
      tuesday,
      thursday,
      saturday,
      '2026-11-17',
    ];
    const ids = dates.map((date) => getSuggestedAlternative(plan, date)?.id);

    expect(new Set(ids.slice(0, 3)).size).toBe(3);
    expect(ids[3]).toBe(ids[0]);
    expect(
      getSuggestedAlternative(
        createPlan({ alternativeOrder: 'rotate', timesPerWeek: 7 }),
        monday,
      ),
    ).not.toEqual(
      getSuggestedAlternative(
        createPlan({ alternativeOrder: 'rotate', timesPerWeek: 7 }),
        tuesday,
      ),
    );
    expect(
      getSuggestedAlternative(createPlan({ alternatives: [] }), tuesday),
    ).toBeNull();
  });
});

describe('flexible schedule history', () => {
  const plan = createPlan();
  const nextPlan = createPlan({ preferredWeekdays: [1, 3] });

  it('reads fixed rules and flexible plans separately by date', () => {
    const rule = { kind: 'monthly_last_day' } as const;
    const schedule = appendScheduleSegment(
      [{ from: null, rule }],
      wednesday,
      plan,
    );

    expect(getRuleAt(schedule, tuesday)).toEqual(rule);
    expect(getPlanAt(schedule, tuesday)).toBeNull();
    expect(getRuleAt(schedule, wednesday)).toBeNull();
    expect(getPlanAt(schedule, wednesday)).toEqual(plan);
    expect(getLatestRule(schedule)).toBeNull();
    expect(getLatestPlan(schedule)).toEqual(plan);
  });

  it('keeps the schedule untouched when the plan is equal', () => {
    const schedule = [{ from: null, rule: plan }];

    expect(appendScheduleSegment(schedule, tuesday, createPlan())).toBe(
      schedule,
    );
    expect(
      appendScheduleSegment(
        schedule,
        tuesday,
        createPlan({ alternatives: [createAlternative('run', 31)] }),
      ),
    ).toHaveLength(2);
  });

  it('keeps a plan that starts tomorrow through a pause and a resume', () => {
    const schedule = appendScheduleSegment(
      [{ from: null, rule: plan }],
      wednesday,
      nextPlan,
    );
    const paused = pauseSchedule(schedule, tuesday);

    expect(isRecurrencePaused(paused)).toBe(true);
    expect(getPlanAt(paused, wednesday)).toBeNull();
    expect(getPlanAt(paused, monday)).toEqual(plan);

    const resumed = resumeSchedule(paused, tuesday);

    expect(isRecurrencePaused(resumed)).toBe(false);
    expect(getPlanAt(resumed, wednesday)).toEqual(nextPlan);
    expect(getPlanAt(resumed, monday)).toEqual(plan);
  });
});

describe('flexible performance', () => {
  it('classifies weeks and summarizes the executed alternatives', () => {
    const walk = createAlternative('walk', 20);
    const quantity = { target: 30, unit: 'min', value: 30 };
    const responses = [
      createExecution('2026-10-26', { quantity }),
      createExecution('2026-10-28', { quantity }),
      createExecution('2026-10-31', {
        execution: {
          plannedDate: '2026-10-31',
          alternative: walk,
          timing: { kind: 'none' },
        },
      }),
      createExecution('2026-11-02', {
        quantity: { ...quantity, value: 5 },
        status: 'not_done',
      }),
      createExecution(monday, { quantity }),
    ];
    const performance = computeFlexiblePerformance({
      endDate: '2026-12-31',
      recurrence: createRecurrenceFixture({
        schedule: [{ from: '2026-10-22', rule: createPlan() }],
      }),
      responses,
      startDate: '2026-10-11',
      today: tuesday,
    });

    expect(performance.weeks.map((week) => week.status)).toEqual([
      'unmet',
      'met',
      'unmet',
      'open',
    ]);
    expect(performance).toMatchObject({
      done: 4,
      metWeeks: 1,
      partial: 1,
      unmetWeeks: 2,
    });
    expect(performance.rate).toBeCloseTo(33.33, 1);
    expect(performance.alternatives).toEqual([
      { alternativeId: 'run', count: 3, name: 'run' },
      { alternativeId: 'walk', count: 1, name: 'walk' },
    ]);
  });

  it('does not count a week too short to reach the frequency', () => {
    const performance = computeFlexiblePerformance({
      endDate: monday,
      recurrence: createRecurrenceFixture({
        schedule: [{ from: '2026-11-06', rule: createPlan() }],
      }),
      responses: [],
      startDate: '2026-11-01',
      today: tuesday,
    });

    expect(performance.weeks[0].status).toBe('not_counted');
    expect(performance.rate).toBeNull();
  });
});
