'use client';

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { Dialog, IconButton, Input, toast } from '@/components/ui';
import {
  AreaIcon,
  AreaPickMenu,
  useAreaName,
  useAreas,
} from '@/features/areas';
import { useDebouncedInlineEdit } from '@/hooks/use-debounced-inline-edit';
import type { Area, CategoryTag, CategoryTagSurface } from '@/lib/domain';
import {
  assignCategoryTagArea,
  createCategoryTag,
  reorderCategoryTag,
  softDeleteCategoryTag,
  updateCategoryTag,
} from '@/lib/db';
import { useAppContext } from '@/providers';
import { useCategoryTags } from './use-category-tags';

function normalizeCategoryDraftName(name: string): string {
  return name.normalize('NFC');
}

export function canUseOwnName(surface: CategoryTagSurface): boolean {
  return surface === 'goal_group' || surface === 'goal';
}

function isAreaSurface(surface: CategoryTagSurface): boolean {
  return surface === 'checklist_item' || surface === 'recurrence';
}

function useCategoryGroups(
  categoryTags: CategoryTag[],
): { area: Area | null; tags: CategoryTag[] }[] {
  const { areas } = useAreas();
  const knownIds = new Set(areas.map((area) => area.id));

  return [null, ...areas]
    .map((area) => ({
      area,
      tags: categoryTags.filter((tag) =>
        area ? tag.areaId === area.id : !knownIds.has(tag.areaId ?? ''),
      ),
    }))
    .filter((group) => group.tags.length > 0);
}

function CategoryGroupHeading({ area }: { area: Area | null }) {
  const labels = useAppContext().dictionary.areas;
  const getName = useAreaName();

  return (
    <h4 className="flex min-w-0 items-center gap-2 px-1 text-sm font-semibold text-[#cbd5e0]">
      {area ? <AreaIcon area={area} className="size-4 text-[#8fa0b3]" /> : null}
      <span className="truncate">
        {area ? getName(area) : labels.everyArea}
      </span>
    </h4>
  );
}

