import {
  describeFlexibleOccurrence,
  getFlexibleItemMeasure,
} from './flexible-recurrence';
import { getOccurrencesForDate, getPlanAt } from './recurrence';
import {
  getItemMeasure,
  getQuantityStatus,
  validateQuantityValue,
} from './recurrence-quantity';
import type {
  LocalDateString,
  Recurrence,
  RecurrenceAdjustment,
  RecurrenceContent,
  RecurrenceExecution,
  RecurrenceMeasure,
  RecurrenceQuantity,
  RecurrenceResponse,
  RecurrenceResponseStatus,
} from './types';

export interface RecurrenceAnswerTarget {
  alternativeId?: string;
  date: LocalDateString;
  itemId: string | null;
  today: LocalDateString;
}

export interface RecurrenceAnswerContext {
  adjustment: RecurrenceAdjustment | null;
  content: RecurrenceContent;
  execution: RecurrenceExecution | null;
  measure: RecurrenceMeasure | null;
}

export interface RecurrenceAnswer {
  execution?: RecurrenceExecution | null;
  quantity: RecurrenceQuantity | null;
  status: RecurrenceResponseStatus;
}

export type RecurrenceAnswerResolver = (
  measure: RecurrenceMeasure | null,
) => RecurrenceAnswer | null | false;

interface RecurrenceAnswerData {
  adjustments: readonly RecurrenceAdjustment[];
  recurrence: Recurrence;
  responses: readonly RecurrenceResponse[];
}

function hasItem(content: RecurrenceContent, itemId: string | null): boolean {
  return itemId === null || content.children.some(({ id }) => id === itemId);
}

function getFixedContext(
  { date, itemId }: RecurrenceAnswerTarget,
  { recurrence, responses }: RecurrenceAnswerData,
): RecurrenceAnswerContext | null {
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
  { alternativeId, date, itemId, today }: RecurrenceAnswerTarget,
  data: RecurrenceAnswerData,
): RecurrenceAnswerContext | null {
  const occurrence = describeFlexibleOccurrence({ ...data, date, today });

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

export function getRecurrenceAnswerContext(
  target: RecurrenceAnswerTarget,
  data: RecurrenceAnswerData,
): RecurrenceAnswerContext | null {
  const isFlexible =
    getPlanAt(data.recurrence.schedule, target.date) !== null ||
    data.responses.some(
      (response) =>
        response.date === target.date &&
        response.deletedAt === null &&
        Boolean(response.execution),
    );

  if (isFlexible) {
    return getFlexibleContext(target, data);
  }

  return target.alternativeId ? null : getFixedContext(target, data);
}

export function withRecurrenceExecution(
  answer: RecurrenceAnswer | null,
  { execution }: RecurrenceAnswerContext,
  itemId: string | null,
): RecurrenceAnswer | null {
  return answer && itemId === null && execution
    ? { ...answer, execution }
    : answer;
}

export function getForeignChildResponses(
  { date, itemId }: RecurrenceAnswerTarget,
  { content, execution }: RecurrenceAnswerContext,
  responses: readonly RecurrenceResponse[],
): RecurrenceResponse[] {
  return execution && itemId === null
    ? responses.filter(
        (response) =>
          response.date === date &&
          response.deletedAt === null &&
          !hasItem(content, response.itemId),
      )
    : [];
}

export function isSameRecurrenceAnswer(
  existing: RecurrenceResponse | undefined,
  answer: RecurrenceAnswer | null,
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

export function answerWithStatus(
  status: RecurrenceResponseStatus | null,
): RecurrenceAnswerResolver {
  return (measure) => {
    if (measure && status !== null) {
      return false;
    }

    return status === null ? null : { quantity: null, status };
  };
}

export function answerWithQuantity(
  value: number | null,
): RecurrenceAnswerResolver {
  return (measure) => {
    if (value === null) {
      return null;
    }

    if (!measure || !validateQuantityValue(value)) {
      return false;
    }

    const quantity = { ...measure, value };

    return { quantity, status: getQuantityStatus(quantity) };
  };
}

export function answerAsCompleted(
  measure: RecurrenceMeasure | null,
): RecurrenceAnswer {
  return {
    quantity: measure ? { ...measure, value: measure.target } : null,
    status: 'done',
  };
}
