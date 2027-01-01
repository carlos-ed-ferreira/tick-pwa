import { isCategoryAllowedInArea } from './area';
import { shiftDate } from './calendar-date';
import {
  appendScheduleSegment,
  getLatestPlan,
  isRecurrencePaused,
  isSameRecurrenceContent,
  pickRecurrenceContent,
  replaceContentForward,
  validateRecurrenceRule,
} from './recurrence';
import { normalizeFlexiblePlan, validateFlexiblePlan } from './recurrence-plan';
import {
  isMeasurableItem,
  normalizeMeasureUnit,
  validateRecurrenceMeasure,
} from './recurrence-quantity';
import type {
  CategoryTag,
  LocalDateString,
  Recurrence,
  RecurrenceContent,
  RecurrenceMeasure,
  RecurrenceProgram,
  RecurrenceResponse,
  RecurrenceScheduleSegment,
} from './types';

export type RecurrenceContentMode = 'all' | 'forward';

export function normalizeRecurrenceProgram(
  program: RecurrenceProgram,
): RecurrenceProgram {
  if (program.kind === 'flexible') {
    const plan = normalizeFlexiblePlan(program);

    if (validateFlexiblePlan(plan) !== null) {
      throw new Error('invalid_recurrence_plan');
    }

    return plan;
  }

  if (validateRecurrenceRule(program) !== null) {
    throw new Error('invalid_recurrence_rule');
  }

  return program;
}

export function createInitialSchedule(
  program: RecurrenceProgram,
  today: LocalDateString,
): RecurrenceScheduleSegment[] {
  return [{ from: program.kind === 'flexible' ? today : null, rule: program }];
}

function normalizeMeasure(
  measure: RecurrenceMeasure | null | undefined,
  measurable: boolean,
): RecurrenceMeasure | null {
  if (!measure) {
    return null;
  }

  const normalized = {
    target: measure.target,
    unit: normalizeMeasureUnit(measure.unit),
  };

  if (!measurable || validateRecurrenceMeasure(normalized) !== null) {
    throw new Error('invalid_recurrence_measure');
  }

  return normalized;
}

function resolveCategoryTagId(
  categoryTag: CategoryTag | null | undefined,
  areaId: string | null | undefined,
): string | null {
  return categoryTag &&
    categoryTag.deletedAt === null &&
    categoryTag.surface === 'recurrence' &&
    isCategoryAllowedInArea(categoryTag, areaId)
    ? categoryTag.id
    : null;
}

export function normalizeRecurrenceContent({
  areaId,
  categoryTag,
  content,
}: {
  areaId: string | null | undefined;
  categoryTag: CategoryTag | null | undefined;
  content: RecurrenceContent;
}): RecurrenceContent {
  const text = content.text.trim();

  if (!text) {
    throw new Error('invalid_recurrence_text');
  }

  const picked = pickRecurrenceContent(content);

  return {
    ...picked,
    text,
    categoryTagId: resolveCategoryTagId(categoryTag, areaId),
    children: picked.children.map((child) => ({
      ...child,
      measure: normalizeMeasure(
        child.measure,
        isMeasurableItem(picked, child.id),
      ),
    })),
    measure: normalizeMeasure(picked.measure, isMeasurableItem(picked, null)),
  };
}

function getMeasureKey(content: RecurrenceContent): string {
  const picked = pickRecurrenceContent(content);

  return JSON.stringify([
    picked.measure,
    picked.children.map((child) => [child.id, child.measure]),
  ]);
}

function resolveForwardCut(
  responses: readonly RecurrenceResponse[],
  today: LocalDateString,
): LocalDateString {
  const answeredToday = responses.some(
    (response) => response.date === today && response.deletedAt === null,
  );

  return answeredToday ? shiftDate(today, 1) : today;
}

export function applyRecurrenceContent({
  content,
  contentMode,
  recurrence,
  responses,
  today,
}: {
  content: RecurrenceContent;
  contentMode: RecurrenceContentMode;
  recurrence: Recurrence;
  responses: readonly RecurrenceResponse[];
  today: LocalDateString;
}): Recurrence {
  if (isSameRecurrenceContent(recurrence, content)) {
    return recurrence;
  }

  if (
    getMeasureKey(recurrence) !== getMeasureKey(content) &&
    responses.length > 0
  ) {
    return replaceContentForward(recurrence, content, shiftDate(today, 1));
  }

  return contentMode === 'forward'
    ? replaceContentForward(
        recurrence,
        content,
        resolveForwardCut(responses, today),
      )
    : { ...recurrence, ...content, contentHistory: [] };
}

export function applyRecurrenceRule({
  recurrence,
  responses,
  rule,
  today,
}: {
  recurrence: Recurrence;
  responses: readonly RecurrenceResponse[];
  rule: RecurrenceProgram | undefined;
  today: LocalDateString;
}): Recurrence {
  if (!rule || isRecurrencePaused(recurrence.schedule)) {
    return recurrence;
  }

  const program = normalizeRecurrenceProgram(rule);
  const isFlexible =
    program.kind === 'flexible' || getLatestPlan(recurrence.schedule) !== null;
  const from = isFlexible ? resolveForwardCut(responses, today) : today;
  const schedule = appendScheduleSegment(recurrence.schedule, from, program);

  return schedule === recurrence.schedule
    ? recurrence
    : { ...recurrence, schedule };
}
