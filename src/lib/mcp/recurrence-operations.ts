import type {
  FlexibleRecurrencePlan,
  LocalDateString,
  Recurrence,
  RecurrenceAdjustment,
  RecurrenceAnswer,
  RecurrenceAnswerContext,
  RecurrenceAnswerResolver,
  RecurrenceChild,
  RecurrenceContent,
  RecurrenceMeasure,
  RecurrenceProgram,
  RecurrenceResponse,
  RecurrenceTiming,
} from '@/lib/domain';
import {
  answerAsCompleted,
  answerWithQuantity,
  answerWithStatus,
  applyRecurrenceContent,
  applyRecurrenceRule,
  buildRecurrenceResponseId,
  canRespondOnDate,
  createId,
  createInitialSchedule,
  getForeignChildResponses,
  getRecurrenceAnswerContext,
  isRecurrencePaused,
  isSameRecurrenceAnswer,
  normalizeRecurrenceContent,
  normalizeRecurrenceProgram,
  pauseSchedule,
  pickRecurrenceContent,
  resumeSchedule,
  withRecurrenceExecution,
  withSkipped,
} from '@/lib/domain';
import type { AccountStore, EntityChange } from './account-store';
import {
  buildEntity,
  changeEntity,
  requireEntity,
  softDelete,
  writeAtomically,
} from './account-store';
import {
  createCategoryResolver,
  readCatalog,
  readToday,
  requireArea,
  requireCategory,
  type Catalog,
} from './catalog';
import { ToolInputError } from './tool-errors';
import { placeTreeInputs } from './tree-input';

export interface RecurrenceItemInput {
  bold?: boolean;
  children?: RecurrenceItemInput[];
  measure?: RecurrenceMeasure | null;
  priority?: boolean;
  text: string;
}

export interface FlexibleRuleInput {
  alternative_order?: FlexibleRecurrencePlan['alternativeOrder'];
  alternatives?: {
    items?: RecurrenceItemInput[];
    measure?: RecurrenceMeasure | null;
    name: string;
  }[];
  count_label?: string | null;
  group_name?: string | null;
  kind: 'flexible';
  preferredWeekdays?: FlexibleRecurrencePlan['preferredWeekdays'];
  timesPerWeek: number;
  timing?: RecurrenceTiming;
}

export type RuleInput =
  | Exclude<RecurrenceProgram, FlexibleRecurrencePlan>
  | FlexibleRuleInput;

export interface RecurrenceInput {
  area_id?: string | null;
  bold?: boolean;
  category_id?: string | null;
  items?: RecurrenceItemInput[];
  measure?: RecurrenceMeasure | null;
  priority?: boolean;
  rule: RuleInput;
  text: string;
}

export interface RecurrencePatch extends Partial<RecurrenceInput> {
  apply_to?: 'all' | 'forward';
  id: string;
  paused?: boolean;
}

export interface RecurrenceAnswerInput {
  alternative_id?: string;
  date: LocalDateString;
  id: string;
  item_id?: string | null;
  quantity?: number;
  status: 'done' | 'not_done' | 'clear';
}

interface RecurrenceHistory {
  adjustments: RecurrenceAdjustment[];
  responses: RecurrenceResponse[];
}

function buildChildren(
  items: readonly RecurrenceItemInput[],
): RecurrenceChild[] {
  return placeTreeInputs(items, null, null).map(({ input, ...place }) => ({
    ...place,
    bold: input.bold ?? false,
    measure: input.measure ?? null,
    priority: input.priority ?? false,
    text: input.text.trim(),
  }));
}

function toProgram(rule: RuleInput): RecurrenceProgram {
  if (rule.kind !== 'flexible') {
    return normalizeRecurrenceProgram(rule);
  }

  return normalizeRecurrenceProgram({
    alternativeOrder: rule.alternative_order ?? 'first',
    alternatives: (rule.alternatives ?? []).map((alternative) => ({
      children: buildChildren(alternative.items ?? []),
      id: createId(),
      measure: alternative.measure ?? null,
      name: alternative.name,
    })),
    countLabel: rule.count_label ?? null,
    groupName: rule.group_name ?? null,
    kind: 'flexible',
    preferredWeekdays: rule.preferredWeekdays ?? [],
    timesPerWeek: rule.timesPerWeek,
    timing: rule.timing ?? { kind: 'none' },
  });
}

