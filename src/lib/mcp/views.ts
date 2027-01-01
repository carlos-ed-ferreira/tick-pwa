import type {
  Area,
  CategoryTag,
  ChecklistItem,
  FlexibleOccurrence,
  Goal,
  GoalGroup,
  GoalStep,
  Recurrence,
  RecurrenceChild,
  RecurrenceOccurrence,
  RecurrenceProgram,
  RecurrenceQuantity,
} from '@/lib/domain';
import {
  getAreaName,
  getLatestProgram,
  isRecurrencePaused,
  sortByRank,
} from '@/lib/domain';
import { builtinAreaNames } from '@/lib/i18n/area-names';
import { getCategorySurface } from './catalog';
import { toCompletionStatus } from './completion';

interface TreeNode {
  id: string;
  parentId: string | null;
  sortRank: string;
}

export type TreeView<TView> = TView & { children?: TreeView<TView>[] };

export function buildTreeView<TItem extends TreeNode, TView extends object>(
  items: readonly TItem[],
  toView: (item: TItem) => TView,
): TreeView<TView>[] {
  const ids = new Set(items.map(({ id }) => id));
  const sortedItems = sortByRank(items);
  const collect = (parentId: string | null): TreeView<TView>[] =>
    sortedItems
      .filter((item) =>
        parentId === null
          ? item.parentId === null || !ids.has(item.parentId)
          : item.parentId === parentId,
      )
      .map((item) => {
        const children = collect(item.id);

        return { ...toView(item), ...(children.length ? { children } : {}) };
      });

  return collect(null);
}

export function toAreaView(area: Area) {
  return {
    id: area.id,
    name: getAreaName(area, builtinAreaNames[0]),
    enabled: area.enabled,
  };
}

export function toCategoryView(tag: CategoryTag) {
  return {
    id: tag.id,
    name: tag.useOwnName ? null : tag.name,
    kind: getCategorySurface(tag),
    color: tag.colorHex,
    area_id: tag.areaId ?? null,
  };
}

export function toTaskView(task: ChecklistItem) {
  return {
    id: task.id,
    text: task.text,
    status: toCompletionStatus({
      completed: task.checked,
      ignored: task.ignored,
      markLevel: task.markLevel,
    }),
    time: task.scheduledTime,
    priority: task.priority,
    bold: task.bold,
    category_id: task.categoryTagId,
    area_id: task.areaId ?? null,
  };
}

export function toGoalStepView(step: GoalStep) {
  return {
    id: step.id,
    text: step.text,
    status: toCompletionStatus(step),
    date: step.scheduledDate,
    priority: step.priority,
    bold: step.bold,
    category_id: step.categoryTagId,
  };
}

export function toGoalView(goal: Goal) {
  return {
    id: goal.id,
    title: goal.title,
    group_id: goal.groupId,
    due_date: goal.dueDate,
    completed_at: goal.completedAt,
    category_id: goal.categoryTagId,
  };
}

export function toGoalGroupView(group: GoalGroup) {
  return {
    id: group.id,
    title: group.title,
    category_id: group.categoryTagId,
  };
}

function toRecurrenceItemView(child: RecurrenceChild) {
  return { id: child.id, text: child.text, measure: child.measure ?? null };
}

function toRuleView(program: RecurrenceProgram | null) {
  if (program?.kind !== 'flexible') {
    return program;
  }

  return {
    kind: program.kind,
    timesPerWeek: program.timesPerWeek,
    preferredWeekdays: program.preferredWeekdays,
    timing: program.timing,
    alternative_order: program.alternativeOrder,
    group_name: program.groupName,
    count_label: program.countLabel,
    alternatives: program.alternatives.map((alternative) => ({
      id: alternative.id,
      name: alternative.name,
      measure: alternative.measure,
      items: buildTreeView(alternative.children, toRecurrenceItemView),
    })),
  };
}

export function toRecurrenceView(recurrence: Recurrence) {
  return {
    id: recurrence.id,
    text: recurrence.text,
    paused: isRecurrencePaused(recurrence.schedule),
    rule: toRuleView(getLatestProgram(recurrence.schedule)),
    measure: recurrence.measure ?? null,
    items: buildTreeView(recurrence.children, toRecurrenceItemView),
    priority: recurrence.priority,
    bold: recurrence.bold,
    category_id: recurrence.categoryTagId,
    area_id: recurrence.areaId ?? null,
  };
}

function toAnsweredItems(
  children: readonly RecurrenceChild[],
  statuses: Readonly<Record<string, string>>,
  quantities: Readonly<Record<string, RecurrenceQuantity>>,
) {
  return buildTreeView(children, (child) => ({
    ...toRecurrenceItemView(child),
    status: statuses[child.id] ?? 'pending',
    quantity: quantities[child.id]?.value ?? null,
  }));
}

export function toOccurrenceView(occurrence: RecurrenceOccurrence) {
  return {
    recurrence_id: occurrence.recurrence.id,
    text: occurrence.content.text,
    status: occurrence.status ?? 'pending',
    measure: occurrence.content.measure ?? null,
    quantity: occurrence.quantity?.value ?? null,
    items: toAnsweredItems(
      occurrence.content.children,
      occurrence.childStatuses,
      occurrence.childQuantities,
    ),
  };
}

export function toFlexibleOccurrenceView(occurrence: FlexibleOccurrence) {
  return {
    recurrence_id: occurrence.recurrence.id,
    text: occurrence.content.text,
    status: occurrence.state,
    planned_date: occurrence.plannedDate,
    timing: occurrence.timing,
    alternative_id: occurrence.alternative?.id ?? null,
    alternative_name: occurrence.alternative?.name ?? null,
    measure: occurrence.content.measure ?? null,
    quantity: occurrence.response?.quantity?.value ?? null,
    items: toAnsweredItems(
      occurrence.content.children,
      occurrence.childStatuses,
      occurrence.childQuantities,
    ),
    week: {
      done: occurrence.week.done,
      target: occurrence.week.target,
    },
  };
}
