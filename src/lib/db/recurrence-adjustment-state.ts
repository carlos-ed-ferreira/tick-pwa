import type { RecurrenceAdjustment } from '@/lib/domain';

function isNeutral(adjustment: RecurrenceAdjustment): boolean {
  return (
    !adjustment.skipped &&
    !adjustment.extra &&
    adjustment.movedTo === null &&
    adjustment.alternativeId === null &&
    adjustment.timing === null
  );
}

export function settleAdjustment(
  adjustment: RecurrenceAdjustment,
  timestamp: string,
): RecurrenceAdjustment {
  return {
    ...adjustment,
    deletedAt: isNeutral(adjustment) ? timestamp : null,
  };
}

export function withSkipped(
  adjustment: RecurrenceAdjustment,
  skipped: boolean,
): RecurrenceAdjustment {
  return settleAdjustment({ ...adjustment, skipped }, adjustment.updatedAt);
}