function toContent(
  { categoryTags }: Catalog,
  content: RecurrenceContent,
  areaId: string | null,
): RecurrenceContent {
  return normalizeRecurrenceContent({
    areaId,
    categoryTag: categoryTags.find(({ id }) => id === content.categoryTagId),
    content,
  });
}

async function readHistory(
  store: AccountStore,
  recurrenceId: string,
  includeDeleted: boolean,
): Promise<RecurrenceHistory> {
  const options = {
    filters: [{ column: 'recurrence_id', values: [recurrenceId] }],
    includeDeleted,
  };
  const [adjustments, responses] = await Promise.all([
    store.list('recurrenceAdjustment', options),
    store.list('recurrenceResponse', options),
  ]);

  return { adjustments, responses };
}

export async function createRecurrence(
  store: AccountStore,
  input: RecurrenceInput,
): Promise<Recurrence> {
  const [catalog, today] = await Promise.all([
    readCatalog(store),
    readToday(store),
  ]);
  const areaId = requireArea(catalog, input.area_id ?? null);
  const recurrence: Recurrence = buildEntity(store.scope, {
    ...toContent(
      catalog,
      {
        bold: input.bold ?? false,
        categoryTagId: requireCategory(
          catalog,
          input.category_id ?? null,
          'recurrence',
          areaId,
        ),
        children: buildChildren(input.items ?? []),
        measure: input.measure ?? null,
        priority: input.priority ?? false,
        text: input.text,
      },
      areaId,
    ),
    areaId,
    contentHistory: [],
    schedule: createInitialSchedule(toProgram(input.rule), today),
  });

  await writeAtomically(store, [
    { entity: recurrence, entityType: 'recurrence' },
  ]);

  return recurrence;
}

function applyArea(
  catalog: Catalog,
  recurrence: Recurrence,
  areaId: string | null | undefined,
): Recurrence {
  if (areaId === undefined || areaId === (recurrence.areaId ?? null)) {
    return recurrence;
  }

  const resolveCategory = createCategoryResolver(
    catalog,
    'recurrence',
    requireArea(catalog, areaId),
  );

  return {
    ...recurrence,
    areaId,
    categoryTagId: resolveCategory(recurrence.categoryTagId),
    contentHistory: recurrence.contentHistory.map((snapshot) => ({
      ...snapshot,
      categoryTagId: resolveCategory(snapshot.categoryTagId),
    })),
  };
}

function mergeContent(
  recurrence: Recurrence,
  patch: RecurrencePatch,
): RecurrenceContent {
  const current = pickRecurrenceContent(recurrence);

  return {
    bold: patch.bold ?? current.bold,
    categoryTagId:
      patch.category_id === undefined
        ? current.categoryTagId
        : patch.category_id,
    children: patch.items ? buildChildren(patch.items) : current.children,
    measure: patch.measure === undefined ? current.measure : patch.measure,
    priority: patch.priority ?? current.priority,
    text: patch.text ?? current.text,
  };
}

function applyPause(
  recurrence: Recurrence,
  paused: boolean | undefined,
  today: LocalDateString,
): Recurrence {
  if (
    paused === undefined ||
    paused === isRecurrencePaused(recurrence.schedule)
  ) {
    return recurrence;
  }

  return {
    ...recurrence,
    schedule: paused
      ? pauseSchedule(recurrence.schedule, today)
      : resumeSchedule(recurrence.schedule, today),
  };
}

export async function updateRecurrence(
  store: AccountStore,
  patch: RecurrencePatch,
): Promise<Recurrence> {
  const [catalog, today, current, { responses }] = await Promise.all([
    readCatalog(store),
    readToday(store),
    requireEntity(store, 'recurrence', patch.id),
    readHistory(store, patch.id, true),
  ]);

  if (
    patch.rule &&
    patch.paused !== false &&
    isRecurrencePaused(current.schedule)
  ) {
    throw new ToolInputError(
      'This activity is paused. Send paused: false together with the new rule.',
    );
  }

  const inArea = applyArea(catalog, current, patch.area_id);
  requireCategory(
    catalog,
    patch.category_id ?? null,
    'recurrence',
    inArea.areaId ?? null,
  );
  const withContent = applyRecurrenceContent({
    content: toContent(
      catalog,
      mergeContent(inArea, patch),
      inArea.areaId ?? null,
    ),
    contentMode: patch.apply_to ?? 'all',
    recurrence: inArea,
    responses,
    today,
  });
  const resumed =
    patch.paused === false
      ? applyPause(withContent, false, today)
      : withContent;
  const withRule = applyRecurrenceRule({
    recurrence: resumed,
    responses,
    rule: patch.rule && toProgram(patch.rule),
    today,
  });
  const updated = applyPause(withRule, patch.paused, today);

  await writeAtomically(store, [changeEntity(store, 'recurrence', updated)]);

  return updated;
}

