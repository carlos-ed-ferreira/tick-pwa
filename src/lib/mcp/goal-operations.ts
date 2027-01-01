import type { Goal, GoalGroup, GoalStep, LocalDateString } from '@/lib/domain';
import {
  createRankAfter,
  getSubtreeItems,
  normalizeGoalTitle,
  sortByRank,
} from '@/lib/domain';
import { createTimestamp } from '@/lib/db/entity-metadata';
import type { AccountStore, EntityChange } from './account-store';
import {
  buildEntity,
  changeEntity,
  requireEntities,
  requireEntity,
  softDelete,
  writeAtomically,
} from './account-store';
import { readCatalog, requireCategory, type Catalog } from './catalog';
import { applyCompletionStatus, type CompletionStatus } from './completion';
import { ToolInputError } from './tool-errors';
import { placeTreeInputs } from './tree-input';

export interface GoalStepInput {
  bold?: boolean;
  category_id?: string | null;
  children?: GoalStepInput[];
  date?: LocalDateString | null;
  priority?: boolean;
  status?: CompletionStatus;
  text: string;
}

export interface GoalStepPatch extends Partial<
  Omit<GoalStepInput, 'children'>
> {
  id: string;
}

export interface GoalInput {
  category_id?: string | null;
  due_date?: LocalDateString | null;
  group_id?: string | null;
  steps?: GoalStepInput[];
  title: string;
}

export interface GoalPatch extends Partial<Omit<GoalInput, 'steps'>> {
  completed?: boolean;
  id: string;
}

export interface GoalGroupPatch {
  category_id?: string | null;
  id: string;
  title?: string;
}

function readSteps(
  store: AccountStore,
  goalIds: readonly string[],
): Promise<GoalStep[]> {
  return store.list('goalStep', {
    filters: [{ column: 'goal_id', values: goalIds }],
  });
}

function buildSteps({
  catalog,
  goalId,
  inputs,
  lastRank,
  parentId,
  store,
}: {
  catalog: Catalog;
  goalId: string;
  inputs: readonly GoalStepInput[];
  lastRank: string | null;
  parentId: string | null;
  store: AccountStore;
}): GoalStep[] {
  return placeTreeInputs(inputs, parentId, lastRank).map(
    ({ input, ...place }) =>
      buildEntity(
        store.scope,
        {
          ...applyCompletionStatus({}, input.status ?? 'pending'),
          bold: input.bold ?? false,
          categoryTagId: requireCategory(
            catalog,
            input.category_id ?? null,
            'goal_step',
          ),
          collapsed: false,
          goalId,
          parentId: place.parentId,
          priority: input.priority ?? false,
          scheduledDate: input.date ?? null,
          sortRank: place.sortRank,
          text: input.text.trim(),
        },
        place.id,
      ),
  );
}

async function createRankInGroup(
  store: AccountStore,
  groupId: string | null,
): Promise<string> {
  const goals = await store.list('goal');

  return createRankAfter({
    items: goals.filter(
      (goal) => goal.groupId === groupId && goal.completedAt === null,
    ),
  });
}

async function requireGroupId(
  store: AccountStore,
  groupId: string | null,
): Promise<string | null> {
  return groupId ? (await requireEntity(store, 'goalGroup', groupId)).id : null;
}

export async function createGoal(
  store: AccountStore,
  input: GoalInput,
): Promise<{ goal: Goal; steps: GoalStep[] }> {
  const [catalog, groupId] = await Promise.all([
    readCatalog(store),
    requireGroupId(store, input.group_id ?? null),
  ]);
  const goal: Goal = buildEntity(store.scope, {
    archivedAt: null,
    category: 'now' as const,
    categoryTagId: requireCategory(catalog, input.category_id ?? null, 'goal'),
    completedAt: null,
    description: '',
    dueDate: input.due_date ?? null,
    groupId,
    progressMode: 'steps' as const,
    progressValue: 0,
    sortRank: await createRankInGroup(store, groupId),
    status: 'active' as const,
    title: normalizeGoalTitle(input.title),
  });
  const steps = buildSteps({
    catalog,
    goalId: goal.id,
    inputs: input.steps ?? [],
    lastRank: null,
    parentId: null,
    store,
  });

  await writeAtomically(store, [
    { entity: goal, entityType: 'goal' },
    ...steps.map((entity) => ({ entity, entityType: 'goalStep' as const })),
  ]);

  return { goal, steps };
}

