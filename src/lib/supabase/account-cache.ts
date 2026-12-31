import Dexie from 'dexie';
import type { AppScope, SyncEntityType } from '@/lib/domain';
import { db } from '@/lib/db/database';
import {
  accountEntityTypes,
  collectPendingEntityClosure,
  getAccountEntityTable,
  getAccountEntityTables,
} from '@/lib/db/account-entity-tables';
import { refreshAccountPreferences } from './account-preferences';
import { getSupabaseBrowserClient } from './client';
import {
  captureAccountCacheBaseline,
  isUnchangedCacheVersion,
} from './account-cache-baseline';
import {
  entityFromRemote,
  getRemoteTableName,
  type RemoteEntityTable,
  type RemoteRow,
} from './entity-mappers';

interface CacheEntity {
  id: string;
  scopeId: string;
  remoteRevision: number | null;
  clientUpdatedAt: string;
  syncStatus: string;
}

function hasUnreadRemoteFields(
  existingItem: CacheEntity,
  remoteItem: CacheEntity,
): boolean {
  const existingFields = new Map(Object.entries(existingItem));

  return Object.entries(remoteItem).some(
    ([field, value]) =>
      value !== undefined && existingFields.get(field) === undefined,
  );
}

function isSameRemoteRevision(
  existingItem: CacheEntity,
  remoteItem: CacheEntity,
): boolean {
  const existingRevision = existingItem.remoteRevision ?? -1;

  if (
    remoteItem.remoteRevision === null ||
    existingRevision < remoteItem.remoteRevision
  ) {
    return false;
  }

  return (
    existingRevision > remoteItem.remoteRevision ||
    !hasUnreadRemoteFields(existingItem, remoteItem)
  );
}

interface SelectResponse<TRemote> {
  data: TRemote[] | null;
  error: {
    code?: string | null;
    details?: string | null;
    hint?: string | null;
    message?: string | null;
  } | null;
}

interface SelectPageQuery<TRemote> {
  order: (
    column: string,
    options: { ascending: boolean },
  ) => SelectPageQuery<TRemote>;
  range: (from: number, to: number) => Promise<SelectResponse<TRemote>>;
}

export interface AccountCacheTableMetrics {
  pages: number;
  rows: number;
}

export interface AccountCacheRefreshResult {
  durationMs: number;
  tables: Record<RemoteEntityTable, AccountCacheTableMetrics>;
  totalPages: number;
  totalRows: number;
}

interface CompleteRemoteSnapshot<TRemote> extends AccountCacheTableMetrics {
  data: TRemote[];
}

const ACCOUNT_CACHE_PAGE_SIZE = 1000;

function isMissingTableError(
  error: SelectResponse<unknown>['error'],
  tableName: string,
) {
  return (
    error?.code === 'PGRST205' &&
    error.message?.includes(`'public.${tableName}'`) === true
  );
}

async function selectRemoteRows<TRemote>(
  tableName: RemoteEntityTable,
  {
    allowMissingTable = false,
  }: {
    allowMissingTable?: boolean;
  } = {},
): Promise<CompleteRemoteSnapshot<TRemote>> {
  const client = getSupabaseBrowserClient();

  if (!client) {
    throw new Error('Supabase is not configured for account persistence.');
  }

  const rows: TRemote[] = [];
  let pages = 0;

  while (true) {
    const from = pages * ACCOUNT_CACHE_PAGE_SIZE;
    const query = client
      .from(tableName)
      .select('*') as unknown as SelectPageQuery<TRemote>;
    const response = await query
      .order('id', { ascending: true })
      .range(from, from + ACCOUNT_CACHE_PAGE_SIZE - 1);

    pages += 1;

    if (allowMissingTable && isMissingTableError(response.error, tableName)) {
      return { data: [], pages, rows: 0 };
    }

    if (response.error) {
      throw response.error;
    }

    const pageRows = response.data ?? [];
    rows.push(...pageRows);

    if (pageRows.length < ACCOUNT_CACHE_PAGE_SIZE) {
      return { data: rows, pages, rows: rows.length };
    }
  }
}

