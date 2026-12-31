'use client';

import { Check, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Dialog, FormField, ModalActionButton } from '@/components/ui';
import type {
  LocalDateString,
  Recurrence,
  RecurrenceResponse,
} from '@/lib/domain';
import { addLocalDays } from '@/lib/time';
import { useAppContext } from '@/providers';
import { ApplyChangesDialog } from './apply-changes-dialog';
import { EditorAreaField, EditorFormatRow } from './editor-format-row';
import { FlexibleFields } from './flexible-fields';
import { formatRelativeDay } from './flexible-format';
import { RecurringChildrenEditor } from './recurring-children-editor';
import { RecurringFrequencyFields } from './recurring-frequency-fields';
import {
  ChildMeasureFields,
  RootMeasureFields,
} from './recurring-measure-fields';
import { RecurringPillGroup } from './recurring-pill-group';
import {
  useRecurringEditor,
  type EditorKind,
  type RecurringEditorState,
} from './use-recurring-editor';

function ProgramFields({ editor }: { editor: RecurringEditorState }) {
  const labels = useAppContext().dictionary.routines;
  const isFixed = editor.kind === 'fixed';

  function changeFormat(change: Partial<RecurringEditorState['format']>) {
    editor.setFormat((current) => ({ ...current, ...change }));
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {editor.isPaused ? null : (
          <RecurringPillGroup<EditorKind>
            label={labels.program}
            options={[
              { label: labels.fixed, value: 'fixed' },
              { label: labels.flexible, value: 'flexible' },
            ]}
            value={editor.kind}
            onChange={(kind) => {
              editor.setKind(kind);
              editor.resetErrors();
            }}
          />
        )}
        <EditorAreaField format={editor.format} onChange={changeFormat} />
        {editor.isPaused ? null : (
          <p className="w-full px-1 text-xs text-[#aebac8]">
            {isFixed ? labels.fixedHint : labels.flexibleHint}
          </p>
        )}
      </div>
      <EditorFormatRow format={editor.format} onChange={changeFormat} />
      {isFixed ? (
        <RecurringFrequencyFields
          disabled={editor.isPaused}
          error={editor.errors.rule}
          form={editor.form}
          onChange={(change) => {
            editor.setForm((current) => ({ ...current, ...change }));
            editor.resetErrors();
          }}
        />
      ) : (
        <FlexibleFields
          disabled={editor.isPaused}
          errors={editor.errors.flexible}
          form={editor.flexibleForm}
          onChange={(change) => {
            editor.setFlexibleForm((current) => ({ ...current, ...change }));
            editor.resetErrors();
          }}
        />
      )}
    </>
  );
}

function ContentFields({ editor }: { editor: RecurringEditorState }) {
  return (
    <>
      <RootMeasureFields
        draft={editor.measureDraft}
        error={editor.errors.measures?.root}
        hasChildren={editor.items.some((item) => item.text.trim())}
        showForwardNote={editor.hasAnswers && editor.measureChanged}
        onChange={editor.setMeasureDraft}
      />
      <RecurringChildrenEditor
        items={editor.items}
        setItems={editor.setItems}
      />
      <ChildMeasureFields
        drafts={editor.childDrafts}
        errors={editor.errors.measures?.children ?? {}}
        items={editor.items}
        onChange={(itemId, measure) =>
          editor.setChildDrafts((current) => ({
            ...current,
            [itemId]: measure,
          }))
        }
      />
    </>
  );
}

function PlanNote({
  responses,
  today,
}: {
  responses: readonly RecurrenceResponse[];
  today: LocalDateString;
}) {
  const { dictionary, locale } = useAppContext();
  const labels = dictionary.routines;
  const answeredDates = new Set(responses.map((response) => response.date));
  const from = answeredDates.has(today) ? addLocalDays(today, 1) : today;
  const count = answeredDates.size;

  return (
    <p className="rounded-xl bg-[#f0c38e]/[0.09] px-4 py-3 text-sm leading-6 text-[#f7e8ce]">
      {[
        labels.planFrom.replace(
          '{date}',
          formatRelativeDay({
            date: from,
            labels: dictionary.day,
            locale,
            today,
          }),
        ),
        count === 0
          ? ''
          : count === 1
            ? labels.planKeepsOne
            : labels.planKeepsMany.replace('{count}', String(count)),
      ]
        .filter(Boolean)
        .join(' ')}
    </p>
  );
}

function RecurringEditorFields({
  editor,
  note,
}: {
  editor: RecurringEditorState;
  note: ReactNode;
}) {
  const labels = useAppContext().dictionary.recurring;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-5">
      {note}
      <FormField
        autoComplete="off"
        error={editor.errors.name}
        label={labels.nameLabel}
        value={editor.text}
        onChange={(event) => editor.setText(event.target.value)}
      />
      <ProgramFields editor={editor} />
      {editor.showsContentFields ? <ContentFields editor={editor} /> : null}
    </div>
  );
}

export function RecurringEditorDialog({
  recurrence,
  responses,
  today,
  onClose,
}: {
  recurrence: Recurrence | null;
  responses: readonly RecurrenceResponse[];
  today: LocalDateString;
  onClose: () => void;
}) {
  const { dictionary } = useAppContext();
  const labels = dictionary.recurring;
  const editor = useRecurringEditor({
    hasAnswers: responses.length > 0,
    recurrence,
    today,
    onClose,
  });
  const { pending } = editor;
  const isPlan = recurrence !== null && editor.kind === 'flexible';

  return (
    <Dialog
      closeLabel={dictionary.actions.cancel}
      open
      panelClassName="sm:max-w-3xl"
      title={
        isPlan
          ? dictionary.routines.editTitle
          : recurrence
            ? labels.editTitle
            : labels.createTitle
      }
      onClose={onClose}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          editor.submit();
        }}
      >
        <RecurringEditorFields
          editor={editor}
          note={
            isPlan && !editor.isPaused ? (
              <PlanNote responses={responses} today={today} />
            ) : null
          }
        />
        <div className="flex items-center justify-end gap-2 p-4 sm:p-5">
          <ModalActionButton onClick={onClose}>
            <X aria-hidden="true" className="size-3.5" />
            {dictionary.actions.cancel}
          </ModalActionButton>
          <ModalActionButton
            disabled={editor.isSaving}
            tone="accent"
            type="submit"
          >
            <Check aria-hidden="true" className="size-3.5" />
            {labels.save}
          </ModalActionButton>
        </div>
      </form>
      {pending ? (
        <ApplyChangesDialog
          onChoose={(mode) => void editor.persist(pending, mode)}
          onClose={() => editor.setPending(null)}
        />
      ) : null}
    </Dialog>
  );
}
