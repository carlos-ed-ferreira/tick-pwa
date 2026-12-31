import { describe, expect, it } from 'vitest';
import {
  buildBuiltinAreaId,
  buildDayOverview,
  buildMonthOverview,
  getUpcomingTasks,
  resolveAreas,
  selectTasks,
  type ChecklistItem,
  type DailyEntry,
  type Recurrence,
} from '@/lib/domain';
import {
  createPlan,
  createRecurrenceFixture,
  scope,
} from './flexible-fixtures';

const today = '2026-11-10' as const;
const workId = buildBuiltinAreaId(scope.id, 'work');
const personalId = buildBuiltinAreaId(scope.id, 'personal');
const areas = resolveAreas(scope.id, []);

function createItem(
  id: string,
  overrides: Partial<ChecklistItem> = {},
): ChecklistItem {
  return {
    ...createRecurrenceFixture(),
    id,
    dailyEntryId: 'today',
    parentId: null,
    text: id,
    scheduledTime: null,
    checked: false,
    ignored: false,
    markLevel: 0,
    bold: false,
    priority: false,
    collapsed: false,
    categoryTagId: null,
    sortRank: 'U',
    areaId: null,
    ...overrides,
  };
}

const items = [
  createItem('proposal', {
    areaId: workId,
    categoryTagId: 'clients',
    checked: true,
    scheduledTime: '10:00',
  }),
  createItem('scope', { areaId: null, parentId: 'proposal' }),
  createItem('meeting', { areaId: workId, scheduledTime: '14:00' }),
  createItem('call', { areaId: workId, scheduledTime: '14:00' }),
  createItem('school', { areaId: personalId, scheduledTime: '12:10' }),
  createItem('dentist', {
    areaId: personalId,
    categoryTagId: 'health',
    ignored: true,
    scheduledTime: '08:00',
  }),
  createItem('legacy'),
  createItem('deleted', { deletedAt: 'now' }),
];

const training = createRecurrenceFixture({
  areaId: personalId,
  schedule: [
    {
      from: null,
      rule: createPlan({
        timing: { kind: 'interval', start: '18:00', end: '19:00' },
      }),
    },
  ],
});
const vitamins: Recurrence = {
  ...createRecurrenceFixture(),
  id: 'vitamins',
  areaId: workId,
  schedule: [
    {
      from: null,
      rule: { kind: 'interval', everyDays: 1, anchorDate: today },
    },
  ],
};
const reading = createRecurrenceFixture({
  id: 'reading',
  areaId: personalId,
  schedule: [
    {
      from: null,
      rule: createPlan({ timing: { kind: 'exact', time: '21:00' } }),
    },
  ],
});
const routines = {
  adjustments: [],
  recurrences: [
    training,
    vitamins,
    reading,
    createRecurrenceFixture({ id: 'anytime', areaId: personalId }),
  ],
  responses: [],
};

function build(filter: string, overrides = {}) {
  return buildDayOverview({
    areas,
    date: today,
    filter,
    items,
    routines,
    today,
    ...overrides,
  });
}

const createEntry = (
  id: string,
  date: string,
  deletedAt: string | null = null,
) => ({ id, date, deletedAt }) as DailyEntry;

describe('day overview', () => {
  it('consolidates every area', () => {
    const overview = build('all', { includeBusy: true });

    expect(overview.tasks).toHaveLength(7);
    expect(overview.summary).toMatchObject({
      completedCount: 1,
      ignoredCount: 1,
      itemCount: 6,
    });
    expect(overview.fixed).toHaveLength(1);
    expect(overview.flexible).toHaveLength(3);
    expect(overview.busySlots).toEqual([]);
  });

  it('isolates one area and exposes other commitments only as time', () => {
    const overview = build(workId, { includeBusy: true });

    expect(overview.tasks.map((item) => item.id)).toEqual([
      'proposal',
      'scope',
      'meeting',
      'call',
    ]);
    expect(overview.flexible).toEqual([]);
    expect(overview.busySlots).toEqual([
      { start: '12:10', end: null },
      { start: '18:00', end: '19:00' },
      { start: '21:00', end: null },
    ]);
  });

  it('merges commitments at the same time and hides them by default', () => {
    expect(build(personalId, { includeBusy: true }).busySlots).toEqual([
      { start: '14:00', end: null },
    ]);
    expect(build(personalId).busySlots).toEqual([]);
  });

  it('filters by category from the root task', () => {
    const select = (categoryTagId: string | null) =>
      selectTasks({ areas, categoryTagId, filter: 'all', items }).map(
        (item) => item.id,
      );

    expect(select('clients')).toEqual(['proposal', 'scope']);
    expect(select(null)).toEqual(['meeting', 'call', 'school', 'legacy']);
  });

  it('summarizes the month per area with the same rules of the day', () => {
    const month = buildMonthOverview({
      areas,
      entries: [
        createEntry('today', today),
        createEntry('empty', '2026-11-11'),
        createEntry('removed', '2026-11-12', 'now'),
      ],
      filter: personalId,
      items: [...items, createItem('ghost', { dailyEntryId: 'removed' })],
    });

    expect([...month.keys()]).toEqual([today]);
    expect(month.get(today)).toEqual({
      ...build(personalId).summary,
      categoryTagIds: ['health'],
      categorySummaries: [],
    });
  });

  it('counts the categories of the visible tasks', () => {
    expect(build(workId).summary.categorySummaries).toEqual([
      { categoryTagId: 'clients', completedCount: 1, itemCount: 1 },
    ]);
  });

  it('lists the next open root tasks by date and time', () => {
    const upcoming = getUpcomingTasks({
      areas,
      entries: [
        createEntry('later', '2026-11-13'),
        createEntry('today', '2026-11-11'),
      ],
      filter: workId,
      items: [
        createItem('later', { areaId: workId, dailyEntryId: 'later' }),
        createItem('orphan', { areaId: workId, dailyEntryId: 'none' }),
        createItem('untimed', { areaId: workId }),
        ...items,
      ],
      limit: 3,
    });

    expect(upcoming.map(({ date, item }) => [date, item.id])).toEqual([
      ['2026-11-11', 'meeting'],
      ['2026-11-11', 'call'],
      ['2026-11-11', 'untimed'],
    ]);
  });
});
