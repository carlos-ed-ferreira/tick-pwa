import {
  getTaskCompletionState,
  normalizeTaskCompletionValues,
  type TaskCompletionInput,
  type TaskCompletionValues,
} from '@/lib/domain';

export const completionStatuses = ['pending', 'done', 'ignored'] as const;

export type CompletionStatus = (typeof completionStatuses)[number];

export function toCompletionStatus(
  input: TaskCompletionInput,
): CompletionStatus {
  const state = getTaskCompletionState(input);

  if (state === 'completed') {
    return 'done';
  }

  return state === 'ignored' ? 'ignored' : 'pending';
}

export function applyCompletionStatus(
  current: TaskCompletionInput,
  status: CompletionStatus = toCompletionStatus(current),
): TaskCompletionValues {
  return normalizeTaskCompletionValues({
    completed: status === 'done',
    ignored: status === 'ignored',
    markLevel: status === 'done' ? current.markLevel : 0,
  });
}
