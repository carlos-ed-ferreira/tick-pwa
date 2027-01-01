export class ToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolInputError';
  }
}

export class ConcurrentChangeError extends Error {
  constructor() {
    super('concurrent_change');
    this.name = 'ConcurrentChangeError';
  }
}

const domainErrorMessages: Record<string, string> = {
  invalid_recurrence_measure:
    'Invalid measure. Use a positive target with at most 3 decimals and a unit of up to 24 characters, only on items without subtasks.',
  invalid_recurrence_plan: 'Invalid flexible plan.',
  invalid_recurrence_rule: 'Invalid recurrence rule.',
  invalid_recurrence_text: 'The recurring activity needs a name.',
};

export function getToolErrorMessage(error: unknown): string | null {
  if (error instanceof ToolInputError) {
    return error.message;
  }

  if (error instanceof ConcurrentChangeError) {
    return 'The data changed while this request was running. Read it again and retry.';
  }

  return error instanceof Error
    ? (domainErrorMessages[error.message] ?? null)
    : null;
}
