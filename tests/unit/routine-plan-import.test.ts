import { describe, expect, it } from 'vitest';
import {
  buildBuiltinAreaId,
  createBuiltinArea,
  parseRoutinePlanPayload,
  previewRoutinePlanImport,
  resolveAreas,
  type CategoryTag,
  type RoutinePlanImport,
} from '@/lib/domain';
import { createRecurrenceFixture, scope } from './flexible-fixtures';

const builtinNames = [
  { personal: 'Personal', studies: 'Studies', work: 'Work' },
  { personal: 'Pessoal', studies: 'Estudos', work: 'Trabalho' },
];
const personalId = buildBuiltinAreaId(scope.id, 'personal');
const workId = buildBuiltinAreaId(scope.id, 'work');

const lunch = {
  name: 'Almoço',
  group: 'Alimentação',
  timesPerWeek: 7,
  when: { start: '12:00', end: '13:30' },
  category: { name: 'Saúde', color: '#34D399' },
  alternatives: [
    {
      name: 'Arroz, feijão e frango',
      components: [
        { name: 'Arroz', quantity: 120, unit: 'g' },
        { name: 'Salada', components: [{ name: 'Alface' }] },
      ],
    },
  ],
};

function parse(routines: unknown[], root: Record<string, unknown> = {}) {
  return parseRoutinePlanPayload(
    JSON.stringify({
      type: 'tick.routine-plan',
      version: 1,
      ...root,
      routines,
    }),
  );
}

function expectPlan(result: ReturnType<typeof parse>): RoutinePlanImport {
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }

  return result.plan;
}

