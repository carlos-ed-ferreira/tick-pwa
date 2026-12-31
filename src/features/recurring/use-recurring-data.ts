'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import type {
  AppScope,
  LocalDateString,
  Recurrence,
  RecurrenceResponse,
  RecurrenceAdjustment,
} from '@/lib/domain';
import { db } from '@/lib/db';

export function useRecurrences(
  scope: AppScope | null,
): Recurrence[] | undefined {
  return useLiveQuery(
    () =>
      scope
        ? db.recurrences
            .where('scopeId')
            .equals(scope.id)
            .filter((recurrence) => recurrence.deletedAt === null)
            .toArray()
        : [],
    [scope?.id],
  );
}

export function useRecurrenceAdjustments(scope: AppScope | null) {
  return useLiveQuery<RecurrenceAdjustment[]>(
    () =>
      scope
        ? db.recurrenceAdjustments
            .where('scopeId')
            .equals(scope.id)
            .filter((item) => item.deletedAt === null)
            .toArray()
        : [],
    [scope?.id],
  );
}

export function useRecurrenceResponses(
  scope: AppScope | null,
  date?: LocalDateString,
): RecurrenceResponse[] | undefined {
  return useLiveQuery(
    () =>
      scope
        ? (date
            ? db.recurrenceResponses
                .where('[scopeId+date]')
                .equals([scope.id, date])
            : db.recurrenceResponses.where('scopeId').equals(scope.id)
          )
            .filter((response) => response.deletedAt === null)
            .toArray()
        : [],
    [scope?.id, date],
  );
}
