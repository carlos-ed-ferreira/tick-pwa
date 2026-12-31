import {
  buildRecurrenceAdjustmentId,
  buildRecurrenceResponseId,
  createGuestScope,
  type FlexibleRecurrencePlan,
  type LocalDateString,
  type Recurrence,
  type RecurrenceAdjustment,
  type RecurrenceAlternative,
  type RecurrenceResponse,
} from '@/lib/domain';

export const scope = createGuestScope('flexible');

const metadata = {
  scopeId: scope.id,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  deletedAt: null,
  syncStatus: 'local' as const,
  remoteRevision: null,
  clientUpdatedAt: '2026-11-01T00:00:00.000Z',
};

export function createAlternative(
  id: string,
  minutes: number,
  overrides: Partial<RecurrenceAlternative> = {},
): RecurrenceAlternative {
  return {
    id,
    name: id,
    measure: { target: minutes, unit: 'min' },
    children: [],
    ...overrides,
  };
}

export function createPlan(
  overrides: Partial<FlexibleRecurrencePlan> = {},
): FlexibleRecurrencePlan {
  return {
    kind: 'flexible',
    timesPerWeek: 3,
    preferredWeekdays: [2, 4, 6],
    timing: { kind: 'period', period: 'evening' },
    alternatives: [
      createAlternative('run', 30),
      createAlternative('walk', 20),
      createAlternative('home', 25),
    ],
    alternativeOrder: 'first',
    groupName: null,
    countLabel: null,
    ...overrides,
  };
}

export function createRecurrenceFixture(
  overrides: Partial<Recurrence> = {},
): Recurrence {
  return {
    ...metadata,
    id: 'training',
    text: 'Training',
    bold: false,
    priority: false,
    categoryTagId: null,
    children: [],
    measure: null,
    schedule: [{ from: null, rule: createPlan() }],
    contentHistory: [],
    ...overrides,
  };
}

export function createAdjustment(
  plannedDate: LocalDateString,
  overrides: Partial<RecurrenceAdjustment> = {},
): RecurrenceAdjustment {
  return {
    ...metadata,
    id: buildRecurrenceAdjustmentId({
      plannedDate,
      recurrenceId: 'training',
      scopeId: scope.id,
    }),
    recurrenceId: 'training',
    plannedDate,
    movedTo: null,
    alternativeId: null,
    timing: null,
    skipped: false,
    extra: false,
    ...overrides,
  };
}

export function createExecution(
  date: LocalDateString,
  overrides: Partial<RecurrenceResponse> = {},
): RecurrenceResponse {
  return {
    ...metadata,
    id: buildRecurrenceResponseId({
      date,
      itemId: overrides.itemId ?? null,
      recurrenceId: 'training',
      scopeId: scope.id,
    }),
    recurrenceId: 'training',
    date,
    itemId: null,
    status: 'done',
    quantity: null,
    execution: {
      plannedDate: date,
      alternative: createAlternative('run', 30),
      timing: { kind: 'none' },
    },
    ...overrides,
  };
}
