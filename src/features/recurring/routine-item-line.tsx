'use client';

import { useState, type ReactNode } from 'react';
import { Tooltip } from '@/components/ui';
import {
  getQuantityProgress,
  type RecurrenceMeasure,
  type RecurrenceQuantity,
  type RecurrenceResponseStatus,
} from '@/lib/domain';
import { useAppContext } from '@/providers';
import { AnswerButton } from './recurring-occurrence';
import {
  QuantityDialog,
  QuantityRecordButton,
} from './recurring-quantity-answer';

function QuantityProgressLine({ progress }: { progress: number }) {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-full bg-white/8"
    >
      <span
        className={`block h-full ${progress >= 100 ? 'bg-emerald-400/80' : 'bg-[#f0c38e]/80'}`}
        style={{ width: `${progress}%` }}
      />
    </span>
  );
}

export function RoutineQuantityControl({
  canAnswer,
  measure,
  name,
  quantity,
  onRecord,
}: {
  canAnswer: boolean;
  measure: RecurrenceMeasure;
  name: string;
  quantity: RecurrenceQuantity | null;
  onRecord: (value: number | null) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const progress = quantity
    ? Math.round(getQuantityProgress(quantity) * 100)
    : null;

  return (
    <>
      <span className="-ml-2.5 flex min-w-0 touch:w-full">
        <QuantityRecordButton
          canAnswer={canAnswer}
          measure={quantity ?? measure}
          progress={progress}
          quantity={quantity}
          onClick={() => setIsOpen(true)}
        />
      </span>
      {isOpen ? (
        <QuantityDialog
          measure={measure}
          name={name}
          quantity={quantity}
          onClose={() => setIsOpen(false)}
          onRecord={onRecord}
        />
      ) : null}
    </>
  );
}

export function RoutineItemLine({
  bold = false,
  canAnswer,
  depth = 0,
  leading,
  measure,
  name,
  quantity,
  status,
  onAnswer,
  onRecord,
}: {
  bold?: boolean;
  canAnswer: boolean;
  depth?: number;
  leading?: ReactNode;
  measure: RecurrenceMeasure | null;
  name: string;
  quantity: RecurrenceQuantity | null;
  status: RecurrenceResponseStatus | null;
  onAnswer: (status: RecurrenceResponseStatus | null) => void;
  onRecord: (value: number | null) => void;
}) {
  const labels = useAppContext().dictionary.recurring;

  return (
    <div
      className={`relative flex min-h-10 items-center gap-0.5 pr-1 ${measure ? 'flex-wrap pt-2 pb-1.5' : ''}`}
      style={{ paddingLeft: 12 + depth * 14 }}
    >
      {leading}
      <Tooltip
        className={`min-w-0 flex-1 ${measure ? 'basis-3/4 pr-2' : ''}`}
        content={name}
        whenTruncated
      >
        <span
          className={`block truncate text-sm ${bold ? 'font-bold' : ''} ${status === 'done' ? 'text-[#8fa0b3]' : 'text-[#fff9f2]'}`}
        >
          {name}
        </span>
      </Tooltip>
      {measure ? (
        <RoutineQuantityControl
          canAnswer={canAnswer}
          measure={measure}
          name={name}
          quantity={quantity}
          onRecord={onRecord}
        />
      ) : (
        (['done', 'not_done'] as const).map((value) => (
          <AnswerButton
            key={value}
            canAnswer={canAnswer}
            label={value === 'done' ? labels.done : labels.notDone}
            name={name}
            status={status}
            value={value}
            onAnswer={onAnswer}
          />
        ))
      )}
      {measure && quantity ? (
        <QuantityProgressLine
          progress={Math.round(getQuantityProgress(quantity) * 100)}
        />
      ) : null}
    </div>
  );
}
