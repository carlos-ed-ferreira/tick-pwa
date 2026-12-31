'use client';

import { useState } from 'react';
import {
  canRespondOnDate,
  getItemMeasure,
  type RecurrenceOccurrence,
} from '@/lib/domain';
import { RoutineItemLine } from './routine-item-line';
import {
  RoutineChildLines,
  RoutineExpander,
  RoutineRowShell,
  useExpanderLabels,
  type RoutineCategoryMap,
} from './routine-row-shell';
import { useRoutineActions } from './use-routine-actions';

export function FixedRow({
  categoryTagMap,
  occurrence,
}: {
  categoryTagMap: RoutineCategoryMap;
  occurrence: RecurrenceOccurrence;
}) {
  const { answer, record, today } = useRoutineActions();
  const [isOpen, setIsOpen] = useState(false);
  const { content } = occurrence;
  const expanderLabels = useExpanderLabels(content.text);
  const canAnswer = canRespondOnDate(occurrence.date, today);
  const target = {
    date: occurrence.date,
    itemId: null,
    recurrenceId: occurrence.recurrence.id,
  };

  return (
    <RoutineRowShell
      colorHex={categoryTagMap.get(content.categoryTagId ?? '')?.colorHex}
      isPriority={content.priority}
    >
      <div role="group" aria-label={content.text}>
        <RoutineItemLine
          bold={content.bold}
          canAnswer={canAnswer}
          leading={
            content.children.length > 0 ? (
              <RoutineExpander
                {...expanderLabels}
                isOpen={isOpen}
                onToggle={() => setIsOpen((current) => !current)}
              />
            ) : null
          }
          measure={getItemMeasure(content, null)}
          name={content.text}
          quantity={occurrence.quantity}
          status={occurrence.status}
          onAnswer={(status) => void answer(target, status)}
          onRecord={(value) => void record(target, value)}
        />
        {isOpen ? (
          <RoutineChildLines
            canAnswer={canAnswer}
            content={content}
            quantities={occurrence.childQuantities}
            statuses={occurrence.childStatuses}
            onAnswer={(itemId, status) =>
              void answer({ ...target, itemId }, status)
            }
            onRecord={(itemId, value) =>
              void record({ ...target, itemId }, value)
            }
          />
        ) : null}
      </div>
    </RoutineRowShell>
  );
}
