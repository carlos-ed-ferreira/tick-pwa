import type { ChecklistItem, DailyEntry, LocalDateString } from '@/lib/domain';
import {
  createRankAfter,
  getRootItem,
  getSubtreeItems,
  sortByRank,
  summarizeDailyEntry,
} from '@/lib/domain';
import { createDeterministicDailyEntryId } from '@/lib/db/daily-entry-id';
import type { AccountStore, EntityChange } from './account-store';
import {
  buildEntity,
  changeEntity,
  requireEntities,
  softDelete,
  writeAtomically,
} from './account-store';
import {
  createCategoryResolver,
  readCatalog,
  readTimezone,
  requireArea,
  requireCategory,
  type Catalog,
} from './catalog';
import { applyCompletionStatus, type CompletionStatus } from './completion';
import { ToolInputError } from './tool-errors';
import { placeTreeInputs, type PlacedInput } from './tree-input';

export interface TaskInput {
  area_id?: string | null;
  bold?: boolean;
  category_id?: string | null;
  children?: TaskInput[];
  priority?: boolean;
  status?: CompletionStatus;
  text: string;
  time?: string | null;
}

export interface TaskPatch extends Partial<Omit<TaskInput, 'children'>> {
  id: string;
}

interface Day {
  changedIds: Set<string>;
  entry: DailyEntry;
  items: Map<string, ChecklistItem>;
}

export interface TaskResult {
  date: LocalDateString;
  tasks: ChecklistItem[];
}

function readItems(
  store: AccountStore,
  entryIds: readonly string[],
): Promise<ChecklistItem[]> {
  return store.list('checklistItem', {
    filters: [{ column: 'daily_entry_id', values: entryIds }],
  });
}

function toDay(entry: DailyEntry, items: readonly ChecklistItem[]): Day {
  return {
    changedIds: new Set(),
    entry,
    items: new Map(
      items
        .filter((item) => item.dailyEntryId === entry.id)
        .map((item) => [item.id, item]),
    ),
  };
}

async function openDay(
  store: AccountStore,
  date: LocalDateString,
): Promise<Day> {
  const [existing] = await store.list('dailyEntry', {
    filters: [{ column: 'date', values: [date] }],
    includeDeleted: true,
  });

  if (existing) {
    return toDay(
      { ...existing, deletedAt: null },
      await readItems(store, [existing.id]),
    );
  }

  const entry = buildEntity(
    store.scope,
    {
      date,
      timezone: await readTimezone(store),
      title: '',
      note: '',
      previewText: '',
      itemCount: 0,
      completedCount: 0,
      categoryTagIds: [],
      categorySummaries: [],
    },
    createDeterministicDailyEntryId(store.scope.id, date),
  );

  return toDay(entry, []);
}

async function readDaysOfTasks(
  store: AccountStore,
  taskIds: readonly string[],
): Promise<Map<string, Day>> {
  const tasks = await requireEntities(store, 'checklistItem', taskIds);
  const entryIds = [...new Set(tasks.map((task) => task.dailyEntryId))];
  const [entries, items] = await Promise.all([
    requireEntities(store, 'dailyEntry', entryIds),
    readItems(store, entryIds),
  ]);

  return new Map(entries.map((entry) => [entry.id, toDay(entry, items)]));
}

function findTask(
  days: ReadonlyMap<string, Day>,
  taskId: string,
): { day: Day; task: ChecklistItem } {
  for (const day of days.values()) {
    const task = day.items.get(taskId);

    if (task) {
      return { day, task };
    }
  }

  throw new ToolInputError(`Task ${taskId} is no longer available.`);
}

function putTask(day: Day, task: ChecklistItem): void {
  day.items.set(task.id, task);
  day.changedIds.add(task.id);
}

