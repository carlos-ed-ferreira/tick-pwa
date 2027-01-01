import { z } from 'zod';
import type { RecurrenceWeekday } from '@/lib/domain';
import { listRecurrenceDays, listRecurrences } from '../queries';
import {
  createRecurrence,
  deleteRecurrence,
  recordRecurrence,
  updateRecurrence,
} from '../recurrence-operations';
import { toRecurrenceView } from '../views';
import { defineTool } from './define-tool';
import {
  areaIdSchema,
  categoryIdSchema,
  dateRangeSchema,
  dateSchema,
  idSchema,
  measureSchema,
  nestedSchema,
  nameSchema,
  timeSchema,
} from './schemas';

const weekdaySchema = z
  .number()
  .int()
  .min(0)
  .max(6)
  .transform((weekday) => weekday as RecurrenceWeekday)
  .describe('0 is Sunday and 6 is Saturday');

const itemSchema = nestedSchema(
  {
    text: nameSchema,
    bold: z.boolean().optional(),
    priority: z.boolean().optional(),
    measure: measureSchema.nullable().optional(),
  },
  3,
);

const itemsSchema = z.array(itemSchema).max(50);

const timingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('exact'), time: timeSchema }),
  z.object({ kind: z.literal('interval'), start: timeSchema, end: timeSchema }),
  z.object({
    kind: z.literal('period'),
    period: z.enum(['morning', 'afternoon', 'evening']),
  }),
]);

const flexibleRuleSchema = z
  .object({
    kind: z.literal('flexible'),
    timesPerWeek: z.number().int().min(1).max(7),
    preferredWeekdays: z.array(weekdaySchema).max(7).optional(),
    timing: timingSchema.optional(),
    alternatives: z
      .array(
        z.object({
          name: nameSchema,
          measure: measureSchema.nullable().optional(),
          items: itemsSchema.optional(),
        }),
      )
      .max(20)
      .optional(),
    alternative_order: z.enum(['first', 'rotate']).optional(),
    group_name: z.string().max(60).nullable().optional(),
    count_label: z.string().max(60).nullable().optional(),
  })
  .describe('A weekly target whose days can vary, such as 3 workouts a week');

const ruleSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('interval'),
    everyDays: z.number().int().positive(),
    anchorDate: dateSchema,
  }),
  z.object({
    kind: z.literal('weekly'),
    everyWeeks: z.number().int().positive(),
    weekdays: z.array(weekdaySchema).min(1).max(7),
    anchorDate: dateSchema
      .nullable()
      .describe('Required when everyWeeks is greater than 1'),
  }),
  z.object({
    kind: z.literal('monthly_day'),
    day: z.number().int().min(1).max(31),
  }),
  z.object({ kind: z.literal('monthly_last_day') }),
  z.object({
    kind: z.literal('monthly_weekday'),
    ordinal: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal('last'),
    ]),
    weekday: weekdaySchema,
  }),
  flexibleRuleSchema,
]);

const recurrenceShape = {
  bold: z.boolean().optional(),
  priority: z.boolean().optional(),
  measure: measureSchema
    .nullable()
    .optional()
    .describe('Quantity to reach each time. Only without items'),
  items: itemsSchema.optional(),
  category_id: categoryIdSchema.optional(),
  area_id: areaIdSchema.optional(),
};

export const recurrenceTools = [
  defineTool({
    name: 'list_recurrences',
    title: 'List recurring activities',
    description:
      'Lists recurring activities and routines with their rules, items and measures.',
    effect: 'read',
    input: z.object({}),
    run: (store) => listRecurrences(store),
  }),
  defineTool({
    name: 'list_recurrence_days',
    title: 'List recurring activities by day',
    description:
      'Lists what is due and what was recorded on a date or a range of up to 62 days.',
    effect: 'read',
    input: dateRangeSchema,
    run: listRecurrenceDays,
  }),
  defineTool({
    name: 'create_recurrence',
    title: 'Create recurring activity',
    description:
      'Creates a recurring activity. For something that happens once, use create_tasks. Calling it twice creates duplicates.',
    effect: 'create',
    input: z.object({
      ...recurrenceShape,
      text: nameSchema,
      rule: ruleSchema,
    }),
    run: async (store, input) =>
      toRecurrenceView(await createRecurrence(store, input)),
  }),
  defineTool({
    name: 'update_recurrence',
    title: 'Update recurring activity',
    description:
      'Changes only the fields sent. items and rule replace the whole previous value. Use paused to pause or resume. Recorded results are kept.',
    effect: 'update',
    input: z.object({
      ...recurrenceShape,
      id: idSchema,
      text: nameSchema.optional(),
      rule: ruleSchema.optional(),
      paused: z.boolean().optional(),
      apply_to: z
        .enum(['all', 'forward'])
        .optional()
        .describe(
          'forward keeps the previous content on past days. Defaults to all',
        ),
    }),
    run: async (store, input) =>
      toRecurrenceView(await updateRecurrence(store, input)),
  }),
  defineTool({
    name: 'delete_recurrence',
    title: 'Delete recurring activity',
    description:
      'Deletes a recurring activity and its recorded history. To stop it and keep the history, use update_recurrence with paused: true.',
    effect: 'delete',
    input: z.object({ id: idSchema }),
    run: async (store, { id }) => ({
      deleted_ids: [await deleteRecurrence(store, id)],
    }),
  }),
  defineTool({
    name: 'record_recurrence',
    title: 'Record recurring activity',
    description:
      'Records the result of an activity, or of one of its items, for today or a past date. For measured items send quantity; done without quantity records the full target. clear removes the record.',
    effect: 'update',
    input: z.object({
      id: idSchema,
      date: dateSchema,
      item_id: idSchema.nullable().optional(),
      status: z.enum(['done', 'not_done', 'clear']),
      quantity: z.number().min(0).max(1_000_000).optional(),
      alternative_id: idSchema
        .optional()
        .describe('Flexible activities only: the alternative performed'),
    }),
    run: async (store, input) => {
      const answer = await recordRecurrence(store, input);

      return {
        recurrence_id: input.id,
        date: input.date,
        item_id: input.item_id ?? null,
        status: answer?.status ?? null,
        quantity: answer?.quantity?.value ?? null,
      };
    },
  }),
];
