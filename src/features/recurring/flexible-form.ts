import {
  compareSortRanks,
  createId,
  createSortRankBetween,
  isDailyPlan,
  normalizeFlexiblePlan,
  normalizeMeasureUnit,
  parseQuantityInput,
  validateFlexiblePlan,
  type FlexiblePlanError,
  type FlexibleRecurrencePlan,
  type RecurrenceAlternative,
  type RecurrenceChild,
  type RecurrenceMeasure,
  type RecurrencePeriod,
  type RecurrenceTiming,
  type RecurrenceWeekday,
  type SupportedLocale,
} from '@/lib/domain';
import { formatQuantity } from '@/lib/i18n';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { formatScheduledTime, parseTimeInput } from '@/lib/time';

export interface ComponentDraft {
  child: RecurrenceChild | null;
  id: string;
  name: string;
  quantity: string;
  unit: string;
}

export interface AlternativeDraft {
  components: ComponentDraft[];
  id: string;
  name: string;
  quantity: string;
  unit: string;
}

export interface FlexibleForm {
  alternativeOrder: FlexibleRecurrencePlan['alternativeOrder'];
  alternatives: AlternativeDraft[];
  countLabel: string;
  end: string;
  groupName: string;
  period: RecurrencePeriod;
  preferredWeekdays: RecurrenceWeekday[];
  start: string;
  time: string;
  timesPerWeek: number;
  timingKind: RecurrenceTiming['kind'];
}

export interface FlexibleFormErrors {
  alternatives?: string;
  plan?: string;
  timing?: string;
}

export type FlexibleFormResult =
  | { errors: FlexibleFormErrors }
  | { plan: FlexibleRecurrencePlan };

type MeasureInput = Pick<ComponentDraft, 'quantity' | 'unit'>;
type MeasureResult = { measure: RecurrenceMeasure | null } | { error: true };

const DEFAULT_TIMES_PER_WEEK = 3;

export function createAlternativeDraft(): AlternativeDraft {
  return { components: [], id: createId(), name: '', quantity: '', unit: '' };
}

export function createComponentDraft(): ComponentDraft {
  return { child: null, id: createId(), name: '', quantity: '', unit: '' };
}

function toMeasureInput(
  measure: RecurrenceMeasure | null | undefined,
  locale: SupportedLocale,
): MeasureInput {
  return measure
    ? { quantity: formatQuantity(measure.target, locale), unit: measure.unit }
    : { quantity: '', unit: '' };
}

function toAlternativeDraft(
  alternative: RecurrenceAlternative,
  locale: SupportedLocale,
): AlternativeDraft {
  return {
    components: alternative.children.map((child) => ({
      child,
      id: child.id,
      name: child.text,
      ...toMeasureInput(child.measure, locale),
    })),
    id: alternative.id,
    name: alternative.name,
    ...toMeasureInput(alternative.measure, locale),
  };
}

function toTimingInput(
  timing: RecurrenceTiming,
  locale: SupportedLocale,
): Pick<FlexibleForm, 'end' | 'period' | 'start' | 'time' | 'timingKind'> {
  const empty = {
    end: '',
    period: 'evening' as const,
    start: '',
    time: '',
    timingKind: timing.kind,
  };

  switch (timing.kind) {
    case 'none':
      return empty;
    case 'period':
      return { ...empty, period: timing.period };
    case 'exact':
      return { ...empty, time: formatScheduledTime(timing.time, locale) };
    case 'interval':
      return {
        ...empty,
        end: formatScheduledTime(timing.end, locale),
        start: formatScheduledTime(timing.start, locale),
      };
  }
}

export function createFlexibleForm(
  plan: FlexibleRecurrencePlan | null,
  locale: SupportedLocale,
): FlexibleForm {
  if (!plan) {
    return {
      alternativeOrder: 'first',
      alternatives: [createAlternativeDraft()],
      countLabel: '',
      groupName: '',
      preferredWeekdays: [],
      timesPerWeek: DEFAULT_TIMES_PER_WEEK,
      ...toTimingInput({ kind: 'none' }, locale),
    };
  }

  return {
    alternativeOrder: plan.alternativeOrder,
    alternatives: plan.alternatives.map((entry) =>
      toAlternativeDraft(entry, locale),
    ),
    countLabel: plan.countLabel ?? '',
    groupName: plan.groupName ?? '',
    preferredWeekdays: plan.preferredWeekdays,
    timesPerWeek: plan.timesPerWeek,
    ...toTimingInput(plan.timing, locale),
  };
}

function readMeasure({ quantity, unit }: MeasureInput): MeasureResult {
  if (!quantity.trim() && !unit.trim()) {
    return { measure: null };
  }

  const target = parseQuantityInput(quantity);

  return target && unit.trim()
    ? { measure: { target, unit: normalizeMeasureUnit(unit) } }
    : { error: true };
}