async function saveDays(
  store: AccountStore,
  days: readonly Day[],
  deletions: readonly EntityChange[] = [],
): Promise<TaskResult[]> {
  const changedDays = days.filter(
    (day) => day.changedIds.size > 0 || deletions.length > 0,
  );
  const entries = changedDays.map(({ entry, items }) =>
    changeEntity(store, 'dailyEntry', {
      ...entry,
      ...summarizeDailyEntry([...items.values()]),
    }),
  );
  const tasks = changedDays.flatMap(({ changedIds, items }) =>
    [...changedIds].flatMap((id) => {
      const task = items.get(id);

      return task ? [changeEntity(store, 'checklistItem', task)] : [];
    }),
  );

  await writeAtomically(store, [...entries, ...tasks, ...deletions]);

  return changedDays.map(({ changedIds, entry, items }) => ({
    date: entry.date,
    tasks: sortByRank(
      [...items.values()].filter(({ id }) => changedIds.has(id)),
    ),
  }));
}

function getLastRank(
  items: Iterable<ChecklistItem>,
  parentId: string | null,
): string | null {
  return (
    sortByRank([...items].filter((item) => item.parentId === parentId)).at(-1)
      ?.sortRank ?? null
  );
}

function getTreeAreaId(day: Day, task: ChecklistItem): string | null {
  return getRootItem(day.items, task).areaId ?? null;
}

function requireParent(day: Day, parentId: string): ChecklistItem {
  const parent = day.items.get(parentId);

  if (!parent) {
    throw new ToolInputError(
      `parent_id ${parentId} is not a task on ${day.entry.date}.`,
    );
  }

  return parent;
}

function resolveInputArea(
  catalog: Catalog,
  input: TaskInput,
  inheritedAreaId: string | null,
  isRoot: boolean,
): string | null {
  if (isRoot) {
    return requireArea(catalog, input.area_id ?? null);
  }

  if (input.area_id !== undefined) {
    throw new ToolInputError(
      'Subtasks inherit the area of their root task. Set area_id only on root tasks.',
    );
  }

  return inheritedAreaId;
}

function buildTask({
  areaId,
  catalog,
  day,
  placed: { id, input, parentId, sortRank },
  store,
}: {
  areaId: string | null;
  catalog: Catalog;
  day: Day;
  placed: PlacedInput<TaskInput>;
  store: AccountStore;
}): ChecklistItem {
  const { completed: checked, ...completion } = applyCompletionStatus(
    {},
    input.status ?? 'pending',
  );

  return buildEntity(
    store.scope,
    {
      ...completion,
      areaId,
      bold: input.bold ?? false,
      categoryTagId: requireCategory(
        catalog,
        input.category_id ?? null,
        'checklist_item',
        areaId,
      ),
      checked,
      collapsed: false,
      dailyEntryId: day.entry.id,
      parentId,
      priority: input.priority ?? false,
      scheduledTime: input.time ?? null,
      sortRank,
      text: input.text.trim(),
    },
    id,
  );
}

export async function createTasks(
  store: AccountStore,
  {
    date,
    parent_id: parentId = null,
    tasks,
  }: { date: LocalDateString; parent_id?: string | null; tasks: TaskInput[] },
): Promise<TaskResult[]> {
  const [catalog, day] = await Promise.all([
    readCatalog(store),
    openDay(store, date),
  ]);
  const parent = parentId ? requireParent(day, parentId) : null;
  const areaIds = new Map<string, string | null>(
    parent ? [[parent.id, getTreeAreaId(day, parent)]] : [],
  );

  if (parent?.collapsed) {
    putTask(day, { ...parent, collapsed: false });
  }

  for (const placed of placeTreeInputs(
    tasks,
    parentId,
    getLastRank(day.items.values(), parentId),
  )) {
    const { input } = placed;
    const areaId = resolveInputArea(
      catalog,
      input,
      areaIds.get(placed.parentId ?? '') ?? null,
      placed.parentId === null,
    );

    areaIds.set(placed.id, areaId);
    putTask(day, buildTask({ areaId, catalog, day, placed, store }));
  }

  return saveDays(store, [day]);
}

