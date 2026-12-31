'use client';

import {
  BriefcaseBusiness,
  CircleDashed,
  GraduationCap,
  Shapes,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { getAreaName, type Area, type BuiltinAreaKey } from '@/lib/domain';
import { useAppContext } from '@/providers';

const builtinIcons: Record<BuiltinAreaKey, LucideIcon> = {
  personal: UserRound,
  studies: GraduationCap,
  work: BriefcaseBusiness,
};

export function AreaIcon({
  area,
  className = 'size-4',
}: {
  area: Area | null;
  className?: string;
}) {
  const Icon = area
    ? area.builtinKey
      ? builtinIcons[area.builtinKey]
      : Shapes
    : CircleDashed;

  return <Icon aria-hidden="true" className={`shrink-0 ${className}`} />;
}

export function useAreaName(): (area: Area | null) => string {
  const labels = useAppContext().dictionary.areas;

  return (area) => (area ? getAreaName(area, labels) : labels.unassigned);
}
