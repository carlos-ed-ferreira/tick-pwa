import type {
  AppScope,
  LocalDateString,
  RecurrenceAnswer,
  RecurrenceAnswerContext,
  RecurrenceAnswerResolver,
  RecurrenceResponse,
  RecurrenceResponseStatus,
} from '@/lib/domain';
import {
  answerAsCompleted,
  answerWithQuantity,
  answerWithStatus,
  buildRecurrenceResponseId,
  canRespondOnDate,
  getForeignChildResponses,
  getRecurrenceAnswerContext,
  isSameRecurrenceAnswer,
  withRecurrenceExecution,
  withSkipped,
} from '@/lib/domain';
import { db } from './database';
import { createSyncMetadata, createTimestamp } from './entity-metadata';
import { touchEntity } from './entity-persistence';
import {
  getRecurrenceAdjustments,
  getRecurrenceResponses,
  getScopedRecurrence,
  persistAdjustment,
  persistResponse,
} from './recurrence-store';

interface ResponseTarget {
  alternativeId?: string;
  date: LocalDateString;
  itemId: string | null;
  recurrenceId: string;
  scope: AppScope;
  today: LocalDateString;
}

async function writeResponse({
  answer,
  date,
  itemId,
  recurrenceId,
  scope,
}: {
  answer: RecurrenceAnswer | null;
  date: LocalDateString;
  itemId: string | null;
  recurrenceId: string;
  scope: AppScope;
}): Promise<void> {
  const id = buildRecurrenceResponseId({
    date,
    itemId,
    recurrenceId,
    scopeId: scope.id,
  });
  const existing = await db.recurrenceResponses.get(id);

  if (isSameRecurrenceAnswer(existing, answer)) {
    return;
  }

  if (!existing) {
    const now = createTimestamp();

    await persistResponse(
      scope,
      {
        id,
        scopeId: scope.id,
        recurrenceId,
        date,
        itemId,
        ...(answer as RecurrenceAnswer),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        ...createSyncMetadata(scope, now),
      },
      ['created'],
    );
    return;
  }

  const next = touchEntity(scope, existing);

  await persistResponse(
    scope,
    answer
      ? { ...next, ...answer, deletedAt: null }
      : { ...next, deletedAt: next.updatedAt },
    ['status', 'quantity', 'execution', 'deletedAt'],
  );
}

async function applyExecutionEffects(
  target: ResponseTarget,
  context: RecurrenceAnswerContext,
  responses: readonly RecurrenceResponse[],
): Promise<void> {
  const { scope } = target;

  if (context.adjustment?.skipped) {
    await persistAdjustment(
      scope,
      touchEntity(scope, withSkipped(context.adjustment, false)),
      ['skipped', 'deletedAt'],
    );
  }

  for (const response of getForeignChildResponses(target, context, responses)) {
    const next = touchEntity(scope, response);

    await persistResponse(scope, { ...next, deletedAt: next.updatedAt }, [
      'deletedAt',
    ]);
  }
}

function respond(
  target: ResponseTarget,
  resolveAnswer: RecurrenceAnswerResolver,
): Promise<boolean> {
  if (!canRespondOnDate(target.date, target.today)) {
    return Promise.resolve(false);
  }

  return db.transaction(
    'rw',
    db.syncOutbox,
    db.recurrences,
    db.recurrenceAdjustments,
    db.recurrenceResponses,
    async () => {
      const recurrence = await getScopedRecurrence(
        target.scope,
        target.recurrenceId,
      );

      if (!recurrence) {
        return false;
      }

      const responses = await getRecurrenceResponses(
        target.scope,
        recurrence.id,
      );
      const context = getRecurrenceAnswerContext(target, {
        adjustments: await getRecurrenceAdjustments(
          target.scope,
          recurrence.id,
        ),
        recurrence,
        responses,
      });

      if (!context) {
        return false;
      }

      const answer = resolveAnswer(context.measure);

      if (answer === false) {
        return false;
      }

      if (answer) {
        await applyExecutionEffects(target, context, responses);
      }

      await writeResponse({
        ...target,
        answer: withRecurrenceExecution(answer, context, target.itemId),
      });

      return true;
    },
  );
}

export function setRecurrenceResponse({
  status,
  ...target
}: ResponseTarget & {
  status: RecurrenceResponseStatus | null;
}): Promise<boolean> {
  return respond(target, answerWithStatus(status));
}

export function setRecurrenceQuantity({
  value,
  ...target
}: ResponseTarget & {
  value: number | null;
}): Promise<boolean> {
  return respond(target, answerWithQuantity(value));
}

export function completeRecurrence(
  target: Omit<ResponseTarget, 'itemId'> & { itemId?: string | null },
): Promise<boolean> {
  return respond(
    { ...target, itemId: target.itemId ?? null },
    answerAsCompleted,
  );
}
