'use client';

import { ChevronDown, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { IconButton, Input, ModalActionButton } from '@/components/ui';
import {
  MAX_ALTERNATIVE_COMPONENTS,
  MAX_PLAN_ALTERNATIVES,
  MAX_PLAN_TEXT_LENGTH,
} from '@/lib/domain';
import { useAppContext } from '@/providers';
import {
  createAlternativeDraft,
  createComponentDraft,
  removeComponent,
  type AlternativeDraft,
  type ComponentDraft,
} from './flexible-form';
import { ErrorMessage, FieldGroup } from './recurring-frequency-fields';

const inlineInputClassName =
  'h-9 min-w-0 rounded-lg bg-white/[0.055] px-3 text-sm text-[#fff9f2] outline-none transition placeholder:text-[#7b8da0] hover:bg-white/8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e] touch:h-11 touch:text-base';
const removeButtonClassName =
  'rounded-full text-[#aebac8] hover:bg-rose-400/[0.12] hover:text-rose-100 focus-visible:outline-[#f0c38e]';
const maxUnitLength = 24;

function MeasureInputs({
  name,
  quantity,
  unit,
  onChange,
}: {
  name: string;
  quantity: string;
  unit: string;
  onChange: (change: { quantity?: string; unit?: string }) => void;
}) {
  const labels = useAppContext().dictionary.routines;

  return (
    <>
      <Input
        aria-label={labels.quantityOf.replace('{name}', name)}
        autoComplete="off"
        className={`${inlineInputClassName} w-20 text-center tabular-nums`}
        inputMode="decimal"
        placeholder="30"
        value={quantity}
        onChange={(event) => onChange({ quantity: event.target.value })}
      />
      <Input
        aria-label={labels.unitOf.replace('{name}', name)}
        autoComplete="off"
        className={`${inlineInputClassName} w-24`}
        maxLength={maxUnitLength}
        placeholder="min"
        value={unit}
        onChange={(event) => onChange({ unit: event.target.value })}
      />
    </>
  );
}

function ComponentRow({
  component,
  index,
  optionName,
  onChange,
  onRemove,
}: {
  component: ComponentDraft;
  index: number;
  optionName: string;
  onChange: (change: Partial<ComponentDraft>) => void;
  onRemove: () => void;
}) {
  const labels = useAppContext().dictionary.routines;
  const describe = (label: string) =>
    label.replace('{number}', String(index + 1)).replace('{name}', optionName);
  const label = describe(labels.componentName);

  return (
    <li
      className="flex flex-wrap items-center gap-2"
      style={{ paddingLeft: component.child?.parentId ? 14 : 0 }}
    >
      <Input
        aria-label={label}
        autoComplete="off"
        className={`${inlineInputClassName} flex-1 basis-40`}
        maxLength={MAX_PLAN_TEXT_LENGTH}
        placeholder={labels.component}
        value={component.name}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <MeasureInputs
        name={component.name || label}
        quantity={component.quantity}
        unit={component.unit}
        onChange={onChange}
      />
      <IconButton
        aria-label={describe(labels.removeComponent)}
        size="compact"
        className={removeButtonClassName}
        onClick={onRemove}
      >
        <X aria-hidden="true" className="size-4" />
      </IconButton>
    </li>
  );
}

function ComponentList({
  alternative,
  name,
  onChange,
}: {
  alternative: AlternativeDraft;
  name: string;
  onChange: (change: Partial<AlternativeDraft>) => void;
}) {
  const labels = useAppContext().dictionary.routines;
  const { components } = alternative;

  return (
    <div className="grid gap-1.5 pl-4 touch:pl-0">
      <ul
        aria-label={labels.componentsOf.replace('{name}', name)}
        className="grid gap-1.5"
      >
        {components.map((component, index) => (
          <ComponentRow
            key={component.id}
            component={component}
            index={index}
            optionName={name}
            onChange={(change) =>
              onChange({
                components: components.map((entry) =>
                  entry.id === component.id ? { ...entry, ...change } : entry,
                ),
              })
            }
            onRemove={() =>
              onChange({
                components: removeComponent(components, component.id),
              })
            }
          />
        ))}
      </ul>
      <ModalActionButton
        className="w-fit"
        disabled={components.length >= MAX_ALTERNATIVE_COMPONENTS}
        onClick={() =>
          onChange({ components: [...components, createComponentDraft()] })
        }
      >
        <Plus aria-hidden="true" className="size-3.5" />
        {labels.addComponent}
      </ModalActionButton>
    </div>
  );
}

function AlternativeRow({
  alternative,
  index,
  onChange,
  onRemove,
}: {
  alternative: AlternativeDraft;
  index: number;
  onChange: (change: Partial<AlternativeDraft>) => void;
  onRemove: () => void;
}) {
  const labels = useAppContext().dictionary.routines;
  const [isOpen, setIsOpen] = useState(false);
  const number = String(index + 1);
  const placeholder = labels.option.replace('{number}', number);
  const name = alternative.name || placeholder;
  const count = alternative.components.length;

  return (
    <li className="grid gap-2 rounded-lg bg-white/[0.035] p-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={labels.optionName.replace('{number}', number)}
          autoComplete="off"
          className={`${inlineInputClassName} flex-1 basis-40`}
          maxLength={MAX_PLAN_TEXT_LENGTH}
          placeholder={placeholder}
          value={alternative.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        <MeasureInputs
          name={name}
          quantity={alternative.quantity}
          unit={alternative.unit}
          onChange={onChange}
        />
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label={labels.componentsOf.replace('{name}', name)}
          className="touch-target inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[#aebac8] transition hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
          onClick={() => setIsOpen((current) => !current)}
        >
          {count > 0 ? `${labels.components} (${count})` : labels.components}
          <ChevronDown
            aria-hidden="true"
            className={`size-3.5 transition ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>
        <IconButton
          aria-label={labels.removeOption.replace('{name}', name)}
          size="compact"
          className={removeButtonClassName}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" className="size-4" />
        </IconButton>
      </div>
      {isOpen ? (
        <ComponentList
          alternative={alternative}
          name={name}
          onChange={onChange}
        />
      ) : null}
    </li>
  );
}

export function FlexibleAlternativesFields({
  alternatives,
  error,
  onChange,
}: {
  alternatives: AlternativeDraft[];
  error: string | null;
  onChange: (alternatives: AlternativeDraft[]) => void;
}) {
  const labels = useAppContext().dictionary.routines;

  return (
    <FieldGroup label={labels.options}>
      <p className="px-1 text-xs text-[#aebac8]">{labels.optionsHint}</p>
      <ul className="grid gap-1.5">
        {alternatives.map((alternative, index) => (
          <AlternativeRow
            key={alternative.id}
            alternative={alternative}
            index={index}
            onChange={(change) =>
              onChange(
                alternatives.map((entry) =>
                  entry.id === alternative.id ? { ...entry, ...change } : entry,
                ),
              )
            }
            onRemove={() =>
              onChange(alternatives.filter(({ id }) => id !== alternative.id))
            }
          />
        ))}
      </ul>
      <ErrorMessage message={error} />
      <ModalActionButton
        className="w-fit"
        disabled={alternatives.length >= MAX_PLAN_ALTERNATIVES}
        onClick={() => onChange([...alternatives, createAlternativeDraft()])}
      >
        <Plus aria-hidden="true" className="size-3.5" />
        {labels.addOption}
      </ModalActionButton>
    </FieldGroup>
  );
}
