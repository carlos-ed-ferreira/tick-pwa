import type {
  AppScope,
  LocalDateString,
  Recurrence,
  RecurrenceContent,
  RecurrenceMeasure,
  RecurrenceProgram,
} from '@/lib/domain';
import {
  appendScheduleSegment,
  createId,
  getLatestPlan,
  isCategoryAllowedInArea,
  isMeasurableItem,
  isRecurrencePaused,
  isSameRecurrenceContent,
  normalizeFlexiblePlan,
  normalizeMeasureUnit,
  pauseSchedule,
  pickRecurrenceContent,
  replaceContentForward,
  resumeSchedule,
  validateFlexiblePlan,
  validateRecurrenceMeasure,
  validateRecurrenceRule,
} from '@/lib/domain';
import {
  UTC_TIMEZONE,
  addLocalDays,
  getBrowserTimezone,
  getTodayKey,
} from '@/lib/time';
import { createCategoryAreaResolver } from './category-area';
import { db } from './database';
import { createSyncMetadata, createTimestamp } from './entity-metadata';
import { touchEntity } from './entity-persistence';
import {
  getRecurrenceAdjustments,
  getRecurrenceResponses,
  getScopedRecurrence,
  persistAdjustment,
  persistRecurrence,
  persistResponse,
} from './recurrence-store';

export type RecurrenceContentMode = 'all' | 'forward';

