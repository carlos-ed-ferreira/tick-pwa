import type {
  AppScope,
  LocalDateString,
  Recurrence,
  RecurrenceContent,
  RecurrenceContentMode,
  RecurrenceProgram,
} from '@/lib/domain';
import {
  applyRecurrenceContent,
  applyRecurrenceRule,
  createId,
  createInitialSchedule,
  normalizeRecurrenceContent,
  normalizeRecurrenceProgram,
  pauseSchedule,
  resumeSchedule,
} from '@/lib/domain';
import { UTC_TIMEZONE, getBrowserTimezone, getTodayKey } from '@/lib/time';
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

export type { RecurrenceContentMode } from '@/lib/domain';

async function normalizeContent(
  scope: AppScope,
  content: RecurrenceContent,
  areaId: string | null | undefined,
): Promise<RecurrenceContent> {
  const categoryTag = content.categoryTagId
    ? await db.categoryTags.get(content.categoryTagId)
    : null;

  return normalizeRecurrenceContent({
    areaId,
    categoryTag: categoryTag?.scopeId === scope.id ? categoryTag : null,
    content,
  });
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
  const program = normalizeRecurrenceProgram(rule);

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
        schedule: createInitialSchedule(
          program,
          today ?? getTodayKey(getBrowserTimezone() ?? UTC_TIMEZONE),
        ),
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

      const responses = await getRecurrenceResponses(scope, recurrence.id);
      const withContent = content
        ? applyRecurrenceContent({
            content: await normalizeContent(scope, content, recurrence.areaId),
            contentMode,
            recurrence,
            responses,
            today,
          })
        : recurrence;
      const updated = applyRecurrenceRule({
        recurrence: withContent,
        responses,
        rule,
        today,
      });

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
