'use client';

import { AreaScope } from '@/features/areas';
import { RoutineEditorHost } from '@/features/recurring/routine-editor-host';
import { CalendarMonth } from './calendar-month';

export function MyDay() {
  return (
    <AreaScope>
      <RoutineEditorHost>
        <CalendarMonth />
      </RoutineEditorHost>
    </AreaScope>
  );
}
