import { z } from 'zod';
import { listTasks, searchTasks } from '../queries';
import {
  createTasks,
  deleteTasks,
  moveTasks,
  updateTasks,
  type TaskResult,
} from '../task-operations';
import { buildTreeView, toTaskView } from '../views';
import { defineTool } from './define-tool';
import {
  MAX_ITEMS,
  areaIdSchema,
  categoryIdSchema,
  dateRangeSchema,
  dateSchema,
  idSchema,
  idsSchema,
  nestedSchema,
  statusSchema,
  textSchema,
  timeSchema,
} from './schemas';

const taskShape = {
  text: textSchema,
  status: statusSchema.optional(),
  time: timeSchema.nullable().optional(),
  priority: z.boolean().optional(),
  bold: z.boolean().optional(),
  category_id: categoryIdSchema.optional(),
  area_id: areaIdSchema.optional(),
};

function toResultView(results: readonly TaskResult[]) {
  return {
    days: results.map(({ date, tasks }) => ({
      date,
      tasks: buildTreeView(tasks, toTaskView),
    })),
  };
}

export const taskTools = [
  defineTool({
    name: 'list_tasks',
    title: 'List tasks',
    description:
      'Lists daily tasks, with subtasks, for a date or a range of up to 62 days. Days without tasks are omitted.',
    effect: 'read',
    input: dateRangeSchema,
    run: listTasks,
  }),
  defineTool({
    name: 'search_tasks',
    title: 'Search tasks',
    description:
      'Finds daily tasks by text when the date is unknown. Returns up to 50, most recently changed first.',
    effect: 'read',
    input: z.object({ query: textSchema }),
    run: searchTasks,
  }),
  defineTool({
    name: 'create_tasks',
    title: 'Create tasks',
    description:
      'Adds tasks to the end of a day, with nested subtasks in children. Use parent_id to add them under an existing task. Calling it twice creates duplicates.',
    effect: 'create',
    input: z.object({
      date: dateSchema,
      parent_id: idSchema.nullable().optional(),
      tasks: z.array(nestedSchema(taskShape)).min(1).max(MAX_ITEMS),
    }),
    run: async (store, input) => toResultView(await createTasks(store, input)),
  }),
  defineTool({
    name: 'update_tasks',
    title: 'Update tasks',
    description:
      'Changes only the fields sent for each task. Completing a task does not complete its subtasks.',
    effect: 'update',
    input: z.object({
      tasks: z
        .array(
          z.object({
            ...taskShape,
            id: idSchema,
            text: textSchema.optional(),
          }),
        )
        .min(1)
        .max(50),
    }),
    run: async (store, { tasks }) =>
      toResultView(await updateTasks(store, tasks)),
  }),
  defineTool({
    name: 'move_tasks',
    title: 'Move tasks',
    description:
      'Moves root tasks, with their subtasks, to the end of another date.',
    effect: 'update',
    input: z.object({ ids: idsSchema(), date: dateSchema }),
    run: async (store, input) => toResultView(await moveTasks(store, input)),
  }),
  defineTool({
    name: 'delete_tasks',
    title: 'Delete tasks',
    description: 'Deletes tasks and all of their subtasks.',
    effect: 'delete',
    input: z.object({ ids: idsSchema() }),
    run: async (store, { ids }) => ({
      deleted_ids: await deleteTasks(store, ids),
    }),
  }),
];
