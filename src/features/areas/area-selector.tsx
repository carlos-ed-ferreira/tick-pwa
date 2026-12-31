'use client';

import { Layers, Settings2 } from 'lucide-react';
import { useState } from 'react';
import {
  compactActivePillTabClassName,
  compactPillTabClassName,
  compactPillTabListClassName,
  IconButton,
} from '@/components/ui';
import { ALL_AREAS_FILTER, UNASSIGNED_AREA_FILTER } from '@/lib/domain';
import { useAppContext } from '@/providers';
import { AreaIcon, useAreaName } from './area-identity';
import { AreaSettingsDialog } from './area-settings-dialog';
import { useAreas } from './area-scope';

export function AreaSelector() {
  const labels = useAppContext().dictionary.areas;
  const { enabled, filter, update } = useAreas();
  const getName = useAreaName();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const options = [
    {
      icon: <Layers aria-hidden="true" className="size-4 shrink-0" />,
      id: ALL_AREAS_FILTER,
      name: labels.all,
    },
    ...enabled.map((area) => ({
      icon: <AreaIcon area={area} />,
      id: area.id,
      name: getName(area),
    })),
    ...(filter === UNASSIGNED_AREA_FILTER
      ? [
          {
            icon: <AreaIcon area={null} />,
            id: UNASSIGNED_AREA_FILTER,
            name: labels.unassigned,
          },
        ]
      : []),
  ];

  return (
    <div className="flex min-w-0 items-center gap-1.5 touch:w-full">
      <div
        role="group"
        aria-label={labels.label}
        className={`${compactPillTabListClassName} min-w-0 overflow-x-auto`}
      >
        {options.map(({ icon, id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === filter}
            className={`${id === filter ? compactActivePillTabClassName : compactPillTabClassName} shrink-0 whitespace-nowrap`}
            onClick={() => update({ filter: id })}
          >
            {icon}
            {name}
          </button>
        ))}
      </div>
      <IconButton
        aria-label={labels.configure}
        size="compact"
        className="rounded-full text-[#aebac8] hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-[#f0c38e]"
        onClick={() => setIsSettingsOpen(true)}
      >
        <Settings2 aria-hidden="true" className="size-4" />
      </IconButton>
      {isSettingsOpen ? (
        <AreaSettingsDialog onClose={() => setIsSettingsOpen(false)} />
      ) : null}
    </div>
  );
}
