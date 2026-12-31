'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { ClipboardPaste, FileJson, FileUp, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CheckboxIndicator,
  Dialog,
  filledMediumPillControlClassName,
  FormTextareaField,
  ModalActionButton,
  toast,
} from '@/components/ui';
import {
  AreaDestination,
  AreaIcon,
  useAreaDestination,
  useAreaName,
  useAreas,
} from '@/features/areas';
import { importRoutinePlan, readRoutinePlanImportPreview } from '@/lib/db';
import {
  parseRoutinePlanPayload,
  type RoutineImportPreviewItem,
  type RoutinePlanImport,
  type RoutineImportError,
} from '@/lib/domain';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { getRoutinePlanExample } from '@/lib/i18n/routine-plan-example';
import { useAppContext } from '@/providers';
import {
  formatMeasure,
  formatPlanFrequency,
  formatTiming,
} from './flexible-format';
import { useTodayKey } from './use-today-key';

const maxVisibleErrors = 8;
const generalErrorCodes: ReadonlySet<string> = new Set([
  'emptyPayload',
  'invalidJson',
  'invalidRoot',
  'limitExceeded',
  'taskPayload',
  'unsupportedVersion',
]);

function describeImportError(
  { code, path }: RoutineImportError,
  labels: Dictionary['routines'],
): string {
  const message = labels.importErrors[code];

  return generalErrorCodes.has(code)
    ? message
    : labels.importAtPath.replace('{path}', path).replace('{message}', message);
}