function applyGoalCompletion(goal: Goal, completed: boolean | undefined): Goal {
  if (completed === undefined || completed === Boolean(goal.completedAt)) {
    return goal;
  }

  return {
    ...goal,
    completedAt: completed ? createTimestamp() : null,
    status: completed ? 'completed' : 'active',
  };
}

async function planGroupChange(
  store: AccountStore,
  goal: Goal,
  requestedGroupId: string | null | undefined,
): Promise<{ changes: EntityChange[]; goal: Goal }> {
  if (requestedGroupId === undefined || requestedGroupId === goal.groupId) {
    return { changes: [], goal };
  }

  const groupId = await requireGroupId(store, requestedGroupId);
  const moved = {
    ...goal,
    groupId,
    sortRank: await createRankInGroup(store, groupId),
  };
  const previousGroups = goal.groupId
    ? await store.list('goalGroup', {
        filters: [{ column: 'id', values: [goal.groupId] }],
      })
    : [];
  const siblings = goal.groupId
    ? await store.list('goal', {
        filters: [{ column: 'group_id', values: [goal.groupId] }],
      })
    : [];
  const isLastInGroup = siblings.every(({ id }) => id === goal.id);

  return {
    changes: isLastInGroup
      ? previousGroups.map((group) => softDelete(store, 'goalGroup', group))
      : [],
    goal: moved,
  };
}

function planOwnCategoryCleanup(
  store: AccountStore,
  { categoryTags }: Catalog,
  previousId: string | null,
  nextId: string | null,
): EntityChange[] {
  return categoryTags
    .filter(
      (tag) => tag.id === previousId && tag.id !== nextId && tag.useOwnName,
    )
    .map((tag) => softDelete(store, 'categoryTag', tag));
}

export async function updateGoal(
  store: AccountStore,
  patch: GoalPatch,
): Promise<Goal> {
  const [catalog, current] = await Promise.all([
    readCatalog(store),
    requireEntity(store, 'goal', patch.id),
  ]);
  const categoryTagId =
    patch.category_id === undefined
      ? current.categoryTagId
      : requireCategory(catalog, patch.category_id, 'goal');
  const { changes, goal } = await planGroupChange(
    store,
    applyGoalCompletion(
      {
        ...current,
        categoryTagId,
        dueDate:
          patch.due_date === undefined ? current.dueDate : patch.due_date,
        title: patch.title ? normalizeGoalTitle(patch.title) : current.title,
      },
      patch.completed,
    ),
    patch.group_id,
  );

  await writeAtomically(store, [
    changeEntity(store, 'goal', goal),
    ...changes,
    ...planOwnCategoryCleanup(
      store,
      catalog,
      current.categoryTagId,
      categoryTagId,
    ),
  ]);

  return goal;
}

export async function deleteGoal(
  store: AccountStore,
  goalId: string,
): Promise<string[]> {
  const goal = await requireEntity(store, 'goal', goalId);
  const steps = await readSteps(store, [goal.id]);

  await store.write([
    ...steps.map((step) => softDelete(store, 'goalStep', step)),
    softDelete(store, 'goal', goal),
  ]);

  return [goal.id, ...steps.map(({ id }) => id)];
}

export async function createGoalSteps(
  store: AccountStore,
  {
    goal_id: goalId,
    parent_id: parentId = null,
    steps: inputs,
  }: { goal_id: string; parent_id?: string | null; steps: GoalStepInput[] },
): Promise<GoalStep[]> {
  const [catalog, goal, steps] = await Promise.all([
    readCatalog(store),
    requireEntity(store, 'goal', goalId),
    readSteps(store, [goalId]),
  ]);
  const parent = steps.find(({ id }) => id === parentId);

  if (parentId && !parent) {
    throw new ToolInputError(
      `parent_id ${parentId} is not a step of this goal.`,
    );
  }

  const siblings = sortByRank(
    steps.filter((step) => step.parentId === parentId),
  );
  const created = buildSteps({
    catalog,
    goalId: goal.id,
    inputs,
    lastRank: siblings.at(-1)?.sortRank ?? null,
    parentId,
    store,
  });

  await writeAtomically(store, [
    ...(parent?.collapsed
      ? [changeEntity(store, 'goalStep', { ...parent, collapsed: false })]
      : []),
    ...created.map((entity) => ({ entity, entityType: 'goalStep' as const })),
  ]);

  return created;
}

