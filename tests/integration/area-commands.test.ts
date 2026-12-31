import { afterEach, describe, expect, it } from 'vitest';
import {
  buildBuiltinAreaId,
  createGuestScope,
  type LocalDateString,
} from '@/lib/domain';
import {
  applyChecklistTemplateToDateRange,
  assignCategoryTagArea,
  assignChecklistItemCategory,
  clearChecklistItemsFromDateRange,
  createArea,
  createCategoryTag,
  createChecklistChild,
  createChecklistItem,
  createRecurrence,
  db,
  duplicateChecklistItemToDate,
  getAreaBusySlotsEnabled,
  getAreaPreference,
  importCalendarDays,
  importRoutinePlan,
  indentChecklistItem,
  moveChecklistItemToParent,
  moveChecklistItemToTarget,
  moveChecklistItemsToDate,
  openOrCreateDailyEntry,
  outdentChecklistItem,
  readAreas,
  reorderArea,
  reorderCategoryTag,
  reorderChecklistItem,
  reorderChecklistItemsByScheduledTime,
  setAreaBusySlotsEnabled,
  setAreaEnabled,
  setAreaPreference,
  setChecklistItemsArea,
  setRecurrencesArea,
  updateArea,
} from '@/lib/db';
import { parseRoutinePlanPayload } from '@/lib/domain';
import { parseCalendarImportPayload } from '@/features/calendar/calendar-import-parser';

const scope = createGuestScope('area-commands');
const timezone = 'America/Sao_Paulo';
const workId = buildBuiltinAreaId(scope.id, 'work');
const personalId = buildBuiltinAreaId(scope.id, 'personal');
const studiesId = buildBuiltinAreaId(scope.id, 'studies');
const today = '2026-11-10' as const;
const tomorrow = '2026-11-11' as const;

const openDay = (date: LocalDateString = today) =>
  openOrCreateDailyEntry({ scope, date, timezone });

async function addTask(
  text: string,
  areaId: string | null = null,
  options = {},
) {
  const entry = await openDay();

  return createChecklistItem({
    scope,
    dailyEntryId: entry.id,
    text,
    areaId,
    ...options,
  });
}

const createTag = (
  name: string,
  areaId: string | null,
  surface: 'checklist_item' | 'recurrence' = 'checklist_item',
) => createCategoryTag({ scope, surface, name, colorHex: '#112233', areaId });

async function listTexts(date: LocalDateString = today) {
  const entry = await openDay(date);
  const items = await db.checklistItems
    .where('[scopeId+dailyEntryId]')
    .equals([scope.id, entry.id])
    .filter((item) => item.deletedAt === null)
    .toArray();

  return items
    .sort((left, right) => (left.sortRank < right.sortRank ? -1 : 1))
    .map((item) => item.text);
}

afterEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()));
});

describe('area commands', () => {
  it('stores a built-in area only after its first change', async () => {
    await expect(db.areas.count()).resolves.toBe(0);
    await setAreaEnabled({ areaId: studiesId, enabled: false, scope });
    await expect(db.areas.toArray()).resolves.toEqual([
      expect.objectContaining({
        id: studiesId,
        builtinKey: 'studies',
        enabled: false,
        syncStatus: 'local',
      }),
    ]);
    await setAreaEnabled({ areaId: studiesId, enabled: true, scope });
    await expect(db.areas.count()).resolves.toBe(1);
  });

  it('creates, renames and orders areas', async () => {
    const created = await createArea({ name: ' Igreja ', scope });

    expect(created).toMatchObject({
      ok: true,
      area: { name: 'Igreja', enabled: true },
    });
    await expect(createArea({ name: 'work', scope })).resolves.toEqual({
      ok: false,
      error: 'duplicate',
    });
    await expect(createArea({ name: 'Trabalho', scope })).resolves.toEqual({
      ok: false,
      error: 'duplicate',
    });

    const areaId = created.ok ? created.area.id : '';

    await updateArea({ areaId, name: 'Voluntariado', scope });
    await reorderArea({ areaId, direction: 'up', scope });
    await updateArea({ areaId: workId, name: 'Empresa', scope });

    const areas = await readAreas(scope);

    expect(areas.map((area) => area.name || area.builtinKey)).toEqual([
      'personal',
      'Empresa',
      'Voluntariado',
      'studies',
    ]);
    await updateArea({ areaId: workId, name: 'Trabalho', scope });
    expect((await readAreas(scope))[1].name).toBe('');
    await expect(
      updateArea({ areaId, name: '', scope }),
    ).resolves.toMatchObject({ error: 'required' });
    await expect(
      updateArea({ areaId: 'missing', name: 'X', scope }),
    ).resolves.toMatchObject({ error: 'not_found' });
    await expect(
      updateArea({ areaId, icon: 'shapes', scope }),
    ).resolves.toMatchObject({ ok: true });
  });
});

