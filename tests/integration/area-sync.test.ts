import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildBuiltinAreaId,
  buildRecurrenceAdjustmentId,
  createGuestScope,
  createUserScope,
  type RecurrenceContent,
} from '@/lib/domain';
import {
  adjustFlexibleOccurrence,
  completeRecurrence,
  createChecklistItem,
  createRecurrence,
  db,
  getAreaPreference,
  openOrCreateDailyEntry,
  setAreaEnabled,
  setAreaPreference,
  setChecklistItemsArea,
} from '@/lib/db';
import {
  getAccountSyncSummary,
  resumeAccountPersistence,
  waitForAccountPersistence,
} from '@/lib/db/account-persistence';
import { refreshAccountCache } from '@/lib/supabase/account-cache';
import { getAreaPreferenceKey } from '@/lib/supabase/account-preferences';
import {
  entityFromRemote,
  toRemotePayload,
} from '@/lib/supabase/entity-mappers';
import { createPlan } from '../unit/flexible-fixtures';

const supabaseMocks = vi.hoisted(() => ({
  getSupabaseBrowserClient: vi.fn(),
}));
const environmentMocks = vi.hoisted(() => ({
  shouldUseAccountOperationBatchesForUser: vi.fn(() => true),
}));

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseBrowserClient: supabaseMocks.getSupabaseBrowserClient,
}));
vi.mock('@/lib/environment', () => ({
  shouldUseAccountOperationBatchesForUser:
    environmentMocks.shouldUseAccountOperationBatchesForUser,
}));

interface RemoteMutation {
  base_revision: number | null;
  entity_type: string;
  payload: Record<string, unknown> & { id: string };
}

const today = '2026-11-10' as const;
const scope = createUserScope('area-sync-user');
const workId = buildBuiltinAreaId(scope.id, 'work');
const content: RecurrenceContent = {
  text: 'Training',
  bold: false,
  priority: false,
  categoryTagId: null,
  children: [],
};

function createRemoteStore() {
  const revisions = new Map<string, number>();
  const operations: RemoteMutation[][] = [];
  const rows: Record<string, unknown[]> = {};
  const preferences: Array<{ key: string; value: unknown }> = [];
  const rpc = vi.fn(
    async (
      _name: string,
      args: { p_mutations: RemoteMutation[]; p_operation_id: string },
    ) => {
      const isStale = args.p_mutations.some(
        (mutation) =>
          (revisions.get(mutation.payload.id) ?? null) !==
          mutation.base_revision,
      );

      if (isStale) {
        return {
          data: null,
          error: { code: 'PT409', message: 'stale_revision' },
        };
      }

      operations.push(args.p_mutations);

      return {
        data: {
          operationId: args.p_operation_id,
          mutations: args.p_mutations.map((mutation) => {
            const revision = (revisions.get(mutation.payload.id) ?? 0) + 1;
            revisions.set(mutation.payload.id, revision);

            return {
              entityType: mutation.entity_type,
              id: mutation.payload.id,
              revision,
            };
          }),
        },
        error: null,
      };
    },
  );
  const from = vi.fn((table: string) => ({
    select: vi.fn((columns: string) => {
      if (columns === 'key,value') {
        return Promise.resolve({ data: preferences, error: null });
      }

      if (columns === 'id,revision') {
        return {
          eq: () => ({
            in: async (_column: string, ids: string[]) => ({
              data: ids
                .filter((id) => revisions.has(id))
                .map((id) => ({ id, revision: revisions.get(id) })),
              error: null,
            }),
          }),
        };
      }

      const query = {
        order: () => query,
        range: async () =>
          rows[table]
            ? { data: rows[table], error: null }
            : {
                data: null,
                error: {
                  code: 'PGRST205',
                  message: `Could not find the table 'public.${table}'`,
                },
              },
      };

      return query;
    }),
    upsert: vi.fn(async (row: { key: string; value: unknown }) => {
      preferences.push(row);

      return { error: null };
    }),
  }));

  supabaseMocks.getSupabaseBrowserClient.mockReturnValue({ from, rpc });

  return { from, operations, preferences, revisions, rows, rpc };
}

