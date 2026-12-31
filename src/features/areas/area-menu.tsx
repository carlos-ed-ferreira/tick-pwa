'use client';

import { Check, ChevronDown } from 'lucide-react';
import {
  AnchoredMenu,
  menuOptionClassName,
} from '@/components/app/anchored-menu';
import type { Area } from '@/lib/domain';
import { useAppContext } from '@/providers';
import { AreaIcon, useAreaName } from './area-identity';
import { useAreas } from './area-scope';

const menuWidth = 216;
const optionHeight = 44;

export const areaPillClassName =
  'touch-target inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-[#f0c38e]/14 px-2.5 text-xs font-medium text-[#f7d7ad] transition hover:bg-[#f0c38e]/22 hover:text-[#fff9f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]';

const areaMarkClassName =
  'touch-target inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[#8fa0b3] transition hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]';

export function AreaOptions({
  areaId,
  emptyLabel,
  onSelect,
}: {
  areaId?: string | null;
  emptyLabel?: string;
  onSelect: (areaId: string | null) => void;
}) {
  const { enabled } = useAreas();
  const getName = useAreaName();

  return [...enabled, null].map((area) => {
    const isCurrent = (area?.id ?? null) === areaId;

    return (
      <button
        key={area?.id ?? 'none'}
        type="button"
        role="menuitemradio"
        aria-checked={isCurrent}
        className={`${menuOptionClassName} ${isCurrent ? 'bg-[#f0c38e]/10' : ''}`}
        onClick={() => onSelect(area?.id ?? null)}
      >
        <AreaIcon area={area} className="size-4 text-[#aebac8]" />
        <span className="min-w-0 flex-1 truncate">
          {area ? getName(area) : (emptyLabel ?? getName(null))}
        </span>
        {isCurrent ? (
          <Check
            aria-hidden="true"
            className="size-4 shrink-0 text-[#f0c38e]"
          />
        ) : null}
      </button>
    );
  });
}

function AreaTrigger({
  area,
  label,
}: {
  area: Area | null;
  label: string | null;
}) {
  return (
    <>
      <AreaIcon area={area} className="size-3.5" />
      {label ? (
        <>
          <span className="max-w-32 truncate">{label}</span>
          <ChevronDown aria-hidden="true" className="size-3 opacity-70" />
        </>
      ) : null}
    </>
  );
}

function useSelectedArea(areaId?: string | null, emptyLabel?: string) {
  const { areas } = useAreas();
  const getName = useAreaName();
  const area = areas.find((candidate) => candidate.id === areaId) ?? null;

  return { area, name: area || !emptyLabel ? getName(area) : emptyLabel };
}

export function AreaPickMenu({
  areaId,
  emptyLabel,
  label,
  triggerClassName,
  triggerLabel,
  variant = 'pill',
  onSelect,
}: {
  areaId?: string | null;
  emptyLabel?: string;
  label: string;
  triggerClassName?: string;
  triggerLabel?: string;
  variant?: 'mark' | 'pill';
  onSelect: (areaId: string | null) => void;
}) {
  const { enabled } = useAreas();
  const labels = useAppContext().dictionary.areas;
  const { area, name } = useSelectedArea(areaId, emptyLabel);

  if (enabled.length === 0) {
    return null;
  }

  const isPill = variant === 'pill';

  return (
    <AnchoredMenu
      contentHeight={(enabled.length + 1) * optionHeight}
      label={triggerLabel ? label : `${label}: ${name}`}
      tooltip={isPill ? labels.change : `${labels.label}: ${name}`}
      trigger={
        <AreaTrigger
          area={area}
          label={isPill ? (triggerLabel ?? name) : null}
        />
      }
      triggerClassName={
        triggerClassName ?? (isPill ? areaPillClassName : areaMarkClassName)
      }
      width={menuWidth}
    >
      {(close) => (
        <AreaOptions
          areaId={areaId}
          emptyLabel={emptyLabel}
          onSelect={(next) => {
            close();
            onSelect(next);
          }}
        />
      )}
    </AnchoredMenu>
  );
}

export function AreaDestination({
  areaId,
  onSelect,
}: {
  areaId: string | null;
  onSelect: (areaId: string | null) => void;
}) {
  const labels = useAppContext().dictionary.areas;

  return useAreas().enabled.length > 0 ? (
    <div className="flex min-w-0 items-center gap-2 px-1 text-sm text-[#aebac8]">
      <span>{labels.destination}</span>
      <AreaPickMenu
        areaId={areaId}
        label={labels.destination}
        onSelect={onSelect}
      />
    </div>
  ) : null;
}
