import type { AppScope, SyncEntityType } from '@/lib/domain';
import { getAccountEntityTable } from './account-entity-tables';
import { persistAccountEntityChange } from './account-persistence';
import type { PersistableEntity } from './entity-metadata';

export { touchEntity } from './entity-metadata';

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
