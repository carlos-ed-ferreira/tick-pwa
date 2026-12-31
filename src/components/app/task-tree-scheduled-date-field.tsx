'use client';

import { CalendarDays } from 'lucide-react';
import type { LocalDateString } from '@/lib/domain';
import {
  formatDateInputValue,
  formatShortDate,
  parseDateInputValue,
} from '@/lib/time';
import { useAppContext } from '@/providers';
import { DatePicker } from './date-picker';

export function TaskTreeScheduledDateField({
  disabled,
  label,
  value,
  onSave,
}: {
  disabled: boolean;
  label: string;
  value: LocalDateString | null;
  onSave?: (date: LocalDateString | null) => Promise<void> | void;
}) {
  const { locale } = useAppContext();

  return (
    <DatePicker
      label={label}
      value={value ? formatDateInputValue(value, locale) : ''}
      variant="trigger"
      onChange={(nextValue) => {
        const nextDate = parseDateInputValue(nextValue, locale);

        if (nextDate) {
          void onSave?.(nextDate);
        }
      }}
      onClear={() => void onSave?.(null)}
      renderTrigger={({ onClick, ariaLabel }) => (
        <button
          type="button"
          aria-label={ariaLabel}
          disabled={disabled}
          className="ml-2 flex h-6 w-16 shrink-0 items-center justify-center gap-1 rounded-full bg-white/8 px-1.5 text-center text-xs font-medium tabular-nums text-[#fff9f2] outline-none transition hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e] touch:ml-0 touch:h-11 touch:w-full touch:text-sm"
          onClick={onClick}
        >
          {value ? (
            formatShortDate(value, locale)
          ) : (
            <CalendarDays aria-hidden="true" className="size-3.5 opacity-70" />
          )}
        </button>
      )}
    />
  );
}
