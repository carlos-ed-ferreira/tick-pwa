import type {
  AppScope,
  LocalDateString,
  Recurrence,
  RecurrenceAdjustment,
  RecurrenceContent,
  RecurrenceExecution,
  RecurrenceMeasure,
  RecurrenceQuantity,
  RecurrenceResponse,
  RecurrenceResponseStatus,
} from '@/lib/domain';
import {
  buildRecurrenceResponseId,
  canRespondOnDate,
  describeFlexibleOccurrence,
  getFlexibleItemMeasure,
  getItemMeasure,
  getOccurrencesForDate,
  getPlanAt,
  getQuantityStatus,
  validateQuantityValue,
} from '@/lib/domain';
import { db } from './database';
import { createSyncMetadata, createTimestamp } from './entity-metadata';
import { touchEntity } from './entity-persistence';
import { withSkipped } from './recurrence-adjustment-state';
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

interface AnswerContext {
  adjustment: RecurrenceAdjustment | null;
  content: RecurrenceContent;
  execution: RecurrenceExecution | null;
  measure: RecurrenceMeasure | null;
}

function hasItem(content: RecurrenceContent, itemId: string | null): boolean {
  return itemId === null || content.children.some(({ id }) => id === itemId);
}

function getFixedContext(
  { date, itemId }: ResponseTarget,
  recurrence: Recurrence,
  responses: RecurrenceResponse[],
): AnswerContext | null {
  const [occurrence] = getOccurrencesForDate({
    date,
    recurrences: [recurrence],
    responses,
  });

  return occurrence && hasItem(occurrence.content, itemId)
    ? {
        adjustment: null,
        content: occurrence.content,
        execution: null,
        measure: getItemMeasure(occurrence.content, itemId),
      }
    : null;
}

function getFlexibleContext(
  { alternativeId, date, itemId, today }: ResponseTarget,
  recurrence: Recurrence,
  adjustments: RecurrenceAdjustment[],
  responses: RecurrenceResponse[],
): AnswerContext | null {
  const occurrence = describeFlexibleOccurrence({
    adjustments,
    date,
    recurrence,
    responses,
    today,
  });

  if (!occurrence) {
    return null;
  }

  const alternative = alternativeId
    ? occurrence.plan.alternatives.find(({ id }) => id === alternativeId)
    : occurrence.alternative;

  if (alternative === undefined) {
    return null;
  }

  const content = alternative
    ? {
        ...occurrence.content,
        children: alternative.children,
        measure: alternative.measure,
      }
    : occurrence.content;

  return hasItem(content, itemId)
    ? {
        adjustment: occurrence.adjustment,
        content,
        execution: {
          alternative,
          plannedDate: occurrence.plannedDate,
          timing: occurrence.timing,
        },
        measure: getFlexibleItemMeasure(content, itemId),
      }
    : null;
}

async function getAnswerContext(
  target: ResponseTarget,
  recurrence: Recurrence,
): Promise<AnswerContext | null> {
  const responses = await getRecurrenceResponses(target.scope, recurrence.id);
  const isFlexible =
    getPlanAt(recurrence.schedule, target.date) !== null ||
    responses.some(
      (response) =>
        response.date === target.date &&
        response.deletedAt === null &&
        Boolean(response.execution),
    );

  if (!isFlexible) {
    return target.alternativeId
      ? null
      : getFixedContext(target, recurrence, responses);
  }

  return getFlexibleContext(
    target,
    recurrence,
    await getRecurrenceAdjustments(target.scope, recurrence.id),
    responses,
  );
}

interface ResponseAnswer {
  execution?: RecurrenceExecution | null;
  quantity: RecurrenceQuantity | null;
  status: RecurrenceResponseStatus;
}

function isSameAnswer(
  existing: RecurrenceResponse | undefined,
  answer: ResponseAnswer | null,
): boolean {
  if (!existing || existing.deletedAt) {
    return answer === null;
  }

  return (
    answer !== null &&
    existing.status === answer.status &&
    JSON.stringify(existing.quantity ?? null) ===
      JSON.stringify(answer.quantity) &&
    JSON.stringify(existing.execution ?? null) ===
      JSON.stringify(answer.execution ?? null)
  );
}

async function writeResponse({
  answer,
  date,
  itemId,
  recurrenceId,
  scope,
}: {
  answer: ResponseAnswer | null;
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

  if (isSameAnswer(existing, answer)) {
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
        ...(answer as ResponseAnswer),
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

async function removeForeignChildResponses(
  { date, recurrenceId, scope }: ResponseTarget,
  content: RecurrenceContent,
): Promise<void> {
  const responses = await getRecurrenceResponses(scope, recurrenceId);

  for (const response of responses) {
    if (
      response.date === date &&
      response.deletedAt === null &&
      !hasItem(content, response.itemId)
    ) {
      const next = touchEntity(scope, response);

      await persistResponse(scope, { ...next, deletedAt: next.updatedAt }, [
        'deletedAt',
      ]);
    }
  }
}

async function applyExecutionEffects(
  target: ResponseTarget,
  context: AnswerContext,
): Promise<void> {
  if (context.adjustment?.skipped) {
    await persistAdjustment(
      target.scope,
      touchEntity(target.scope, withSkipped(context.adjustment, false)),
      ['skipped', 'deletedAt'],
    );
  }

  if (context.execution && target.itemId === null) {
    await removeForeignChildResponses(target, context.content);
  }
}

function respond(
  target: ResponseTarget,
  resolveAnswer: (
    measure: RecurrenceMeasure | null,
  ) => ResponseAnswer | null | false,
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
      const context = recurrence
        ? await getAnswerContext(target, recurrence)
        : null;

      if (!context) {
        return false;
      }

      const answer = resolveAnswer(context.measure);

      if (answer === false) {
        return false;
      }

      if (answer) {
        await applyExecutionEffects(target, context);
      }

      await writeResponse({
        ...target,
        answer:
          answer && target.itemId === null && context.execution
            ? { ...answer, execution: context.execution }
            : answer,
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
  return respond(target, (measure) => {
    if (measure && status !== null) {
      return false;
    }

    return status === null ? null : { quantity: null, status };
  });
}

export function setRecurrenceQuantity({
  value,
  ...target
}: ResponseTarget & {
  value: number | null;
}): Promise<boolean> {
  return respond(target, (measure) => {
    if (value === null) {
      return null;
    }

    if (!measure || !validateQuantityValue(value)) {
      return false;
    }

    const quantity = { ...measure, value };

    return { quantity, status: getQuantityStatus(quantity) };
  });
}

export function completeRecurrence(
  target: Omit<ResponseTarget, 'itemId'> & { itemId?: string | null },
): Promise<boolean> {
  return respond({ ...target, itemId: target.itemId ?? null }, (measure) => ({
    quantity: measure ? { ...measure, value: measure.target } : null,
    status: 'done',
  }));
}
