import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUserScope } from '@/lib/domain';
import { createTickMcpServer, tickTools } from '@/lib/mcp/server';
import {
  createMemoryAccountStore,
  type MemoryAccountStore,
} from '../support/memory-account-store';

const scope = createUserScope('00000000-0000-0000-0000-0000000000a1');

interface TreeView {
  category_id: string | null;
  children?: TreeView[];
  date?: string | null;
  id: string;
  status: string;
  text: string;
  time?: string | null;
}

let client: Client;
let store: MemoryAccountStore;

async function callRaw(name: string, input: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: input });
  const [content] = result.content as { text: string }[];

  return { isError: Boolean(result.isError), text: content.text };
}

async function call<TResult>(
  name: string,
  input: Record<string, unknown> = {},
): Promise<TResult> {
  const { isError, text } = await callRaw(name, input);

  expect(isError, text).toBe(false);

  return JSON.parse(text) as TResult;
}

async function callFailing(name: string, input: Record<string, unknown>) {
  const writes = store.batches.length;
  const { isError, text } = await callRaw(name, input);

  expect(isError, text).toBe(true);
  expect(store.batches).toHaveLength(writes);

  return text;
}

async function createTasks(
  date: string,
  tasks: Record<string, unknown>[],
  parentId?: string,
) {
  const { days } = await call<{ days: { tasks: TreeView[] }[] }>(
    'create_tasks',
    { date, parent_id: parentId, tasks },
  );

  return days[0].tasks;
}

async function listDay(date: string) {
  const { days } = await call<{ days: { tasks: TreeView[] }[] }>('list_tasks', {
    start_date: date,
  });

  return days[0]?.tasks ?? [];
}

async function readEntry(date: string) {
  const [entry] = await store.list('dailyEntry', {
    filters: [{ column: 'date', values: [date] }],
  });

  return entry;
}

