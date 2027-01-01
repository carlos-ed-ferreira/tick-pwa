import type { McpServer, ToolAnnotations } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import type { AccountStore } from '../account-store';
import { ConcurrentChangeError, getToolErrorMessage } from '../tool-errors';

const MAX_ATTEMPTS = 3;

type ToolEffect = 'read' | 'create' | 'update' | 'delete';

export interface ToolDefinition {
  register: (server: McpServer, store: AccountStore) => void;
}

const annotationsByEffect: Record<ToolEffect, ToolAnnotations> = {
  read: { readOnlyHint: true, openWorldHint: false },
  create: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  update: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  delete: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
};

export async function runWithFreshState<TResult>(
  operation: () => Promise<TResult>,
): Promise<TResult> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (
        !(error instanceof ConcurrentChangeError) ||
        attempt === MAX_ATTEMPTS
      ) {
        throw error;
      }
    }
  }
}

function toFailure(name: string, error: unknown) {
  const message = getToolErrorMessage(error);

  if (!message) {
    const { code } = (error ?? {}) as { code?: unknown };

    console.error('Tick MCP tool failed.', {
      code: typeof code === 'string' ? code : undefined,
      tool: name,
    });
  }

  return {
    content: [
      {
        type: 'text' as const,
        text:
          message ??
          'Tick could not finish this request. Read the data again before retrying, because part of it may have been saved.',
      },
    ],
    isError: true,
  };
}

export function defineTool<TSchema extends z.ZodObject>({
  description,
  effect,
  input,
  name,
  run,
  title,
}: {
  description: string;
  effect: ToolEffect;
  input: TSchema;
  name: string;
  run: (store: AccountStore, input: z.output<TSchema>) => Promise<unknown>;
  title: string;
}): ToolDefinition {
  return {
    register(server, store) {
      server.registerTool(
        name,
        {
          annotations: { title, ...annotationsByEffect[effect] },
          description,
          inputSchema: input as z.ZodObject,
          title,
        },
        async (values) => {
          try {
            const result = await runWithFreshState(() =>
              run(store, values as z.output<TSchema>),
            );

            return {
              content: [
                { type: 'text' as const, text: JSON.stringify(result) },
              ],
            };
          } catch (error) {
            return toFailure(name, error);
          }
        },
      );
    },
  };
}