function readTiming(
  form: FlexibleForm,
  locale: SupportedLocale,
): RecurrenceTiming | null {
  switch (form.timingKind) {
    case 'none':
      return { kind: 'none' };
    case 'period':
      return { kind: 'period', period: form.period };
    case 'exact': {
      const time = parseTimeInput(form.time, locale);

      return time ? { kind: 'exact', time } : null;
    }
    case 'interval': {
      const start = parseTimeInput(form.start, locale);
      const end = parseTimeInput(form.end, locale);

      return start && end && start < end
        ? { end, kind: 'interval', start }
        : null;
    }
  }
}

function isBlank({ name, quantity, unit }: MeasureInput & { name: string }) {
  return !name.trim() && !quantity.trim() && !unit.trim();
}

function collectBranch(
  components: readonly ComponentDraft[],
): ComponentDraft[] {
  const ids = new Set(components.map((component) => component.id));

  return components.filter(
    ({ child }) => !child?.parentId || ids.has(child.parentId),
  );
}

export function removeComponent(
  components: readonly ComponentDraft[],
  componentId: string,
): ComponentDraft[] {
  let remaining = components.filter(({ id }) => id !== componentId);
  let previousLength = -1;

  while (previousLength !== remaining.length) {
    previousLength = remaining.length;
    remaining = collectBranch(remaining);
  }

  return remaining;
}

function readComponents(
  drafts: readonly ComponentDraft[],
): { children: RecurrenceChild[] } | { error: 'measure' | 'name' } {
  const children: RecurrenceChild[] = [];
  let rank = drafts.reduce<string | null>(
    (last, { child }) =>
      child && (last === null || compareSortRanks(child.sortRank, last) > 0)
        ? child.sortRank
        : last,
    null,
  );

  for (const draft of drafts.filter((entry) => !isBlank(entry))) {
    const result = readMeasure(draft);

    if (!draft.name.trim()) {
      return { error: 'name' };
    }

    if ('error' in result) {
      return { error: 'measure' };
    }

    if (!draft.child) {
      rank = createSortRankBetween(rank, null);
    }

    children.push({
      bold: false,
      parentId: null,
      priority: false,
      sortRank: rank ?? '',
      ...draft.child,
      id: draft.id,
      measure: result.measure,
      text: draft.name.trim(),
    });
  }

  return { children };
}

function readAlternative(
  draft: AlternativeDraft,
  labels: Dictionary['routines'],
): RecurrenceAlternative | string {
  const name = draft.name.trim();
  const measure = readMeasure(draft);
  const components = readComponents(draft.components);

  if (!name) {
    return labels.optionNameRequired;
  }

  if ('error' in measure) {
    return labels.measureInvalid.replace('{name}', name);
  }

  if ('error' in components) {
    return (
      components.error === 'name'
        ? labels.componentNameRequired
        : labels.measureInvalid
    ).replace('{name}', name);
  }

  return {
    children: components.children,
    id: draft.id,
    measure: measure.measure,
    name,
  };
}

function describePlanError(
  error: FlexiblePlanError,
  labels: Dictionary['routines'],
): FlexibleFormErrors {
  return error.code === 'timing'
    ? { timing: labels.timeInvalid }
    : { plan: labels.planInvalid };
}

export function readFlexibleForm(
  form: FlexibleForm,
  labels: Dictionary['routines'],
  locale: SupportedLocale,
): FlexibleFormResult {
  const timing = readTiming(form, locale);
  const alternatives = form.alternatives
    .filter((draft) => !isBlank(draft) || draft.components.length > 0)
    .map((draft) => readAlternative(draft, labels));
  const invalidAlternative = alternatives.find(
    (entry): entry is string => typeof entry === 'string',
  );

  if (!timing || invalidAlternative) {
    return {
      errors: {
        alternatives: invalidAlternative,
        timing: timing
          ? undefined
          : form.timingKind === 'interval'
            ? labels.intervalInvalid
            : labels.timeInvalid,
      },
    };
  }

  const plan: FlexibleRecurrencePlan = {
    alternativeOrder: form.alternativeOrder,
    alternatives: alternatives.filter(
      (entry): entry is RecurrenceAlternative => typeof entry !== 'string',
    ),
    countLabel: form.countLabel.trim() || null,
    groupName: form.groupName.trim() || null,
    kind: 'flexible',
    preferredWeekdays: form.preferredWeekdays,
    timesPerWeek: form.timesPerWeek,
    timing,
  };
  const normalized = normalizeFlexiblePlan(
    isDailyPlan(plan) ? { ...plan, preferredWeekdays: [] } : plan,
  );
  const error = validateFlexiblePlan(normalized);

  return error
    ? { errors: describePlanError(error, labels) }
    : { plan: normalized };
}