function PreviewItem({ item }: { item: RoutineImportPreviewItem }) {
  const { dictionary, locale } = useAppContext();
  const labels = dictionary.routines;
  const { areas } = useAreas();
  const getName = useAreaName();
  const { isDuplicate, routine, unresolvedAreaName } = item;
  const { plan } = routine;
  const area = areas.find((entry) => entry.id === item.areaId) ?? null;

  return (
    <li className="grid gap-1 rounded-lg bg-white/[0.035] px-3 py-2.5 text-sm">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 font-medium wrap-anywhere text-[#fff9f2]">
          {routine.name}
        </span>
        <span className="inline-flex items-center gap-1 text-xs text-[#aebac8]">
          <AreaIcon area={area} className="size-3.5" />
          {[getName(area), routine.category?.name].filter(Boolean).join(' · ')}
        </span>
        {isDuplicate ? (
          <span className="rounded-full bg-[#f0c38e]/14 px-2 py-0.5 text-[0.6875rem] font-medium text-[#f7d7ad]">
            {labels.duplicate}
          </span>
        ) : null}
      </span>
      <span className="text-xs text-[#aebac8] tabular-nums">
        {[
          formatPlanFrequency(plan, dictionary, locale),
          formatTiming(plan.timing, labels, locale) || labels.noTime,
        ].join(' · ')}
      </span>
      {plan.alternatives.length > 0 ? (
        <ul className="grid gap-0.5 text-xs leading-5 text-[#cbd5e0]">
          {plan.alternatives.map((alternative) => (
            <li key={alternative.id} className="wrap-anywhere">
              {[alternative.name, formatMeasure(alternative.measure, locale)]
                .filter(Boolean)
                .join(', ')}
              {alternative.children.length > 0
                ? `: ${alternative.children
                    .map((child) =>
                      [child.text, formatMeasure(child.measure, locale)]
                        .filter(Boolean)
                        .join(' '),
                    )
                    .join(', ')}`
                : ''}
            </li>
          ))}
        </ul>
      ) : null}
      {unresolvedAreaName ? (
        <span className="text-xs text-[#f0c38e]">
          {labels.unknownArea.replace('{name}', unresolvedAreaName)}
        </span>
      ) : null}
    </li>
  );
}

function usePlanPreview(plan: RoutinePlanImport | null, areaId: string | null) {
  const { scope } = useAppContext();

  return useLiveQuery(
    async () =>
      scope && plan
        ? readRoutinePlanImportPreview({ areaId, plan, scope })
        : null,
    [areaId, plan, scope?.id],
    null,
  );
}

function useRoutineImport(onClose: () => void) {
  const { dictionary, scope, timezonePreference } = useAppContext();
  const labels = dictionary.routines;
  const today = useTodayKey(timezonePreference.timezone);
  const { areaId, selectArea } = useAreaDestination();
  const [payload, setPayload] = useState('');
  const [skipsExisting, setSkipsExisting] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const result = useMemo(
    () => (payload.trim() ? parseRoutinePlanPayload(payload) : null),
    [payload],
  );
  const plan = result?.ok ? result.plan : null;
  const items = usePlanPreview(plan, areaId) ?? [];
  const count = items.filter(
    (item) => !skipsExisting || !item.isDuplicate,
  ).length;

  async function submit() {
    if (!scope || !plan) {
      return;
    }

    setIsSubmitting(true);

    try {
      const { createdRecurrenceIds } = await importRoutinePlan({
        areaId,
        plan,
        scope,
        skipExisting: skipsExisting,
        today,
      });
      const created = createdRecurrenceIds.length;

      onClose();
      toast.success(
        created === 1
          ? labels.importedOne
          : labels.importedMany.replace('{count}', String(created)),
      );
    } catch (error) {
      console.error('Failed to import a routine plan.', error);
      toast.error(dictionary.day.saveFailed);
      setIsSubmitting(false);
    }
  }

  return {
    areaId,
    canSubmit: plan !== null && count > 0 && !isSubmitting,
    errors: result && !result.ok ? result.errors : [],
    items: plan ? items : [],
    payload,
    selectArea,
    setPayload,
    setSkipsExisting,
    skipsExisting,
    submit,
  };
}

function PlanPreview({ form }: { form: ReturnType<typeof useRoutineImport> }) {
  const labels = useAppContext().dictionary.routines;
  const { items } = form;

  return (
    <section aria-label={labels.importPreview} className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-sm text-[#cbd5e0]">
        <span>
          {items.length === 1
            ? labels.foundOne
            : labels.foundMany.replace('{count}', String(items.length))}
        </span>
        <AreaDestination areaId={form.areaId} onSelect={form.selectArea} />
      </div>
      <ul className="grid gap-1.5">
        {items.map((item) => (
          <PreviewItem
            key={item.routine.plan.alternatives[0]?.id ?? item.routine.name}
            item={item}
          />
        ))}
      </ul>
      {items.some((item) => item.isDuplicate) ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={form.skipsExisting}
          className="flex w-fit items-center gap-2 rounded-lg px-1 py-1 text-sm text-[#e5ebf3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
          onClick={() => form.setSkipsExisting(!form.skipsExisting)}
        >
          <CheckboxIndicator checked={form.skipsExisting} />
          {labels.skipDuplicates}
        </button>
      ) : null}
    </section>
  );
}

function RoutineImportDialog({ onClose }: { onClose: () => void }) {
  const { dictionary, locale } = useAppContext();
  const labels = dictionary.routines;
  const form = useRoutineImport(onClose);

  return (
    <Dialog
      closeLabel={dictionary.actions.cancel}
      open
      panelClassName="sm:max-w-3xl"
      size="sheet"
      title={labels.importTitle}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <p className="text-sm leading-6 text-[#aebac8]">{labels.importHelp}</p>
        <FormTextareaField
          fieldClassName="min-h-44"
          label={labels.importField}
          monospace
          placeholder='{"type":"tick.routine-plan","version":1,"routines":[…]}'
          value={form.payload}
          onChange={(event) => form.setPayload(event.target.value)}
        />
        {form.errors.length > 0 ? (
          <ul role="alert" className="grid gap-1 px-1 text-sm text-rose-300">
            {form.errors.slice(0, maxVisibleErrors).map((error) => (
              <li key={`${error.path}:${error.code}`} className="wrap-anywhere">
                {describeImportError(error, labels)}
              </li>
            ))}
          </ul>
        ) : null}
        {form.items.length > 0 ? <PlanPreview form={form} /> : null}
        <div className="flex flex-wrap items-center gap-2">
          <ModalActionButton
            className="mr-auto"
            onClick={() => form.setPayload(getRoutinePlanExample(locale))}
          >
            <ClipboardPaste aria-hidden="true" className="size-3.5" />
            {labels.useExample}
          </ModalActionButton>
          <ModalActionButton onClick={onClose}>
            <X aria-hidden="true" className="size-3.5" />
            {dictionary.actions.cancel}
          </ModalActionButton>
          <ModalActionButton
            disabled={!form.canSubmit}
            tone="accent"
            onClick={() => void form.submit()}
          >
            <FileUp aria-hidden="true" className="size-3.5" />
            {labels.importPlan}
          </ModalActionButton>
        </div>
      </div>
    </Dialog>
  );
}

export function RoutineImportAction() {
  const labels = useAppContext().dictionary.routines;
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={filledMediumPillControlClassName}
        onClick={() => setIsOpen(true)}
      >
        <FileJson aria-hidden="true" className="size-4" />
        {labels.importPlan}
      </button>
      {isOpen ? <RoutineImportDialog onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}