export async function deleteRecurrence(
  store: AccountStore,
  recurrenceId: string,
): Promise<string> {
  const recurrence = await requireEntity(store, 'recurrence', recurrenceId);
  const { adjustments, responses } = await readHistory(
    store,
    recurrenceId,
    false,
  );

  await store.write([
    ...adjustments.map((entity) =>
      softDelete(store, 'recurrenceAdjustment', entity),
    ),
    ...responses.map((entity) =>
      softDelete(store, 'recurrenceResponse', entity),
    ),
    softDelete(store, 'recurrence', recurrence),
  ]);

  return recurrence.id;
}

function toAnswerResolver({
  quantity,
  status,
}: RecurrenceAnswerInput): RecurrenceAnswerResolver {
  if (status === 'clear') {
    return answerWithStatus(null);
  }

  if (quantity !== undefined) {
    return answerWithQuantity(quantity);
  }

  return status === 'done' ? answerAsCompleted : answerWithStatus(status);
}

function planAnswer(
  store: AccountStore,
  input: RecurrenceAnswerInput,
  answer: RecurrenceAnswer | null,
  responses: readonly RecurrenceResponse[],
): EntityChange[] {
  const itemId = input.item_id ?? null;
  const id = buildRecurrenceResponseId({
    date: input.date,
    itemId,
    recurrenceId: input.id,
    scopeId: store.scope.id,
  });
  const existing = responses.find((response) => response.id === id);

  if (isSameRecurrenceAnswer(existing, answer)) {
    return [];
  }

  if (!answer) {
    return existing ? [softDelete(store, 'recurrenceResponse', existing)] : [];
  }

  return [
    existing
      ? changeEntity(store, 'recurrenceResponse', {
          ...existing,
          ...answer,
          deletedAt: null,
        })
      : {
          entity: buildEntity(
            store.scope,
            { ...answer, date: input.date, itemId, recurrenceId: input.id },
            id,
          ),
          entityType: 'recurrenceResponse',
        },
  ];
}

function planExecutionEffects(
  store: AccountStore,
  context: RecurrenceAnswerContext,
  foreignResponses: readonly RecurrenceResponse[],
): EntityChange[] {
  return [
    ...(context.adjustment?.skipped
      ? [
          changeEntity(
            store,
            'recurrenceAdjustment',
            withSkipped(context.adjustment, false),
          ),
        ]
      : []),
    ...foreignResponses.map((response) =>
      softDelete(store, 'recurrenceResponse', response),
    ),
  ];
}

export async function recordRecurrence(
  store: AccountStore,
  input: RecurrenceAnswerInput,
): Promise<RecurrenceAnswer | null> {
  const [today, recurrence, history] = await Promise.all([
    readToday(store),
    requireEntity(store, 'recurrence', input.id),
    readHistory(store, input.id, true),
  ]);

  if (!canRespondOnDate(input.date, today)) {
    throw new ToolInputError(
      `Only today (${today}) and past dates can be recorded.`,
    );
  }

  const target = {
    alternativeId: input.alternative_id,
    date: input.date,
    itemId: input.item_id ?? null,
    today,
  };
  const context = getRecurrenceAnswerContext(target, {
    ...history,
    recurrence,
  });

  if (!context) {
    throw new ToolInputError(
      'This activity, item or alternative does not exist on that date.',
    );
  }

  const answer = toAnswerResolver(input)(context.measure);

  if (answer === false) {
    throw new ToolInputError(
      context.measure
        ? `This item is measured in ${context.measure.unit}. Send quantity with a value from 0 to 1000000, or status done to record the full target.`
        : 'This item has no measure. Send only status.',
    );
  }

  const recorded = withRecurrenceExecution(answer, context, target.itemId);

  await writeAtomically(store, [
    ...(recorded
      ? planExecutionEffects(
          store,
          context,
          getForeignChildResponses(target, context, history.responses),
        )
      : []),
    ...planAnswer(store, input, recorded, history.responses),
  ]);

  return recorded;
}
