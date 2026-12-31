'use client';

import { useState } from 'react';
import { Tooltip } from '@/components/ui';
import {
  canRespondOnDate,
  isDailyPlan,
  type FlexibleOccurrence,
  type RecurrenceQuantity,
} from '@/lib/domain';
import { useAppContext } from '@/providers';
import {
  OccurrenceMenu,
  SwapMenu,
  type OccurrenceFocus,
} from './flexible-row-menus';
import {
  formatMeasure,
  formatTiming,
  formatWeekProgress,
  getOccurrenceNote,
} from './flexible-format';
import { OccurrenceDialog } from './occurrence-dialog';
import { AnswerButton } from './recurring-occurrence';
import { RoutineQuantityControl } from './routine-item-line';
import {
  RoutineChildLines,
  RoutineExpander,
  RoutineRowShell,
  useExpanderLabels,
  type RoutineCategoryMap,
} from './routine-row-shell';
import { useRoutineActions, type RoutineActions } from './use-routine-actions';

const mutedStates: ReadonlySet<FlexibleOccurrence['state']> = new Set([
  'available',
  'optional',
  'skipped',
]);

function WeekDots({ done, total }: { done: number; total: number }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center gap-1">
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          className={`h-1.5 w-3 rounded-full ${index < done ? 'bg-emerald-400/80' : 'bg-white/12'}`}
        />
      ))}
    </span>
  );
}

function WeekProgress({ occurrence }: { occurrence: FlexibleOccurrence }) {
  const labels = useAppContext().dictionary.routines;
  const { done, target } = occurrence.week;

  return (
    <span className="flex min-w-0 items-center gap-2 tabular-nums">
      <WeekDots done={done} total={target} />
      {formatWeekProgress(occurrence, labels)}
    </span>
  );
}

function isAdjustedOnce({
  adjustment,
  alternative,
  suggestedAlternativeId,
}: FlexibleOccurrence): boolean {
  return (
    Boolean(adjustment?.timing || adjustment?.alternativeId) ||
    (alternative?.id ?? null) !== suggestedAlternativeId
  );
}

function OccurrenceTitle({
  isCompact,
  occurrence,
  onOpen,
}: {
  isCompact: boolean;
  occurrence: FlexibleOccurrence;
  onOpen: () => void;
}) {
  const { dictionary, locale } = useAppContext();
  const { alternative, content, response, state, timing } = occurrence;
  const isMeal = isCompact && alternative !== null;
  const title = isMeal ? alternative.name : content.text;
  const details = [
    isMeal ? content.text : alternative?.name,
    response ? '' : formatMeasure(content.measure, locale),
    formatTiming(timing, dictionary.routines, locale),
  ].filter(Boolean);
  const isSettled = response !== null || state === 'skipped';

  return (
    <button
      type="button"
      className="grid min-w-0 flex-1 gap-0.5 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
      onClick={onOpen}
    >
      <Tooltip className="min-w-0" content={title} whenTruncated>
        <span
          className={`block truncate text-sm ${content.bold ? 'font-bold' : ''} ${isSettled ? 'text-[#8fa0b3]' : 'text-[#fff9f2]'}`}
        >
          {title}
        </span>
      </Tooltip>
      {details.length > 0 ? (
        <Tooltip
          className="min-w-0"
          content={details.join(' · ')}
          whenTruncated
        >
          <span className="block truncate text-xs text-[#aebac8] tabular-nums">
            {details.join(' · ')}
          </span>
        </Tooltip>
      ) : null}
    </button>
  );
}

function getOccurrenceTarget({
  alternative,
  date,
  recurrence,
}: FlexibleOccurrence) {
  return {
    alternativeId: alternative?.id,
    date,
    itemId: null,
    recurrenceId: recurrence.id,
  };
}

function OccurrenceQuantity({
  actions,
  occurrence,
  quantity,
}: {
  actions: RoutineActions;
  occurrence: FlexibleOccurrence;
  quantity: RecurrenceQuantity;
}) {
  const { alternative, content } = occurrence;

  return (
    <span className="-my-1 flex pl-2.5 touch:w-full">
      <RoutineQuantityControl
        canAnswer
        measure={quantity}
        name={[content.text, alternative?.name].filter(Boolean).join(': ')}
        quantity={quantity}
        onRecord={(value) =>
          void actions.record(getOccurrenceTarget(occurrence), value)
        }
      />
    </span>
  );
}

