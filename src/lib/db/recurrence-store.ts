import type {
  AppScope,
  Recurrence,
  RecurrenceAdjustment,
  RecurrenceResponse,
} from '@/lib/domain';
import { db } from './database';
import { persistEntity } from './entity-persistence';

export async function getScopedRecurrence(
  scope: AppScope,
  recurrenceId: string,
): Promise<Recurrence | null> {
  const recurrence = await db.recurrences.get(recurrenceId);

  return recurrence &&
    recurrence.scopeId === scope.id &&
    recurrence.deletedAt === null
    ? recurrence
    : null;
}

export function getRecurrenceResponses(
  scope: AppScope,
  recurrenceId: string,
): Promise<RecurrenceResponse[]> {
  return db.recurrenceResponses
    .where('[scopeId+recurrenceId]')
    .equals([scope.id, recurrenceId])
    .toArray();
}

export function getRecurrenceAdjustments(
  scope: AppScope,
  recurrenceId: string,
): Promise<RecurrenceAdjustment[]> {
  return db.recurrenceAdjustments
    .where('[scopeId+recurrenceId]')
    .equals([scope.id, recurrenceId])
    .toArray();
}

export function persistRecurrence(
  scope: AppScope,
  recurrence: Recurrence,
  changedFields: string[],
): Promise<void> {
  return persistEntity(scope, 'recurrence', recurrence, changedFields);
}

export function persistResponse(
  scope: AppScope,
  response: RecurrenceResponse,
  changedFields: string[],
): Promise<void> {
  return persistEntity(scope, 'recurrenceResponse', response, changedFields);
}

export function persistAdjustment(
  scope: AppScope,
  adjustment: RecurrenceAdjustment,
  changedFields: string[],
): Promise<void> {
  return persistEntity(
    scope,
    'recurrenceAdjustment',
    adjustment,
    changedFields,
  );
}
