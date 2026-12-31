'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, ListTree, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { TaskCompletionCheckbox, TaskTreeCategoryChip } from '@/components/app';
import {
  filledAccentPillControlClassName,
  IconButton,
  Input,
  toast,
  Tooltip,
} from '@/components/ui';
import { AreaPickMenu, TaskAreaMark, useAreas } from '@/features/areas';
import { DayRoutines } from '@/features/recurring/day-routines';
import { formatDayTitle } from '@/features/recurring/flexible-format';
import { useCompletionStates } from '@/hooks/use-completion-states';
import {
  createChecklistItem,
  openOrCreateDailyEntry,
  readDayOverview,
  setChecklistItemsChecked,
  toggleChecklistItemChecked,
} from '@/lib/db';
import {
  ALL_AREAS_FILTER,
  compareSortRanks,
  type AppScope,
  type ChecklistItem,
  type LocalDateString,
  type TaskSummary,
} from '@/lib/domain';
import { formatScheduledTime } from '@/lib/time';
import { useAppContext } from '@/providers';
import { getProgressTone } from './calendar-progress-tone';

type PreviewCategoryMap = Map<string, { colorHex: string; name: string }>;

function PreviewCheckbox({
  item,
  scope,
}: {
  item: ChecklistItem;
  scope: AppScope;
}) {
  const { dictionary } = useAppContext();
  const { completionSettings } = useCompletionStates('checklist_item');
  const reportFailure = () => {
    toast.error(dictionary.day.saveFailed);
  };

  return (
    <TaskCompletionCheckbox
      completionSettings={completionSettings}
      labels={{
        ...dictionary.dayEditor,
        toggleItem: `${dictionary.dayEditor.toggleItem}: ${item.text}`,
      }}
      values={{
        completed: item.checked,
        ignored: item.ignored,
        markLevel: item.markLevel,
      }}
      onSelect={(next) =>
        setChecklistItemsChecked({
          checked: next.completed,
          ignored: next.ignored,
          itemIds: [item.id],
          markLevel: next.markLevel,
          scope,
        }).catch(reportFailure)
      }
      onToggle={() =>
        toggleChecklistItemChecked({
          completionSettings,
          itemId: item.id,
          scope,
        }).catch(reportFailure)
      }
    />
  );
}

function SubtaskCount({ subtasks }: { subtasks: readonly ChecklistItem[] }) {
  const labels = useAppContext().dictionary.day;
  const counted = subtasks.filter((item) => !item.ignored);
  const done = counted.filter((item) => item.checked).length;
  const description = labels.subtasks
    .replace('{done}', String(done))
    .replace('{total}', String(counted.length));

  return (
    <Tooltip content={description}>
      <span className="inline-flex shrink-0 items-center gap-1">
        <ListTree aria-hidden="true" className="size-3.5" />
        <span aria-hidden="true">
          {done}/{counted.length}
        </span>
        <span className="sr-only">{description}</span>
      </span>
    </Tooltip>
  );
}

function PreviewTaskDetails({
  category,
  scheduledTime,
  subtasks,
}: {
  category?: { colorHex: string; name: string };
  scheduledTime: string | null;
  subtasks: readonly ChecklistItem[];
}) {
  const { locale } = useAppContext();

  return scheduledTime || category || subtasks.length > 0 ? (
    <span className="flex min-w-0 items-center gap-2 text-xs text-[#aebac8] tabular-nums">
      {scheduledTime ? (
        <span className="shrink-0 text-[#cbd5e0]">
          {formatScheduledTime(scheduledTime, locale)}
        </span>
      ) : null}
      {category ? (
        <TaskTreeCategoryChip
          colorHex={category.colorHex}
          name={category.name}
        />
      ) : null}
      {subtasks.length > 0 ? <SubtaskCount subtasks={subtasks} /> : null}
    </span>
  ) : null;
}

function PreviewTask({
  category,
  item,
  scope,
  subtasks,
}: {
  category?: { colorHex: string; name: string };
  item: ChecklistItem;
  scope: AppScope;
  subtasks: readonly ChecklistItem[];
}) {
  const isMuted = item.checked || item.ignored;

  return (
    <li className="flex min-h-10 items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 transition hover:bg-white/[0.055]">
      <PreviewCheckbox item={item} scope={scope} />
      <span className="grid min-w-0 flex-1 gap-1">
        <Tooltip className="min-w-0" content={item.text} whenTruncated>
          <span
            className={`block truncate text-sm ${isMuted ? 'text-[#8fa0b3]' : 'text-[#fff9f2]'} ${item.bold ? 'font-bold' : ''}`}
          >
            {item.text}
          </span>
        </Tooltip>
        <PreviewTaskDetails
          category={category}
          scheduledTime={item.scheduledTime}
          subtasks={subtasks}
        />
      </span>
      <TaskAreaMark areaId={item.areaId ?? null} itemId={item.id} />
    </li>
  );
}