export function CategoryManager({
  label,
  surface,
}: {
  label?: string;
  surface: CategoryTagSurface;
}) {
  const { dictionary, scope } = useAppContext();
  const categoryTags = useCategoryTags(scope, surface).filter(
    (tag) => !tag.useOwnName,
  );

  const { areaId } = useAreas();
  const groups = useCategoryGroups(categoryTags);
  const hasHeadings = groups.some((group) => group.area !== null);

  async function addCategory() {
    if (!scope) {
      return;
    }

    await createCategoryTag({
      areaId: isAreaSurface(surface) ? areaId : null,
      scope,
      surface,
      name: dictionary.dayEditor.newCategory,
      colorHex: '#71717a',
    });
  }

  return (
    <section className="flex w-full flex-col">
      <div className="flex items-center justify-between gap-2">
        {label ? (
          <h3 className="min-w-0 truncate px-1 text-sm font-semibold uppercase tracking-[0.18em] text-[#cbd5e0]">
            {label}
          </h3>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#f0c38e]/14 px-3 py-1.5 text-sm font-medium text-[#f7d7ad] shadow-sm transition hover:-translate-y-0.5 hover:bg-[#f0c38e]/22 hover:text-[#fff9f2] hover:shadow-md active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c38e]"
          onClick={() => void addCategory()}
        >
          <Plus aria-hidden="true" className="size-3.5" />
          {dictionary.dayEditor.addCategory}
        </button>
      </div>

      {groups.map(({ area, tags }) => (
        <div key={area?.id ?? 'all'} className="mt-3 grid gap-2">
          {hasHeadings ? <CategoryGroupHeading area={area} /> : null}
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {tags.map((tag, index) => (
              <CategoryManagerRow
                key={tag.id}
                isFirst={index === 0}
                isLast={index === tags.length - 1}
                tag={tag}
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

export function CategoryManagerDialog({
  open,
  onClose,
  surface,
  title,
}: {
  open: boolean;
  onClose: () => void;
  surface: CategoryTagSurface;
  title: string;
}) {
  const { dictionary } = useAppContext();
  const isGoalSurface = surface === 'goal';

  return (
    <Dialog
      closeLabel={dictionary.actions.cancel}
      open={open}
      title={title}
      onClose={onClose}
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {isGoalSurface ? (
          <div className="grid gap-6">
            <CategoryManager
              label={dictionary.goals.groupCategories}
              surface="goal_group"
            />
            <CategoryManager
              label={dictionary.goals.goalCategories}
              surface="goal"
            />
            <CategoryManager
              label={dictionary.goals.itemCategories}
              surface="goal_step"
            />
          </div>
        ) : (
          <CategoryManager surface={surface} />
        )}
      </div>
    </Dialog>
  );
}

function CategoryManagerRow({
  isFirst,
  isLast,
  tag,
}: {
  isFirst: boolean;
  isLast: boolean;
  tag: CategoryTag;
}) {
  const { dictionary, scope } = useAppContext();
  const [isComposing, setIsComposing] = useState(false);
  const {
    flush: flushName,
    reset: resetName,
    setText: setDraftName,
    text: draftName,
  } = useDebouncedInlineEdit({
    enabled: Boolean(scope) && !isComposing,
    onSave: async (nextName) => {
      if (!scope) {
        return;
      }

      const normalizedName = normalizeCategoryDraftName(nextName).trim();

      if (!normalizedName || normalizedName === tag.name) {
        return;
      }

      await updateCategoryTag({
        scope,
        categoryTagId: tag.id,
        name: normalizedName,
      });
    },
    value: tag.name,
  });

  function commitName() {
    const normalizedName = normalizeCategoryDraftName(draftName).trim();

    if (!normalizedName) {
      resetName();
      return;
    }

    setDraftName(normalizedName);
    void flushName();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      resetName();
      event.currentTarget.blur();
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-white/[0.035] px-3 py-3 text-sm transition hover:bg-white/[0.055]">
      <label className="relative block size-8 shrink-0 rounded-full bg-white/8 p-1 shadow-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#f0c38e]">
        <input
          aria-label={`${dictionary.dayEditor.assignCategory}: ${tag.name}`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          type="color"
          value={tag.colorHex}
          onChange={(event) => {
            if (scope) {
              void (async () => {
                await updateCategoryTag({
                  scope,
                  categoryTagId: tag.id,
                  colorHex: event.target.value,
                });
              })();
            }
          }}
        />
        <span
          aria-hidden="true"
          className="block size-full rounded-full inset-ring-hairline inset-ring-white/30 shadow-[0_6px_14px_rgba(5,8,13,0.24)]"
          style={{ backgroundColor: tag.colorHex }}
        />
      </label>

      <Input
        aria-label={dictionary.dayEditor.categoryNamePlaceholder}
        className="min-w-0 rounded-xl inset-ring-hairline inset-ring-transparent bg-transparent px-2 py-2 text-[#fff9f2] outline-none transition placeholder:text-[#7b8da0] focus:inset-ring-[#f0c38e]/30 focus:bg-white/[0.055] focus:shadow-sm"
        placeholder={dictionary.dayEditor.categoryNamePlaceholder}
        value={draftName}
        onBlur={commitName}
        onChange={(event) => {
          const nextValue = event.target.value;

          setDraftName(
            isComposing ? nextValue : normalizeCategoryDraftName(nextValue),
          );
        }}
        onCompositionEnd={(event) => {
          setIsComposing(false);
          setDraftName(normalizeCategoryDraftName(event.currentTarget.value));
        }}
        onCompositionStart={() => setIsComposing(true)}
        onKeyDown={handleKeyDown}
      />

      <CategoryRowActions isFirst={isFirst} isLast={isLast} tag={tag} />
    </div>
  );
}

function CategoryAreaMark({ tag }: { tag: CategoryTag }) {
  const { dictionary, scope } = useAppContext();
  const labels = dictionary.areas;

  if (!scope || !isAreaSurface(tag.surface)) {
    return null;
  }

  return (
    <AreaPickMenu
      areaId={tag.areaId ?? null}
      emptyLabel={labels.everyArea}
      label={labels.categoryArea.replace('{name}', tag.name)}
      variant="mark"
      onSelect={(areaId) =>
        void assignCategoryTagArea({
          areaId,
          categoryTagId: tag.id,
          scope,
        }).catch(() => toast.error(labels.saveFailed))
      }
    />
  );
}

function CategoryRowActions({
  isFirst,
  isLast,
  tag,
}: {
  isFirst: boolean;
  isLast: boolean;
  tag: CategoryTag;
}) {
  const { dictionary, scope } = useAppContext();
  const quietClassName =
    'rounded-full text-[#aebac8] hover:bg-white/[0.08] hover:text-[#fff9f2] focus-visible:outline-[#f0c38e]';

  if (!scope) {
    return null;
  }

  const move = (direction: 'down' | 'up') =>
    void reorderCategoryTag({ scope, categoryTagId: tag.id, direction });

  return (
    <div className="flex items-center justify-end gap-0.5">
      <CategoryAreaMark tag={tag} />
      <IconButton
        aria-label={dictionary.dayEditor.moveCategoryUp}
        size="compact"
        className={quietClassName}
        disabled={isFirst}
        onClick={() => move('up')}
      >
        <ArrowUp aria-hidden="true" className="size-4" />
      </IconButton>
      <IconButton
        aria-label={dictionary.dayEditor.moveCategoryDown}
        size="compact"
        className={quietClassName}
        disabled={isLast}
        onClick={() => move('down')}
      >
        <ArrowDown aria-hidden="true" className="size-4" />
      </IconButton>
      <IconButton
        aria-label={dictionary.dayEditor.deleteCategory}
        size="compact"
        className="rounded-full text-[#aebac8] hover:bg-rose-400/[0.12] hover:text-rose-100 focus-visible:outline-[#f0c38e]"
        onClick={() =>
          void softDeleteCategoryTag({ scope, categoryTagId: tag.id })
        }
      >
        <Trash2 aria-hidden="true" className="size-4" />
      </IconButton>
    </div>
  );
}
