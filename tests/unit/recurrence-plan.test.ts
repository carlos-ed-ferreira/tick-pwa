import { describe, expect, it } from 'vitest';
import {
  isValidRecurrenceTiming,
  normalizeFlexiblePlan,
  validateFlexiblePlan,
  type FlexibleRecurrencePlan,
  type RecurrenceTiming,
} from '@/lib/domain';
import { createAlternative, createPlan } from './flexible-fixtures';

const component = {
  id: 'rice',
  parentId: null,
  text: 'Rice',
  bold: false,
  priority: false,
  sortRank: 'U',
  measure: null,
};

const withChildren = (children: (typeof component)[]) =>
  createPlan({ alternatives: [createAlternative('meal', 1, { children })] });

describe('flexible plan validation', () => {
  it('accepts a complete plan', () => {
    expect(validateFlexiblePlan(createPlan())).toBeNull();
    expect(
      validateFlexiblePlan(
        withChildren([
          component,
          { ...component, id: 'white', parentId: 'rice' as never },
        ]),
      ),
    ).toBeNull();
  });

  it.each<[string, Partial<FlexibleRecurrencePlan>, string]>([
    ['zero times', { timesPerWeek: 0 }, 'frequency'],
    ['eight times', { timesPerWeek: 8 }, 'frequency'],
    ['fractional times', { timesPerWeek: 1.5 }, 'frequency'],
    ['unknown weekday', { preferredWeekdays: [7 as never] }, 'weekdays'],
    ['bad timing', { timing: { kind: 'exact', time: '25:00' } }, 'timing'],
    ['long group', { groupName: 'x'.repeat(61) }, 'label'],
    ['bad order', { alternativeOrder: 'random' as never }, 'alternatives'],
    [
      'repeated alternatives',
      { alternatives: [createAlternative('a', 1), createAlternative('a', 1)] },
      'alternatives',
    ],
    [
      'unnamed alternative',
      { alternatives: [createAlternative('a', 1, { name: '' })] },
      'alternative_name',
    ],
    [
      'invalid measure',
      { alternatives: [createAlternative('a', 0)] },
      'measure',
    ],
  ])('rejects %s', (_label, overrides, code) => {
    expect(validateFlexiblePlan(createPlan(overrides))?.code).toBe(code);
  });

  it('points to the invalid component', () => {
    expect(
      validateFlexiblePlan(withChildren([{ ...component, text: '' }])),
    ).toEqual({
      code: 'component',
      alternativeId: 'meal',
      componentId: 'rice',
    });
    expect(
      validateFlexiblePlan(
        withChildren([{ ...component, parentId: 'missing' as never }]),
      )?.code,
    ).toBe('component');
    expect(
      validateFlexiblePlan(withChildren([component, component]))?.code,
    ).toBe('component');
    expect(
      validateFlexiblePlan(
        withChildren([
          { ...component, measure: { target: 0, unit: 'g' } as never },
        ]),
      )?.code,
    ).toBe('measure');
  });

  it.each<[RecurrenceTiming, boolean]>([
    [{ kind: 'none' }, true],
    [{ kind: 'exact', time: '07:30' }, true],
    [{ kind: 'interval', start: '12:00', end: '13:00' }, true],
    [{ kind: 'interval', start: '13:00', end: '12:00' }, false],
    [{ kind: 'period', period: 'morning' }, true],
    [{ kind: 'period', period: 'night' as never }, false],
    [{ kind: 'unknown' } as never, false],
    [undefined as never, false],
  ])('validates the timing %j', (timing, isValid) => {
    expect(isValidRecurrenceTiming(timing)).toBe(isValid);
  });

  it('normalizes texts, units and weekdays', () => {
    expect(
      normalizeFlexiblePlan(
        createPlan({
          groupName: '  ',
          countLabel: ' treinos ',
          preferredWeekdays: [6, 2, 2],
          alternatives: [
            createAlternative('run', 30, {
              name: ' Corrida   leve ',
              measure: { target: 30, unit: ' min ' },
              children: [{ ...component, text: ' Rice ' }],
            }),
          ],
        }),
      ),
    ).toMatchObject({
      groupName: null,
      countLabel: 'treinos',
      preferredWeekdays: [2, 6],
      alternatives: [
        {
          name: 'Corrida leve',
          measure: { target: 30, unit: 'min' },
          children: [{ text: 'Rice', measure: null }],
        },
      ],
    });
  });
});
