import { z } from 'zod';
import {
  isCalendarDate,
  isTimeOfDay,
  type LocalDateString,
} from '@/lib/domain';
import { completionStatuses } from '../completion';

const MAX_TEXT_LENGTH = 2000;
const MAX_TREE_DEPTH = 6;

export const MAX_ITEMS = 90;

export const idSchema = z.string().min(1).max(200);

export const textSchema = z.string().trim().min(1).max(MAX_TEXT_LENGTH);

export const nameSchema = z.string().trim().min(1).max(200);

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine(isCalendarDate, 'Not a calendar date')
  .transform((date) => date as LocalDateString)
  .describe('Calendar date, YYYY-MM-DD');

export const timeSchema = z
  .string()
  .refine(isTimeOfDay, 'Use HH:MM between 00:00 and 23:59')
  .describe('Time of day, HH:MM');

export const statusSchema = z.enum(completionStatuses);

export const colorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/u)
  .describe('Color as #RRGGBB');

export const areaIdSchema = idSchema
  .nullable()
  .describe('Area id from get_overview, or null for no area');

export const categoryIdSchema = idSchema
  .nullable()
  .describe(
    'Category id from get_overview, of the matching kind, or null for none',
  );

export const measureSchema = z.object({
  target: z.number().positive(),
  unit: z.string().trim().min(1).max(24),
});

export const dateRangeSchema = z.object({
  start_date: dateSchema,
  end_date: dateSchema
    .optional()
    .describe('Last date, inclusive. Defaults to start_date'),
});

export function idsSchema(maximum = 50) {
  return z.array(idSchema).min(1).max(maximum);
}

export type NestedShape<TShape extends z.ZodRawShape> = z.infer<
  z.ZodObject<TShape>
> & { children?: NestedShape<TShape>[] };

export function nestedSchema<TShape extends z.ZodRawShape>(
  shape: TShape,
  depth = MAX_TREE_DEPTH,
): z.ZodType<NestedShape<TShape>> {
  const schema =
    depth === 1
      ? z.object(shape)
      : z.object({
          ...shape,
          children: z
            .array(nestedSchema(shape, depth - 1))
            .max(MAX_ITEMS)
            .optional(),
        });

  return schema as unknown as z.ZodType<NestedShape<TShape>>;
}
