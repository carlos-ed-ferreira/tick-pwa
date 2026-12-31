import { afterEach, describe, expect, it } from 'vitest';
import {
  buildBuiltinAreaId,
  createGuestScope,
  type LocalDateString,
} from '@/lib/domain';
import {
  completeRecurrence,
  createChecklistItem,
  createRecurrence,
  db,
  openOrCreateDailyEntry,
  readDayOverview,
  readMonthOverview,
  readUpcomingTasks,
  setAreaEnabled,
  setRecurrenceResponse,
  toggleChecklistItemChecked,
} from '@/lib/db';
import { createPlan } from '../unit/flexible-fixtures';

const scope = createGuestScope('day-queries');
const workId = buildBuiltinAreaId(scope.id, 'work');
const personalId = buildBuiltinAreaId(scope.id, 'personal');
const today = '2026-11-10' as const;

async function addTask(
  date: LocalDateString,
  text: string,
  areaId: string | null,
  scheduledTime: string | null = null,
) {
  const entry = await openOrCreateDailyEntry({
    scope,
    date,
    timezone: 'America/Sao_Paulo',
  });

  return createChecklistItem({
    scope,
    dailyEntryId: entry.id,
    text,
    areaId,
    scheduledTime,
  });
}

const createRoutine = (rule: Parameters<typeof createRecurrence>[0]['rule']) =>
  createRecurrence({
    areaId: personalId,
    content: {
      text: 'Routine',
      bold: false,
      priority: false,
      categoryTagId: null,
      children: [],
    },
    rule,
    scope,
    today: '2026-11-08',
  });

const readDay = (filter: string, includeBusy = false) =>
  readDayOverview({ date: today, filter, includeBusy, scope, today });
const readMonth = (filter: string) =>
  readMonthOverview({
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    filter,
    scope,
  });

describe('day queries', () => {
  afterEach(async () => {
    await Promise.all(db.tables.map((table) => table.clear()));
  });

  it('shows the same numbers in the day and in the month', async () => {
    const work = await addTask(today, 'Work', workId, '10:00');
    await addTask(today, 'Personal', personalId, '12:00');
    await toggleChecklistItemChecked({ scope, itemId: work.id });

    for (const filter of ['all', workId, personalId]) {
      const day = await readDay(filter);
      const month = await readMonth(filter);

      expect(month.get(today)).toEqual(day.summary);
    }

    const day = await readDay(workId, true);

    expect(day.summary).toMatchObject({ completedCount: 1, itemCount: 1 });
    expect(day.busySlots).toEqual([{ start: '12:00', end: null }]);
    expect(JSON.stringify(day)).not.toContain('Personal');
  });

  it('hides a disabled area without losing its data', async () => {
    await addTask(today, 'Work', workId);
    await setAreaEnabled({ areaId: workId, enabled: false, scope });
    expect((await readDay('all')).tasks).toEqual([]);
    await setAreaEnabled({ areaId: workId, enabled: true, scope });
    expect((await readDay('all')).tasks).toHaveLength(1);
  });

  it('shares the record of routines between the day and Recorrentes', async () => {
    const fixed = await createRoutine({
      kind: 'interval',
      everyDays: 1,
      anchorDate: today,
    });
    const flexible = await createRoutine(createPlan({ alternatives: [] }));

    await setRecurrenceResponse({
      date: today,
      itemId: null,
      recurrenceId: fixed.id,
      scope,
      status: 'done',
      today,
    });
    await completeRecurrence({
      date: '2026-11-09',
      recurrenceId: flexible.id,
      scope,
      today,
    });

    const day = await readDay(personalId);

    expect(day.fixed).toHaveLength(1);
    expect(day.fixed[0]).toMatchObject({ status: 'done' });
    expect(day.flexible).toHaveLength(1);
    expect(day.flexible[0]).toMatchObject({
      state: 'pending',
      week: { done: 1, target: 3 },
    });
    await expect(db.checklistItems.count()).resolves.toBe(0);
  });

  it('lists the next tasks after the selected day', async () => {
    await addTask(today, 'Today', workId);
    await addTask('2026-11-12', 'Later', workId);
    await addTask('2026-11-11', 'Next', workId);
    await addTask('2026-11-11', 'Personal', personalId);
    await addTask('2026-12-20', 'Too far', workId);

    const upcoming = await readUpcomingTasks({
      after: today,
      filter: workId,
      scope,
      until: '2026-11-24',
    });

    expect(upcoming.map(({ item }) => item.text)).toEqual(['Next', 'Later']);
  });
});