function QuickAdd({ date, scope }: { date: LocalDateString; scope: AppScope }) {
  const { dictionary, timezonePreference } = useAppContext();
  const { creationAreaId, filter, update } = useAreas();
  const labels = dictionary.day;
  const [text, setText] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  async function add() {
    const value = text.trim();

    if (!value || isSaving) {
      return;
    }

    setIsSaving(true);

    try {
      const entry = await openOrCreateDailyEntry({
        date,
        scope,
        timezone: timezonePreference.timezone,
      });

      await createChecklistItem({
        areaId: creationAreaId,
        dailyEntryId: entry.id,
        scope,
        text: value,
      });
      setText('');
    } catch {
      toast.error(labels.saveFailed);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form
      noValidate
      className="flex h-10 shrink-0 items-center gap-2 rounded-lg bg-white/[0.055] pr-1.5 pl-3 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-[#f0c38e]"
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <Input
        aria-label={labels.quickAdd}
        className="min-w-0 flex-1 bg-transparent text-sm text-[#fff9f2] outline-none placeholder:text-[#8fa0b3]"
        placeholder={labels.quickAddPlaceholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {filter === ALL_AREAS_FILTER ? (
        <AreaPickMenu
          areaId={creationAreaId}
          label={dictionary.areas.label}
          onSelect={(lastAreaId) => update({ lastAreaId })}
        />
      ) : null}
      <IconButton
        aria-label={labels.submitTask}
        size="dense"
        type="submit"
        className="rounded-full text-[#f0c38e] hover:bg-white/[0.08] focus-visible:outline-[#f0c38e]"
      >
        <Plus aria-hidden="true" className="size-4" />
      </IconButton>
    </form>
  );
}

function PreviewProgress({ summary }: { summary: TaskSummary }) {
  const labels = useAppContext().dictionary.day;
  const { completedCount, itemCount } = summary;
  const ratio = completedCount / itemCount;
  const tone = getProgressTone(ratio);

  return (
    <div className="grid gap-1.5">
      <span
        data-testid="preview-progress"
        className="text-xs text-[#aebac8] tabular-nums"
      >
        {labels.progress
          .replace('{done}', String(completedCount))
          .replace('{total}', String(itemCount))}
      </span>
      <span
        aria-hidden="true"
        className="h-1.5 overflow-hidden rounded-full bg-white/6"
        style={tone.trackStyle}
      >
        <span
          className="block h-full rounded-full transition-[width] duration-200"
          style={{ ...tone.fillStyle, width: `${Math.round(ratio * 100)}%` }}
        />
      </span>
    </div>
  );
}

function getSubtasks(
  tasks: readonly ChecklistItem[],
  parentId: string,
): ChecklistItem[] {
  return tasks
    .filter((item) => item.parentId === parentId)
    .flatMap((item) => [item, ...getSubtasks(tasks, item.id)]);
}

function PreviewTasks({
  categoryTagMap,
  scope,
  tasks,
}: {
  categoryTagMap: PreviewCategoryMap;
  scope: AppScope;
  tasks: readonly ChecklistItem[];
}) {
  const labels = useAppContext().dictionary.day;
  const roots = tasks
    .filter((item) => item.parentId === null)
    .sort((left, right) => compareSortRanks(left.sortRank, right.sortRank));

  return roots.length > 0 ? (
    <ul aria-label={labels.tasks} className="grid gap-1">
      {roots.map((item) => (
        <PreviewTask
          key={item.id}
          category={categoryTagMap.get(item.categoryTagId ?? '')}
          item={item}
          scope={scope}
          subtasks={getSubtasks(tasks, item.id)}
        />
      ))}
    </ul>
  ) : (
    <p className="py-3 text-center text-sm text-[#aebac8]">{labels.empty}</p>
  );
}

function PreviewHeader({
  date,
  summary,
  today,
  onClose,
}: {
  date: LocalDateString;
  summary?: TaskSummary;
  today: LocalDateString;
  onClose: () => void;
}) {
  const { dictionary, locale } = useAppContext();

  return (
    <header className="grid gap-2.5 px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <h3
          aria-live="polite"
          className="min-w-0 text-base leading-6 font-semibold text-[#fff9f2]"
        >
          <span className="inline-block first-letter:uppercase">
            {formatDayTitle(date, locale, today)}
          </span>
          {date === today ? (
            <span className="ml-2 text-xs font-medium text-[#f7d7ad]">
              {dictionary.calendar.today}
            </span>
          ) : null}
        </h3>
        <IconButton
          aria-label={dictionary.day.closePreview}
          size="compact"
          className="-mr-1.5 rounded-full text-[#aebac8] hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-[#f0c38e]"
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-4" />
        </IconButton>
      </div>
      {summary && summary.itemCount > 0 ? (
        <PreviewProgress summary={summary} />
      ) : null}
    </header>
  );
}

export function DayPreview({
  categoryTagMap,
  date,
  today,
  onClose,
  onOpen,
}: {
  categoryTagMap: PreviewCategoryMap;
  date: LocalDateString;
  today: LocalDateString;
  onClose: () => void;
  onOpen: () => void;
}) {
  const { dictionary, locale, scope } = useAppContext();
  const { filter } = useAreas();
  const labels = dictionary.day;
  const overview = useLiveQuery(
    async () =>
      scope ? readDayOverview({ date, filter, scope, today }) : undefined,
    [date, filter, scope?.id, today],
  );
  const current = overview?.date === date ? overview : undefined;

  return (
    <aside
      aria-label={labels.preview.replace(
        '{date}',
        formatDayTitle(date, locale, today),
      )}
      data-testid="day-preview"
      className="calendar-preview flex h-full min-h-0 w-full flex-col border-white/8 max-lg:border-t lg:w-85 lg:border-l"
    >
      <PreviewHeader
        date={date}
        summary={current?.summary}
        today={today}
        onClose={onClose}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3">
        {scope ? <QuickAdd key={date} date={date} scope={scope} /> : null}
        {scope && current ? (
          <PreviewTasks
            categoryTagMap={categoryTagMap}
            scope={scope}
            tasks={current.tasks}
          />
        ) : null}
        <DayRoutines date={date} />
      </div>
      <footer className="p-3">
        <button
          type="button"
          className={`${filledAccentPillControlClassName} w-full`}
          onClick={onOpen}
        >
          {labels.openFullDay}
          <ArrowRight aria-hidden="true" className="size-4" />
        </button>
      </footer>
    </aside>
  );
}
