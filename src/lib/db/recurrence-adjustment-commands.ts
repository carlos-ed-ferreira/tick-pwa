import type {
  AppScope,
  FlexibleMoveError,
  FlexibleOccurrence,
  LocalDateString,
  RecurrenceAdjustment,
  RecurrenceResponse,
  RecurrenceTiming,
} from '@/lib/domain';
import {
  buildRecurrenceAdjustmentId,
  describeFlexibleOccurrence,
  isCalendarDate,
  isPlannedDate,
  isValidRecurrenceTiming,
  validateFlexibleMove,
} from '@/lib/domain';
import { db } from './database';
import { createSyncMetadata, createTimestamp } from './entity-metadata';
import { touchEntity } from './entity-persistence';
import { settleAdjustment } from './recurrence-adjustment-state';
import {
  getRecurrenceAdjustments,
  getRecurrenceResponses,
  getScopedRecurrence,
  persistAdjustment,
} from './recurrence-store';

export interface FlexibleOccurrenceChanges {
  alternativeId?: string | null;
  date?: LocalDateString;
  skipped?: boolean;
  timing?: RecurrenceTiming | null;
}

export type FlexibleAdjustmentError =
  | FlexibleMoveError
  | 'not_found'
  | 'recorded'
  | 'invalid_alternative'
  | 'invalid_timing';

export type FlexibleAdjustmentResult =
  | { ok: true }
  | { ok: false; error: FlexibleAdjustmentError };

interface OccurrenceTarget {
  date: LocalDateString;
  recurrenceId: string;
  scope: AppScope;
  today: LocalDateString;
}

interface AdjustmentContext {
  adjustments: RecurrenceAdjustment[];
  occurrence: FlexibleOccurrence;
  responses: RecurrenceResponse[];
}

function createAdjustment(
  scope: AppScope,
  { plannedDate, recurrence }: FlexibleOccurrence,
): RecurrenceAdjustment {
  const now = createTimestamp();

  return {
    id: buildRecurrenceAdjustmentId({
      plannedDate,
      recurrenceId: recurrence.id,
      scopeId: scope.id,
    }),
    scopeId: scope.id,
    recurrenceId: recurrence.id,
    plannedDate,
    movedTo: null,
    alternativeId: null,
    timing: null,
    skipped: false,
    extra: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...createSyncMetadata(scope, now),
  };
}

function findChangeError(
  { alternativeId, date, timing }: FlexibleOccurrenceChanges,
  { adjustments, occurrence, responses }: AdjustmentContext,
  today: LocalDateString,
): FlexibleAdjustmentError | null {
  if (occurrence.response) {
    return 'recorded';
  }

  if (
    alternativeId &&
    !occurrence.plan.alternatives.some(({ id }) => id === alternativeId)
  ) {
    return 'invalid_alternative';
  }

  if (timing && !isValidRecurrenceTiming(timing)) {
    return 'invalid_timing';
  }

  return date
    ? validateFlexibleMove({
        adjustments,
        occurrence,
        responses,
        targetDate: date,
        today,
      })
    : null;
}

function applyChanges(
  base: RecurrenceAdjustment,
  occurrence: FlexibleOccurrence,
  { alternativeId, date, skipped, timing }: FlexibleOccurrenceChanges,
): RecurrenceAdjustment {
  const { plannedDate, recurrence, suggestedAlternativeId } = occurrence;
  const effectiveDate = date ?? occurrence.date;

  return {
    ...base,
    movedTo: effectiveDate === plannedDate ? null : effectiveDate,
    alternativeId:
      alternativeId === undefined
        ? base.alternativeId
        : alternativeId === suggestedAlternativeId
          ? null
          : alternativeId,
    timing: timing === undefined ? base.timing : timing,
    skipped: skipped ?? base.skipped,
    extra: base.extra || !isPlannedDate(recurrence, plannedDate),
  };
}

function hasSameState(
  left: RecurrenceAdjustment,
  right: RecurrenceAdjustment,
): boolean {
  const toState = (adjustment: RecurrenceAdjustment) =>
    JSON.stringify([
      adjustment.movedTo,
      adjustment.alternativeId,
      adjustment.timing,
      adjustment.skipped,
      adjustment.extra,
      adjustment.deletedAt === null,
    ]);

  return toState(left) === toState(right);
}

async function writeAdjustment(
  scope: AppScope,
  { adjustments, occurrence }: AdjustmentContext,
  changes: FlexibleOccurrenceChanges,
): Promise<void> {
  const blank = createAdjustment(scope, occurrence);
  const existing = adjustments.find(({ id }) => id === blank.id);
  const base = existing?.deletedAt
    ? {
        ...blank,
        createdAt: existing.createdAt,
        remoteRevision: existing.remoteRevision,
      }
    : (existing ?? blank);
  const next = settleAdjustment(
    applyChanges(base, occurrence, changes),
    createTimestamp(),
  );

  if (existing ? hasSameState(existing, next) : next.deletedAt) {
    return;
  }

  await persistAdjustment(scope, touchEntity(scope, next), [
    'movedTo',
    'alternativeId',
    'timing',
    'skipped',
    'extra',
    'deletedAt',
  ]);
}

async function readContext({
  date,
  recurrenceId,
  scope,
  today,
}: OccurrenceTarget): Promise<AdjustmentContext | null> {
  const recurrence = isCalendarDate(date)
    ? await getScopedRecurrence(scope, recurrenceId)
    : null;

  if (!recurrence) {
    return null;
  }

  const adjustments = await getRecurrenceAdjustments(scope, recurrenceId);
  const responses = await getRecurrenceResponses(scope, recurrenceId);
  const occurrence = describeFlexibleOccurrence({
    adjustments,
    date,
    recurrence,
    responses,
    today,
  });

  return occurrence ? { adjustments, occurrence, responses } : null;
}

export function adjustFlexibleOccurrence({
  changes,
  ...target
}: OccurrenceTarget & {
  changes: FlexibleOccurrenceChanges;
}): Promise<FlexibleAdjustmentResult> {
  return db.transaction(
    'rw',
    db.syncOutbox,
    db.recurrences,
    db.recurrenceAdjustments,
    db.recurrenceResponses,
    async (): Promise<FlexibleAdjustmentResult> => {
      const context = await readContext(target);

      if (!context) {
        return { ok: false, error: 'not_found' };
      }

      const error = findChangeError(changes, context, target.today);

      if (error) {
        return { ok: false, error };
      }

      await writeAdjustment(target.scope, context, changes);

      return { ok: true };
    },
  );
}

export function resetFlexibleOccurrence(
  target: OccurrenceTarget,
): Promise<FlexibleAdjustmentResult> {
  return db.transaction(
    'rw',
    db.syncOutbox,
    db.recurrences,
    db.recurrenceAdjustments,
    db.recurrenceResponses,
    async (): Promise<FlexibleAdjustmentResult> => {
      const context = await readContext(target);

      if (!context) {
        return { ok: false, error: 'not_found' };
      }

      const { adjustment, response } = context.occurrence;

      if (response) {
        return { ok: false, error: 'recorded' };
      }

      if (adjustment) {
        const next = touchEntity(target.scope, adjustment);

        await persistAdjustment(
          target.scope,
          { ...next, deletedAt: next.updatedAt },
          ['deletedAt'],
        );
      }

      return { ok: true };
    },
  );
}