function moveTreeToArea(
  catalog: Catalog,
  day: Day,
  task: ChecklistItem,
  areaId: string | null,
): void {
  if (task.parentId !== null) {
    throw new ToolInputError(
      'Subtasks inherit the area of their root task. Change area_id on the root task.',
    );
  }

  const resolveCategory = createCategoryResolver(
    catalog,
    'checklist_item',
    requireArea(catalog, areaId),
  );

  for (const item of getSubtreeItems([...day.items.values()], task.id)) {
    putTask(day, {
      ...item,
      areaId,
      categoryTagId: resolveCategory(item.categoryTagId),
    });
  }
}

function applyTaskPatch(
  catalog: Catalog,
  day: Day,
  task: ChecklistItem,
  patch: TaskPatch,
): ChecklistItem {
  const { completed: checked, ...completion } = applyCompletionStatus(
    {
      completed: task.checked,
      ignored: task.ignored,
      markLevel: task.markLevel,
    },
    patch.status,
  );

  return {
    ...task,
    ...completion,
    bold: patch.bold ?? task.bold,
    categoryTagId:
      patch.category_id === undefined
        ? task.categoryTagId
        : requireCategory(
            catalog,
            patch.category_id,
            'checklist_item',
            getTreeAreaId(day, task),
          ),
    checked,
    priority: patch.priority ?? task.priority,
    scheduledTime: patch.time === undefined ? task.scheduledTime : patch.time,
    text: patch.text?.trim() ?? task.text,
  };
}

export async function updateTasks(
  store: AccountStore,
  patches: readonly TaskPatch[],
): Promise<TaskResult[]> {
  const [catalog, days] = await Promise.all([
    readCatalog(store),
    readDaysOfTasks(
      store,
      patches.map(({ id }) => id),
    ),
  ]);

  for (const patch of patches) {
    const { day, task } = findTask(days, patch.id);

    if (patch.area_id !== undefined) {
      moveTreeToArea(catalog, day, task, patch.area_id);
    }

    putTask(
      day,
      applyTaskPatch(catalog, day, day.items.get(task.id) ?? task, patch),
    );
  }

  return saveDays(store, [...days.values()]);
}

export async function moveTasks(
  store: AccountStore,
  { date, ids }: { date: LocalDateString; ids: string[] },
): Promise<TaskResult[]> {
  const [days, target] = await Promise.all([
    readDaysOfTasks(store, ids),
    openDay(store, date),
  ]);

  for (const id of new Set(ids)) {
    const { day, task } = findTask(days, id);

    if (task.parentId !== null) {
      throw new ToolInputError(
        `Task ${id} is a subtask. Move its root task instead.`,
      );
    }

    if (day.entry.id === target.entry.id) {
      throw new ToolInputError(`Task ${id} is already on ${date}.`);
    }

    const sortRank = createRankAfter({
      items: [...target.items.values()].filter((item) => !item.parentId),
    });

    for (const item of getSubtreeItems([...day.items.values()], id)) {
      day.items.delete(item.id);
      day.changedIds.add(item.id);
      putTask(target, {
        ...item,
        dailyEntryId: target.entry.id,
        sortRank: item.id === id ? sortRank : item.sortRank,
      });
    }
  }

  const results = await saveDays(store, [target, ...days.values()]);

  return results.filter(({ date: resultDate }) => resultDate === date);
}

export async function deleteTasks(
  store: AccountStore,
  ids: readonly string[],
): Promise<string[]> {
  const days = await readDaysOfTasks(store, ids);
  const deleted = new Map<string, ChecklistItem>();

  for (const id of ids) {
    if (deleted.has(id)) {
      continue;
    }

    const { day } = findTask(days, id);

    for (const item of getSubtreeItems([...day.items.values()], id)) {
      day.items.delete(item.id);
      deleted.set(item.id, item);
    }
  }

  await saveDays(
    store,
    [...days.values()],
    [...deleted.values()].map((item) =>
      softDelete(store, 'checklistItem', item),
    ),
  );

  return [...deleted.keys()];
}
