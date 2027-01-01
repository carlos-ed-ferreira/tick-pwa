import type {
  AppScope,
  Area,
  BaseEntity,
  CategoryTag,
  ChecklistItem,
  DailyEntry,
  Goal,
  GoalGroup,
  GoalStep,
  Recurrence,
  RecurrenceAdjustment,
  RecurrenceResponse,
  SyncEntityType,
} from '@/lib/domain';
import { createId } from '@/lib/domain';
import {
  createSyncMetadata,
  createTimestamp,
  touchEntity,
} from '@/lib/db/entity-metadata';
import { ToolInputError } from './tool-errors';

export interface AccountEntityMap {
  area: Area;
  categoryTag: CategoryTag;
  checklistItem: ChecklistItem;
  dailyEntry: DailyEntry;
  goal: Goal;
  goalGroup: GoalGroup;
  goalStep: GoalStep;
  recurrence: Recurrence;
  recurrenceAdjustment: RecurrenceAdjustment;
  recurrenceResponse: RecurrenceResponse;
}

export interface EntityFilter {
  column: string;
  contains?: string;
  from?: string;
  to?: string;
  values?: readonly string[];
}

export interface ListOptions {
  filters?: readonly EntityFilter[];
  includeDeleted?: boolean;
  newestFirst?: number;
}

export interface EntityChange {
  entity: BaseEntity;
  entityType: SyncEntityType;
}

export interface AccountStore {
  scope: AppScope;
  list<TType extends SyncEntityType>(
    entityType: TType,
    options?: ListOptions,
  ): Promise<AccountEntityMap[TType][]>;
  write(changes: readonly EntityChange[]): Promise<void>;
}

export const MAX_ATOMIC_CHANGES = 100;

export function buildEntity<TValues extends object>(
  scope: AppScope,
  values: TValues,
  id: string = createId(),
): TValues & BaseEntity {
  const now = createTimestamp();

  return {
    ...values,
    id,
    scopeId: scope.id,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...createSyncMetadata(scope, now),
  };
}

export function changeEntity<TType extends SyncEntityType>(
  store: AccountStore,
  entityType: TType,
  entity: AccountEntityMap[TType],
): EntityChange {
  return { entity: touchEntity(store.scope, entity), entityType };
}

export function softDelete<TType extends SyncEntityType>(
  store: AccountStore,
  entityType: TType,
  entity: AccountEntityMap[TType],
): EntityChange {
  return changeEntity(store, entityType, {
    ...entity,
    deletedAt: createTimestamp(),
  });
}

export async function writeAtomically(
  store: AccountStore,
  changes: readonly EntityChange[],
): Promise<void> {
  if (changes.length > MAX_ATOMIC_CHANGES) {
    throw new ToolInputError(
      `This request changes ${changes.length} records and the limit is ${MAX_ATOMIC_CHANGES}. Nothing was saved. Split it into smaller requests.`,
    );
  }

  await store.write(changes);
}

export async function requireEntities<TType extends SyncEntityType>(
  store: AccountStore,
  entityType: TType,
  ids: readonly string[],
): Promise<AccountEntityMap[TType][]> {
  const uniqueIds = [...new Set(ids)];
  const entities = await store.list(entityType, {
    filters: [{ column: 'id', values: uniqueIds }],
  });
  const foundIds = new Set(entities.map(({ id }) => id));
  const missingIds = uniqueIds.filter((id) => !foundIds.has(id));

  if (missingIds.length > 0) {
    throw new ToolInputError(
      `Not found or already deleted: ${missingIds.join(', ')}. Nothing was changed.`,
    );
  }

  return entities;
}

export async function requireEntity<TType extends SyncEntityType>(
  store: AccountStore,
  entityType: TType,
  id: string,
): Promise<AccountEntityMap[TType]> {
  const [entity] = await requireEntities(store, entityType, [id]);

  return entity;
}