describe('tasks in areas', () => {
  it('transfers the whole tree and resolves its categories', async () => {
    const shared = await createTag('GERAL', null);
    const workTag = await createTag('SAÚDE', workId);
    const personalTag = await createTag('SAÚDE', personalId);
    const onlyWork = await createTag('CLIENTES', workId);
    const root = await addTask('Root', workId);
    const target = { scope, dailyEntryId: root.dailyEntryId };
    const [first, second, third] = [
      await createChecklistChild({
        ...target,
        parentItemId: root.id,
        text: '1',
      }),
      await createChecklistChild({
        ...target,
        parentItemId: root.id,
        text: '2',
      }),
      await createChecklistChild({
        ...target,
        parentItemId: root.id,
        text: '3',
      }),
    ];
    const assign = (itemId: string, categoryTagId: string) =>
      assignChecklistItemCategory({ scope, itemId, categoryTagId });

    expect(first.areaId).toBe(workId);
    await assign(root.id, workTag.id);
    await assign(first.id, shared.id);
    await assign(second.id, onlyWork.id);
    await assign(third.id, personalTag.id);
    expect((await db.checklistItems.get(third.id))?.categoryTagId).toBeNull();

    await expect(
      setChecklistItemsArea({
        areaId: personalId,
        itemIds: [first.id, root.id, 'missing'],
        scope,
      }),
    ).resolves.toEqual({ clearedCategories: 1, moved: 1 });

    const read = (id: string) => db.checklistItems.get(id);

    await expect(read(root.id)).resolves.toMatchObject({
      areaId: personalId,
      categoryTagId: personalTag.id,
    });
    await expect(read(first.id)).resolves.toMatchObject({
      areaId: personalId,
      categoryTagId: shared.id,
      parentId: root.id,
    });
    await expect(read(second.id)).resolves.toMatchObject({
      areaId: personalId,
      categoryTagId: null,
    });
    expect((await openDay()).categoryTagIds.sort()).toEqual(
      [personalTag.id, shared.id].sort(),
    );
  });

  it('follows the area of the new parent', async () => {
    const parent = await addTask('Parent', workId);
    const moved = await addTask('Moved', personalId);
    const areaOf = async (id: string) =>
      (await db.checklistItems.get(id))?.areaId;

    await moveChecklistItemToParent({
      scope,
      itemId: moved.id,
      parentItemId: parent.id,
    });
    await expect(areaOf(moved.id)).resolves.toBe(workId);
    await outdentChecklistItem({ scope, itemId: moved.id });
    await expect(areaOf(moved.id)).resolves.toBe(workId);

    const other = await addTask('Other', personalId);
    const child = await createChecklistChild({
      scope,
      dailyEntryId: parent.dailyEntryId,
      parentItemId: parent.id,
      text: 'Child',
    });

    await moveChecklistItemToTarget({
      scope,
      itemId: other.id,
      targetItemId: child.id,
      placement: 'before',
    });
    await expect(areaOf(other.id)).resolves.toBe(workId);
  });

  it('indents and reorders only among the visible tasks', async () => {
    const work = await addTask('Work 1', workId);
    await addTask('Personal', personalId);
    const second = await addTask('Work 2', workId);

    await reorderChecklistItem({
      scope,
      itemId: second.id,
      direction: 'up',
      area: workId,
    });
    await expect(listTexts()).resolves.toEqual([
      'Work 2',
      'Work 1',
      'Personal',
    ]);
    await indentChecklistItem({ scope, itemId: work.id, area: workId });
    expect((await db.checklistItems.get(work.id))?.parentId).toBe(second.id);
  });

  it('sorts by time without moving the tasks of other areas', async () => {
    await addTask('W late', workId, { scheduledTime: '18:00' });
    await addTask('P', personalId, { scheduledTime: '09:00' });
    await addTask('W early', workId, { scheduledTime: '08:00' });

    const { id } = await openDay();

    await reorderChecklistItemsByScheduledTime({
      scope,
      dailyEntryId: id,
      area: workId,
    });
    await expect(listTexts()).resolves.toEqual(['W early', 'P', 'W late']);
  });

  it('limits bulk operations to the visible area', async () => {
    await addTask('Work', workId);
    const personal = await addTask('Personal', personalId);
    const hidden = await addTask('Study', studiesId);
    const { id } = await openDay();

    await setAreaEnabled({ areaId: studiesId, enabled: false, scope });
    await duplicateChecklistItemToDate({
      scope,
      itemId: personal.id,
      targetDate: '2026-11-12',
      timezone,
    });
    expect(
      (await db.checklistItems.toArray()).filter(
        (item) => item.areaId === personalId,
      ),
    ).toHaveLength(2);
    await moveChecklistItemsToDate({
      scope,
      sourceDailyEntryId: id,
      targetDate: tomorrow,
      timezone,
      area: workId,
    });
    await expect(listTexts()).resolves.toEqual(['Personal', 'Study']);
    await expect(listTexts(tomorrow)).resolves.toEqual(['Work']);
    await clearChecklistItemsFromDateRange({
      scope,
      startDate: today,
      endDate: today,
      selectedWeekdays: [0, 1, 2, 3, 4, 5, 6],
      area: 'all',
    });
    await expect(listTexts()).resolves.toEqual(['Study']);
    expect((await db.checklistItems.get(hidden.id))?.areaId).toBe(studiesId);
  });

  it('applies a template to the chosen area', async () => {
    const tag = await createTag('CLIENTES', workId);
    const base = {
      parentId: null,
      checked: false,
      markLevel: 0,
      ignored: false,
      bold: false,
      priority: false,
      collapsed: false,
      categoryTagId: tag.id,
    };

    await applyChecklistTemplateToDateRange({
      areaId: workId,
      scope,
      startDate: today,
      endDate: today,
      selectedWeekdays: [2],
      templateItems: [
        { ...base, id: 'a', text: 'Work', sortRank: 'A' },
        { ...base, id: 'b', text: 'Home', sortRank: 'B', areaId: personalId },
      ],
      timezone,
    });

    const items = await db.checklistItems.toArray();

    expect(items.find((item) => item.text === 'Work')).toMatchObject({
      areaId: workId,
      categoryTagId: tag.id,
    });
    expect(items.find((item) => item.text === 'Home')).toMatchObject({
      areaId: personalId,
      categoryTagId: null,
    });
  });
});

