'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DatePicker } from '@/components/app';
import {
  filledCompactPillControlClassName,
  filledControlAccentClassName,
  IconButton,
} from '@/components/ui';
import type { LocalDateString } from '@/lib/domain';
import {
  addLocalDays,
  formatDateInputValue,
  parseDateInputValue,
} from '@/lib/time';
import { useAppContext } from '@/providers';

export const dayArrowClassName =
  'rounded-full bg-white/8 text-[#cbd5e0] hover:bg-white/12 hover:text-[#fff9f2] focus-visible:outline-[#f0c38e]';

export function DayHeading({
  date,
  title,
  today,
  onChange,
}: {
  date: LocalDateString;
  title: string;
  today: LocalDateString;
  onChange: (date: LocalDateString) => void;
}) {
  const { dictionary, locale } = useAppContext();

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <IconButton
        aria-label={dictionary.recurring.previousDay}
        className={dayArrowClassName}
        onClick={() => onChange(addLocalDays(date, -1))}
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
      </IconButton>
      <IconButton
        aria-label={dictionary.recurring.nextDay}
        className={dayArrowClassName}
        onClick={() => onChange(addLocalDays(date, 1))}
      >
        <ChevronRight aria-hidden="true" className="size-4" />
      </IconButton>
      <DatePicker
        label={dictionary.recurring.chooseDate}
        value={formatDateInputValue(date, locale)}
        variant="trigger"
        renderTrigger={({ isOpen, onClick }) => (
          <h2 aria-live="polite" className="min-w-0">
            <button
              type="button"
              aria-expanded={isOpen}
              className="block max-w-full rounded-lg px-2 py-0.5 text-left text-2xl font-semibold transition first-letter:uppercase hover:bg-white/[0.055] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
              onClick={onClick}
            >
              {title}
            </button>
          </h2>
        )}
        onChange={(value) => {
          const next = parseDateInputValue(value, locale);

          if (next) {
            onChange(next);
          }
        }}
      />
      {today === date ? (
        <span className="rounded-full bg-[#f0c38e]/14 px-2.5 py-1 text-xs font-medium text-[#f7d7ad]">
          {dictionary.calendar.today}
        </span>
      ) : (
        <button
          type="button"
          className={`${filledCompactPillControlClassName} ${filledControlAccentClassName} shrink-0`}
          onClick={() => onChange(today)}
        >
          {dictionary.day.goToday}
        </button>
      )}
    </div>
  );
}