function createCategory(kind: string, name = 'Saúde', areaId?: string) {
  return call<{ id: string }>('create_category', {
    area_id: areaId,
    color: '#34D399',
    kind,
    name,
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-16T15:00:00Z'), toFake: ['Date'] });
  store = createMemoryAccountStore(scope);
  client = new Client({ name: 'test', version: '1.0.0' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await createTickMcpServer(store).connect(serverTransport);
  await client.connect(clientTransport);
});

afterEach(async () => {
  await client.close();
  vi.useRealTimers();
});

describe('tool catalog', () => {
  it('publishes every tool and marks reads and deletions', async () => {
    const { tools } = await client.listTools();

    expect(tools).toHaveLength(tickTools.length);
    for (const { annotations, name } of tools) {
      expect(annotations?.readOnlyHint, name).toBe(
        /^(?:get|list|search)_/u.test(name),
      );
      if (name.startsWith('delete_')) {
        expect(annotations?.destructiveHint, name).toBe(true);
      }
    }
  });

  it('describes nested tasks in the published schema', async () => {
    const { tools } = await client.listTools();
    const schema = JSON.stringify(
      tools.find(({ name }) => name === 'create_tasks')?.inputSchema,
    );

    expect(schema).toContain('"children"');
    expect(schema).toContain('"time"');
  });
});

describe('tasks', () => {
  it('creates a tree with an updated day summary and local metadata', async () => {
    const category = await createCategory('checklist_item');
    const [task, second] = await createTasks('2026-12-16', [
      {
        text: '  Comprar pão  ',
        time: '08:30',
        category_id: category.id,
        children: [{ text: 'Integral', status: 'done' }],
      },
      { text: 'Ligar' },
    ]);

    expect(task).toMatchObject({
      text: 'Comprar pão',
      time: '08:30',
      status: 'pending',
      children: [{ text: 'Integral', status: 'done' }],
    });
    expect(second.text).toBe('Ligar');
    expect(await readEntry('2026-12-16')).toMatchObject({
      id: `daily:${scope.id}:2026-12-16`,
      timezone: 'America/Sao_Paulo',
      itemCount: 3,
      completedCount: 1,
      categoryTagIds: [category.id],
    });
    expect(store.batches.at(-1)?.[0].entityType).toBe('dailyEntry');
  });

  it('adds subtasks at the end of an existing task', async () => {
    const [task] = await createTasks('2026-12-16', [
      { text: 'Viagem', children: [{ text: 'Mala' }] },
    ]);
    await createTasks('2026-12-16', [{ text: 'Passagem' }], task.id);

    const [listed] = await listDay('2026-12-16');
    expect(listed.children?.map(({ text }) => text)).toEqual([
      'Mala',
      'Passagem',
    ]);
  });

  it('updates only the fields sent and preserves the mark level', async () => {
    const [task] = await createTasks('2026-12-16', [
      { text: 'Estudar', time: '10:00', status: 'done' },
    ]);
    const stored = store.get('checklistItem', task.id);
    await store.write([
      {
        entity: { ...stored!, markLevel: 3 } as never,
        entityType: 'checklistItem',
      },
    ]);

    await call('update_tasks', { tasks: [{ id: task.id, priority: true }] });
    expect(store.get('checklistItem', task.id)).toMatchObject({
      checked: true,
      markLevel: 3,
      priority: true,
      scheduledTime: '10:00',
      text: 'Estudar',
    });

    await call('update_tasks', {
      tasks: [{ id: task.id, status: 'pending', time: null }],
    });
    expect(store.get('checklistItem', task.id)).toMatchObject({
      checked: false,
      markLevel: 0,
      scheduledTime: null,
    });
    expect((await readEntry('2026-12-16')).completedCount).toBe(0);
  });

  it('moves a tree and recalculates both days', async () => {
    const [task] = await createTasks('2026-12-16', [
      { text: 'Relatório', children: [{ text: 'Rascunho' }] },
    ]);
    await call('move_tasks', { ids: [task.id], date: '2026-12-17' });

    expect(await listDay('2026-12-16')).toEqual([]);
    expect(await listDay('2026-12-17')).toMatchObject([
      { text: 'Relatório', children: [{ text: 'Rascunho' }] },
    ]);
    expect((await readEntry('2026-12-16')).itemCount).toBe(0);
    expect((await readEntry('2026-12-17')).itemCount).toBe(2);
  });

  it('soft deletes the whole tree and keeps the records', async () => {
    const [task] = await createTasks('2026-12-16', [
      { text: 'Antiga', children: [{ text: 'Filha' }] },
    ]);
    const { deleted_ids: ids } = await call<{ deleted_ids: string[] }>(
      'delete_tasks',
      { ids: [task.id] },
    );

    expect(ids).toHaveLength(2);
    for (const id of ids) {
      expect(store.get('checklistItem', id)?.deletedAt).toEqual(
        expect.any(String),
      );
    }
    expect(await listDay('2026-12-16')).toEqual([]);
    expect((await readEntry('2026-12-16')).itemCount).toBe(0);
  });

  it('keeps one area for the whole tree', async () => {
    const area = await call<{ id: string }>('create_area', { name: 'Casa' });
    const category = await createCategory('checklist_item', 'Obra', area.id);
    const [task] = await createTasks('2026-12-16', [
      {
        text: 'Reforma',
        area_id: area.id,
        children: [{ text: 'Tinta', category_id: category.id }],
      },
    ]);
    const childId = task.children![0].id;
    expect(store.get('checklistItem', childId)?.areaId).toBe(area.id);

    await call('update_tasks', { tasks: [{ id: task.id, area_id: null }] });
    expect(store.get('checklistItem', childId)).toMatchObject({
      areaId: null,
      categoryTagId: null,
    });
    await callFailing('update_tasks', {
      tasks: [{ id: childId, area_id: area.id }],
    });
  });

  it('finds tasks without knowing the date', async () => {
    await createTasks('2026-11-02', [{ text: 'Renovar passaporte' }]);

    await expect(
      call('search_tasks', { query: 'PASSAPORTE' }),
    ).resolves.toMatchObject({
      tasks: [{ text: 'Renovar passaporte', date: '2026-11-02' }],
    });
  });

  it.each([
    ['create_tasks', { date: '2026-02-30', tasks: [{ text: 'x' }] }],
    ['create_tasks', { date: '2026-12-16', tasks: [{ text: '   ' }] }],
    [
      'create_tasks',
      { date: '2026-12-16', tasks: [{ text: 'x', time: '25:00' }] },
    ],
    [
      'create_tasks',
      { date: '2026-12-16', parent_id: 'no', tasks: [{ text: 'x' }] },
    ],
    [
      'create_tasks',
      { date: '2026-12-16', tasks: [{ text: 'x', area_id: 'no' }] },
    ],
    [
      'create_tasks',
      { date: '2026-12-16', tasks: [{ text: 'x', category_id: 'no' }] },
    ],
    ['update_tasks', { tasks: [{ id: 'no', text: 'x' }] }],
    ['delete_tasks', { ids: ['no'] }],
    ['list_tasks', { start_date: '2026-01-01', end_date: '2026-12-31' }],
    ['list_tasks', { start_date: '2026-01-02', end_date: '2026-01-01' }],
  ])('rejects invalid input without saving: %s %j', async (name, input) => {
    await callFailing(name, input);
  });

  it('refuses a request above the atomic limit without saving part of it', async () => {
    const children = Array.from({ length: 60 }, (_, index) => ({
      text: `Item ${index}`,
    }));

    await expect(
      callFailing('create_tasks', {
        date: '2026-12-16',
        tasks: [
          { text: 'A', children },
          { text: 'B', children },
        ],
      }),
    ).resolves.toContain('Nothing was saved');
  });

  it('repeats the operation on fresh data after a concurrent change', async () => {
    store.failNextWrites(2);
    await createTasks('2026-12-16', [{ text: 'Uma vez' }]);
    expect(await listDay('2026-12-16')).toHaveLength(1);

    store.failNextWrites(3);
    await expect(
      callFailing('create_tasks', {
        date: '2026-12-16',
        tasks: [{ text: 'Conflito' }],
      }),
    ).resolves.toContain('Read it again');
  });

  it('hides unexpected failures from the client', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(store, 'list').mockRejectedValue(
      Object.assign(new Error('secret content'), { code: 'XX000' }),
    );

    const { isError, text } = await callRaw('list_goals');
    expect(isError).toBe(true);
    expect(text).not.toContain('secret content');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret content');
    log.mockRestore();
  });
});

describe('goals', () => {
  it('creates, completes, reopens and soft deletes a goal with its steps', async () => {
    const goal = await call<{ id: string; steps: TreeView[]; title: string }>(
      'create_goal',
      {
        title: 'Aprender violão',
        due_date: '2027-06-30',
        steps: [{ text: 'Acordes', children: [{ text: 'Sol' }] }],
      },
    );
    expect(goal.title).toBe('APRENDER VIOLÃO');

    await call('update_goal', { id: goal.id, completed: true });
    await expect(call('list_goals')).resolves.toMatchObject({ goals: [] });
    await call('update_goal', { id: goal.id, completed: false });
    await expect(call('list_goals')).resolves.toMatchObject({
      goals: [
        {
          due_date: '2027-06-30',
          steps: [{ text: 'Acordes', children: [{ text: 'Sol' }] }],
        },
      ],
    });

    await call('delete_goal', { id: goal.id });
    expect(store.get('goal', goal.id)?.deletedAt).toEqual(expect.any(String));
    expect(store.get('goalStep', goal.steps[0].id)?.deletedAt).toEqual(
      expect.any(String),
    );
  });

  it('adds, changes and removes steps', async () => {
    const category = await createCategory('goal_step');
    const { id } = await call<{ id: string }>('create_goal', { title: 'Meta' });
    const { steps } = await call<{ steps: TreeView[] }>('create_goal_steps', {
      goal_id: id,
      steps: [{ text: 'Um' }, { text: 'Dois', children: [{ text: 'Neto' }] }],
    });
    await call('update_goal_steps', {
      steps: [
        {
          id: steps[0].id,
          category_id: category.id,
          date: '2026-12-20',
          status: 'done',
        },
      ],
    });
    expect(store.get('goalStep', steps[0].id)).toMatchObject({
      categoryTagId: category.id,
      completed: true,
      scheduledDate: '2026-12-20',
    });

    await call('create_goal_steps', {
      goal_id: id,
      parent_id: steps[0].id,
      steps: [{ text: 'Filho' }],
    });
    await callFailing('create_goal_steps', {
      goal_id: id,
      parent_id: 'no',
      steps: [{ text: 'x' }],
    });
    await call('delete_goal_steps', { ids: [steps[1].id] });
    await expect(call('list_goals')).resolves.toMatchObject({
      goals: [{ steps: [{ text: 'Um', children: [{ text: 'Filho' }] }] }],
    });
  });

  it('removes a group left empty and keeps goals of a deleted group', async () => {
    const first = await call<{ id: string }>('create_goal_group', {
      title: 'Música',
    });
    const second = await call<{ id: string }>('create_goal_group', {
      title: 'Saúde',
    });
    const goal = await call<{ id: string }>('create_goal', {
      title: 'Meta',
      group_id: first.id,
    });

    await call('update_goal', { id: goal.id, group_id: second.id });
    expect(store.get('goalGroup', first.id)?.deletedAt).toEqual(
      expect.any(String),
    );

    await call('update_goal_group', { id: second.id, title: 'Corpo' });
    expect(store.get('goalGroup', second.id)?.title).toBe('CORPO');
    await call('delete_goal_group', { id: second.id });
    expect(store.get('goal', goal.id)).toMatchObject({
      deletedAt: null,
      groupId: null,
    });
  });
});

describe('categories and areas', () => {
  it.each([
    ['checklist_item', 'checklistItem'],
    ['goal', 'goal'],
    ['goal_group', 'goalGroup'],
    ['goal_step', 'goalStep'],
    ['recurrence', 'recurrence'],
  ] as const)(
    'deletes a %s category and keeps the records',
    async (kind, entityType) => {
      const { id } = await createCategory(kind);
      const ids = {
        checklist_item: async () =>
          (await createTasks('2026-12-16', [{ text: 'x', category_id: id }]))[0]
            .id,
        goal: async () =>
          (await call<TreeView>('create_goal', { title: 'x', category_id: id }))
            .id,
        goal_group: async () =>
          (
            await call<TreeView>('create_goal_group', {
              title: 'x',
              category_id: id,
            })
          ).id,
        goal_step: async () =>
          (
            await call<{ steps: TreeView[] }>('create_goal', {
              title: 'x',
              steps: [{ text: 'x', category_id: id }],
            })
          ).steps[0].id,
        recurrence: async () =>
          (
            await call<TreeView>('create_recurrence', {
              text: 'x',
              category_id: id,
              rule: { kind: 'monthly_last_day' },
            })
          ).id,
      };
      const recordId = await ids[kind]();

      expect(store.get(entityType, recordId)?.categoryTagId).toBe(id);
      await call('delete_category', { id });
      expect(store.get(entityType, recordId)).toMatchObject({
        categoryTagId: null,
        deletedAt: null,
      });
      expect(store.get('categoryTag', id)?.deletedAt).toEqual(
        expect.any(String),
      );
    },
  );

  it('renames and hides areas, including built-in ones', async () => {
    const overview = await call<{
      areas: { id: string; name: string }[];
      today: string;
    }>('get_overview');
    expect(overview.today).toBe('2026-12-16');
    expect(overview.areas.map(({ name }) => name)).toEqual([
      'Pessoal',
      'Trabalho',
      'Estudos',
    ]);

    const [personal] = overview.areas;
    await call('update_area', { id: personal.id, name: 'Eu', enabled: false });
    expect(store.get('area', personal.id)).toMatchObject({
      enabled: false,
      name: 'Eu',
    });
    await callFailing('create_area', { name: 'Trabalho' });
    await callFailing('update_area', { id: 'no', enabled: false });
  });

  it('renames a category and rejects one of another kind', async () => {
    const { id } = await createCategory('goal');
    await call('update_category', { id, name: 'Foco', color: '#112233' });
    expect(store.get('categoryTag', id)).toMatchObject({
      colorHex: '#112233',
      name: 'Foco',
    });
    await callFailing('create_tasks', {
      date: '2026-12-16',
      tasks: [{ text: 'x', category_id: id }],
    });
  });
});

describe('recurring activities', () => {
  const daily = {
    kind: 'interval',
    everyDays: 1,
    anchorDate: '2026-12-01',
  };

  function record(id: string, input: Record<string, unknown> = {}) {
    return { date: '2026-12-16', id, status: 'done', ...input };
  }

  it('records, lists and clears a measured activity', async () => {
    const { id } = await call<{ id: string }>('create_recurrence', {
      text: 'Ler',
      rule: daily,
      measure: { target: 20, unit: 'páginas' },
    });

    await expect(
      call('record_recurrence', record(id, { quantity: 5 })),
    ).resolves.toMatchObject({ quantity: 5, status: 'not_done' });
    await expect(call('record_recurrence', record(id))).resolves.toMatchObject({
      quantity: 20,
      status: 'done',
    });
    await expect(
      call('list_recurrence_days', { start_date: '2026-12-16' }),
    ).resolves.toMatchObject({
      days: [{ fixed: [{ recurrence_id: id, quantity: 20, status: 'done' }] }],
    });

    await call('record_recurrence', record(id, { status: 'clear' }));
    await expect(
      call('list_recurrence_days', { start_date: '2026-12-16' }),
    ).resolves.toMatchObject({ days: [{ fixed: [{ status: 'pending' }] }] });
    await callFailing('record_recurrence', record(id, { status: 'not_done' }));
    await callFailing('record_recurrence', record(id, { date: '2026-12-17' }));
    await callFailing('record_recurrence', record(id, { item_id: 'no' }));
  });

  it('records a flexible activity with the chosen alternative', async () => {
    const { id, rule } = await call<{
      id: string;
      rule: { alternatives: { id: string }[] };
    }>('create_recurrence', {
      text: 'Treino',
      rule: {
        kind: 'flexible',
        timesPerWeek: 3,
        preferredWeekdays: [3],
        alternatives: [
          { name: 'Corrida', measure: { target: 30, unit: 'min' } },
          { name: 'Casa', items: [{ text: 'Flexões' }] },
        ],
      },
    });
    await call(
      'record_recurrence',
      record(id, { alternative_id: rule.alternatives[1].id }),
    );

    await expect(
      call('list_recurrence_days', { start_date: '2026-12-16' }),
    ).resolves.toMatchObject({
      days: [
        {
          flexible: [
            {
              alternative_name: 'Casa',
              status: 'done',
              week: { done: 1, target: 3 },
            },
          ],
        },
      ],
    });
  });

  it('edits, pauses and resumes while keeping the history', async () => {
    const { id } = await call<{ id: string }>('create_recurrence', {
      text: 'Alongar',
      rule: daily,
      items: [{ text: 'Pescoço' }],
    });
    await call('record_recurrence', record(id, { date: '2026-12-15' }));
    await call('update_recurrence', {
      id,
      text: 'Alongamento',
      apply_to: 'forward',
    });
    await expect(
      call('list_recurrence_days', {
        start_date: '2026-12-15',
        end_date: '2026-12-16',
      }),
    ).resolves.toMatchObject({
      days: [
        { fixed: [{ status: 'done', text: 'Alongar' }] },
        { fixed: [{ status: 'pending', text: 'Alongamento' }] },
      ],
    });

    await expect(
      call('update_recurrence', { id, paused: true }),
    ).resolves.toMatchObject({
      paused: true,
      items: [{ text: 'Pescoço' }],
    });
    await callFailing('update_recurrence', {
      id,
      rule: { kind: 'monthly_day', day: 5 },
    });
    await expect(
      call('update_recurrence', {
        id,
        paused: false,
        rule: { kind: 'monthly_day', day: 5 },
      }),
    ).resolves.toMatchObject({
      paused: false,
      rule: { kind: 'monthly_day', day: 5 },
    });
  });

  it('moves an activity to another area and soft deletes its history', async () => {
    const area = await call<{ id: string }>('create_area', { name: 'Casa' });
    const { id } = await call<{ id: string }>('create_recurrence', {
      text: 'Lavar',
      rule: daily,
    });
    await call('record_recurrence', record(id));
    await call('update_recurrence', { id, area_id: area.id });
    expect(store.get('recurrence', id)?.areaId).toBe(area.id);

    await call('delete_recurrence', { id });
    expect(store.get('recurrence', id)?.deletedAt).toEqual(expect.any(String));
    const responses = await store.list('recurrenceResponse', {
      includeDeleted: true,
    });
    expect(responses).toHaveLength(1);
    expect(responses[0].deletedAt).toEqual(expect.any(String));
  });

  it.each([
    { kind: 'weekly', everyWeeks: 2, weekdays: [1], anchorDate: null },
    { kind: 'interval', everyDays: 0, anchorDate: '2026-12-01' },
    { kind: 'flexible', timesPerWeek: 8 },
  ])('rejects an invalid rule: %j', async (rule) => {
    await callFailing('create_recurrence', { text: 'x', rule });
  });
});