describe('categories in areas', () => {
  it('brings unassigned tasks along and keeps the ones already placed', async () => {
    const tag = await createTag('SAÚDE', null);
    const free = await addTask('Free');
    const placed = await addTask('Placed', workId);

    for (const itemId of [free.id, placed.id]) {
      await assignChecklistItemCategory({
        scope,
        itemId,
        categoryTagId: tag.id,
      });
    }

    await expect(
      assignCategoryTagArea({
        areaId: personalId,
        categoryTagId: tag.id,
        scope,
      }),
    ).resolves.toBe(true);
    await expect(db.checklistItems.get(free.id)).resolves.toMatchObject({
      areaId: personalId,
      categoryTagId: tag.id,
    });
    await expect(db.checklistItems.get(placed.id)).resolves.toMatchObject({
      areaId: workId,
      categoryTagId: null,
    });
    await expect(
      assignCategoryTagArea({
        areaId: null,
        categoryTagId: 'missing',
        scope,
      }),
    ).resolves.toBe(false);
  });

  it('orders categories inside their own area', async () => {
    const first = await createTag('A', workId);
    await createTag('B', personalId);
    const last = await createTag('C', workId);

    await reorderCategoryTag({
      scope,
      categoryTagId: last.id,
      direction: 'up',
    });

    const position = async (id: string) =>
      (await db.categoryTags.get(id))?.position ?? '';

    expect((await position(last.id)) < (await position(first.id))).toBe(true);
  });

  it('moves recurring activities with their categories', async () => {
    const workTag = await createTag('SAÚDE', workId, 'recurrence');
    const personalTag = await createTag('SAÚDE', personalId, 'recurrence');
    const freeTag = await createTag('CASA', null, 'recurrence');
    const create = (categoryTagId: string, areaId: string | null) =>
      createRecurrence({
        areaId,
        content: {
          text: 'Water',
          bold: false,
          priority: false,
          categoryTagId,
          children: [],
        },
        rule: { kind: 'monthly_last_day' },
        scope,
      });
    const recurrence = await create(workTag.id, workId);
    const free = await create(freeTag.id, null);
    const rejected = await create(workTag.id, personalId);

    expect(rejected.categoryTagId).toBeNull();
    await expect(
      setRecurrencesArea({
        areaId: personalId,
        recurrenceIds: [recurrence.id, recurrence.id],
        scope,
      }),
    ).resolves.toEqual({ clearedCategories: 0, moved: 1 });
    await expect(db.recurrences.get(recurrence.id)).resolves.toMatchObject({
      areaId: personalId,
      categoryTagId: personalTag.id,
    });
    await assignCategoryTagArea({
      areaId: workId,
      categoryTagId: freeTag.id,
      scope,
    });
    await expect(db.recurrences.get(free.id)).resolves.toMatchObject({
      areaId: workId,
      categoryTagId: freeTag.id,
    });
  });
});

