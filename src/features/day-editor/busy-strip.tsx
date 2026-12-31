'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock } from 'lucide-react';
import { useAreas } from '@/features/areas';
import { readDayOverview } from '@/lib/db';
import type { LocalDateString } from '@/lib/domain';
import { formatScheduledTime } from '@/lib/time';
import { useAppContext } from '@/providers';

export function BusyStrip({
  date,
  today,
}: {
  date: LocalDateString;
  today: LocalDateString;
}) {
  const { dictionary, locale, scope } = useAppContext();
  const { busy, filter } = useAreas();
  const slots = useLiveQuery(
    async () =>
      scope && busy
        ? (
            await readDayOverview({
              date,
              filter,
              includeBusy: true,
              scope,
              today,
            })
          ).busySlots
        : [],
    [busy, date, filter, scope?.id, today],
    [],
  );

  return slots.length > 0 ? (
    <section
      aria-label={dictionary.areas.busy}
      className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg bg-white/[0.03] px-3 py-2 text-xs text-[#aebac8]"
    >
      <CalendarClock aria-hidden="true" className="size-3.5" />
      {dictionary.areas.busy}
      {slots.map(({ end, start }) => (
        <span
          key={`${start}-${end ?? ''}`}
          className="rounded-full bg-white/8 px-2 py-0.5 text-[#cbd5e0] tabular-nums"
        >
          {[start, end]
            .flatMap((time) => (time ? formatScheduledTime(time, locale) : []))
            .join('–')}
        </span>
      ))}
    </section>
  ) : null;
}
