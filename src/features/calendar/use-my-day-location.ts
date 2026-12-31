'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import type { LocalDateString } from '@/lib/domain';
import { isLocalDateString } from '@/lib/time';

export function useMyDayLocation({
  defaultsToDay,
  today,
}: {
  defaultsToDay: boolean;
  today: LocalDateString;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const dayParam = searchParams.get('day');
  const defaultDay =
    defaultsToDay && searchParams.get('view') === 'day' ? today : null;

  function go(day: LocalDateString | null) {
    window.history.pushState(
      null,
      '',
      day ? `${pathname}?day=${day}` : pathname,
    );
  }

  return {
    go,
    openDayDate:
      dayParam && isLocalDateString(dayParam) ? dayParam : defaultDay,
  };
}