function applyStepPatch(
  catalog: Catalog,
  step: GoalStep,
  patch: GoalStepPatch,
): GoalStep {
  return {
    ...step,
    ...applyCompletionStatus(step, patch.status),
    bold: patch.bold ?? step.bold,
    categoryTagId:
      patch.category_id === undefined
        ? step.categoryTagId
        : requireCategory(catalog, patch.category_id, 'goal_step'),
    priority: patch.priority ?? step.priority,
    scheduledDate: patch.date === undefined ? step.scheduledDate : patch.date,
    text: patch.text?.trim() ?? step.text,
  };
}

export async function updateGoalSteps(
  store: AccountStore,
  patches: readonly GoalStepPatch[],
): Promise<GoalStep[]> {
  const [catalog, steps] = await Promise.all([
    readCatalog(store),
    requireEntities(
      store,
      'goalStep',
      patches.map(({ id }) => id),
    ),
  ]);
  const stepsById = new Map(steps.map((step) => [step.id, step]));

  for (const patch of patches) {
    const step = stepsById.get(patch.id);

    if (step) {
      stepsById.set(patch.id, applyStepPatch(catalog, step, patch));
    }
  }

  const updated = [...stepsById.values()];

  await writeAtomically(
    store,
    updated.map((step) => changeEntity(store, 'goalStep', step)),
  );

  return updated;
}

export async function deleteGoalSteps(
  store: AccountStore,
  ids: readonly string[],
): Promise<string[]> {
  const requested = await requireEntities(store, 'goalStep', ids);
  const steps = await readSteps(store, [
    ...new Set(requested.map(({ goalId }) => goalId)),
  ]);
  const deleted = new Map(
    requested
      .flatMap(({ id }) => getSubtreeItems(steps, id))
      .map((step) => [step.id, step]),
  );

  await writeAtomically(
    store,
    [...deleted.values()].map((step) => softDelete(store, 'goalStep', step)),
  );

  return [...deleted.keys()];
}

export async function createGoalGroup(
  store: AccountStore,
  input: { category_id?: string | null; title: string },
): Promise<GoalGroup> {
  const [catalog, groups] = await Promise.all([
    readCatalog(store),
    store.list('goalGroup'),
  ]);
  const group: GoalGroup = buildEntity(store.scope, {
    categoryTagId: requireCategory(
      catalog,
      input.category_id ?? null,
      'goal_group',
    ),
    sortRank: createRankAfter({ items: groups }),
    title: normalizeGoalTitle(input.title),
  });

  await writeAtomically(store, [{ entity: group, entityType: 'goalGroup' }]);

  return group;
}

export async function updateGoalGroup(
  store: AccountStore,
  patch: GoalGroupPatch,
): Promise<GoalGroup> {
  const [catalog, current] = await Promise.all([
    readCatalog(store),
    requireEntity(store, 'goalGroup', patch.id),
  ]);
  const group = {
    ...current,
    categoryTagId:
      patch.category_id === undefined
        ? current.categoryTagId
        : requireCategory(catalog, patch.category_id, 'goal_group'),
    title: patch.title ? normalizeGoalTitle(patch.title) : current.title,
  };

  await writeAtomically(store, [
    changeEntity(store, 'goalGroup', group),
    ...planOwnCategoryCleanup(
      store,
      catalog,
      current.categoryTagId,
      group.categoryTagId,
    ),
  ]);

  return group;
}

export async function deleteGoalGroup(
  store: AccountStore,
  groupId: string,
): Promise<{ deletedId: string; keptGoalIds: string[] }> {
  const group = await requireEntity(store, 'goalGroup', groupId);
  const goals = await store.list('goal', {
    filters: [{ column: 'group_id', values: [group.id] }],
  });

  await store.write([
    ...goals.map((goal) =>
      changeEntity(store, 'goal', { ...goal, groupId: null }),
    ),
    softDelete(store, 'goalGroup', group),
  ]);

  return { deletedId: group.id, keptGoalIds: goals.map(({ id }) => id) };
}
