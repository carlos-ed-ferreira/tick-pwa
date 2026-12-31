'use client';

import { toast } from '@/components/ui';
import {
  adjustFlexibleOccurrence,
  completeRecurrence,
  resetFlexibleOccurrence,
  setRecurrenceQuantity,
  setRecurrenceResponse,
  type FlexibleAdjustmentError,
  type FlexibleAdjustmentResult,
  type FlexibleOccurrenceChanges,
} from '@/lib/db';
import type {
  AppScope,
  FlexibleOccurrence,
  LocalDateString,
  RecurrenceResponseStatus,
} from '@/lib/domain';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { useAppContext } from '@/providers';
import { useTodayKey } from './use-today-key';

export interface RoutineItemTarget {
  alternativeId?: string;
  date: LocalDateString;
  itemId: string | null;
  recurrenceId: string;
}

export function getAdjustmentErrorMessage(
  error: FlexibleAdjustmentError,
  name: string,
  dictionary: Pick<Dictionary, 'day' | 'routines'>,
): string {
  const labels = dictionary.routines;
  const messages: Partial<Record<FlexibleAdjustmentError, string>> = {
    invalid_date: labels.errorDate,
    invalid_timing: labels.timeInvalid,
    occupied: labels.errorOccupied.replace('{name}', name),
    past: labels.errorPast,
    paused: labels.errorPaused,
    recorded: labels.errorRecorded,
  };

  return messages[error] ?? dictionary.day.saveFailed;
}

export function useRoutineActions() {
  const { dictionary, scope, timezonePreference } = useAppContext();
  const today = useTodayKey(timezonePreference.timezone);
  const failure = dictionary.day.saveFailed;

  async function write(command: (scope: AppScope) => Promise<boolean>) {
    try {
      if (scope && !(await command(scope))) {
        toast.error(failure);
      }
    } catch (error) {
      console.error('Failed to record a routine.', error);
      toast.error(failure);
    }
  }

  async function adjust(
    occurrence: FlexibleOccurrence,
    changes: FlexibleOccurrenceChanges | null,
  ): Promise<FlexibleAdjustmentResult> {
    if (!scope) {
      return { error: 'not_found', ok: false };
    }

    const target = {
      date: occurrence.date,
      recurrenceId: occurrence.recurrence.id,
      scope,
      today,
    };

    try {
      return await (changes
        ? adjustFlexibleOccurrence({ ...target, changes })
        : resetFlexibleOccurrence(target));
    } catch (error) {
      console.error('Failed to adjust a routine.', error);

      return { error: 'not_found', ok: false };
    }
  }

  async function adjustOrReport(
    occurrence: FlexibleOccurrence,
    changes: FlexibleOccurrenceChanges | null,
  ): Promise<boolean> {
    const result = await adjust(occurrence, changes);

    if (!result.ok) {
      toast.error(
        getAdjustmentErrorMessage(
          result.error,
          occurrence.content.text,
          dictionary,
        ),
      );
    }

    return result.ok;
  }

  const complete = (occurrence: FlexibleOccurrence, alternativeId?: string) =>
    write((current) =>
      completeRecurrence({
        alternativeId: alternativeId ?? occurrence.alternative?.id,
        date: occurrence.date,
        recurrenceId: occurrence.recurrence.id,
        scope: current,
        today,
      }),
    );

  return {
    adjust,
    adjustOrReport,
    answer: (
      target: RoutineItemTarget,
      status: RecurrenceResponseStatus | null,
    ) =>
      write((current) =>
        setRecurrenceResponse({ ...target, scope: current, status, today }),
      ),
    complete,
    record: (target: RoutineItemTarget, value: number | null) =>
      write((current) =>
        setRecurrenceQuantity({ ...target, scope: current, today, value }),
      ),
    today,
  };
}

export type RoutineActions = ReturnType<typeof useRoutineActions>;
