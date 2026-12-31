'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { useAreas } from '@/features/areas';
import { DayRoutines } from '@/features/recurring/day-routines';
import { formatRelativeDay } from '@/features/recurring/flexible-format';
import { readUpcomingTasks } from '@/lib/db';
import type { LocalDateString } from '@/lib/domain';
import { addLocalDays, formatScheduledTime } from '@/lib/time';
import { useAppContext } from '@/providers';

const upcomingDays = 14;

function UpcomingTasks({
  date,
  today,
  onOpenDay,
}: {
  date: LocalDateString;
  today: LocalDateString;
  onOpenDay: (date: LocalDateString) => void;
}) {
  const { dictionary, locale, scope } = useAppContext();
  const { filter } = useAreas();
  const labels = dictionary.day;
  const tasks = useLiveQuery(
    async () =>
      scope
        ? readUpcomingTasks({
            after: date,
            filter,
            scope,
            until: addLocalDays(date, upcomingDays),
          })
        : [],
    [date, filter, scope?.id],
  );

  return (
    <section aria-label={labels.upcoming} className="grid gap-1.5">
      <h3 className="px-1 text-xs font-medium text-[#aebac8]">
        {labels.upcoming}
      </h3>
      {tasks?.length === 0 ? (
        <p className="px-1 text-sm text-[#aebac8]">{labels.upcomingEmpty}</p>
      ) : null}
      <div className="grid gap-1">
        {tasks?.map(({ date: taskDate, item }) => (
          <button
            key={item.id}
            type="button"
            className="grid gap-0.5 rounded-lg bg-white/[0.03] px-3 py-2 text-left transition hover:bg-white/[0.055] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f0c38e]"
            onClick={() => onOpenDay(taskDate)}
          >
            <span className="text-sm wrap-anywhere text-[#fff9f2]">
              {item.text}
            </span>
            <span className="text-xs text-[#aebac8] first-letter:uppercase tabular-nums">
              {[
                formatRelativeDay({ date: taskDate, labels, locale, today }),
                item.scheduledTime
                  ? formatScheduledTime(item.scheduledTime, locale)
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function DayAside({
  date,
  today,
  onOpenDay,
}: {
  date: LocalDateString;
  today: LocalDateString;
  onOpenDay: (date: LocalDateString) => void;
}) {
  const labels = useAppContext().dictionary.day;
  const { areaId, areas } = useAreas();
  const area = areas.find((candidate) => candidate.id === areaId);

  return (
    <aside
      aria-label={labels.asideLabel}
      data-testid="day-aside"
      className="sticky top-4 flex max-h-[calc(100dvh-2rem)] min-w-0 flex-col gap-4 overflow-y-auto rounded-[0.75rem] bg-white/[0.035] p-3 shadow-[0_18px_44px_rgba(5,8,13,0.16)] max-lg:static max-lg:max-h-none"
    >
      <DayRoutines
        date={date}
        emptyLabel={labels.routinesEmpty}
        showsAvailable
      />
      {area && area.builtinKey !== 'personal' ? (
        <UpcomingTasks date={date} today={today} onOpenDay={onOpenDay} />
      ) : null}
    </aside>
  );
}
