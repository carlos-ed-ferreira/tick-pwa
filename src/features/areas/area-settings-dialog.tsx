'use client';

import {
  ArrowDown,
  ArrowUp,
  CircleDashed,
  Eye,
  EyeOff,
  Plus,
} from 'lucide-react';
import { useState } from 'react';
import { Dialog, IconButton, Input, ModalActionButton } from '@/components/ui';
import {
  createArea,
  reorderArea,
  setAreaEnabled,
  updateArea,
  type AreaCommandResult,
} from '@/lib/db';
import {
  ALL_AREAS_FILTER,
  MAX_AREA_NAME_LENGTH,
  UNASSIGNED_AREA_FILTER,
  type AppScope,
  type Area,
} from '@/lib/domain';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { useAppContext } from '@/providers';
import { AreaIcon, useAreaName } from './area-identity';
import { useAreas } from './area-scope';

type RunCommand = (
  command: (scope: AppScope) => Promise<AreaCommandResult>,
) => Promise<boolean>;

const quietIconClassName =
  'rounded-full text-[#aebac8] hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-[#f0c38e]';

function getErrorMessage(
  result: Extract<AreaCommandResult, { ok: false }>,
  labels: Dictionary['areas'],
): string {
  switch (result.error) {
    case 'required':
      return labels.nameRequired;
    case 'too_long':
      return labels.nameTooLong;
    case 'duplicate':
      return labels.nameDuplicate;
    default:
      return labels.saveFailed;
  }
}

function useAreaCommands() {
  const { dictionary, scope } = useAppContext();
  const labels = dictionary.areas;
  const [error, setError] = useState<string | null>(null);

  const run: RunCommand = async (command) => {
    if (!scope) {
      return false;
    }

    try {
      const result = await command(scope);

      setError(result.ok ? null : getErrorMessage(result, labels));

      return result.ok;
    } catch {
      setError(labels.saveFailed);

      return false;
    }
  };

  return { error, run };
}

function AreaNameField({ area, run }: { area: Area; run: RunCommand }) {
  const labels = useAppContext().dictionary.areas;
  const storedName = useAreaName()(area);
  const [draft, setDraft] = useState<string | null>(null);

  async function commit() {
    if (draft !== null && draft.trim() !== storedName) {
      await run((scope) => updateArea({ areaId: area.id, name: draft, scope }));
    }

    setDraft(null);
  }

  return (
    <Input
      aria-label={labels.nameField.replace('{name}', storedName)}
      className={`min-w-0 flex-1 rounded-xl bg-transparent px-2 py-2 text-sm outline-none transition focus:bg-white/[0.055] ${
        area.enabled ? 'text-[#fff9f2]' : 'text-[#aebac8]'
      }`}
      maxLength={MAX_AREA_NAME_LENGTH}
      value={draft ?? storedName}
      onBlur={() => void commit()}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function AreaVisibilityButton({ area, run }: { area: Area; run: RunCommand }) {
  const labels = useAppContext().dictionary.areas;
  const name = useAreaName()(area);
  const { filter, update } = useAreas();
  const Icon = area.enabled ? Eye : EyeOff;

  async function toggle() {
    const isSaved = await run((scope) =>
      setAreaEnabled({ areaId: area.id, enabled: !area.enabled, scope }),
    );

    if (isSaved && area.enabled && filter === area.id) {
      update({ filter: ALL_AREAS_FILTER });
    }
  }

  return (
    <button
      type="button"
      aria-label={(area.enabled ? labels.hide : labels.show).replace(
        '{name}',
        name,
      )}
      className={`touch-target inline-flex h-8 w-24 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e] ${
        area.enabled
          ? 'bg-[#f0c38e]/14 text-[#f7d7ad] hover:bg-[#f0c38e]/22'
          : 'bg-white/8 text-[#cbd5e0] hover:bg-white/12'
      }`}
      onClick={() => void toggle()}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {area.enabled ? labels.visible : labels.hidden}
    </button>
  );
}

function AreaRow({
  area,
  isFirst,
  isLast,
  run,
}: {
  area: Area;
  isFirst: boolean;
  isLast: boolean;
  run: RunCommand;
}) {
  const labels = useAppContext().dictionary.areas;
  const name = useAreaName()(area);
  const move = (direction: 'down' | 'up') =>
    void run((scope) => reorderArea({ areaId: area.id, direction, scope }));

  return (
    <li className="flex min-h-12 items-center gap-1 rounded-xl bg-white/[0.035] py-1.5 pr-2 pl-3 transition hover:bg-white/[0.055]">
      <AreaIcon
        area={area}
        className={`size-4 ${area.enabled ? 'text-[#f0c38e]' : 'text-[#7b8da0]'}`}
      />
      <AreaNameField area={area} run={run} />
      <IconButton
        aria-label={labels.moveUp.replace('{name}', name)}
        size="compact"
        className={quietIconClassName}
        disabled={isFirst}
        onClick={() => move('up')}
      >
        <ArrowUp aria-hidden="true" className="size-4" />
      </IconButton>
      <IconButton
        aria-label={labels.moveDown.replace('{name}', name)}
        size="compact"
        className={quietIconClassName}
        disabled={isLast}
        onClick={() => move('down')}
      >
        <ArrowDown aria-hidden="true" className="size-4" />
      </IconButton>
      <AreaVisibilityButton area={area} run={run} />
    </li>
  );
}

function NewAreaForm({ run }: { run: RunCommand }) {
  const labels = useAppContext().dictionary.areas;
  const [name, setName] = useState('');

  async function submit() {
    if (await run((scope) => createArea({ name, scope }))) {
      setName('');
    }
  }

  return (
    <form
      noValidate
      className="flex items-center gap-2 rounded-xl bg-white/[0.055] py-1.5 pr-2 pl-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#f0c38e]"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Input
        aria-label={labels.newArea}
        className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm text-[#fff9f2] outline-none placeholder:text-[#8fa0b3]"
        maxLength={MAX_AREA_NAME_LENGTH}
        placeholder={labels.newArea}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <ModalActionButton tone="accent" type="submit">
        <Plus aria-hidden="true" className="size-3.5" />
        {labels.addArea}
      </ModalActionButton>
    </form>
  );
}

export function AreaSettingsDialog({ onClose }: { onClose: () => void }) {
  const { dictionary } = useAppContext();
  const labels = dictionary.areas;
  const { areas, update } = useAreas();
  const { error, run } = useAreaCommands();

  return (
    <Dialog
      closeLabel={dictionary.actions.cancel}
      open
      panelClassName="sm:max-w-xl"
      size="sheet"
      title={labels.title}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <p className="px-1 text-sm leading-6 text-[#aebac8]">{labels.hint}</p>
        <ul className="grid gap-1.5">
          {areas.map((area, index) => (
            <AreaRow
              key={area.id}
              area={area}
              isFirst={index === 0}
              isLast={index === areas.length - 1}
              run={run}
            />
          ))}
        </ul>
        <NewAreaForm run={run} />
        {error ? (
          <p role="alert" className="px-1 text-sm text-rose-300">
            {error}
          </p>
        ) : null}
        <ModalActionButton
          className="w-fit"
          onClick={() => {
            update({ filter: UNASSIGNED_AREA_FILTER });
            onClose();
          }}
        >
          <CircleDashed aria-hidden="true" className="size-3.5" />
          {labels.viewUnassigned}
        </ModalActionButton>
      </div>
    </Dialog>
  );
}
