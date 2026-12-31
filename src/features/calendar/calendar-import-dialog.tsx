'use client';

import { FileUp, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  Dialog,
  FormTextareaField,
  ModalActionButton,
  toast,
} from '@/components/ui';
import { importCalendarDays } from '@/lib/db';
import type { Dictionary } from '@/lib/i18n';
import { AreaDestination, useAreaDestination } from '@/features/areas';
import { useAppContext } from '@/providers';
import {
  MAX_IMPORT_DAYS,
  MAX_IMPORT_ITEMS,
  parseCalendarImportPayload,
  type CalendarImportError,
} from './calendar-import-parser';

const importErrorMessageKeys = {
  emptyPayload: 'importEmptyPayload',
  invalidArea: 'importInvalidArea',
  invalidCategory: 'importInvalidCategory',
  invalidChildren: 'importInvalidChildren',
  invalidColor: 'importInvalidColor',
  invalidDate: 'importInvalidDate',
  invalidDay: 'importInvalidDay',
  invalidItem: 'importInvalidItem',
  invalidItems: 'importInvalidItems',
  invalidJson: 'importInvalidJson',
  invalidPriority: 'importInvalidPriority',
  invalidRoot: 'importInvalidRoot',
  invalidTime: 'importInvalidTime',
  limitExceeded: 'importLimitExceeded',
  requireText: 'importRequireText',
} as const satisfies Record<
  CalendarImportError['code'],
  keyof Dictionary['calendar']
>;

const maxVisibleErrors = 10;

function formatImportError(
  error: CalendarImportError,
  dictionary: Dictionary,
): string {
  return dictionary.calendar[importErrorMessageKeys[error.code]]
    .replace('{path}', error.path)
    .replace('{detail}', error.detail ?? '')
    .replace('{days}', String(MAX_IMPORT_DAYS))
    .replace('{items}', String(MAX_IMPORT_ITEMS));
}

function reportImportErrors(
  errors: CalendarImportError[],
  dictionary: Dictionary,
) {
  const messages = errors
    .slice(0, maxVisibleErrors)
    .map((error) => formatImportError(error, dictionary));

  toast.error(messages[0], {
    details: messages.slice(1),
    durationMs: 10_000,
  });
}

function reportUnknownAreas(names: string[], dictionary: Dictionary) {
  if (names.length > 0) {
    toast.error(
      dictionary.areas.unknownNames.replace('{names}', names.join(', ')),
    );
  }
}

function ImportFooter({
  isSubmitting,
  onCancel,
  onImport,
}: {
  isSubmitting: boolean;
  onCancel: () => void;
  onImport: () => void;
}) {
  const { dictionary } = useAppContext();

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <ModalActionButton onClick={onCancel}>
        <X aria-hidden="true" className="size-3.5" />
        {dictionary.actions.cancel}
      </ModalActionButton>
      <ModalActionButton
        tone="accent"
        disabled={isSubmitting}
        onClick={onImport}
      >
        <FileUp aria-hidden="true" className="size-3.5" />
        {dictionary.calendar.importApply}
      </ModalActionButton>
    </div>
  );
}

export function CalendarImportDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { areaId, resetArea, selectArea } = useAreaDestination();
  const { dictionary, scope, timezonePreference } = useAppContext();
  const [payload, setPayload] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleClose = useCallback(() => {
    setPayload('');
    resetArea();
    setIsSubmitting(false);
    onClose();
  }, [onClose, resetArea]);

  const importPayload = useCallback(async () => {
    if (!scope) {
      return;
    }

    if (!payload.trim()) {
      toast.error(dictionary.calendar.importRequirePayload);
      return;
    }

    const parseResult = parseCalendarImportPayload(payload);

    if (!parseResult.ok) {
      reportImportErrors(parseResult.errors, dictionary);
      return;
    }

    setIsSubmitting(true);

    try {
      const { unresolvedAreaNames } = await importCalendarDays({
        areaId,
        scope,
        days: parseResult.days,
        timezone: timezonePreference.timezone,
      });

      reportUnknownAreas(unresolvedAreaNames, dictionary);
      handleClose();
    } catch {
      toast.error(dictionary.day.saveFailed);
    } finally {
      setIsSubmitting(false);
    }
  }, [
    dictionary,
    handleClose,
    payload,
    scope,
    timezonePreference.timezone,
    areaId,
  ]);

  return (
    <Dialog
      closeLabel={dictionary.actions.cancel}
      open={open}
      panelClassName="sm:max-w-2xl"
      title={dictionary.calendar.importDialogTitle}
      onClose={handleClose}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
        <p className="text-sm leading-6 text-[#aebac8]">
          {dictionary.calendar.importDescription}
        </p>

        <AreaDestination areaId={areaId} onSelect={selectArea} />
        <FormTextareaField
          fieldClassName="min-h-56 flex-1"
          label={dictionary.calendar.importPayloadLabel}
          monospace
          placeholder={dictionary.calendar.importPlaceholder}
          value={payload}
          onChange={(event) => setPayload(event.target.value)}
        />

        <ImportFooter
          isSubmitting={isSubmitting}
          onCancel={handleClose}
          onImport={() => void importPayload()}
        />
      </div>
    </Dialog>
  );
}
