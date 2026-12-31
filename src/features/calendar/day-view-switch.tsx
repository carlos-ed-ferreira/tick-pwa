'use client';

import { CalendarDays, ListTodo } from 'lucide-react';
import {
  compactActivePillTabClassName,
  compactPillTabClassName,
  compactPillTabListClassName,
} from '@/components/ui';
import { AreaSelector } from '@/features/areas';
import { useAppContext } from '@/providers';

export function MyDayToolbar({
  isDay,
  onChange,
}: {
  isDay: boolean;
  onChange: (isDay: boolean) => void;
}) {
  const labels = useAppContext().dictionary.day;
  const options = [
    { Icon: ListTodo, isSelected: isDay, label: labels.dayView },
    { Icon: CalendarDays, isSelected: !isDay, label: labels.calendarView },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div
        role="group"
        aria-label={labels.viewLabel}
        className={`${compactPillTabListClassName} w-fit touch:hidden`}
      >
        {options.map(({ Icon, isSelected, label }) => (
          <button
            key={label}
            type="button"
            aria-pressed={isSelected}
            className={
              isSelected
                ? compactActivePillTabClassName
                : compactPillTabClassName
            }
            onClick={() => {
              if (!isSelected) {
                onChange(!isDay);
              }
            }}
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </button>
        ))}
      </div>
      <AreaSelector />
    </div>
  );
}
