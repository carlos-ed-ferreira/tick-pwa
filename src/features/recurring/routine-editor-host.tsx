'use client';

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import type { Recurrence } from '@/lib/domain';
import { useAppContext } from '@/providers';
import { RecurringEditorDialog } from './recurring-editor-dialog';
import { useRecurrenceResponses } from './use-recurring-data';
import { useTodayKey } from './use-today-key';

type EditorTarget = { recurrence: Recurrence | null } | null;

const RoutineEditorContext = createContext<
  (recurrence: Recurrence | null) => void
>(() => undefined);

export function useRoutineEditor() {
  return useContext(RoutineEditorContext);
}

function RoutineEditor({
  recurrence,
  onClose,
}: {
  recurrence: Recurrence | null;
  onClose: () => void;
}) {
  const { scope, timezonePreference } = useAppContext();
  const today = useTodayKey(timezonePreference.timezone);
  const responses = useRecurrenceResponses(scope);

  return responses ? (
    <RecurringEditorDialog
      recurrence={recurrence}
      responses={responses.filter(
        (response) => response.recurrenceId === recurrence?.id,
      )}
      today={today}
      onClose={onClose}
    />
  ) : null;
}

export function RoutineEditorHost({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<EditorTarget>(null);
  const openEditor = useCallback(
    (recurrence: Recurrence | null) => setTarget({ recurrence }),
    [],
  );

  return (
    <RoutineEditorContext.Provider value={openEditor}>
      {children}
      {target ? (
        <RoutineEditor
          key={target.recurrence?.id ?? 'new'}
          recurrence={target.recurrence}
          onClose={() => setTarget(null)}
        />
      ) : null}
    </RoutineEditorContext.Provider>
  );
}
