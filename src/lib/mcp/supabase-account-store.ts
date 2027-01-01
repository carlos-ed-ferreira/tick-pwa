import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppScope, SyncEntityType } from '@/lib/domain';
import { createId } from '@/lib/domain';
import {
  applyAccountOperationBatch,
  isStaleRevisionError,
  type AccountOperationMutation,
} from '@/lib/supabase/account-operations';
import {
  entityFromRemote,
  getRemoteTableName,
  type RemoteRow,
} from '@/lib/supabase/entity-mappers';
import { isTransportUnavailableError } from '@/lib/supabase/transport-errors';
import type {
  AccountEntityMap,
  AccountStore,
  EntityChange,
  EntityFilter,
  ListOptions,
} from './account-store';
import { MAX_ATOMIC_CHANGES } from './account-store';
import { ConcurrentChangeError, ToolInputError } from './tool-errors';

const PAGE_SIZE = 1000;
const MAX_PAGES = 20;
const VALUES_PER_REQUEST = 100;
const UNIQUE_VIOLATION = '23505';

function chunk<T>(values: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(values.length / size) }, (_, index) =>
    values.slice(index * size, (index + 1) * size),
  );
}

function expandFilters(filters: readonly EntityFilter[]): EntityFilter[][] {
  const wide = filters.find(
    ({ values }) => (values?.length ?? 0) > VALUES_PER_REQUEST,
  );

  return wide?.values
    ? chunk(wide.values, VALUES_PER_REQUEST).map((values) =>
        filters.map((filter) =>
          filter === wide ? { ...wide, values } : filter,
        ),
      )
    : [[...filters]];
}

function toContainsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/gu, '\\$&')}%`;
}

function buildQuery(
  client: SupabaseClient,
  entityType: SyncEntityType,
  filters: readonly EntityFilter[],
  includeDeleted: boolean,
) {
  let query = client.from(getRemoteTableName(entityType)).select('*');

  if (!includeDeleted) {
    query = query.is('deleted_at', null);
  }

  for (const { column, contains, from, to, values } of filters) {
    if (values) query = query.in(column, [...values]);
    if (from) query = query.gte(column, from);
    if (to) query = query.lte(column, to);
    if (contains) query = query.ilike(column, toContainsPattern(contains));
  }

  return query;
}

async function readPages(
  createQuery: () => ReturnType<typeof buildQuery>,
): Promise<RemoteRow[]> {
  const rows: RemoteRow[] = [];

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await createQuery()
      .order('id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

    if (error) throw error;
    rows.push(...(data as RemoteRow[]));
    if (data.length < PAGE_SIZE) return rows;
  }

  throw new ToolInputError(
    'Too much data to read at once. Narrow the request.',
  );
}

async function readRows(
  client: SupabaseClient,
  entityType: SyncEntityType,
  { filters = [], includeDeleted = false, newestFirst }: ListOptions,
): Promise<RemoteRow[]> {
  if (filters.some(({ values }) => values?.length === 0)) {
    return [];
  }

  if (newestFirst) {
    const { data, error } = await buildQuery(
      client,
      entityType,
      filters,
      includeDeleted,
    )
      .order('updated_at', { ascending: false })
      .limit(newestFirst);

    if (error) throw error;
    return data as RemoteRow[];
  }

  const pages = await Promise.all(
    expandFilters(filters).map((expanded) =>
      readPages(() => buildQuery(client, entityType, expanded, includeDeleted)),
    ),
  );

  return pages.flat();
}

function toMutation({
  entity,
  entityType,
}: EntityChange): AccountOperationMutation {
  return {
    baseRevision: entity.remoteRevision,
    entityType,
    payload: entity as unknown as Record<string, unknown>,
  };
}

function isConcurrentChange(error: unknown): boolean {
  return (
    isStaleRevisionError(error) ||
    (error as { code?: string } | null)?.code === UNIQUE_VIOLATION
  );
}

async function sendBatch(
  client: SupabaseClient,
  scope: AppScope,
  changes: readonly EntityChange[],
): Promise<void> {
  const batch = {
    client,
    mutations: changes.map(toMutation),
    operationId: createId(),
    scope,
  };

  try {
    await applyAccountOperationBatch(batch).catch((error) => {
      if (!isTransportUnavailableError(error)) throw error;
      return applyAccountOperationBatch(batch);
    });
  } catch (error) {
    throw isConcurrentChange(error) ? new ConcurrentChangeError() : error;
  }
}

export function createSupabaseAccountStore(
  client: SupabaseClient,
  scope: AppScope,
): AccountStore {
  return {
    scope,
    async list<TType extends SyncEntityType>(
      entityType: TType,
      options: ListOptions = {},
    ) {
      const rows = await readRows(client, entityType, options);

      return rows.map(
        (row) =>
          entityFromRemote(scope, entityType, row) as AccountEntityMap[TType],
      );
    },
    async write(changes) {
      for (const batch of chunk(changes, MAX_ATOMIC_CHANGES)) {
        await sendBatch(client, scope, batch);
      }
    },
  };
}
