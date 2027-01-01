import { createId, createSortRankBetween } from '@/lib/domain';

export interface TreeInput<TInput> {
  children?: TInput[];
}

export interface PlacedInput<TInput> {
  id: string;
  input: TInput;
  parentId: string | null;
  sortRank: string;
}

export function placeTreeInputs<TInput extends TreeInput<TInput>>(
  inputs: readonly TInput[],
  parentId: string | null,
  lastSiblingRank: string | null,
): PlacedInput<TInput>[] {
  let previousRank = lastSiblingRank;

  return inputs.flatMap((input) => {
    const id = createId();

    previousRank = createSortRankBetween(previousRank, null);

    return [
      { id, input, parentId, sortRank: previousRank },
      ...placeTreeInputs(input.children ?? [], id, null),
    ];
  });
}
