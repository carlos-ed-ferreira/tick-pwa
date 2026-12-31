import type { AppScope, SyncEntityType } from '@/lib/domain';
import { getAccountEntityTable } from '@/lib/db/account-entity-tables';
import { db } from '@/lib/db/database';
import { getSupabaseBrowserClient } from './client';
import {
  entityFromRemote,
  getRemoteTableName,
  toRemotePayload,
  type RemoteRow,
} from './entity-mappers';

export async function persistAccountEntity({
  entityType,
  payload,
  scope,
}: {
  scope: AppScope;
  entityType: SyncEntityType;
  payload: Record<string, unknown>;
}): Promise<number | null> {
  if (scope.kind !== 'user') {
    return null;
  }

  const client = getSupabaseBrowserClient();

  if (!client) {
    throw new Error('Supabase is not configured for account persistence.');
  }

  const { data, error } = await client
    .from(getRemoteTableName(entityType))
    .upsert(toRemotePayload(scope, entityType, payload), {
      onConflict: 'id',
    })
    .select('revision')
    .maybeSingle();

  if (error) {
    throw error;
  }

  const row = data as { revision?: number } | null;

  return row?.revision ?? null;
}

export async function restoreAccountEntity({
  entityId,
  entityType,
  expectedClientUpdatedAt,
  scope,
}: {
  scope: AppScope;
  entityType: SyncEntityType;
  entityId: string;
  expectedClientUpdatedAt?: string;
}): Promise<void> {
  if (scope.kind !== 'user') {
    return;
  }

  const client = getSupabaseBrowserClient();

  if (!client) {
    throw new Error('Supabase is not configured for account persistence.');
  }

  const { data, error } = await client
    .from(getRemoteTableName(entityType))
    .select('*')
    .eq('id', entityId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  const table = getAccountEntityTable(entityType);

  await db.transaction('rw', table, async () => {
    const currentEntity = await table.get(entityId);

    if (
      expectedClientUpdatedAt &&
      currentEntity?.clientUpdatedAt !== expectedClientUpdatedAt
    ) {
      return;
    }

    if (data) {
      await table.put(entityFromRemote(scope, entityType, data as RemoteRow));
    } else {
      await table.delete(entityId);
    }
  });
}

const REMOTE_REVISION_CHUNK_SIZE = 200;

export async function fetchRemoteEntityRevisions({
  entityIds,
  entityType,
  scope,
}: {
  scope: AppScope;
  entityType: SyncEntityType;
  entityIds: string[];
}): Promise<Map<string, number>> {
  const revisions = new Map<string, number>();

  if (scope.kind !== 'user' || entityIds.length === 0) {
    return revisions;
  }

  const client = getSupabaseBrowserClient();

  if (!client) {
    throw new Error('Supabase is not configured for account persistence.');
  }

  const tableName = getRemoteTableName(entityType);

  for (
    let offset = 0;
    offset < entityIds.length;
    offset += REMOTE_REVISION_CHUNK_SIZE
  ) {
    const chunk = entityIds.slice(offset, offset + REMOTE_REVISION_CHUNK_SIZE);
    const { data, error } = await client
      .from(tableName)
      .select('id,revision')
      .eq('user_id', scope.ownerId)
      .in('id', chunk);

    if (error) {
      throw error;
    }

    for (const row of (data ?? []) as Array<{ id: string; revision: number }>) {
      revisions.set(row.id, row.revision);
    }
  }

  return revisions;
}
