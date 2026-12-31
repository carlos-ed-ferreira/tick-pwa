import { DAYS_IN_WEEK } from './calendar-date';
import {
  normalizeMeasureUnit,
  validateRecurrenceMeasure,
} from './recurrence-quantity';
import type {
  FlexibleRecurrencePlan,
  RecurrenceAlternative,
  RecurrenceChild,
  RecurrenceMeasure,
  RecurrencePeriod,
  RecurrenceTiming,
} from './types';

export type FlexiblePlanErrorCode =
  | 'frequency'
  | 'weekdays'
  | 'timing'
  | 'alternatives'
  | 'alternative_name'
  | 'measure'
  | 'component'
  | 'label';

export interface FlexiblePlanError {
  code: FlexiblePlanErrorCode;
  alternativeId?: string;
  componentId?: string;
}

export const MAX_PLAN_ALTERNATIVES = 20;
export const MAX_ALTERNATIVE_COMPONENTS = 50;
export const MAX_PLAN_LABEL_LENGTH = 60;
export const MAX_PLAN_TEXT_LENGTH = 200;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/u;
const recurrencePeriods: readonly RecurrencePeriod[] = [
  'morning',
  'afternoon',
  'evening',
];
const periodSortKeys: Record<RecurrencePeriod, string> = {
  morning: '08:00',
  afternoon: '14:00',
  evening: '19:00',
};

export function isTimeOfDay(value: unknown): value is string {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

export function isRecurrencePeriod(value: unknown): value is RecurrencePeriod {
  return recurrencePeriods.includes(value as RecurrencePeriod);
}

export function isValidRecurrenceTiming(timing: RecurrenceTiming): boolean {
  switch (timing?.kind) {
    case 'none':
      return true;
    case 'exact':
      return isTimeOfDay(timing.time);
    case 'interval':
      return (
        isTimeOfDay(timing.start) &&
        isTimeOfDay(timing.end) &&
        timing.start < timing.end
      );
    case 'period':
      return isRecurrencePeriod(timing.period);
    default:
      return false;
  }
}

export function getTimingSortKey(timing: RecurrenceTiming): string {
  switch (timing.kind) {
    case 'exact':
      return timing.time;
    case 'interval':
      return timing.start;
    case 'period':
      return periodSortKeys[timing.period];
    case 'none':
      return '99:99';
  }
}

function normalizeMeasure(
  measure: RecurrenceMeasure | null | undefined,
): RecurrenceMeasure | null {
  return measure
    ? { target: measure.target, unit: normalizeMeasureUnit(measure.unit) }
    : null;
}

function normalizeText(text: string): string {
  return text.trim().replace(/\s+/gu, ' ');
}

function normalizeAlternative(
  alternative: RecurrenceAlternative,
): RecurrenceAlternative {
  return {
    id: alternative.id,
    name: normalizeText(alternative.name),
    measure: normalizeMeasure(alternative.measure),
    children: alternative.children.map((child) => ({
      ...child,
      text: normalizeText(child.text),
      measure: normalizeMeasure(child.measure),
    })),
  };
}

export function normalizeFlexiblePlan(
  plan: FlexibleRecurrencePlan,
): FlexibleRecurrencePlan {
  return {
    kind: 'flexible',
    timesPerWeek: plan.timesPerWeek,
    preferredWeekdays: [...new Set(plan.preferredWeekdays)].sort(),
    timing: plan.timing,
    alternatives: plan.alternatives.map(normalizeAlternative),
    alternativeOrder: plan.alternativeOrder,
    groupName: normalizeText(plan.groupName ?? '') || null,
    countLabel: normalizeText(plan.countLabel ?? '') || null,
  };
}

function isValidText(text: string): boolean {
  return text.length > 0 && text.length <= MAX_PLAN_TEXT_LENGTH;
}

function isValidOptionalMeasure(
  measure: RecurrenceMeasure | null | undefined,
): boolean {
  return !measure || validateRecurrenceMeasure(measure) === null;
}

function hasUniqueIds(items: readonly { id: string }[]): boolean {
  return new Set(items.map((item) => item.id)).size === items.length;
}

function isValidComponentParent(
  child: RecurrenceChild,
  children: readonly RecurrenceChild[],
): boolean {
  if (child.parentId === null) {
    return true;
  }

  const position = children.findIndex((entry) => entry.id === child.id);

  return children
    .slice(0, position)
    .some((entry) => entry.id === child.parentId && !entry.measure);
}

function validateComponent(
  child: RecurrenceChild,
  children: readonly RecurrenceChild[],
): FlexiblePlanErrorCode | null {
  if (!isValidText(child.text) || !isValidComponentParent(child, children)) {
    return 'component';
  }

  return isValidOptionalMeasure(child.measure) ? null : 'measure';
}

function validateAlternative(
  alternative: RecurrenceAlternative,
): FlexiblePlanError | null {
  const alternativeId = alternative.id;

  if (!isValidText(alternative.name)) {
    return { code: 'alternative_name', alternativeId };
  }

  if (!isValidOptionalMeasure(alternative.measure)) {
    return { code: 'measure', alternativeId };
  }

  if (
    alternative.children.length > MAX_ALTERNATIVE_COMPONENTS ||
    !hasUniqueIds(alternative.children)
  ) {
    return { code: 'component', alternativeId };
  }

  for (const child of alternative.children) {
    const code = validateComponent(child, alternative.children);

    if (code) {
      return { code, alternativeId, componentId: child.id };
    }
  }

  return null;
}

function validateFrequency(
  plan: FlexibleRecurrencePlan,
): FlexiblePlanErrorCode | null {
  if (
    !Number.isInteger(plan.timesPerWeek) ||
    plan.timesPerWeek < 1 ||
    plan.timesPerWeek > DAYS_IN_WEEK
  ) {
    return 'frequency';
  }

  return plan.preferredWeekdays.every(
    (weekday) => Number.isInteger(weekday) && weekday >= 0 && weekday <= 6,
  )
    ? null
    : 'weekdays';
}

function validateLabels(plan: FlexibleRecurrencePlan): boolean {
  return [plan.groupName, plan.countLabel].every(
    (label) => (label?.length ?? 0) <= MAX_PLAN_LABEL_LENGTH,
  );
}

export function validateFlexiblePlan(
  plan: FlexibleRecurrencePlan,
): FlexiblePlanError | null {
  const frequencyError = validateFrequency(plan);

  if (frequencyError) {
    return { code: frequencyError };
  }

  if (!isValidRecurrenceTiming(plan.timing)) {
    return { code: 'timing' };
  }

  if (!validateLabels(plan)) {
    return { code: 'label' };
  }

  if (
    plan.alternatives.length > MAX_PLAN_ALTERNATIVES ||
    !hasUniqueIds(plan.alternatives) ||
    !['first', 'rotate'].includes(plan.alternativeOrder)
  ) {
    return { code: 'alternatives' };
  }

  for (const alternative of plan.alternatives) {
    const error = validateAlternative(alternative);

    if (error) {
      return error;
    }
  }

  return null;
}
