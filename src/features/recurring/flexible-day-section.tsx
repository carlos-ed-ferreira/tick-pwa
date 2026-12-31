'use client';

import {
  groupFlexibleOccurrences,
  type FlexibleOccurrence,
} from '@/lib/domain';
import { useAppContext } from '@/providers';
import { FlexibleRow } from './flexible-row';
import { RoutineGroup } from './routine-group';
import type { RoutineCategoryMap } from './routine-row-shell';

export function FlexibleDaySection({
  categoryTagMap,
  occurrences,
}: {
  categoryTagMap: RoutineCategoryMap;
  occurrences: FlexibleOccurrence[];
}) {
  const labels = useAppContext().dictionary.routines;
  const { groups, single } = groupFlexibleOccurrences(occurrences);

  return (
    <section aria-label={labels.sectionTitle} className="grid gap-2 pt-2">
      <h2 className="px-1 text-sm font-semibold text-[#fff9f2]">
        {labels.sectionTitle}
      </h2>
      {single.length > 0 ? (
        <div className="grid gap-1">
          {single.map((occurrence) => (
            <FlexibleRow
              key={occurrence.id}
              categoryTagMap={categoryTagMap}
              occurrence={occurrence}
            />
          ))}
        </div>
      ) : null}
      {groups.map((group) => (
        <RoutineGroup
          key={group.name}
          categoryTagMap={categoryTagMap}
          defaultOpen
          id={`execute:${group.name}`}
          name={group.name}
          occurrences={group.occurrences}
        />
      ))}
    </section>
  );
}
