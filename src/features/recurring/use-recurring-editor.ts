'use client';

import { useState } from 'react';
import { toast } from '@/components/ui';
import { useAreas } from '@/features/areas/area-scope';
import {
  createRecurrence,
  setRecurrencesArea,
  updateRecurrence,
  type RecurrenceContentMode,
} from '@/lib/db';
import {
  getLatestPlan,
  getLatestRule,
  isRecurrencePaused,
  isSameRecurrenceContent,
  type AppScope,
  type LocalDateString,
  type Recurrence,
  type RecurrenceContent,
  type RecurrenceProgram,
  type RecurrenceRule,
  type RecurrenceRuleError,
  type SupportedLocale,
} from '@/lib/domain';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { useAppContext } from '@/providers';
import type { EditorFormat } from './editor-format-row';
import {
  createFlexibleForm,
  readFlexibleForm,
  type FlexibleFormErrors,
} from './flexible-form';
import {
  buildRuleFromForm,
  childrenToDraftItems,
  collectEditorMeasures,
  createDefaultRecurrenceForm,
  createFormFromRule,
  createMeasureDraft,
  draftItemsToChildren,
  type EditorMeasureErrors,
  type MeasureDraft,
  type RecurrenceForm,
} from './recurrence-form';

export type EditorKind = 'fixed' | 'flexible';

interface PendingUpdate {
  areaId: string | null;
  content: RecurrenceContent;
  rule: RecurrenceProgram | undefined;
}

interface EditorErrors {
  flexible: FlexibleFormErrors;
  measures: EditorMeasureErrors | null;
  name: string | null;
  rule: RecurrenceRuleError | null;
}

const noErrors: EditorErrors = {
  flexible: {},
  measures: null,
  name: null,
  rule: null,
};

function getDraftSignature(
  measureDraft: MeasureDraft,
  childDrafts: Readonly<Record<string, MeasureDraft>>,
): string {
  return JSON.stringify([
    measureDraft.enabled ? measureDraft : null,
    Object.entries(childDrafts)
      .filter(([, draft]) => draft.enabled)
      .sort(([left], [right]) => left.localeCompare(right)),
  ]);
}

function withoutMeasures(content: RecurrenceContent): RecurrenceContent {
  return {
    ...content,
    children: content.children.map((child) => ({ ...child, measure: null })),
    measure: null,
  };
}

function createInitialForm(
  recurrence: Recurrence | null,
  today: LocalDateString,
  locale: SupportedLocale,
): RecurrenceForm {
  const rule = recurrence ? getLatestRule(recurrence.schedule) : null;

  return rule
    ? createFormFromRule(rule, today, locale)
    : createDefaultRecurrenceForm(today, locale);
}

function readRuleResult(
  form: RecurrenceForm,
  isPaused: boolean,
  today: LocalDateString,
  locale: SupportedLocale,
): { error: RecurrenceRuleError | null; rule: RecurrenceRule | undefined } {
  if (isPaused) {
    return { error: null, rule: undefined };
  }

  const result = buildRuleFromForm(form, today, locale);

  return 'error' in result
    ? { error: result.error, rule: undefined }
    : { error: null, rule: result.rule };
}

function createChildMeasureDrafts(
  recurrence: Recurrence | null,
  locale: string,
): Record<string, MeasureDraft> {
  return Object.fromEntries(
    (recurrence?.children ?? []).flatMap((child) =>
      child.measure
        ? [[child.id, createMeasureDraft(child.measure, locale)]]
        : [],
    ),
  );
}

function useMeasureDrafts(recurrence: Recurrence | null) {
  const { locale } = useAppContext();
  const [measureDraft, setMeasureDraft] = useState(() =>
    createMeasureDraft(recurrence?.measure, locale),
  );
  const [childDrafts, setChildDrafts] = useState(() =>
    createChildMeasureDrafts(recurrence, locale),
  );
  const [initialSignature] = useState(() =>
    getDraftSignature(measureDraft, childDrafts),
  );

  return {
    childDrafts,
    measureChanged:
      recurrence !== null &&
      getDraftSignature(measureDraft, childDrafts) !== initialSignature,
    measureDraft,
    setChildDrafts,
    setMeasureDraft,
  };
}

async function saveRecurrence({
  contentMode,
  recurrence,
  scope,
  today,
  update,
}: {
  contentMode: RecurrenceContentMode;
  recurrence: Recurrence | null;
  scope: AppScope;
  today: LocalDateString;
  update: PendingUpdate;
}): Promise<void> {
  const { areaId, content, rule } = update;

  if (!recurrence) {
    if (rule) {
      await createRecurrence({ areaId, content, rule, scope, today });
    }

    return;
  }

  if (areaId !== (recurrence.areaId ?? null)) {
    await setRecurrencesArea({
      areaId,
      recurrenceIds: [recurrence.id],
      scope,
    });
  }

  await updateRecurrence({
    content,
    contentMode,
    recurrenceId: recurrence.id,
    rule,
    scope,
    today,
  });
}

function createInitialFormat(
  recurrence: Recurrence | null,
  creationAreaId: string | null,
): EditorFormat {
  return recurrence
    ? {
        areaId: recurrence.areaId ?? null,
        bold: recurrence.bold,
        categoryTagId: recurrence.categoryTagId,
        priority: recurrence.priority,
      }
    : {
        areaId: creationAreaId,
        bold: false,
        categoryTagId: null,
        priority: false,
      };
}

