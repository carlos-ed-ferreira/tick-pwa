'use client';

import { Bold, Star, Tag } from 'lucide-react';
import { TaskTreeClearCategoryIcon } from '@/components/app';
import { filledMediumPillControlClassName } from '@/components/ui';
import { AreaPickMenu, useAreas } from '@/features/areas';
import {
  CategoryAreaScope,
  CategoryAssignmentMenu,
  CategoryManagerAction,
  useCategoryTags,
} from '@/features/categories';
import { isCategoryAllowedInArea } from '@/lib/domain';
import { useAppContext } from '@/providers';
import { RecurringTogglePill } from './recurring-toggle-pill';

export interface EditorFormat {
  areaId: string | null;
  bold: boolean;
  categoryTagId: string | null;
  priority: boolean;
}

export function EditorAreaField({
  format,
  onChange,
}: {
  format: EditorFormat;
  onChange: (change: Partial<EditorFormat>) => void;
}) {
  const { dictionary, scope } = useAppContext();
  const { enabled } = useAreas();
  const category = useCategoryTags(scope, 'recurrence').find(
    (tag) => tag.id === format.categoryTagId,
  );

  return enabled.length > 0 ? (
    <div className="flex items-center gap-2 text-sm text-[#aebac8]">
      <span>{dictionary.areas.label}</span>
      <AreaPickMenu
        areaId={format.areaId}
        label={dictionary.areas.label}
        onSelect={(areaId) =>
          onChange({
            areaId,
            categoryTagId:
              category && isCategoryAllowedInArea(category, areaId)
                ? category.id
                : null,
          })
        }
      />
    </div>
  ) : null;
}

function EditorCategory({
  format,
  onChange,
}: {
  format: EditorFormat;
  onChange: (change: Partial<EditorFormat>) => void;
}) {
  const { dictionary, scope } = useAppContext();
  const selectedCategory = useCategoryTags(scope, 'recurrence').find(
    (tag) => tag.id === format.categoryTagId,
  );

  return (
    <CategoryAreaScope areaId={format.areaId}>
      <CategoryAssignmentMenu
        assignLabel={
          selectedCategory
            ? `${dictionary.dayEditor.assignCategory}: ${selectedCategory.name}`
            : dictionary.dayEditor.assignCategory
        }
        clearLabel={dictionary.dayEditor.clearCategory}
        renderTriggerContent={({ selectedCategory: current }) =>
          current ? (
            <>
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: current.colorHex }}
              />
              <span className="max-w-40 truncate">{current.name}</span>
            </>
          ) : (
            <>
              <Tag aria-hidden="true" className="size-4" />
              {dictionary.recurring.categoryField}
            </>
          )
        }
        selectedCategoryTagId={format.categoryTagId}
        surface="recurrence"
        showClearButton={false}
        tooltip={dictionary.dayEditor.assignCategory}
        triggerClassName={filledMediumPillControlClassName}
        onAssign={(categoryTagId) => onChange({ categoryTagId })}
      />
      {selectedCategory ? (
        <button
          type="button"
          className={filledMediumPillControlClassName}
          onClick={() => onChange({ categoryTagId: null })}
        >
          <TaskTreeClearCategoryIcon className="size-4" />
          {dictionary.dayEditor.clearCategory}
        </button>
      ) : null}
      <CategoryManagerAction
        className={filledMediumPillControlClassName}
        surface="recurrence"
        title={dictionary.recurring.categoriesTitle}
      />
    </CategoryAreaScope>
  );
}

export function EditorFormatRow({
  format,
  onChange,
}: {
  format: EditorFormat;
  onChange: (change: Partial<EditorFormat>) => void;
}) {
  const { dictionary } = useAppContext();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <RecurringTogglePill
        active={format.bold}
        label={dictionary.recurring.bold}
        onToggle={() => onChange({ bold: !format.bold })}
      >
        <Bold aria-hidden="true" className="size-3.5" />
      </RecurringTogglePill>
      <RecurringTogglePill
        active={format.priority}
        label={dictionary.recurring.priority}
        onToggle={() => onChange({ priority: !format.priority })}
      >
        <Star aria-hidden="true" className="size-3.5" />
      </RecurringTogglePill>
      <EditorCategory format={format} onChange={onChange} />
    </div>
  );
}
