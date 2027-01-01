import type { AppScope, BaseEntity, SyncEntityType } from '@/lib/domain';
import type {
  AccountEntityMap,
  AccountStore,
  EntityChange,
  EntityFilter,
  ListOptions,
} from '@/lib/mcp/account-store';
import { ConcurrentChangeError } from '@/lib/mcp/tool-errors';
import { toRemotePayload } from '@/lib/supabase/entity-mappers';

export interface MemoryAccountStore extends AccountStore {
  batches: EntityChange[][];
  failNextWrites: (count: number) => void;
  get: <TType extends SyncEntityType>(
    entityType: TType,
    id: string,
  ) => AccountEntityMap[TType] | undefined;
}

function matches(
  row: Record<string, unknown>,
  { column, contains, from, to, values }: EntityFilter,
): boolean {
  const value = String(row[column] ?? '');

  return (
    (!values || values.includes(value)) &&
    (!from || value >= from) &&
    (!to || value <= to) &&
    (!contains || value.toLowerCase().includes(contains.toLowerCase()))
  );
}

export function createMemoryAccountStore(scope: AppScope): MemoryAccountStore {
  const entities = new Map<string, EntityChange>();
  const batches: EntityChange[][] = [];
  let failures = 0;
  const keyOf = (entityType: SyncEntityType, id: string) =>
    `${entityType}:${id}`;

  return {
    batches,
    scope,
    failNextWrites(count) {
      failures = count;
    },
    get<TType extends SyncEntityType>(entityType: TType, id: string) {
      return entities.get(keyOf(entityType, id))?.entity as
        | AccountEntityMap[TType]
        | undefined;
    },
    async list<TType extends SyncEntityType>(
      entityType: TType,
      { filters = [], includeDeleted = false, newestFirst }: ListOptions = {},
    ) {
      const found = [...entities.values()]
        .filter(
          (stored) =>
            stored.entityType === entityType &&
            (includeDeleted || stored.entity.deletedAt === null) &&
            filters.every((filter) =>
              matches(
                toRemotePayload(
                  scope,
                  entityType,
                  stored.entity as unknown as Record<string, unknown>,
                ),
                filter,
              ),
            ),
        )
        .map(({ entity }) => entity);
      const sorted = newestFirst
        ? found
            .sort((left, right) =>
              right.updatedAt.localeCompare(left.updatedAt),
            )
            .slice(0, newestFirst)
        : found;

      return structuredClone(sorted) as AccountEntityMap[TType][];
    },
    async write(changes) {
      if (failures > 0) {
        failures -= 1;
        throw new ConcurrentChangeError();
      }

      const next = new Map<string, EntityChange>();

      for (const { entity, entityType } of changes) {
        const key = keyOf(entityType, entity.id);
        const current = next.get(key) ?? entities.get(key);

        if (
          (current?.entity.remoteRevision ?? null) !== entity.remoteRevision
        ) {
          throw new ConcurrentChangeError();
        }

        next.set(key, {
          entity: {
            ...entity,
            remoteRevision: (entity.remoteRevision ?? 0) + 1,
          } as BaseEntity,
          entityType,
        });
      }

      batches.push([...changes]);
      next.forEach((change, key) => entities.set(key, change));
    },
  };
}
