import { z } from 'zod';
import {
  createArea,
  createCategory,
  deleteCategory,
  updateArea,
  updateCategory,
} from '../catalog-operations';
import { getOverview } from '../queries';
import { toAreaView, toCategoryView } from '../views';
import { defineTool } from './define-tool';
import { areaIdSchema, colorSchema, idSchema, nameSchema } from './schemas';

const areaNameSchema = z.string().trim().min(1).max(40);

export const catalogTools = [
  defineTool({
    name: 'get_overview',
    title: 'Get overview',
    description:
      'Returns today, the account timezone, and every area and category. Call it first: other tools need these ids.',
    effect: 'read',
    input: z.object({}),
    run: (store) => getOverview(store),
  }),
  defineTool({
    name: 'create_category',
    title: 'Create category',
    description:
      'Creates a category. A category only applies to records of its kind.',
    effect: 'create',
    input: z.object({
      name: nameSchema,
      color: colorSchema,
      kind: z
        .enum([
          'checklist_item',
          'goal_group',
          'goal',
          'goal_step',
          'recurrence',
        ])
        .describe('checklist_item is a daily task'),
      area_id: areaIdSchema.optional(),
    }),
    run: async (store, input) =>
      toCategoryView(await createCategory(store, input)),
  }),
  defineTool({
    name: 'update_category',
    title: 'Update category',
    description: 'Changes the name or color of a category.',
    effect: 'update',
    input: z.object({
      id: idSchema,
      name: nameSchema.optional(),
      color: colorSchema.optional(),
    }),
    run: async (store, input) =>
      toCategoryView(await updateCategory(store, input)),
  }),
  defineTool({
    name: 'delete_category',
    title: 'Delete category',
    description:
      'Deletes a category and removes it from the records that use it. The records are kept.',
    effect: 'delete',
    input: z.object({ id: idSchema }),
    run: async (store, { id }) => ({
      deleted_ids: [await deleteCategory(store, id)],
    }),
  }),
  defineTool({
    name: 'create_area',
    title: 'Create area',
    description: 'Creates an area, such as Personal or Work.',
    effect: 'create',
    input: z.object({ name: areaNameSchema }),
    run: async (store, input) => toAreaView(await createArea(store, input)),
  }),
  defineTool({
    name: 'update_area',
    title: 'Update area',
    description:
      'Renames an area or hides it with enabled: false. Areas cannot be deleted.',
    effect: 'update',
    input: z.object({
      id: idSchema,
      name: areaNameSchema.optional(),
      enabled: z.boolean().optional(),
    }),
    run: async (store, input) => toAreaView(await updateArea(store, input)),
  }),
];