function useEditorDraft(recurrence: Recurrence | null, today: LocalDateString) {
  const { locale } = useAppContext();
  const { creationAreaId } = useAreas();
  const [initialPlan] = useState(() =>
    recurrence ? getLatestPlan(recurrence.schedule) : null,
  );
  const [kind, setKind] = useState<EditorKind>(
    initialPlan ? 'flexible' : 'fixed',
  );
  const [flexibleForm, setFlexibleForm] = useState(() =>
    createFlexibleForm(initialPlan, locale),
  );
  const [text, setText] = useState(recurrence?.text ?? '');
  const [format, setFormat] = useState(() =>
    createInitialFormat(recurrence, creationAreaId),
  );
  const [items, setItems] = useState(() =>
    childrenToDraftItems(recurrence?.children ?? []),
  );
  const [form, setForm] = useState(() =>
    createInitialForm(recurrence, today, locale),
  );
  const measures = useMeasureDrafts(recurrence);

  return {
    ...measures,
    flexibleForm,
    form,
    format,
    isPaused: recurrence ? isRecurrencePaused(recurrence.schedule) : false,
    items,
    kind,
    setFlexibleForm,
    setForm,
    setFormat,
    setItems,
    setKind,
    setText,
    showsContentFields:
      kind === 'fixed' || flexibleForm.alternatives.length === 0,
    text,
  };
}

type EditorDraft = ReturnType<typeof useEditorDraft>;

function readProgram(
  draft: EditorDraft,
  today: LocalDateString,
  locale: SupportedLocale,
  labels: Dictionary['routines'],
): Pick<EditorErrors, 'flexible' | 'rule'> & {
  program: RecurrenceProgram | undefined;
} {
  if (draft.kind === 'fixed') {
    const { error, rule } = readRuleResult(
      draft.form,
      draft.isPaused,
      today,
      locale,
    );

    return { flexible: {}, program: rule, rule: error };
  }

  if (draft.isPaused) {
    return { flexible: {}, program: undefined, rule: null };
  }

  const result = readFlexibleForm(draft.flexibleForm, labels, locale);

  return 'errors' in result
    ? { flexible: result.errors, program: undefined, rule: null }
    : { flexible: {}, program: result.plan, rule: null };
}

function readSubmission(
  draft: EditorDraft,
  today: LocalDateString,
  locale: SupportedLocale,
  dictionary: Dictionary,
): { errors: EditorErrors; update: PendingUpdate | null } {
  const name = draft.text.trim();
  const { flexible, program, rule } = readProgram(
    draft,
    today,
    locale,
    dictionary.routines,
  );
  const measures = collectEditorMeasures(draft);
  const errors: EditorErrors = {
    flexible,
    measures: measures.errors,
    name: name ? null : dictionary.recurring.nameRequired,
    rule,
  };
  const isValid =
    !errors.measures &&
    !errors.name &&
    !errors.rule &&
    Object.keys(flexible).length === 0;

  return {
    errors,
    update: isValid
      ? {
          areaId: draft.format.areaId,
          content: {
            bold: draft.format.bold,
            categoryTagId: draft.format.categoryTagId,
            children: draftItemsToChildren(
              draft.items,
              measures.measures.childMeasures,
            ),
            measure: measures.measures.measure,
            priority: draft.format.priority,
            text: name,
          },
          rule: program,
        }
      : null,
  };
}

function hasContentChange(
  recurrence: Recurrence | null,
  update: PendingUpdate,
): boolean {
  return (
    recurrence !== null &&
    !isSameRecurrenceContent(
      withoutMeasures(recurrence),
      withoutMeasures(update.content),
    )
  );
}

export function useRecurringEditor({
  hasAnswers,
  recurrence,
  today,
  onClose,
}: {
  hasAnswers: boolean;
  recurrence: Recurrence | null;
  today: LocalDateString;
  onClose: () => void;
}) {
  const { dictionary, locale, scope } = useAppContext();
  const draft = useEditorDraft(recurrence, today);
  const [errors, setErrors] = useState<EditorErrors>(noErrors);
  const [pending, setPending] = useState<PendingUpdate | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function persist(
    update: PendingUpdate,
    contentMode: RecurrenceContentMode,
  ) {
    if (!scope) {
      return;
    }

    setPending(null);
    setIsSaving(true);

    try {
      await saveRecurrence({ contentMode, recurrence, scope, today, update });
      onClose();
    } catch (error) {
      console.error('Failed to save a recurrence.', error);
      toast.error(dictionary.recurring.saveFailed);
      setIsSaving(false);
    }
  }

  function submit() {
    const submission = readSubmission(draft, today, locale, dictionary);

    setErrors(submission.errors);

    if (!submission.update) {
      return;
    }

    if (hasAnswers && hasContentChange(recurrence, submission.update)) {
      setPending(submission.update);
      return;
    }

    void persist(submission.update, 'all');
  }

  return {
    ...draft,
    errors,
    hasAnswers,
    isSaving,
    pending,
    persist,
    resetErrors: () => setErrors(noErrors),
    setPending,
    submit,
  };
}

export type RecurringEditorState = ReturnType<typeof useRecurringEditor>;
