'use client';

import { Dialog, ModalActionButton } from '@/components/ui';
import type { RecurrenceContentMode } from '@/lib/db';
import { useAppContext } from '@/providers';

export function ApplyChangesDialog({
  onChoose,
  onClose,
}: {
  onChoose: (mode: RecurrenceContentMode) => void;
  onClose: () => void;
}) {
  const { dictionary } = useAppContext();
  const labels = dictionary.recurring;

  return (
    <Dialog
      closeLabel={dictionary.actions.cancel}
      open
      size="sheet"
      title={labels.applyTitle}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <p className="px-1 text-sm leading-6 text-muted">
          {labels.applyDescription}
        </p>
        <div className="flex flex-col gap-2">
          <ModalActionButton tone="neutral" onClick={() => onChoose('all')}>
            {labels.applyAll}
          </ModalActionButton>
          <ModalActionButton tone="accent" onClick={() => onChoose('forward')}>
            {labels.applyForward}
          </ModalActionButton>
        </div>
      </div>
    </Dialog>
  );
}
