'use client';

import type { LocalDateString } from '@/lib/domain';
import type { ComponentProps } from 'react';
import { CalendarMonthGrid } from './calendar-month-grid';
import { DayPreview } from './day-preview';
import {
  usePreviewEscape,
  useStableDoubleClick,
} from './use-preview-interactions';

export function CalendarMonthBody({
  categoryTagMap,
  isPreviewOpen,
  onClosePreview,
  onOpenDay,
  onSelectDay,
  ...grid
}: Omit<
  ComponentProps<typeof CalendarMonthGrid>,
  'categoryTagMap' | 'opensOnSingleTap'
> & {
  categoryTagMap: ComponentProps<typeof DayPreview>['categoryTagMap'];
  isPreviewOpen: boolean;
  onClosePreview: () => void;
}) {
  const { rememberDay, ...doubleClick } = useStableDoubleClick(onOpenDay);

  usePreviewEscape(isPreviewOpen, onClosePreview);

  return (
    <div
      className={`flex min-h-0 flex-1 max-lg:flex-col ${isPreviewOpen ? 'calendar-split' : ''}`}
    >
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col max-lg:min-h-[60vh]"
        {...doubleClick}
      >
        <CalendarMonthGrid
          {...grid}
          categoryTagMap={categoryTagMap}
          opensOnSingleTap={false}
          onOpenDay={onOpenDay}
          onSelectDay={(date: LocalDateString) => {
            rememberDay(date);
            onSelectDay(date);
          }}
        />
      </div>
      <div
        className={`calendar-preview-slot ${isPreviewOpen ? 'lg:w-85' : 'lg:w-0'}`}
      >
        {isPreviewOpen ? (
          <DayPreview
            categoryTagMap={categoryTagMap}
            date={grid.activeDay}
            today={grid.todayKey}
            onClose={onClosePreview}
            onOpen={() => onOpenDay(grid.activeDay)}
          />
        ) : null}
      </div>
    </div>
  );
}
