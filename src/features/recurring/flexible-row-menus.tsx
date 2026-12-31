'use client';

import {
  ArrowLeftRight,
  CalendarClock,
  Check,
  Clock3,
  EyeOff,
  Info,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { AnchoredMenu, menuOptionClassName } from '@/components/app';
import { toast } from '@/components/ui';
import {
  isDailyPlan,
  type FlexibleOccurrence,
  type RecurrenceAlternative,
} from '@/lib/domain';
import { useAppContext } from '@/providers';
import { formatMeasure } from './flexible-format';
import { useRoutineEditor } from './routine-editor-host';
import type { RoutineActions } from './use-routine-actions';

export type OccurrenceFocus = 'activity' | 'day' | 'time';

interface MenuAction {
  icon: LucideIcon;
  isVisible: boolean;
  label: string;
  run: () => void;
}

function SwapOption({
  alternative,
  isCurrent,
  onSelect,
}: {
  alternative: RecurrenceAlternative;
  isCurrent: boolean;
  onSelect: () => void;
}) {
  const { locale } = useAppContext();

  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={isCurrent}
      className={`${menuOptionClassName} ${isCurrent ? 'bg-[#f0c38e]/10' : ''}`}
      onClick={onSelect}
    >
      <span className="min-w-0 flex-1 wrap-anywhere">{alternative.name}</span>
      <span className="shrink-0 text-xs text-[#aebac8] tabular-nums">
        {formatMeasure(alternative.measure, locale)}
      </span>
      {isCurrent ? (
        <Check aria-hidden="true" className="size-4 shrink-0 text-[#f0c38e]" />
      ) : null}
    </button>
  );
}

export function SwapMenu({
  actions,
  occurrence,
  onDetails,
}: {
  actions: RoutineActions;
  occurrence: FlexibleOccurrence;
  onDetails: () => void;
}) {
  const labels = useAppContext().dictionary.routines;
  const { alternatives } = occurrence.plan;
  const name = occurrence.content.text;

  async function choose(alternativeId: string, option: string) {
    if (alternativeId === occurrence.alternative?.id) {
      return;
    }

    if (occurrence.response) {
      await actions.complete(occurrence, alternativeId);
    } else if (!(await actions.adjustOrReport(occurrence, { alternativeId }))) {
      return;
    }

    toast.success(
      labels.swapped.replace('{name}', name).replace('{option}', option),
    );
  }

  return (
    <AnchoredMenu
      contentHeight={76 + alternatives.length * 44}
      label={labels.swapFor.replace('{name}', name)}
      tooltip={labels.swapTooltip}
      trigger={<ArrowLeftRight aria-hidden="true" className="size-4" />}
      width={288}
    >
      {(close) => (
        <>
          <p className="px-3 pt-1 text-xs text-[#aebac8]">{labels.swapHint}</p>
          {alternatives.map((alternative) => (
            <SwapOption
              key={alternative.id}
              alternative={alternative}
              isCurrent={alternative.id === occurrence.alternative?.id}
              onSelect={() => {
                close();
                void choose(alternative.id, alternative.name);
              }}
            />
          ))}
          <button
            type="button"
            role="menuitem"
            className={menuOptionClassName}
            onClick={() => {
              close();
              onDetails();
            }}
          >
            <Info aria-hidden="true" className="size-4" />
            {labels.seeOptions}
          </button>
        </>
      )}
    </AnchoredMenu>
  );
}

function useOccurrenceActions(
  actions: RoutineActions,
  occurrence: FlexibleOccurrence,
  onOpen: (focus: OccurrenceFocus) => void,
): MenuAction[] {
  const labels = useAppContext().dictionary.routines;
  const openEditor = useRoutineEditor();
  const { adjustment, plan, recurrence, response, state } = occurrence;
  const isOpen = response === null;
  const isSkipped = state === 'skipped';
  const adjust = (changes: Parameters<RoutineActions['adjustOrReport']>[1]) =>
    void actions.adjustOrReport(occurrence, changes);

  return [
    {
      icon: Info,
      isVisible: true,
      label: labels.details,
      run: () => onOpen('activity'),
    },
    {
      icon: Clock3,
      isVisible: isOpen,
      label: labels.changeTime,
      run: () => onOpen('time'),
    },
    {
      icon: CalendarClock,
      isVisible: isOpen && !isDailyPlan(plan),
      label: labels.move,
      run: () => onOpen('day'),
    },
    {
      icon: isSkipped ? Undo2 : EyeOff,
      isVisible: isOpen && state !== 'available',
      label: isSkipped ? labels.unskip : labels.skip,
      run: () => adjust({ skipped: !isSkipped }),
    },
    {
      icon: RotateCcw,
      isVisible: isOpen && adjustment !== null && !isSkipped,
      label: labels.reset,
      run: () => adjust(null),
    },
    {
      icon: Pencil,
      isVisible: true,
      label: labels.editTitle,
      run: () => openEditor(recurrence),
    },
  ].filter((action) => action.isVisible);
}

export function OccurrenceMenu({
  actions,
  occurrence,
  onOpen,
}: {
  actions: RoutineActions;
  occurrence: FlexibleOccurrence;
  onOpen: (focus: OccurrenceFocus) => void;
}) {
  const labels = useAppContext().dictionary.recurring;
  const items = useOccurrenceActions(actions, occurrence, onOpen);

  return (
    <AnchoredMenu
      contentHeight={items.length * 44}
      label={labels.moreActions.replace('{name}', occurrence.content.text)}
      tooltip={labels.moreActionsTooltip}
      trigger={<MoreHorizontal aria-hidden="true" className="size-4" />}
      width={232}
    >
      {(close) =>
        items.map(({ icon: Icon, label, run }) => (
          <button
            key={label}
            type="button"
            role="menuitem"
            className={menuOptionClassName}
            onClick={() => {
              close();
              run();
            }}
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </button>
        ))
      }
    </AnchoredMenu>
  );
}