function OccurrenceControls({
  actions,
  occurrence,
  onOpen,
}: {
  actions: RoutineActions;
  occurrence: FlexibleOccurrence;
  onOpen: (focus: OccurrenceFocus) => void;
}) {
  const labels = useAppContext().dictionary.routines;
  const isDone = occurrence.state === 'done';

  return (
    <>
      {canRespondOnDate(occurrence.date, actions.today) ? (
        <AnswerButton
          canAnswer
          label={isDone ? labels.undo : labels.complete}
          name={occurrence.content.text}
          status={isDone ? 'done' : null}
          value="done"
          onAnswer={() =>
            void (isDone
              ? actions.answer(getOccurrenceTarget(occurrence), null)
              : actions.complete(occurrence))
          }
        />
      ) : null}
      {occurrence.plan.alternatives.length > 1 ? (
        <SwapMenu
          actions={actions}
          occurrence={occurrence}
          onDetails={() => onOpen('activity')}
        />
      ) : null}
      <OccurrenceMenu
        actions={actions}
        occurrence={occurrence}
        onOpen={onOpen}
      />
    </>
  );
}

function OccurrenceStatusLine({
  actions,
  occurrence,
}: {
  actions: RoutineActions;
  occurrence: FlexibleOccurrence;
}) {
  const { dictionary, locale } = useAppContext();
  const labels = dictionary.routines;
  const { plan, response } = occurrence;
  const note = getOccurrenceNote(occurrence, labels, locale);
  const showsWeek = !isDailyPlan(plan);
  const showsOnce = !note && isAdjustedOnce(occurrence);
  const quantity = response?.quantity ?? null;

  if (![showsWeek, note, showsOnce, quantity].some(Boolean)) {
    return null;
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-2 text-xs text-[#aebac8]">
      {showsWeek ? <WeekProgress occurrence={occurrence} /> : null}
      {note ? <span className="text-[#cbd5e0]">{note}</span> : null}
      {showsOnce ? (
        <span className="rounded-full bg-[#f0c38e]/14 px-2 py-0.5 text-[0.6875rem] font-medium text-[#f7d7ad]">
          {labels.onlyThisTime}
        </span>
      ) : null}
      {quantity ? (
        <OccurrenceQuantity
          actions={actions}
          occurrence={occurrence}
          quantity={quantity}
        />
      ) : null}
    </div>
  );
}

function OccurrenceChildren({
  actions,
  occurrence,
}: {
  actions: RoutineActions;
  occurrence: FlexibleOccurrence;
}) {
  const target = getOccurrenceTarget(occurrence);

  return (
    <RoutineChildLines
      canAnswer={canRespondOnDate(occurrence.date, actions.today)}
      content={occurrence.content}
      quantities={occurrence.childQuantities}
      statuses={occurrence.childStatuses}
      onAnswer={(itemId, status) =>
        void actions.answer({ ...target, itemId }, status)
      }
      onRecord={(itemId, value) =>
        void actions.record({ ...target, itemId }, value)
      }
    />
  );
}

function getDialogKey({ alternative, response }: FlexibleOccurrence): string {
  return `${response?.id ?? ''}:${alternative?.id ?? ''}`;
}

export function FlexibleRow({
  categoryTagMap,
  isCompact = false,
  occurrence,
}: {
  categoryTagMap: RoutineCategoryMap;
  isCompact?: boolean;
  occurrence: FlexibleOccurrence;
}) {
  const actions = useRoutineActions();
  const [dialog, setDialog] = useState<OccurrenceFocus | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const { content, state } = occurrence;
  const expanderLabels = useExpanderLabels(content.text);

  return (
    <RoutineRowShell
      colorHex={categoryTagMap.get(content.categoryTagId ?? '')?.colorHex}
      isMuted={mutedStates.has(state)}
      isPriority={content.priority}
    >
      <div
        role="group"
        aria-label={content.text}
        data-routine-state={state}
        className="flex min-h-11 items-center gap-0.5 py-1.5 pr-1 pl-3"
      >
        {content.children.length > 0 && !isCompact ? (
          <RoutineExpander
            {...expanderLabels}
            isOpen={isExpanded}
            onToggle={() => setIsExpanded((current) => !current)}
          />
        ) : null}
        <OccurrenceTitle
          isCompact={isCompact}
          occurrence={occurrence}
          onOpen={() => setDialog('activity')}
        />
        <OccurrenceControls
          actions={actions}
          occurrence={occurrence}
          onOpen={setDialog}
        />
      </div>
      <OccurrenceStatusLine actions={actions} occurrence={occurrence} />
      {isExpanded ? (
        <OccurrenceChildren actions={actions} occurrence={occurrence} />
      ) : null}
      {dialog ? (
        <OccurrenceDialog
          key={getDialogKey(occurrence)}
          actions={actions}
          focus={dialog}
          occurrence={occurrence}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </RoutineRowShell>
  );
}
