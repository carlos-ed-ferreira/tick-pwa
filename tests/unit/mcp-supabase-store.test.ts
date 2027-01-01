import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUserScope, type Goal } from '@/lib/domain';
import { buildEntity, softDelete } from '@/lib/mcp/account-store';
import { createSupabaseAccountStore } from '@/lib/mcp/supabase-account-store';
import { ConcurrentChangeError } from '@/lib/mcp/tool-errors';
import { toRemotePayload } from '@/lib/supabase/entity-mappers';

const scope = createUserScope('00000000-0000-0000-0000-0000000000a1');
const rpc = vi.fn();
const requests: [string, unknown[]][][] = [];
let respond: (calls: [string, unknown[]][]) => unknown[];

function createQuery() {
  const calls: [string, unknown[]][] = [];
  requests.push(calls);
  const query: unknown = new Proxy(
    {},
    {
      get(_, name: string) {
        if (name === 'then') {
          return (resolve: (value: unknown) => void) =>
            resolve({ data: respond(calls), error: null });
        }

        return (...input: unknown[]) => {
          calls.push([name, input]);
          return query;
        };
      },
    },
  );

  return query;
}

const store = createSupabaseAccountStore(
  {
    from: () => createQuery(),
    rpc,
  } as unknown as SupabaseClient,
  scope,
);

function createGoal(id: string): Goal {
  return buildEntity(
    scope,
    {
      categoryTagId: null,
      completedAt: null,
      dueDate: null,
      groupId: null,
      sortRank: 'a0',
      title: id,
    },
    id,
  ) as Goal;
}

beforeEach(() => {
  requests.length = 0;
  rpc.mockReset().mockResolvedValue({ data: {}, error: null });
  respond = () => [];
});

describe('Supabase account store', () => {
  it('reads every page and hides deleted rows', async () => {
    const row = toRemotePayload(
      scope,
      'goal',
      createGoal('goal') as unknown as Record<string, unknown>,
    );
    respond = (calls) => {
      const [from] = calls.find(([name]) => name === 'range')![1] as number[];
      return Array.from({ length: from === 0 ? 1000 : 1 }, () => ({
        ...row,
        revision: 4,
      }));
    };

    const goals = await store.list('goal');
    expect(goals).toHaveLength(1001);
    expect(goals[0].remoteRevision).toBe(4);
    expect(requests[0]).toContainEqual(['is', ['deleted_at', null]]);
  });

  it('splits long id lists and skips empty ones', async () => {
    await store.list('goalStep', {
      filters: [
        {
          column: 'goal_id',
          values: Array.from({ length: 150 }, (_, index) => String(index)),
        },
      ],
    });
    expect(requests).toHaveLength(2);

    await store.list('goalStep', { filters: [{ column: 'id', values: [] }] });
    expect(requests).toHaveLength(2);
  });

  it('escapes search wildcards and limits recent results', async () => {
    await store.list('checklistItem', {
      filters: [{ column: 'text', contains: '50%_a\\' }],
      newestFirst: 50,
    });
    expect(requests[0]).toContainEqual(['ilike', ['text', '%50\\%\\_a\\\\%']]);
    expect(requests[0]).toContainEqual(['limit', [50]]);
  });

  it('sends deletions as updates with the known revision', async () => {
    const goal = { ...createGoal('goal'), remoteRevision: 7 };
    await store.write([softDelete(store, 'goal', goal)]);

    const [name, { p_mutations: mutations }] = rpc.mock.calls[0];
    expect(name).toBe('apply_account_operation_batch');
    expect(mutations).toMatchObject([
      {
        base_revision: 7,
        entity_type: 'goal',
        payload: { deleted_at: expect.any(String), id: 'goal' },
      },
    ]);
    expect(mutations[0].payload).not.toHaveProperty('user_id');
  });

  it('repeats a lost request with the same operation id', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'TypeError: fetch failed' },
    });
    await store.write([{ entity: createGoal('goal'), entityType: 'goal' }]);

    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  });

  it.each([{ message: 'stale_revision' }, { code: '23505', message: 'x' }])(
    'reports a concurrent change: %j',
    async (error) => {
      rpc.mockResolvedValue({ data: null, error });
      await expect(
        store.write([{ entity: createGoal('goal'), entityType: 'goal' }]),
      ).rejects.toBeInstanceOf(ConcurrentChangeError);
      expect(rpc).toHaveBeenCalledTimes(1);
    },
  );
});
