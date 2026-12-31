import type { AreaNameLookup } from '@/lib/domain';
import { getDictionary } from './dictionaries';
import { SUPPORTED_LOCALES } from './locales';

export const builtinAreaNames: readonly AreaNameLookup[] =
  SUPPORTED_LOCALES.map((locale) => {
    const { personal, studies, work } = getDictionary(locale).areas;

    return { personal, studies, work };
  });
