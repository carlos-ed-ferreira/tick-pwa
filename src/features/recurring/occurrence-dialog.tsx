'use client';

import { Check, ChevronDown, Pencil, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DatePicker } from '@/components/app';
import { Dialog, FormField, ModalActionButton, toast } from '@/components/ui';
import {
  buildVisibleTreeRows,
  isDailyPlan,
  type FlexibleOccurrence,
  type LocalDateString,
  type RecurrenceAlternative,
  type RecurrenceTiming,
  type SupportedLocale,
} from '@/lib/domain';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import {
  formatDateInputValue,
  formatScheduledTime,
  maskTimeInput,
  parseDateInputValue,
  parseTimeInput,
} from '@/lib/time';
import { useAppContext } from '@/providers';
import type { OccurrenceFocus } from './flexible-row-menus';
import {
  formatMeasure,
  formatPlanFrequency,
  formatRelativeDay,
  formatTiming,
  formatWeekProgress,
} from './flexible-format';
import { useRoutineEditor } from './routine-editor-host';
import { ErrorMessage, FieldGroup } from './recurring-frequency-fields';
import {
  getAdjustmentErrorMessage,
  type RoutineActions,
} from './use-routine-actions';

interface OccurrenceErrors {
  date?: string;
  time?: string;
}

function AlternativeComponents({
  alternative,
}: {
  alternative: RecurrenceAlternative;
}) {
  const { locale } = useAppContext();
  const rows = buildVisibleTreeRows(
    alternative.children.map((child) => ({ ...child, collapsed: false })),
  );

  return (
    <ul className="grid gap-1 pr-4 pb-3 pl-10 text-sm text-[#cbd5e0]">
      {rows.map(({ depth, item }) => (
        <li
          key={item.id}
          className="flex justify-between gap-3"
          style={{ paddingLeft: depth * 14 }}
        >
          <span className="min-w-0 wrap-anywhere">{item.text}</span>
          <span className="shrink-0 text-[#aebac8] tabular-nums">
            {formatMeasure(item.measure, locale)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function AlternativeOption({
  alternative,
  isCurrent,
  isInitial,
  onSelect,
}: {
  alternative: RecurrenceAlternative;
  isCurrent: boolean;
  isInitial: boolean;
  onSelect: () => void;
}) {
  const { dictionary, locale } = useAppContext();
  const [isOpen, setIsOpen] = useState(isInitial);
  const hasComponents = alternative.children.length > 0;

  return (
    <li
      className={`rounded-lg transition ${isCurrent ? 'bg-[#f0c38e]/[0.1]' : 'bg-white/[0.035] hover:bg-white/[0.065]'}`}
    >
      <div className="flex min-h-11 items-center gap-1 pr-1">
        <button
          type="button"
          role="radio"
          aria-checked={isCurrent}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#fff9f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
          onClick={onSelect}
        >
          <span
            aria-hidden="true"
            className={`flex size-4 shrink-0 items-center justify-center rounded-full inset-ring-2 ${isCurrent ? 'inset-ring-[#f0c38e]' : 'inset-ring-white/25'}`}
          >
            {isCurrent ? (
              <span className="size-2 rounded-full bg-[#f0c38e]" />
            ) : null}
          </span>
          <span className="min-w-0 flex-1 wrap-anywhere">
            {alternative.name}
          </span>
          <span className="shrink-0 text-xs text-[#aebac8] tabular-nums">
            {formatMeasure(alternative.measure, locale)}
          </span>
        </button>
        {hasComponents ? (
          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={dictionary.routines.componentsOf.replace(
              '{name}',
              alternative.name,
            )}
            className="touch-target inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[#aebac8] transition hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
            onClick={() => setIsOpen((current) => !current)}
          >
            <ChevronDown
              aria-hidden="true"
              className={`size-4 transition ${isOpen ? 'rotate-180' : ''}`}
            />
          </button>
        ) : null}
      </div>
      {isOpen && hasComponents ? (
        <AlternativeComponents alternative={alternative} />
      ) : null}
    </li>
  );
}

function OccurrenceSummary({ occurrence }: { occurrence: FlexibleOccurrence }) {
  const { dictionary, locale } = useAppContext();
  const { plan } = occurrence;
  const timing = formatTiming(plan.timing, dictionary.routines, locale);
  const summary = [
    formatPlanFrequency(plan, dictionary, locale),
    timing.toLocaleLowerCase(locale),
  ].filter(Boolean);

  return (
    <p className="px-1 text-sm leading-6 text-[#cbd5e0]">
      {summary.join(' · ')}
      {isDailyPlan(plan) ? null : (
        <span className="block text-[#aebac8]">
          {formatWeekProgress(occurrence, dictionary.routines)}
        </span>
      )}
    </p>
  );
}

function resolveTiming(
  occurrence: FlexibleOccurrence,
  input: string,
  time: string | null,
): RecurrenceTiming | null | undefined {
  const { adjustment, timing } = occurrence;
  const current = timing.kind === 'exact' ? timing.time : '';

  if (time === current || (!input && !adjustment?.timing)) {
    return undefined;
  }

  return time ? { kind: 'exact', time } : null;
}

function getAlternativeId({ alternative }: FlexibleOccurrence): string | null {
  return alternative?.id ?? null;
}

function readOccurrenceChanges({
  alternativeId,
  dateInput,
  labels,
  locale,
  occurrence,
  timeInput,
}: {
  alternativeId: string | null;
  dateInput: string;
  labels: Dictionary['routines'];
  locale: SupportedLocale;
  occurrence: FlexibleOccurrence;
  timeInput: string;
}) {
  const target = parseDateInputValue(dateInput, locale);
  const time = timeInput ? parseTimeInput(timeInput, locale) : null;
  const errors: OccurrenceErrors = {};

  if (!target) {
    errors.date = labels.errorDate;
  }

  if (timeInput && !time) {
    errors.time = labels.timeInvalid;
  }

  const hasSwap = alternativeId !== getAlternativeId(occurrence);
  const changes =
    target && !errors.time
      ? {
          alternativeId: hasSwap ? alternativeId : undefined,
          date: target === occurrence.date ? undefined : target,
          timing: resolveTiming(occurrence, timeInput, time),
        }
      : null;

  return { changes, errors, target };
}

function describeSave({
  dictionary,
  locale,
  occurrence,
  target,
  today,
}: {
  dictionary: Dictionary;
  locale: SupportedLocale;
  occurrence: FlexibleOccurrence;
  target: LocalDateString;
  today: LocalDateString;
}): string {
  const labels = dictionary.routines;
  const message =
    target === occurrence.date
      ? labels.adjusted
      : labels.movedTo.replace(
          '{date}',
          formatRelativeDay({
            date: target,
            labels: dictionary.day,
            locale,
            today,
          }),
        );

  return message.replace('{name}', occurrence.content.text);
}

function useOccurrenceForm({
  actions,
  occurrence,
  onClose,
}: {
  actions: RoutineActions;
  occurrence: FlexibleOccurrence;
  onClose: () => void;
}) {
  const { dictionary, locale } = useAppContext();
  const { content, date, response, timing } = occurrence;
  const [alternativeId, setAlternativeId] = useState(
    getAlternativeId(occurrence),
  );
  const [dateInput, setDateInput] = useState(
    formatDateInputValue(date, locale),
  );
  const [timeInput, setTimeInput] = useState(
    timing.kind === 'exact' ? formatScheduledTime(timing.time, locale) : '',
  );
  const [errors, setErrors] = useState<OccurrenceErrors>({});

  function finish(target: LocalDateString) {
    onClose();
    toast.success(
      describeSave({
        dictionary,
        locale,
        occurrence,
        target,
        today: actions.today,
      }),
    );
  }

  async function saveRecorded() {
    if (alternativeId && alternativeId !== getAlternativeId(occurrence)) {
      await actions.complete(occurrence, alternativeId);
      finish(date);
    } else {
      onClose();
    }
  }

  async function saveOpen() {
    const submission = readOccurrenceChanges({
      alternativeId,
      dateInput,
      labels: dictionary.routines,
      locale,
      occurrence,
      timeInput,
    });
    const { changes, target } = submission;

    setErrors(submission.errors);

    if (!target || !changes) {
      return;
    }

    if (Object.values(changes).every((change) => change === undefined)) {
      onClose();
      return;
    }

    const result = await actions.adjust(occurrence, changes);

    if (result.ok) {
      finish(target);
    } else {
      setErrors({
        date: getAdjustmentErrorMessage(result.error, content.text, dictionary),
      });
    }
  }

  return {
    alternativeId,
    dateInput,
    errors,
    save: response ? saveRecorded : saveOpen,
    setAlternativeId,
    setDateInput,
    setTimeInput,
    timeInput,
  };
}

type OccurrenceForm = ReturnType<typeof useOccurrenceForm>;

function ScheduleFields({
  focus,
  form,
  occurrence,
}: {
  focus: OccurrenceFocus;
  form: OccurrenceForm;
  occurrence: FlexibleOccurrence;
}) {
  const { dictionary, locale } = useAppContext();
  const labels = dictionary.routines;
  const timeRef = useRef<HTMLInputElement | null>(null);
  const isDaily = isDailyPlan(occurrence.plan);

  useEffect(() => {
    if (focus !== 'time') {
      return;
    }

    const timer = window.setTimeout(() => timeRef.current?.focus(), 60);

    return () => window.clearTimeout(timer);
  }, [focus]);

  return (
    <div className="grid gap-2">
      <div className={`grid gap-4 ${isDaily ? '' : 'sm:grid-cols-2'}`}>
        {isDaily ? null : (
          <DatePicker
            autoFocus={focus === 'day'}
            label={labels.day}
            placeholder={dictionary.calendar.bulkDatePlaceholder}
            value={form.dateInput}
            onChange={form.setDateInput}
          />
        )}
        <FormField
          ref={timeRef}
          autoComplete="off"
          error={form.errors.time}
          inputMode={locale === 'en' ? 'text' : 'numeric'}
          label={labels.time}
          maxLength={locale === 'en' ? 8 : 5}
          placeholder={
            formatTiming(occurrence.plan.timing, labels, locale) ||
            labels.noTime
          }
          value={form.timeInput}
          onChange={(event) =>
            form.setTimeInput(maskTimeInput(event.target.value, locale))
          }
        />
      </div>
      <ErrorMessage message={form.errors.date ?? null} />
    </div>
  );
}

function AlternativeChoice({
  form,
  occurrence,
}: {
  form: OccurrenceForm;
  occurrence: FlexibleOccurrence;
}) {
  const labels = useAppContext().dictionary.routines;
  const { alternatives } = occurrence.plan;

  return alternatives.length > 0 ? (
    <FieldGroup label={labels.activity}>
      <ul
        role="radiogroup"
        aria-label={labels.activity}
        className="grid gap-1.5"
      >
        {alternatives.map((option) => (
          <AlternativeOption
            key={option.id}
            alternative={option}
            isCurrent={option.id === form.alternativeId}
            isInitial={option.id === occurrence.alternative?.id}
            onSelect={() => form.setAlternativeId(option.id)}
          />
        ))}
      </ul>
    </FieldGroup>
  ) : null;
}

export function OccurrenceDialog({
  actions,
  focus,
  occurrence,
  onClose,
}: {
  actions: RoutineActions;
  focus: OccurrenceFocus;
  occurrence: FlexibleOccurrence;
  onClose: () => void;
}) {
  const { dictionary, locale } = useAppContext();
  const labels = dictionary.routines;
  const openEditor = useRoutineEditor();
  const form = useOccurrenceForm({ actions, occurrence, onClose });
  const isRecorded = occurrence.response !== null;
  const day = formatRelativeDay({
    date: occurrence.date,
    labels: dictionary.day,
    locale,
    today: actions.today,
  });

  return (
    <Dialog
      closeLabel={dictionary.actions.cancel}
      open
      panelClassName="sm:max-w-xl"
      size="sheet"
      title={labels.occurrenceTitle
        .replace('{name}', occurrence.content.text)
        .replace('{date}', day)}
      onClose={onClose}
    >
      <form
        noValidate
        className="flex flex-col gap-5 p-4 sm:p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void form.save();
        }}
      >
        <OccurrenceSummary occurrence={occurrence} />
        <AlternativeChoice form={form} occurrence={occurrence} />
        {isRecorded ? null : (
          <ScheduleFields focus={focus} form={form} occurrence={occurrence} />
        )}
        <p className="px-1 text-xs leading-5 text-[#aebac8]">
          {isRecorded ? labels.recordedHint : labels.onceHint}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <ModalActionButton
            className="mr-auto"
            onClick={() => {
              onClose();
              openEditor(occurrence.recurrence);
            }}
          >
            <Pencil aria-hidden="true" className="size-3.5" />
            {labels.editTitle}
          </ModalActionButton>
          <ModalActionButton onClick={onClose}>
            <X aria-hidden="true" className="size-3.5" />
            {dictionary.actions.cancel}
          </ModalActionButton>
          <ModalActionButton tone="accent" type="submit">
            <Check aria-hidden="true" className="size-3.5" />
            {labels.saveOnce}
          </ModalActionButton>
        </div>
      </form>
    </Dialog>
  );
}