describe('area preferences', () => {
  it('inherits the general preference until the area has its own', async () => {
    const read = (areaId: string | null) =>
      getAreaPreference<string>('checklistViewMode', areaId, scope);

    await setAreaPreference({
      areaId: null,
      baseKey: 'checklistViewMode',
      scope,
      value: 'tabs',
    });
    await expect(read(workId)).resolves.toBe('tabs');
    await setAreaPreference({
      areaId: workId,
      baseKey: 'checklistViewMode',
      scope,
      value: 'list',
    });
    await expect(read(workId)).resolves.toBe('list');
    await expect(read(null)).resolves.toBe('tabs');
    await expect(getAreaBusySlotsEnabled(workId, scope)).resolves.toBe(false);
    await setAreaBusySlotsEnabled({ areaId: workId, enabled: true, scope });
    await expect(getAreaBusySlotsEnabled(workId, scope)).resolves.toBe(true);
    await expect(getAreaBusySlotsEnabled(personalId, scope)).resolves.toBe(
      false,
    );
  });
});

describe('imports in areas', () => {
  it('imports tasks into named areas and reports the unknown ones', async () => {
    const tag = await createTag('SAÚDE', null);
    const category = { name: 'saúde', color: '#112233' };
    const parsed = parseCalendarImportPayload(
      JSON.stringify({
        area: 'Trabalho',
        days: [
          {
            date: today,
            items: [
              { text: 'Default', category: { name: 'NOVA', color: '#445566' } },
              {
                text: 'Home',
                area: 'personal',
                category,
                children: [{ text: 'Sub' }],
              },
              { text: 'Unknown', area: 'Igreja' },
            ],
          },
        ],
      }),
    );

    if (!parsed.ok) {
      throw new Error('invalid payload');
    }

    await expect(
      importCalendarDays({
        areaId: studiesId,
        days: parsed.days,
        scope,
        timezone,
      }),
    ).resolves.toEqual({
      createdCategoryCount: 1,
      dates: [today],
      itemCount: 4,
      unresolvedAreaNames: ['Igreja'],
    });

    const items = await db.checklistItems.toArray();
    const areaOf = (text: string) =>
      items.find((item) => item.text === text)?.areaId;

    expect(areaOf('Default')).toBe(workId);
    expect(areaOf('Home')).toBe(personalId);
    expect(areaOf('Sub')).toBe(personalId);
    expect(areaOf('Unknown')).toBe(studiesId);
    expect(items.find((item) => item.text === 'Home')?.categoryTagId).toBe(
      tag.id,
    );
  });

  it('rejects an invalid area in the task payload', () => {
    const parse = (payload: object) =>
      parseCalendarImportPayload(JSON.stringify(payload));

    expect(
      parse({
        area: 1,
        days: [
          {
            area: '',
            date: today,
            items: [
              { text: 'A', area: 2, children: [{ text: 'B', area: 'Work' }] },
            ],
          },
        ],
      }),
    ).toEqual({
      ok: false,
      errors: [
        { code: 'invalidArea', path: 'area' },
        { code: 'invalidArea', path: 'days[0].area' },
        { code: 'invalidArea', path: 'days[0].items[0].area' },
        { code: 'invalidArea', path: 'days[0].items[0].children[0].area' },
      ],
    });
  });

  it('imports a routine plan once when asked to skip duplicates', async () => {
    const category = { name: 'Saúde', color: '#112233' };
    const parsed = parseRoutinePlanPayload(
      JSON.stringify({
        type: 'tick.routine-plan',
        version: 1,
        area: 'Pessoal',
        routines: [
          { name: 'Treino', timesPerWeek: 3, category },
          { name: 'Almoço', timesPerWeek: 7, category },
        ],
      }),
    );

    if (!parsed.ok) {
      throw new Error('invalid payload');
    }

    const run = () =>
      importRoutinePlan({
        plan: parsed.plan,
        scope,
        skipExisting: true,
        today,
      });

    await expect(run()).resolves.toMatchObject({
      createdCategoryCount: 1,
      createdRecurrenceIds: [expect.any(String), expect.any(String)],
      skippedCount: 0,
      unresolvedAreaNames: [],
    });
    await expect(run()).resolves.toMatchObject({
      createdCategoryCount: 0,
      createdRecurrenceIds: [],
      skippedCount: 2,
    });

    const recurrences = await db.recurrences.toArray();

    expect(recurrences).toHaveLength(2);
    expect(
      recurrences.every(
        (recurrence) =>
          recurrence.areaId === personalId &&
          recurrence.categoryTagId !== null &&
          recurrence.schedule[0].from === today,
      ),
    ).toBe(true);
  });

  it('writes nothing when a routine of the plan is invalid', async () => {
    const parsed = parseRoutinePlanPayload(
      JSON.stringify({
        type: 'tick.routine-plan',
        version: 1,
        routines: [
          { name: 'A', timesPerWeek: 3 },
          { name: 'B', timesPerWeek: 3 },
        ],
      }),
    );

    if (!parsed.ok) {
      throw new Error('invalid payload');
    }

    parsed.plan.routines[1].plan.timesPerWeek = 9;
    await expect(
      importRoutinePlan({ plan: parsed.plan, scope, today }),
    ).rejects.toThrow('invalid_recurrence_plan');
    await expect(db.recurrences.count()).resolves.toBe(0);
  });
});
