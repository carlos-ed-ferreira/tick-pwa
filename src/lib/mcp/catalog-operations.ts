import type {
  Area,
  CategoryTag,
  ChecklistItem,
  PersistedCategoryTagSurface,
} from '@/lib/domain';
import {
  createSortRankBetween,
  normalizeAreaName,
  normalizeCategoryColor,
  normalizeCategoryTagName,
  summarizeDailyEntry,
  validateAreaName,
} from '@/lib/domain';
import { builtinAreaNames } from '@/lib/i18n/area-names';
import type { AccountStore, EntityChange } from './account-store';
import {
  buildEntity,
  changeEntity,
  requireEntity,
  softDelete,
  writeAtomically,
} from './account-store';
import { getCategorySurface, readCatalog, requireArea } from './catalog';
import { ToolInputError } from './tool-errors';

export interface CategoryInput {
  area_id?: string | null;
  color: string;
  kind: PersistedCategoryTagSurface;
  name: string;
}

export interface CategoryPatch {
  color?: string;
  id: string;
  name?: string;
}

export interface AreaPatch {
  enabled?: boolean;
  id: string;
  name?: string;
}

export async function createCategory(
  store: AccountStore,
  input: CategoryInput,
): Promise<CategoryTag> {
  const catalog = await readCatalog(store);
  const siblings = catalog.categoryTags.filter(
    (tag) => getCategorySurface(tag) === input.kind,
  );
  const categoryTag: CategoryTag = buildEntity(store.scope, {
    areaId: requireArea(catalog, input.area_id ?? null),
    colorHex: normalizeCategoryColor(input.color),
    name: normalizeCategoryTagName(input.name),
    position: createSortRankBetween(siblings.at(-1)?.position ?? null, null),
    surface: input.kind,
    useOwnName: false,
  });

  await writeAtomically(store, [
    { entity: categoryTag, entityType: 'categoryTag' },
  ]);

  return categoryTag;
}

export async function updateCategory(
  store: AccountStore,
  { color, id, name }: CategoryPatch,
): Promise<CategoryTag> {
  const current = await requireEntity(store, 'categoryTag', id);

  if (name !== undefined && current.useOwnName) {
    throw new ToolInputError(
      'This category follows the name of its goal. Rename the goal instead.',
    );
  }

  const updated = {
    ...current,
    colorHex: color ? normalizeCategoryColor(color) : current.colorHex,
    name: name ? normalizeCategoryTagName(name) : current.name,
  };

  await writeAtomically(store, [changeEntity(store, 'categoryTag', updated)]);

  return updated;
}

async function planTaskCategoryRemoval(
  store: AccountStore,
  categoryId: string,
): Promise<EntityChange[]> {
  const tagged = await store.list('checklistItem', {
    filters: [{ column: 'category_tag_id', values: [categoryId] }],
  });
  const entryIds = [...new Set(tagged.map((item) => item.dailyEntryId))];
  const [entries, items] = await Promise.all([
    store.list('dailyEntry', { filters: [{ column: 'id', values: entryIds }] }),
    store.list('checklistItem', {
      filters: [{ column: 'daily_entry_id', values: entryIds }],
    }),
  ]);
  const clear = (item: ChecklistItem): ChecklistItem =>
    item.categoryTagId === categoryId ? { ...item, categoryTagId: null } : item;

  return [
    ...entries.map((entry) =>
      changeEntity(store, 'dailyEntry', {
        ...entry,
        ...summarizeDailyEntry(
          items.filter((item) => item.dailyEntryId === entry.id).map(clear),
        ),
      }),
    ),
    ...tagged.map((item) => changeEntity(store, 'checklistItem', clear(item))),
  ];
}

async function planRecurrenceCategoryRemoval(
  store: AccountStore,
  categoryId: string,
): Promise<EntityChange[]> {
  const recurrences = await store.list('recurrence');
  const clear = <T extends { categoryTagId: string | null }>(value: T): T =>
    value.categoryTagId === categoryId
      ? { ...value, categoryTagId: null }
      : value;

  return recurrences
    .filter((recurrence) =>
      [recurrence, ...recurrence.contentHistory].some(
        ({ categoryTagId }) => categoryTagId === categoryId,
      ),
    )
    .map((recurrence) =>
      changeEntity(store, 'recurrence', {
        ...clear(recurrence),
        contentHistory: recurrence.contentHistory.map(clear),
      }),
    );
}

async function planGoalCategoryRemoval<
  TType extends 'goal' | 'goalGroup' | 'goalStep',
>(
  store: AccountStore,
  entityType: TType,
  categoryId: string,
): Promise<EntityChange[]> {
  const entities = await store.list(entityType, {
    filters: [{ column: 'category_tag_id', values: [categoryId] }],
  });

  return entities.map((entity) =>
    changeEntity(store, entityType, { ...entity, categoryTagId: null }),
  );
}

function planCategoryRemoval(
  store: AccountStore,
  category: CategoryTag,
): Promise<EntityChange[]> {
  switch (getCategorySurface(category)) {
    case 'checklist_item':
      return planTaskCategoryRemoval(store, category.id);
    case 'recurrence':
      return planRecurrenceCategoryRemoval(store, category.id);
    case 'goal_group':
      return planGoalCategoryRemoval(store, 'goalGroup', category.id);
    case 'goal_step':
      return planGoalCategoryRemoval(store, 'goalStep', category.id);
    default:
      return planGoalCategoryRemoval(store, 'goal', category.id);
  }
}

export async function deleteCategory(
  store: AccountStore,
  categoryId: string,
): Promise<string> {
  const category = await requireEntity(store, 'categoryTag', categoryId);

  await store.write([
    ...(await planCategoryRemoval(store, category)),
    softDelete(store, 'categoryTag', category),
  ]);

  return category.id;
}

const areaNameErrors = {
  duplicate: 'An area with this name already exists.',
  required: 'The area needs a name.',
  too_long: 'The area name is limited to 40 characters.',
};

function requireAreaName(
  areas: readonly Area[],
  name: string,
  areaId: string | null,
): string {
  for (const builtinNames of builtinAreaNames) {
    const error = validateAreaName({ areaId, areas, builtinNames, name });

    if (error) {
      throw new ToolInputError(areaNameErrors[error]);
    }
  }

  return normalizeAreaName(name);
}

export async function createArea(
  store: AccountStore,
  { name }: { name: string },
): Promise<Area> {
  const { areas } = await readCatalog(store);
  const area: Area = buildEntity(store.scope, {
    builtinKey: null,
    enabled: true,
    icon: 'shapes',
    name: requireAreaName(areas, name, null),
    position: createSortRankBetween(areas.at(-1)?.position ?? null, null),
  });

  await writeAtomically(store, [{ entity: area, entityType: 'area' }]);

  return area;
}

export async function updateArea(
  store: AccountStore,
  { enabled, id, name }: AreaPatch,
): Promise<Area> {
  const catalog = await readCatalog(store);
  const current = catalog.areas.find((area) => area.id === id);

  if (!current) {
    throw new ToolInputError(`Unknown area: ${id}.`);
  }

  const updated = {
    ...current,
    enabled: enabled ?? current.enabled,
    name:
      name === undefined
        ? current.name
        : requireAreaName(catalog.areas, name, id),
  };

  await writeAtomically(store, [changeEntity(store, 'area', updated)]);

  return updated;
}