function normalizeProgram(program: RecurrenceProgram): RecurrenceProgram {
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

async function resolveCategoryTagId(
  scope: AppScope,
  categoryTagId: string | null,
  areaId: string | null | undefined,
): Promise<string | null> {
  if (!categoryTagId) {
    return null;
  }

  const categoryTag = await db.categoryTags.get(categoryTagId);

  return categoryTag &&
    categoryTag.scopeId === scope.id &&
    categoryTag.deletedAt === null &&
    categoryTag.surface === 'recurrence' &&
    isCategoryAllowedInArea(categoryTag, areaId)
    ? categoryTag.id
    : null;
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

async function normalizeContent(
  scope: AppScope,
  content: RecurrenceContent,
  areaId: string | null | undefined,
): Promise<RecurrenceContent> {
  const text = content.text.trim();

  if (!text) {
    throw new Error('invalid_recurrence_text');
  }

  const picked = pickRecurrenceContent(content);

  return {
    ...picked,
    text,
    categoryTagId: await resolveCategoryTagId(
      scope,
      content.categoryTagId,
      areaId,
    ),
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

function getProgramStart(
  program: RecurrenceProgram,
  today: LocalDateString | undefined,
): LocalDateString | null {
  return program.kind === 'flexible'
    ? (today ?? getTodayKey(getBrowserTimezone() ?? UTC_TIMEZONE))
    : null;
}

export async function createRecurrence({
  areaId = null,
  content,
  rule,
  scope,
  today,
}: {
  areaId?: string | null;
  content: RecurrenceContent;
  rule: RecurrenceProgram;
  scope: AppScope;
  today?: LocalDateString;
}): Promise<Recurrence> {
  const program = normalizeProgram(rule);

  return db.transaction(
    'rw',
    db.syncOutbox,
    db.recurrences,
    db.categoryTags,
    async () => {
      const now = createTimestamp();
      const recurrence: Recurrence = {
        id: createId(),
        scopeId: scope.id,
        areaId,
        ...(await normalizeContent(scope, content, areaId)),
        schedule: [{ from: getProgramStart(program, today), rule: program }],
        contentHistory: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        ...createSyncMetadata(scope, now),
      };

      await persistRecurrence(scope, recurrence, ['created']);

      return recurrence;
    },
  );
}

async function resolveForwardCut(
  scope: AppScope,
  recurrenceId: string,
  today: LocalDateString,
): Promise<LocalDateString> {
  const responses = await getRecurrenceResponses(scope, recurrenceId);
  const answeredToday = responses.some(
    (response) => response.date === today && response.deletedAt === null,
  );

  return answeredToday ? addLocalDays(today, 1) : today;
}

async function applyContentChange({
  content,
  contentMode,
  recurrence,
  scope,
  today,
}: {
  content: RecurrenceContent;
  contentMode: RecurrenceContentMode;
  recurrence: Recurrence;
  scope: AppScope;
  today: LocalDateString;
}): Promise<Recurrence> {
  const nextContent = await normalizeContent(scope, content, recurrence.areaId);

  if (isSameRecurrenceContent(recurrence, nextContent)) {
    return recurrence;
  }

  if (
    getMeasureKey(recurrence) !== getMeasureKey(nextContent) &&
    (await getRecurrenceResponses(scope, recurrence.id)).length > 0
  ) {
    return replaceContentForward(
      recurrence,
      nextContent,
      addLocalDays(today, 1),
    );
  }

  return contentMode === 'forward'
    ? replaceContentForward(
        recurrence,
        nextContent,
        await resolveForwardCut(scope, recurrence.id, today),
      )
    : { ...recurrence, ...nextContent, contentHistory: [] };
}

async function applyRuleChange(
  scope: AppScope,
  recurrence: Recurrence,
  rule: RecurrenceProgram | undefined,
  today: LocalDateString,
): Promise<Recurrence> {
  if (!rule || isRecurrencePaused(recurrence.schedule)) {
    return recurrence;
  }

  const program = normalizeProgram(rule);
  const isFlexible =
    program.kind === 'flexible' || getLatestPlan(recurrence.schedule) !== null;
  const from = isFlexible
    ? await resolveForwardCut(scope, recurrence.id, today)
    : today;
  const schedule = appendScheduleSegment(recurrence.schedule, from, program);

  return schedule === recurrence.schedule
    ? recurrence
    : { ...recurrence, schedule };
}

export async function updateRecurrence({
  content,
  contentMode = 'all',
  recurrenceId,
  rule,
  scope,
  today,
}: {
  content?: RecurrenceContent;
  contentMode?: RecurrenceContentMode;
  recurrenceId: string;
  rule?: RecurrenceProgram;
  scope: AppScope;
  today: LocalDateString;
}): Promise<void> {
  await db.transaction(
    'rw',
    [db.syncOutbox, db.recurrences, db.recurrenceResponses, db.categoryTags],
    async () => {
      const recurrence = await getScopedRecurrence(scope, recurrenceId);

      if (!recurrence) {
        return;
      }

      const withContent = content
        ? await applyContentChange({
            content,
            contentMode,
            recurrence,
            scope,
            today,
          })
        : recurrence;
      const updated = await applyRuleChange(scope, withContent, rule, today);

      if (updated !== recurrence) {
        await persistRecurrence(scope, touchEntity(scope, updated), [
          'content',
          'schedule',
        ]);
      }
    },
  );
}

async function updateSchedule(
  scope: AppScope,
  recurrenceId: string,
  createSchedule: (recurrence: Recurrence) => Recurrence['schedule'],
): Promise<void> {
  await db.transaction('rw', db.syncOutbox, db.recurrences, async () => {
    const recurrence = await getScopedRecurrence(scope, recurrenceId);

    if (!recurrence) {
      return;
    }

    await persistRecurrence(
      scope,
      touchEntity(scope, {
        ...recurrence,
        schedule: createSchedule(recurrence),
      }),
      ['schedule'],
    );
  });
}

export async function pauseRecurrence({
  recurrenceId,
  scope,
  today,
}: {
  recurrenceId: string;
  scope: AppScope;
  today: LocalDateString;
}): Promise<void> {
  await updateSchedule(scope, recurrenceId, (recurrence) =>
    pauseSchedule(recurrence.schedule, today),
  );
}

export async function resumeRecurrence({
  recurrenceId,
  scope,
  today,
}: {
  recurrenceId: string;
  scope: AppScope;
  today: LocalDateString;
}): Promise<void> {
  await updateSchedule(scope, recurrenceId, (recurrence) =>
    resumeSchedule(recurrence.schedule, today),
  );
}

export async function softDeleteRecurrence({
  recurrenceId,
  scope,
}: {
  recurrenceId: string;
  scope: AppScope;
}): Promise<void> {
  await db.transaction(
    'rw',
    db.syncOutbox,
    db.recurrences,
    db.recurrenceAdjustments,
    db.recurrenceResponses,
    async () => {
      const recurrence = await getScopedRecurrence(scope, recurrenceId);

      if (!recurrence) {
        return;
      }

      const responses = await getRecurrenceResponses(scope, recurrenceId);
      const adjustments = await getRecurrenceAdjustments(scope, recurrenceId);
      const deletedAt = createTimestamp();

      await persistRecurrence(
        scope,
        touchEntity(scope, { ...recurrence, deletedAt }),
        ['deletedAt'],
      );

      for (const adjustment of adjustments) {
        if (adjustment.deletedAt === null) {
          await persistAdjustment(
            scope,
            touchEntity(scope, { ...adjustment, deletedAt }),
            ['deletedAt'],
          );
        }
      }

      for (const response of responses) {
        if (response.deletedAt === null) {
          await persistResponse(
            scope,
            touchEntity(scope, { ...response, deletedAt }),
            ['deletedAt'],
          );
        }
      }
    },
  );
}

export async function setRecurrencesArea({
  areaId,
  recurrenceIds,
  scope,
}: {
  areaId: string | null;
  recurrenceIds: readonly string[];
  scope: AppScope;
}): Promise<{ clearedCategories: number; moved: number }> {
  return db.transaction(
    'rw',
    db.syncOutbox,
    db.recurrences,
    db.categoryTags,
    async () => {
      const resolveCategory = await createCategoryAreaResolver(
        scope,
        'recurrence',
        areaId,
      );
      const result = { clearedCategories: 0, moved: 0 };

      for (const recurrenceId of new Set(recurrenceIds)) {
        const recurrence = await getScopedRecurrence(scope, recurrenceId);

        if (!recurrence || (recurrence.areaId ?? null) === areaId) {
          continue;
        }

        const categoryTagId = resolveCategory(recurrence.categoryTagId);

        await persistRecurrence(
          scope,
          touchEntity(scope, {
            ...recurrence,
            areaId,
            categoryTagId,
            contentHistory: recurrence.contentHistory.map((snapshot) => ({
              ...snapshot,
              categoryTagId: resolveCategory(snapshot.categoryTagId),
            })),
          }),
          ['areaId', 'categoryTagId', 'contentHistory'],
        );
        result.moved += 1;
        result.clearedCategories +=
          recurrence.categoryTagId && !categoryTagId ? 1 : 0;
      }

      return result;
    },
  );
}
