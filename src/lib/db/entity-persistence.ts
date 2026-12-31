import type { AppScope, SyncEntityType, SyncMetadata } from '@/lib/domain';
import { getAccountEntityTable } from './account-entity-tables';
import { persistAccountEntityChange } from './account-persistence';
import { createTimestamp, getEntitySyncStatus } from './entity-metadata';

interface PersistableEntity extends SyncMetadata {
  id: string;
  updatedAt: string;
  deletedAt: string | null;
}

export function touchEntity<TEntity extends PersistableEntity>(
  scope: AppScope,
  entity: TEntity,
): TEntity {
  const now = createTimestamp();

  return {
    ...entity,
    updatedAt: now,
    syncStatus: getEntitySyncStatus(scope),
    clientUpdatedAt: now,
  };
}

export async function persistEntity<TEntity extends PersistableEntity>(
  scope: AppScope,
  entityType: SyncEntityType,
  entity: TEntity,
  changedFields: string[],
): Promise<void> {
  await getAccountEntityTable(entityType).put(entity as never);
  await persistAccountEntityChange({
    scope,
    entityType,
    entityId: entity.id,
    operation: entity.deletedAt ? 'delete' : 'upsert',
    payload: entity as unknown as Record<string, unknown>,
    changedFields,
    baseRevision: entity.remoteRevision,
  });
}
