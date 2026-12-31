'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { FormField } from '@/components/ui';
import {
  MAX_PLAN_LABEL_LENGTH,
  type FlexibleRecurrencePlan,
  type RecurrencePeriod,
  type RecurrenceTiming,
  type RecurrenceWeekday,
} from '@/lib/domain';
import { maskTimeInput } from '@/lib/time';
import { useAppContext } from '@/providers';
import { FlexibleAlternativesFields } from './flexible-alternatives-fields';
import type { FlexibleForm, FlexibleFormErrors } from './flexible-form';
import {
  ErrorMessage,
  FieldGroup,
  optionClassName,
  RadioOptions,
} from './recurring-frequency-fields';

interface FlexibleFieldsProps {
  disabled: boolean;
  errors: FlexibleFormErrors;
  form: FlexibleForm;
  onChange: (change: Partial<FlexibleForm>) => void;
}

const weekdays: RecurrenceWeekday[] = [0, 1, 2, 3, 4, 5, 6];
const partialWeekCounts = [1, 2, 3, 4, 5, 6];
const everyDayCount = 7;

function FrequencyFields({ disabled, form, onChange }: FlexibleFieldsProps) {
  const { dictionary } = useAppContext();
  const labels = dictionary.routines;
  const { preferredWeekdays, timesPerWeek } = form;

  function toggleWeekday(weekday: RecurrenceWeekday) {
    onChange({
      preferredWeekdays: preferredWeekdays.includes(weekday)
        ? preferredWeekdays.filter((entry) => entry !== weekday)
        : [...preferredWeekdays, weekday].sort(),
    });
  }

  return (
    <>
      <FieldGroup label={labels.timesPerWeek}>
        <RadioOptions
          disabled={disabled}
          label={labels.timesPerWeek}
          options={[
            ...partialWeekCounts.map((value) => ({
              label: labels.timesShort.replace('{count}', String(value)),
              value,
            })),
            { label: labels.everyDay, value: everyDayCount },
          ]}
          value={timesPerWeek}
          onChange={(count) => onChange({ timesPerWeek: count })}
        />
      </FieldGroup>
      {timesPerWeek === everyDayCount ? null : (
        <FieldGroup label={labels.preferredDays}>
          <div
            role="group"
            aria-label={labels.preferredDays}
            className="grid grid-cols-4 gap-2 sm:grid-cols-7"
          >
            {weekdays.map((weekday) => {
              const isActive = preferredWeekdays.includes(weekday);

              return (
                <button
                  key={weekday}
                  type="button"
                  aria-pressed={isActive}
                  className={optionClassName(isActive)}
                  disabled={disabled}
                  onClick={() => toggleWeekday(weekday)}
                >
                  {dictionary.calendar.weekdays[weekday]}
                </button>
              );
            })}
          </div>
          <p className="px-1 text-xs text-[#aebac8]">
            {labels.preferredDaysHint}
          </p>
        </FieldGroup>
      )}
    </>
  );
}