const setOnline = (online: boolean) =>
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);

describe('area and flexible routine sync', () => {
  beforeEach(() => {
    environmentMocks.shouldUseAccountOperationBatchesForUser.mockReturnValue(
      true,
    );
  });

  afterEach(async () => {
    await waitForAccountPersistence();
    vi.restoreAllMocks();
    await Promise.all(db.tables.map((table) => table.clear()));
  });

  it('keeps offline changes and sends them in order on reconnection', async () => {
    const remote = createRemoteStore();
    setOnline(false);
    await setAreaEnabled({ areaId: workId, enabled: false, scope });
    const recurrence = await createRecurrence({
      areaId: workId,
      content,
      rule: createPlan(),
      scope,
      today,
    });
    const target = { recurrenceId: recurrence.id, scope, today };

    await adjustFlexibleOccurrence({
      ...target,
      changes: { date: '2026-11-11' },
      date: today,
    });
    await completeRecurrence({ ...target, date: today });
    await waitForAccountPersistence(scope.id);
    expect(remote.rpc).not.toHaveBeenCalled();
    await expect(getAccountSyncSummary(scope.id)).resolves.toMatchObject({
      state: 'pending',
      pendingCount: 4,
    });

    setOnline(true);
    await resumeAccountPersistence(scope);
    await waitForAccountPersistence(scope.id);
    expect(
      remote.operations.flat().map((mutation) => mutation.entity_type),
    ).toEqual([
      'area',
      'recurrence',
      'recurrenceAdjustment',
      'recurrenceResponse',
    ]);
    expect(remote.operations.flat()[2].payload).toMatchObject({
      id: buildRecurrenceAdjustmentId({
        plannedDate: today,
        recurrenceId: recurrence.id,
        scopeId: scope.id,
      }),
      moved_to: '2026-11-11',
      planned_date: today,
    });
    await expect(getAccountSyncSummary(scope.id)).resolves.toMatchObject({
      state: 'saved',
    });
  });

  it('rebases the first change of an area another device already stored', async () => {
    const remote = createRemoteStore();
    remote.revisions.set(workId, 7);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await setAreaEnabled({ areaId: workId, enabled: false, scope });
    await waitForAccountPersistence(scope.id);

    expect(remote.rpc).toHaveBeenCalledTimes(2);
    expect(remote.operations.flat()).toEqual([
      expect.objectContaining({ base_revision: 7, entity_type: 'area' }),
    ]);
    await expect(db.areas.get(workId)).resolves.toMatchObject({
      enabled: false,
      remoteRevision: 8,
      syncStatus: 'synced',
    });
  });

  it('sends the transfer of a task together with its day summary', async () => {
    const remote = createRemoteStore();
    const entry = await openOrCreateDailyEntry({
      scope,
      date: today,
      timezone: 'America/Sao_Paulo',
    });
    const item = await createChecklistItem({
      scope,
      dailyEntryId: entry.id,
      text: 'Task',
    });

    await waitForAccountPersistence(scope.id);
    remote.operations.length = 0;
    await setChecklistItemsArea({ areaId: workId, itemIds: [item.id], scope });
    await waitForAccountPersistence(scope.id);

    expect(remote.operations).toHaveLength(1);
    expect(remote.operations[0]).toEqual([
      expect.objectContaining({
        entity_type: 'checklistItem',
        payload: expect.objectContaining({ area_id: workId }),
      }),
      expect.objectContaining({ entity_type: 'dailyEntry' }),
    ]);
  });

  it('does not send an area it never read and learns it from the snapshot', async () => {
    const remote = createRemoteStore();
    const base = {
      created_at: '2026-11-01T00:00:00.000Z',
      updated_at: '2026-11-01T00:00:00.000Z',
      deleted_at: null,
      client_updated_at: '2026-11-01T00:00:00.000Z',
      user_id: scope.ownerId,
      revision: 3,
    };
    const row = {
      ...base,
      id: 'cached-item',
      daily_entry_id: 'day',
      parent_id: null,
      text: 'Cached',
      scheduled_time: null,
      checked: false,
      ignored: false,
      mark_level: 0,
      bold: false,
      priority: false,
      collapsed: false,
      category_tag_id: null,
      sort_rank: 'U',
    };
    const cached = entityFromRemote(scope, 'checklistItem', row as never);

    expect(
      toRemotePayload(scope, 'checklistItem', cached as never),
    ).not.toHaveProperty('area_id');
    await db.checklistItems.put(cached as never);
    Object.assign(remote.rows, {
      category_tags: [],
      checklist_items: [{ ...row, area_id: workId }],
      daily_entries: [],
      goal_steps: [],
      goals: [],
    });
    await refreshAccountCache(scope);
    await expect(db.checklistItems.get('cached-item')).resolves.toMatchObject({
      areaId: workId,
      remoteRevision: 3,
    });
  });

  it('reads adjustments and executions back from the snapshot', async () => {
    const execution = {
      alternative: null,
      plannedDate: today,
      timing: { kind: 'none' },
    };
    const base = {
      id: 'x',
      user_id: scope.ownerId,
      created_at: '',
      updated_at: '',
      deleted_at: null,
      client_updated_at: '',
      revision: 1,
      recurrence_id: 'r',
    };

    expect(
      entityFromRemote(scope, 'recurrenceAdjustment', {
        ...base,
        planned_date: today,
        moved_to: null,
        alternative_id: 'walk',
        timing: { kind: 'exact', time: 'late' },
        skipped: false,
        extra: true,
      }),
    ).toMatchObject({ alternativeId: 'walk', extra: true, timing: null });
    expect(
      entityFromRemote(scope, 'recurrenceResponse', {
        ...base,
        date: today,
        execution,
        item_id: null,
        status: 'done',
      }),
    ).toMatchObject({ execution });
    expect(
      entityFromRemote(scope, 'area', {
        ...base,
        builtin_key: 'future',
        enabled: true,
        icon: 'shapes',
        name: 'Future',
        position: 'a',
      }),
    ).toMatchObject({ builtinKey: null, name: 'Future' });
  });

  it('syncs the preferences of an area', async () => {
    const remote = createRemoteStore();
    const key = getAreaPreferenceKey('checklistViewMode', workId);
    const read = () => getAreaPreference('checklistViewMode', workId, scope);

    Object.assign(remote.rows, {
      category_tags: [],
      checklist_items: [],
      daily_entries: [],
      goal_steps: [],
      goals: [],
    });
    await setAreaPreference({
      areaId: workId,
      baseKey: 'checklistViewMode',
      scope,
      value: 'tabs',
    });
    await waitForAccountPersistence(scope.id);
    expect(remote.preferences).toEqual([
      expect.objectContaining({ key, value: 'tabs' }),
    ]);
    remote.preferences.splice(0, 1, { key, value: 'list' });
    await refreshAccountCache(scope);
    await expect(read()).resolves.toBe('list');
    remote.preferences.length = 0;
    await refreshAccountCache(scope);
    await expect(read()).resolves.toBeNull();
  });

  it('never sends guest areas and keeps accounts apart', async () => {
    const remote = createRemoteStore();
    const guest = createGuestScope('area-guest');

    await setAreaEnabled({
      areaId: buildBuiltinAreaId(guest.id, 'work'),
      enabled: false,
      scope: guest,
    });
    await expect(
      setAreaEnabled({ areaId: workId, enabled: false, scope: guest }),
    ).resolves.toEqual({ ok: false, error: 'not_found' });
    await waitForAccountPersistence();
    expect(remote.rpc).not.toHaveBeenCalled();
    expect(remote.from).not.toHaveBeenCalled();
    await expect(db.syncOutbox.count()).resolves.toBe(0);
  });
});
