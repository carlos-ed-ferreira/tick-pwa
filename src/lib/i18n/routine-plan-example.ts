import type { SupportedLocale } from '@/lib/domain';

const portugueseExample = {
  type: 'tick.routine-plan',
  version: 1,
  area: 'Pessoal',
  routines: [
    {
      name: 'Alongamento',
      category: { name: 'Saúde', color: '#34D399' },
      timesPerWeek: 3,
      preferredDays: ['mon', 'wed', 'fri'],
      when: { period: 'morning' },
      alternativeOrder: 'rotate',
      alternatives: [
        { name: 'Sequência curta', quantity: 10, unit: 'min' },
        { name: 'Ioga guiada', quantity: 25, unit: 'min' },
      ],
    },
    {
      name: 'Ceia',
      group: 'Alimentação',
      category: { name: 'Saúde', color: '#34D399' },
      timesPerWeek: 7,
      when: { start: '21:30', end: '22:30' },
      alternatives: [
        {
          name: 'Iogurte com fruta',
          components: [
            { name: 'Iogurte natural', quantity: 170, unit: 'g' },
            { name: 'Banana', quantity: 1, unit: 'unidade' },
          ],
        },
        {
          name: 'Chá e torradas',
          components: [
            { name: 'Torrada integral', quantity: 2, unit: 'unidades' },
          ],
        },
      ],
    },
  ],
};

const englishExample = {
  type: 'tick.routine-plan',
  version: 1,
  area: 'Personal',
  routines: [
    {
      name: 'Stretching',
      category: { name: 'Health', color: '#34D399' },
      timesPerWeek: 3,
      preferredDays: ['mon', 'wed', 'fri'],
      when: { period: 'morning' },
      alternativeOrder: 'rotate',
      alternatives: [
        { name: 'Short sequence', quantity: 10, unit: 'min' },
        { name: 'Guided yoga', quantity: 25, unit: 'min' },
      ],
    },
    {
      name: 'Evening snack',
      group: 'Meals',
      category: { name: 'Health', color: '#34D399' },
      timesPerWeek: 7,
      when: { start: '21:30', end: '22:30' },
      alternatives: [
        {
          name: 'Yogurt with fruit',
          components: [
            { name: 'Plain yogurt', quantity: 170, unit: 'g' },
            { name: 'Banana', quantity: 1, unit: 'unit' },
          ],
        },
        {
          name: 'Tea and toast',
          components: [
            { name: 'Wholegrain toast', quantity: 2, unit: 'slices' },
          ],
        },
      ],
    },
  ],
};

export function getRoutinePlanExample(locale: SupportedLocale): string {
  return JSON.stringify(
    locale === 'en' ? englishExample : portugueseExample,
    null,
    2,
  );
}
