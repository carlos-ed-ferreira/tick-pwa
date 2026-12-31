'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, type ReactNode } from 'react';
import { AreaIcon, useAreaName, useAreas } from '@/features/areas';
import { useCategoryTags } from '@/features/categories';
import { readRoutineData } from '@/lib/db';
import {
  ALL_AREAS_FILTER,
  buildDayOverview,
  groupFlexibleOccurrences,
  UNASSIGNED_AREA_FILTER,
  type Area,
  type DayOverview,
  type LocalDateString,
} from '@/lib/domain';
import { useAppContext } from '@/providers';
import { FixedRow } from './fixed-row';
import { FlexibleRow } from './flexible-row';
import { RoutineGroup } from './routine-group';
import type { RoutineCategoryMap } from './routine-row-shell';
import { useTodayKey } from './use-today-key';

type DayOccurrences = Pick<DayOverview, 'fixed' | 'flexible'>;

const headingClassName =
  'flex items-center gap-1.5 px-1 text-xs font-medium text-[#aebac8]';

function hasOccurrences({ fixed, flexible }: DayOccurrences): boolean {
  return fixed.length + flexible.length > 0;
}

function useRoutineCategories(): RoutineCategoryMap {
  const categoryTags = useCategoryTags(useAppContext().scope, 'recurrence');

  return useMemo(
    () => new Map(categoryTags.map((tag) => [tag.id, tag])),
    [categoryTags],
  );
}

function RoutineSection({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section aria-label={title} className="grid gap-1.5">
      <h3 className={headingClassName}>{title}</h3>
      <div className="grid gap-1">{children}</div>
    </section>
  );
}

function OccurrenceGroups({
  categoryTagMap,
  id,
  isOpen,
  occurrences,
}: {
  categoryTagMap: RoutineCategoryMap;
  id: string;
  isOpen: boolean;
  occurrences: DayOccurrences;
}) {
  return groupFlexibleOccurrences(occurrences.flexible).groups.map((group) => (
    <RoutineGroup
      key={group.name}
      categoryTagMap={categoryTagMap}
      defaultOpen={isOpen}
      id={`${id}:${group.name}`}
      name={group.name}
      occurrences={group.occurrences}
    />
  ));
}

function AreaBlock({
  area,
  categoryTagMap,
  occurrences,
}: {
  area: Area | null;
  categoryTagMap: RoutineCategoryMap;
  occurrences: DayOccurrences;
}) {
  const name = useAreaName()(area);
  const { single } = groupFlexibleOccurrences(occurrences.flexible);

  return (
    <section aria-label={name} className="grid gap-1.5">
      <h3 className={headingClassName}>
        <AreaIcon area={area} className="size-3.5" />
        {name}
      </h3>
      <OccurrenceGroups
        categoryTagMap={categoryTagMap}
        id={ALL_AREAS_FILTER}
        isOpen={false}
        occurrences={occurrences}
      />
      <div className="grid gap-1">
        {single.map((occurrence) => (
          <FlexibleRow
            key={occurrence.id}
            categoryTagMap={categoryTagMap}
            occurrence={occurrence}
          />
        ))}
        {occurrences.fixed.map((occurrence) => (
          <FixedRow
            key={occurrence.recurrence.id}
            categoryTagMap={categoryTagMap}
            occurrence={occurrence}
          />
        ))}
      </div>
    </section>
  );
}

function SelectedAreaRoutines({
  categoryTagMap,
  occurrences,
}: {
  categoryTagMap: RoutineCategoryMap;
  occurrences: DayOccurrences;
}) {
  const { dictionary } = useAppContext();
  const { filter } = useAreas();
  const { single } = groupFlexibleOccurrences(occurrences.flexible);

  return (
    <>
      <OccurrenceGroups
        categoryTagMap={categoryTagMap}
        id={filter}
        isOpen
        occurrences={occurrences}
      />
      {single.length > 0 ? (
        <RoutineSection title={dictionary.routines.sectionTitle}>
          {single.map((occurrence) => (
            <FlexibleRow
              key={occurrence.id}
              categoryTagMap={categoryTagMap}
              occurrence={occurrence}
            />
          ))}
        </RoutineSection>
      ) : null}
      {occurrences.fixed.length > 0 ? (
        <RoutineSection title={dictionary.navigation.recurring}>
          {occurrences.fixed.map((occurrence) => (
            <FixedRow
              key={occurrence.recurrence.id}
              categoryTagMap={categoryTagMap}
              occurrence={occurrence}
            />
          ))}
        </RoutineSection>
      ) : null}
    </>
  );
}

export function DayRoutines({
  date,
  emptyLabel,
  showsAvailable = false,
}: {
  date: LocalDateString;
  emptyLabel?: string;
  showsAvailable?: boolean;
}) {
  const { scope, timezonePreference } = useAppContext();
  const { areas, enabled, filter } = useAreas();
  const today = useTodayKey(timezonePreference.timezone);
  const categoryTagMap = useRoutineCategories();
  const routines = useLiveQuery(
    async () => (scope ? readRoutineData(scope, date) : null),
    [scope?.id, date],
  );

  if (!routines) {
    return null;
  }

  const isConsolidated = filter === ALL_AREAS_FILTER;
  const read = (areaFilter: string) =>
    buildDayOverview({
      areas,
      date,
      filter: areaFilter,
      includeAvailable: showsAvailable && !isConsolidated,
      items: [],
      routines,
      today,
    });
  const blocks = isConsolidated
    ? [...enabled, null]
        .map((area) => ({
          area,
          occurrences: read(area?.id ?? UNASSIGNED_AREA_FILTER),
        }))
        .filter(({ occurrences }) => hasOccurrences(occurrences))
    : [];
  const selected = isConsolidated ? null : read(filter);

  if (blocks.length === 0 && !(selected && hasOccurrences(selected))) {
    return emptyLabel ? (
      <p className="px-1 text-sm text-[#aebac8]">{emptyLabel}</p>
    ) : null;
  }

  return selected ? (
    <SelectedAreaRoutines
      categoryTagMap={categoryTagMap}
      occurrences={selected}
    />
  ) : (
    blocks.map(({ area, occurrences }) => (
      <AreaBlock
        key={area?.id ?? UNASSIGNED_AREA_FILTER}
        area={area}
        categoryTagMap={categoryTagMap}
        occurrences={occurrences}
      />
    ))
  );
}