function TimeField({
  disabled,
  label,
  value,
  onChange,
}: {
  disabled: boolean;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { locale } = useAppContext();

  return (
    <FormField
      autoComplete="off"
      disabled={disabled}
      inputMode={locale === 'en' ? 'text' : 'numeric'}
      label={label}
      maxLength={locale === 'en' ? 8 : 5}
      placeholder={locale === 'en' ? '7:30 AM' : '07:30'}
      value={value}
      onChange={(event) => onChange(maskTimeInput(event.target.value, locale))}
    />
  );
}

function TimingFields({
  disabled,
  errors,
  form,
  onChange,
}: FlexibleFieldsProps) {
  const labels = useAppContext().dictionary.routines;

  return (
    <FieldGroup label={labels.when}>
      <RadioOptions<RecurrenceTiming['kind']>
        disabled={disabled}
        label={labels.when}
        options={[
          { label: labels.noTime, value: 'none' },
          { label: labels.dayPeriod, value: 'period' },
          { label: labels.exactTime, value: 'exact' },
          { label: labels.interval, value: 'interval' },
        ]}
        value={form.timingKind}
        onChange={(timingKind) => onChange({ timingKind })}
      />
      {form.timingKind === 'period' ? (
        <RadioOptions<RecurrencePeriod>
          disabled={disabled}
          label={labels.dayPeriod}
          options={[
            { label: labels.morning, value: 'morning' },
            { label: labels.afternoon, value: 'afternoon' },
            { label: labels.evening, value: 'evening' },
          ]}
          value={form.period}
          onChange={(period) => onChange({ period })}
        />
      ) : null}
      {form.timingKind === 'exact' ? (
        <div className="sm:max-w-48">
          <TimeField
            disabled={disabled}
            label={labels.time}
            value={form.time}
            onChange={(time) => onChange({ time })}
          />
        </div>
      ) : null}
      {form.timingKind === 'interval' ? (
        <div className="grid grid-cols-2 gap-4 sm:max-w-sm">
          <TimeField
            disabled={disabled}
            label={labels.intervalStart}
            value={form.start}
            onChange={(start) => onChange({ start })}
          />
          <TimeField
            disabled={disabled}
            label={labels.intervalEnd}
            value={form.end}
            onChange={(end) => onChange({ end })}
          />
        </div>
      ) : null}
      <ErrorMessage message={errors.timing ?? null} />
    </FieldGroup>
  );
}

function MoreFields({ disabled, form, onChange }: FlexibleFieldsProps) {
  const labels = useAppContext().dictionary.routines;
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="grid gap-4">
      <button
        type="button"
        aria-expanded={isOpen}
        className="touch-target inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-sm font-medium text-[#cbd5e0] transition hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
        onClick={() => setIsOpen((current) => !current)}
      >
        <ChevronDown
          aria-hidden="true"
          className={`size-4 transition ${isOpen ? 'rotate-180' : ''}`}
        />
        {labels.moreOptions}
      </button>
      {isOpen ? (
        <>
          {form.alternatives.length > 1 ? (
            <FieldGroup label={labels.suggestion}>
              <RadioOptions<FlexibleRecurrencePlan['alternativeOrder']>
                disabled={disabled}
                label={labels.suggestion}
                options={[
                  { label: labels.suggestFirst, value: 'first' },
                  { label: labels.suggestRotate, value: 'rotate' },
                ]}
                value={form.alternativeOrder}
                onChange={(alternativeOrder) => onChange({ alternativeOrder })}
              />
            </FieldGroup>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              autoComplete="off"
              disabled={disabled}
              label={labels.group}
              maxLength={MAX_PLAN_LABEL_LENGTH}
              placeholder={labels.groupPlaceholder}
              value={form.groupName}
              onChange={(event) => onChange({ groupName: event.target.value })}
            />
            <FormField
              autoComplete="off"
              disabled={disabled}
              label={labels.countAs}
              maxLength={MAX_PLAN_LABEL_LENGTH}
              placeholder={labels.countPlaceholder}
              value={form.countLabel}
              onChange={(event) => onChange({ countLabel: event.target.value })}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}

export function FlexibleFields(props: FlexibleFieldsProps) {
  const { dictionary } = useAppContext();
  const { disabled, errors, form, onChange } = props;

  return (
    <fieldset
      className="grid min-w-0 gap-5 disabled:opacity-60"
      disabled={disabled}
    >
      <FrequencyFields {...props} />
      <TimingFields {...props} />
      <FlexibleAlternativesFields
        alternatives={form.alternatives}
        error={errors.alternatives ?? null}
        onChange={(alternatives) => onChange({ alternatives })}
      />
      <MoreFields {...props} />
      {disabled ? (
        <p className="px-1 text-xs text-[#aebac8]">
          {dictionary.recurring.pausedFrequencyHint}
        </p>
      ) : null}
      <ErrorMessage message={errors.plan ?? null} />
    </fieldset>
  );
}