describe('routine plan import', () => {
  it('reads a grouped meal with its components', () => {
    const plan = expectPlan(parse([lunch], { area: 'Pessoal' }));
    const [routine] = plan.routines;
    const [alternative] = routine.plan.alternatives;

    expect(plan.areaName).toBe('Pessoal');
    expect(routine).toMatchObject({
      name: 'Almoço',
      areaName: null,
      category: { name: 'Saúde', colorHex: '#34d399' },
      plan: {
        groupName: 'Alimentação',
        timesPerWeek: 7,
        timing: { kind: 'interval', start: '12:00', end: '13:30' },
      },
    });
    expect(alternative.children.map((child) => child.text)).toEqual([
      'Arroz',
      'Salada',
      'Alface',
    ]);
    expect(alternative.children[2].parentId).toBe(alternative.children[1].id);
    expect(alternative.children[0].measure).toEqual({ target: 120, unit: 'g' });
  });

  it('reads the remaining options of a routine', () => {
    const plan = expectPlan(
      parse([
        {
          name: 'Treino',
          area: 'Pessoal',
          alternativeOrder: 'rotate',
          countLabel: 'treinos',
          preferredDays: ['sat', 'tue', 'thu'],
          timesPerWeek: 3,
          when: { period: 'evening' },
          alternatives: [{ name: 'Corrida', quantity: 30, unit: 'min' }],
        },
        { name: 'Água', quantity: 2, timesPerWeek: 7, unit: 'l' },
        { name: 'Ler', timesPerWeek: 4, when: { time: '21:00' } },
      ]),
    );

    expect(plan.routines[0].plan).toMatchObject({
      alternativeOrder: 'rotate',
      countLabel: 'treinos',
      preferredWeekdays: [2, 4, 6],
      timing: { kind: 'period', period: 'evening' },
    });
    expect(plan.routines[1].measure).toEqual({ target: 2, unit: 'l' });
    expect(plan.routines[2].plan.timing).toEqual({
      kind: 'exact',
      time: '21:00',
    });
  });

  it.each([
    ['{', 'invalidJson'],
    ['[]', 'taskPayload'],
    ['{"days":[{}]}', 'taskPayload'],
    ['{"type":"other"}', 'invalidRoot'],
    ['3', 'invalidRoot'],
    ['{"type":"tick.routine-plan","version":2}', 'unsupportedVersion'],
    ['{"type":"tick.routine-plan","version":1}', 'invalidRoot'],
    ['{"type":"tick.routine-plan","version":1,"routines":[]}', 'emptyPayload'],
  ])('rejects the payload %s', (payload, code) => {
    expect(parseRoutinePlanPayload(payload)).toEqual({
      ok: false,
      errors: [expect.objectContaining({ code })],
    });
  });

  it('limits the number of routines', () => {
    expect(
      parse(Array.from({ length: 51 }, () => ({ name: 'a' }))),
    ).toMatchObject({ errors: [{ code: 'limitExceeded' }] });
  });

  it.each([
    [3, 'invalidRoutine', ''],
    [{ timesPerWeek: 1 }, 'requireName', '.name'],
    [{ timesPerWeek: 9 }, 'invalidFrequency', '.timesPerWeek'],
    [{ preferredDays: ['ter'] }, 'invalidWeekdays', '.preferredDays'],
    [{ preferredDays: 'tue' }, 'invalidWeekdays', '.preferredDays'],
    [{ when: 'noon' }, 'invalidTiming', '.when'],
    [{ when: {} }, 'invalidTiming', '.when'],
    [{ when: { time: '7:00' } }, 'invalidTiming', '.when'],
    [{ when: { period: 'morning', time: '07:00' } }, 'invalidTiming', '.when'],
    [{ alternativeOrder: 'x' }, 'invalidOrder', '.alternativeOrder'],
    [{ group: 3 }, 'invalidLabel', '.group'],
    [{ countLabel: '' }, 'invalidLabel', '.countLabel'],
    [{ area: 3 }, 'invalidArea', '.area'],
    [{ category: 'Saúde' }, 'invalidCategory', '.category'],
    [{ category: { name: 'Saúde' } }, 'invalidColor', '.category.color'],
    [{ alternatives: {} }, 'invalidAlternatives', '.alternatives'],
    [{ alternatives: [1] }, 'invalidAlternatives', '.alternatives[0]'],
    [{ quantity: 3 }, 'invalidMeasure', '.quantity'],
    [{ quantity: 0, unit: 'g' }, 'invalidMeasure', '.quantity'],
    [{ components: {} }, 'invalidComponents', '.components'],
    [{ components: [1] }, 'invalidComponents', '.components[0]'],
    [
      { components: [{ name: 'a' }], quantity: 1, unit: 'g' },
      'invalidComponents',
      '.components',
    ],
    [
      {
        components: [
          { name: 'a', quantity: 1, unit: 'g', components: [{ name: 'b' }] },
        ],
      },
      'invalidMeasure',
      '.components[0].quantity',
    ],
    [{ group: 'x'.repeat(61) }, 'invalidPlan', ''],
  ])('reports %j with its path', (value, code, suffix) => {
    const routine =
      typeof value === 'object'
        ? {
            ...(code === 'requireName' ? {} : { name: 'Rotina' }),
            timesPerWeek: 3,
            ...value,
          }
        : value;

    expect(parse([routine])).toEqual({
      ok: false,
      errors: [{ code, path: `routines[0]${suffix}` }],
    });
  });

  it('collects every error instead of stopping at the first', () => {
    const result = parse([
      { timesPerWeek: 0 },
      { name: 'ok', timesPerWeek: 8 },
    ]);

    expect(result.ok ? [] : result.errors).toHaveLength(3);
  });

  it('previews area, category and duplicates before writing', () => {
    const categoryTags = [
      { id: 'shared', name: 'SAÚDE', areaId: null, deletedAt: null },
      { id: 'own', name: 'saúde', areaId: workId, deletedAt: null },
    ] as CategoryTag[];
    const plan = expectPlan(
      parse(
        [
          lunch,
          { ...lunch, area: 'trabalho' },
          {
            ...lunch,
            area: 'Igreja',
            category: { name: 'X', color: '#000000' },
          },
          { ...lunch, area: 'studies', category: null },
        ],
        { area: 'personal' },
      ),
    );
    const preview = previewRoutinePlanImport({
      areas: resolveAreas(scope.id, [
        { ...createBuiltinArea(scope.id, 'studies'), enabled: false },
      ]),
      builtinNames,
      categoryTags,
      destinationAreaId: null,
      plan,
      recurrences: [
        createRecurrenceFixture({ areaId: personalId, text: 'almoço' }),
      ],
    });

    expect(
      preview.map(({ routine: _routine, ...item }) => {
        void _routine;
        return item;
      }),
    ).toEqual([
      {
        areaId: personalId,
        createsCategory: false,
        existingCategoryTagId: 'shared',
        isDuplicate: true,
        unresolvedAreaName: null,
      },
      {
        areaId: workId,
        createsCategory: false,
        existingCategoryTagId: 'own',
        isDuplicate: false,
        unresolvedAreaName: null,
      },
      {
        areaId: null,
        createsCategory: true,
        existingCategoryTagId: null,
        isDuplicate: false,
        unresolvedAreaName: 'Igreja',
      },
      {
        areaId: null,
        createsCategory: false,
        existingCategoryTagId: null,
        isDuplicate: false,
        unresolvedAreaName: 'studies',
      },
    ]);
  });
});