async function mergeRemoteRows<TEntity extends CacheEntity, TRemote>({
  protectedIds,
  baseline,
  scope,
  rows,
  table,
  toLocal,
}: {
  protectedIds: Set<string> | undefined;
  baseline: Map<string, CacheEntity> | undefined;
  scope: AppScope;
  rows: TRemote[];
  table: Dexie.Table<TEntity, string>;
  toLocal: (row: TRemote) => TEntity;
}) {
  const existingItems = await table.where('scopeId').equals(scope.id).toArray();
  const existingById = new Map(existingItems.map((item) => [item.id, item]));
  const remoteIds = new Set<string>();

  for (const row of rows) {
    const localItem = toLocal(row);
    remoteIds.add(localItem.id);

    const existingItem = existingById.get(localItem.id);

    if (
      existingItem &&
      !isUnchangedCacheVersion(baseline?.get(existingItem.id), existingItem)
    ) {
      continue;
    }

    if (existingItem && isSameRemoteRevision(existingItem, localItem)) {
      continue;
    }

    await table.put(localItem);
  }

  await deleteMissingRemoteRows(
    existingItems,
    remoteIds,
    protectedIds,
    baseline,
    table,
  );
}

async function deleteMissingRemoteRows<TEntity extends CacheEntity>(
  existingItems: TEntity[],
  remoteIds: Set<string>,
  protectedIds: Set<string> | undefined,
  baseline: Map<string, CacheEntity> | undefined,
  table: Dexie.Table<TEntity, string>,
) {
  for (const existingItem of existingItems) {
    if (
      isUnchangedCacheVersion(baseline?.get(existingItem.id), existingItem) &&
      !remoteIds.has(existingItem.id) &&
      !protectedIds?.has(existingItem.id)
    ) {
      await table.delete(existingItem.id);
    }
  }
}

async function readAccountSnapshotIntoCache(
  scope: AppScope,
): Promise<AccountCacheRefreshResult | null> {
  if (scope.kind !== 'user') {
    return null;
  }

  const startedAt = performance.now();
  const baseline = await captureAccountCacheBaseline(scope);

  const snapshot = await fetchCompleteSnapshot(scope);

  await mergeCompleteSnapshot(scope, baseline, snapshot);

  const tables = Object.fromEntries(
    snapshot.map(({ entityType, response }) => [
      getRemoteTableName(entityType),
      { pages: response.pages, rows: response.rows },
    ]),
  ) as Record<RemoteEntityTable, AccountCacheTableMetrics>;
  const tableMetrics = Object.values(tables);

  return {
    durationMs: performance.now() - startedAt,
    tables,
    totalPages: tableMetrics.reduce((total, table) => total + table.pages, 0),
    totalRows: tableMetrics.reduce((total, table) => total + table.rows, 0),
  };
}

const inFlightRefreshByScope = new Map<
  string,
  Promise<AccountCacheRefreshResult | null>
>();

export function refreshAccountCache(
  scope: AppScope,
): Promise<AccountCacheRefreshResult | null> {
  const inFlightRefresh = inFlightRefreshByScope.get(scope.id);

  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const refresh = readAccountSnapshotIntoCache(scope).finally(() => {
    if (inFlightRefreshByScope.get(scope.id) === refresh) {
      inFlightRefreshByScope.delete(scope.id);
    }
  });

  inFlightRefreshByScope.set(scope.id, refresh);

  return refresh;
}

const optionalRemoteEntityTypes = new Set<SyncEntityType>([
  'area',
  'goalGroup',
  'recurrence',
  'recurrenceAdjustment',
  'recurrenceResponse',
]);

interface EntitySnapshot {
  entityType: SyncEntityType;
  response: CompleteRemoteSnapshot<RemoteRow>;
}

async function fetchCompleteSnapshot(
  scope: AppScope,
): Promise<EntitySnapshot[]> {
  const [, ...snapshot] = await Promise.all([
    refreshAccountPreferences(scope),
    ...accountEntityTypes.map(async (entityType) => ({
      entityType,
      response: await selectRemoteRows<RemoteRow>(
        getRemoteTableName(entityType),
        { allowMissingTable: optionalRemoteEntityTypes.has(entityType) },
      ),
    })),
  ]);

  return snapshot;
}

async function mergeCompleteSnapshot(
  scope: AppScope,
  baseline: Awaited<ReturnType<typeof captureAccountCacheBaseline>>,
  snapshot: EntitySnapshot[],
) {
  await db.transaction('rw', getAccountEntityTables(), async () => {
    const protectedIds = await collectPendingEntityClosure(scope.id);
    for (const [entityType, ids] of baseline.protectedIds) {
      const current = protectedIds.get(entityType) ?? new Set<string>();
      for (const id of ids) current.add(id);
      protectedIds.set(entityType, current);
    }

    for (const { entityType, response } of snapshot) {
      const table = getAccountEntityTable(entityType) as unknown as Dexie.Table<
        CacheEntity,
        string
      >;

      await mergeRemoteRows({
        scope,
        table,
        rows: response.data,
        toLocal: (row) => entityFromRemote(scope, entityType, row),
        baseline: baseline.versions.get(table.name),
        protectedIds: protectedIds.get(entityType),
      });
    }
  });
}
