import { z } from 'zod';
import {
  createGoal,
  createGoalGroup,
  createGoalSteps,
  deleteGoal,
  deleteGoalGroup,
  deleteGoalSteps,
  updateGoal,
  updateGoalGroup,
  updateGoalSteps,
} from '../goal-operations';
import { listGoals } from '../queries';
import {
  buildTreeView,
  toGoalGroupView,
  toGoalStepView,
  toGoalView,
} from '../views';
import { defineTool } from './define-tool';
import {
  MAX_ITEMS,
  categoryIdSchema,
  dateSchema,
  idSchema,
  idsSchema,
  nameSchema,
  nestedSchema,
  statusSchema,
  textSchema,
} from './schemas';

const stepShape = {
  text: textSchema,
  status: statusSchema.optional(),
  date: dateSchema.nullable().optional(),
  priority: z.boolean().optional(),
  bold: z.boolean().optional(),
  category_id: categoryIdSchema.optional(),
};

const goalShape = {
  due_date: dateSchema.nullable().optional(),
  category_id: categoryIdSchema.optional(),
  group_id: idSchema.nullable().optional(),
};

const stepsSchema = z.array(nestedSchema(stepShape)).max(MAX_ITEMS);

export const goalTools = [
  defineTool({
    name: 'list_goals',
    title: 'List goals',
    description:
      'Lists goal groups and goals with their steps. Completed goals are omitted unless include_completed is true.',
    effect: 'read',
    input: z.object({ include_completed: z.boolean().optional() }),
    run: listGoals,
  }),
  defineTool({
    name: 'create_goal',
    title: 'Create goal',
    description:
      'Creates a goal with optional nested steps. Titles are stored in uppercase. Calling it twice creates duplicates.',
    effect: 'create',
    input: z.object({
      ...goalShape,
      title: nameSchema,
      steps: stepsSchema.optional(),
    }),
    run: async (store, input) => {
      const { goal, steps } = await createGoal(store, input);

      return {
        ...toGoalView(goal),
        steps: buildTreeView(steps, toGoalStepView),
      };
    },
  }),
  defineTool({
    name: 'update_goal',
    title: 'Update goal',
    description:
      'Changes only the fields sent. Use completed to complete or reopen the goal. A group left without goals is deleted.',
    effect: 'update',
    input: z.object({
      ...goalShape,
      id: idSchema,
      title: nameSchema.optional(),
      completed: z.boolean().optional(),
    }),
    run: async (store, input) => toGoalView(await updateGoal(store, input)),
  }),
  defineTool({
    name: 'delete_goal',
    title: 'Delete goal',
    description: 'Deletes a goal and all of its steps.',
    effect: 'delete',
    input: z.object({ id: idSchema }),
    run: async (store, { id }) => ({
      deleted_ids: await deleteGoal(store, id),
    }),
  }),
  defineTool({
    name: 'create_goal_steps',
    title: 'Create goal steps',
    description:
      'Adds steps to the end of a goal, with nested steps in children. Use parent_id to add them under an existing step.',
    effect: 'create',
    input: z.object({
      goal_id: idSchema,
      parent_id: idSchema.nullable().optional(),
      steps: stepsSchema.min(1),
    }),
    run: async (store, input) => ({
      steps: buildTreeView(await createGoalSteps(store, input), toGoalStepView),
    }),
  }),
  defineTool({
    name: 'update_goal_steps',
    title: 'Update goal steps',
    description:
      'Changes only the fields sent for each step. Completing a step does not complete its nested steps.',
    effect: 'update',
    input: z.object({
      steps: z
        .array(
          z.object({
            ...stepShape,
            id: idSchema,
            text: textSchema.optional(),
          }),
        )
        .min(1)
        .max(50),
    }),
    run: async (store, { steps }) => ({
      steps: (await updateGoalSteps(store, steps)).map(toGoalStepView),
    }),
  }),
  defineTool({
    name: 'delete_goal_steps',
    title: 'Delete goal steps',
    description: 'Deletes steps and all of their nested steps.',
    effect: 'delete',
    input: z.object({ ids: idsSchema() }),
    run: async (store, { ids }) => ({
      deleted_ids: await deleteGoalSteps(store, ids),
    }),
  }),
  defineTool({
    name: 'create_goal_group',
    title: 'Create goal group',
    description: 'Creates a group to organize goals.',
    effect: 'create',
    input: z.object({
      title: nameSchema,
      category_id: categoryIdSchema.optional(),
    }),
    run: async (store, input) =>
      toGoalGroupView(await createGoalGroup(store, input)),
  }),
  defineTool({
    name: 'update_goal_group',
    title: 'Update goal group',
    description: 'Changes the title or category of a goal group.',
    effect: 'update',
    input: z.object({
      id: idSchema,
      title: nameSchema.optional(),
      category_id: categoryIdSchema.optional(),
    }),
    run: async (store, input) =>
      toGoalGroupView(await updateGoalGroup(store, input)),
  }),
  defineTool({
    name: 'delete_goal_group',
    title: 'Delete goal group',
    description: 'Deletes a group. Its goals are kept without a group.',
    effect: 'delete',
    input: z.object({ id: idSchema }),
    run: async (store, { id }) => {
      const { deletedId, keptGoalIds } = await deleteGoalGroup(store, id);

      return { deleted_ids: [deletedId], kept_goal_ids: keptGoalIds };
    },
  }),
];
