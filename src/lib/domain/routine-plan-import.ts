import {
  getAreaName,
  getAreaNameKey,
  getEnabledAreas,
  resolveMemberArea,
  type AreaNameLookup,
} from './area';
import { createId } from './id';
import {
  MAX_PLAN_ALTERNATIVES,
  MAX_ALTERNATIVE_COMPONENTS,
  isValidRecurrenceTiming,
  normalizeFlexiblePlan,
  validateFlexiblePlan,
} from './recurrence-plan';
import {
  normalizeMeasureUnit,
  validateRecurrenceMeasure,
} from './recurrence-quantity';
import { createSortRankBetween } from './sort-rank';
import type {
  Area,
  CategoryTag,
  FlexibleRecurrencePlan,
  Recurrence,
  RecurrenceAlternative,
  RecurrenceChild,
  RecurrenceMeasure,
  RecurrenceTiming,
  RecurrenceWeekday,
} from './types';

export const ROUTINE_PLAN_TYPE = 'tick.routine-plan';
export const ROUTINE_PLAN_VERSION = 1;
export const MAX_IMPORT_ROUTINES = 50;

const MAX_COMPONENT_DEPTH = 3;
const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export type RoutineImportErrorCode =
  | 'invalidJson'
  | 'invalidRoot'
  | 'taskPayload'
  | 'unsupportedVersion'
  | 'limitExceeded'
  | 'emptyPayload'
  | 'invalidRoutine'
  | 'requireName'
  | 'invalidArea'
  | 'invalidCategory'
  | 'invalidColor'
  | 'invalidFrequency'
  | 'invalidWeekdays'
  | 'invalidTiming'
  | 'invalidOrder'
  | 'invalidLabel'
  | 'invalidAlternatives'
  | 'invalidComponents'
  | 'invalidMeasure'
  | 'invalidPlan';

export interface RoutineImportError {
  code: RoutineImportErrorCode;
  path: string;
}

export interface ImportedRoutineCategory {
  name: string;
  colorHex: string;
}

export interface ImportedRoutine {
  name: string;
  areaName: string | null;
  category: ImportedRoutineCategory | null;
  measure: RecurrenceMeasure | null;
  children: RecurrenceChild[];
  plan: FlexibleRecurrencePlan;
}

export interface RoutinePlanImport {
  areaName: string | null;
  routines: ImportedRoutine[];
}

export type RoutineImportParseResult =
  | { ok: true; plan: RoutinePlanImport }
  | { ok: false; errors: RoutineImportError[] };

type UnknownRecord = Record<string, unknown>;
type Report = (code: RoutineImportErrorCode, path: string) => void;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAbsent(value: unknown): value is null | undefined {
  return value === undefined || value === null;
}

function readOptionalText(value: unknown, report: () => void): string | null {
  if (isAbsent(value)) {
    return null;
  }

  const text = typeof value === 'string' ? value.trim() : '';

  if (!text) {
    report();
    return null;
  }

  return text;
}

function readName(value: unknown, path: string, report: Report): string {
  const name = typeof value === 'string' ? value.trim() : '';

  if (!name) {
    report('requireName', `${path}.name`);
  }

  return name;
}

function readMeasure(
  value: UnknownRecord,
  path: string,
  report: Report,
): RecurrenceMeasure | null {
  if (isAbsent(value.quantity) && isAbsent(value.unit)) {
    return null;
  }

  const measure =
    typeof value.quantity === 'number' && typeof value.unit === 'string'
      ? { target: value.quantity, unit: normalizeMeasureUnit(value.unit) }
      : null;

  if (!measure || validateRecurrenceMeasure(measure) !== null) {
    report('invalidMeasure', `${path}.quantity`);
    return null;
  }

  return measure;
}

function readTiming(
  value: unknown,
  path: string,
  report: Report,
): RecurrenceTiming {
  if (isAbsent(value)) {
    return { kind: 'none' };
  }

  const candidate = isRecord(value) ? toTiming(value) : null;

  if (!candidate || !isValidRecurrenceTiming(candidate)) {
    report('invalidTiming', path);
    return { kind: 'none' };
  }

  return candidate;
}

function toTiming(value: UnknownRecord): RecurrenceTiming | null {
  const kinds = [
    value.time !== undefined,
    value.period !== undefined,
    value.start !== undefined || value.end !== undefined,
  ];

  if (kinds.filter(Boolean).length !== 1) {
    return null;
  }

  if (kinds[0]) {
    return { kind: 'exact', time: value.time as string };
  }

  return kinds[1]
    ? { kind: 'period', period: value.period as never }
    : {
        kind: 'interval',
        start: value.start as string,
        end: value.end as string,
      };
}

function readWeekdays(
  value: unknown,
  path: string,
  report: Report,
): RecurrenceWeekday[] {
  if (isAbsent(value)) {
    return [];
  }

  const weekdays = Array.isArray(value)
    ? value.map((entry) => weekdayKeys.indexOf(entry as string))
    : [-1];

  if (weekdays.includes(-1)) {
    report('invalidWeekdays', path);
    return [];
  }

  return weekdays as RecurrenceWeekday[];
}

function readComponents({
  depth = 1,
  parentId = null,
  path,
  report,
  value,
}: {
  depth?: number;
  parentId?: string | null;
  path: string;
  report: Report;
  value: unknown;
}): RecurrenceChild[] {
  if (isAbsent(value)) {
    return [];
  }

  if (!Array.isArray(value) || depth > MAX_COMPONENT_DEPTH) {
    report('invalidComponents', path);
    return [];
  }

  let previousRank: string | null = null;

  return value
    .slice(0, MAX_ALTERNATIVE_COMPONENTS + 1)
    .flatMap((entry, index): RecurrenceChild[] => {
      const entryPath = `${path}[${index}]`;

      if (!isRecord(entry)) {
        report('invalidComponents', entryPath);
        return [];
      }

      previousRank = createSortRankBetween(previousRank, null);

      const component: RecurrenceChild = {
        id: createId(),
        parentId,
        text: readName(entry.name, entryPath, report),
        bold: false,
        priority: false,
        sortRank: previousRank,
        measure: readMeasure(entry, entryPath, report),
      };
      const nested = readComponents({
        depth: depth + 1,
        parentId: component.id,
        path: `${entryPath}.components`,
        report,
        value: entry.components,
      });

      if (component.measure && nested.length > 0) {
        report('invalidMeasure', `${entryPath}.quantity`);
      }

      return [component, ...nested];
    });
}

function readAlternatives(
  value: unknown,
  path: string,
  report: Report,
): RecurrenceAlternative[] {
  if (isAbsent(value)) {
    return [];
  }

  if (!Array.isArray(value) || value.length > MAX_PLAN_ALTERNATIVES) {
    report('invalidAlternatives', path);
    return [];
  }

  return value.flatMap((entry, index): RecurrenceAlternative[] => {
    const entryPath = `${path}[${index}]`;

    if (!isRecord(entry)) {
      report('invalidAlternatives', entryPath);
      return [];
    }

    return [
      {
        id: createId(),
        name: readName(entry.name, entryPath, report),
        measure: readMeasure(entry, entryPath, report),
        children: readComponents({
          path: `${entryPath}.components`,
          report,
          value: entry.components,
        }),
      },
    ];
  });
}

function readCategory(
  value: unknown,
  path: string,
  report: Report,
): ImportedRoutineCategory | null {
  if (isAbsent(value)) {
    return null;
  }

  const record = isRecord(value) ? value : {};
  const name = readOptionalText(record.name ?? '', () =>
    report('invalidCategory', path),
  );

  if (!name) {
    return null;
  }

  if (
    typeof record.color !== 'string' ||
    !/^#[\da-f]{6}$/iu.test(record.color)
  ) {
    report('invalidColor', `${path}.color`);
    return null;
  }

  return { colorHex: record.color.toLowerCase(), name };
}

function readFrequency(value: unknown, path: string, report: Report): number {
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 7) {
    report('invalidFrequency', path);
    return 1;
  }

  return Number(value);
}

function readPlan(
  value: UnknownRecord,
  path: string,
  report: Report,
): FlexibleRecurrencePlan {
  const order = value.alternativeOrder ?? 'first';

  if (order !== 'first' && order !== 'rotate') {
    report('invalidOrder', `${path}.alternativeOrder`);
  }

  return normalizeFlexiblePlan({
    kind: 'flexible',
    timesPerWeek: readFrequency(
      value.timesPerWeek,
      `${path}.timesPerWeek`,
      report,
    ),
    preferredWeekdays: readWeekdays(
      value.preferredDays,
      `${path}.preferredDays`,
      report,
    ),
    timing: readTiming(value.when, `${path}.when`, report),
    alternatives: readAlternatives(
      value.alternatives,
      `${path}.alternatives`,
      report,
    ),
    alternativeOrder: order === 'rotate' ? 'rotate' : 'first',
    groupName: readOptionalText(value.group, () =>
      report('invalidLabel', `${path}.group`),
    ),
    countLabel: readOptionalText(value.countLabel, () =>
      report('invalidLabel', `${path}.countLabel`),
    ),
  });
}

function readRoutine(
  value: unknown,
  path: string,
  errors: RoutineImportError[],
): ImportedRoutine | null {
  const report: Report = (code, errorPath) =>
    errors.push({ code, path: errorPath });

  if (!isRecord(value)) {
    report('invalidRoutine', path);
    return null;
  }

  const errorCount = errors.length;
  const measure = readMeasure(value, path, report);
  const children = readComponents({
    path: `${path}.components`,
    report,
    value: value.components,
  });
  const routine: ImportedRoutine = {
    name: readName(value.name, path, report),
    areaName: readOptionalText(value.area, () =>
      report('invalidArea', `${path}.area`),
    ),
    category: readCategory(value.category, `${path}.category`, report),
    measure,
    children,
    plan: readPlan(value, path, report),
  };

  if (
    children.length > MAX_ALTERNATIVE_COMPONENTS ||
    (measure && children.length > 0)
  ) {
    report('invalidComponents', `${path}.components`);
  }

  if (
    errors.length === errorCount &&
    validateFlexiblePlan(routine.plan) !== null
  ) {
    report('invalidPlan', path);
  }

  return routine;
}

function parseJson(rawJson: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(rawJson) };
  } catch {
    return null;
  }
}

function findRootError(payload: unknown): RoutineImportError | null {
  if (Array.isArray(payload) || (isRecord(payload) && payload.days)) {
    return { code: 'taskPayload', path: '' };
  }

  if (!isRecord(payload) || payload.type !== ROUTINE_PLAN_TYPE) {
    return { code: 'invalidRoot', path: 'type' };
  }

  if (payload.version !== ROUTINE_PLAN_VERSION) {
    return { code: 'unsupportedVersion', path: 'version' };
  }

  if (!Array.isArray(payload.routines)) {
    return { code: 'invalidRoot', path: 'routines' };
  }

  if (payload.routines.length === 0) {
    return { code: 'emptyPayload', path: 'routines' };
  }

  return payload.routines.length > MAX_IMPORT_ROUTINES
    ? { code: 'limitExceeded', path: 'routines' }
    : null;
}

export function parseRoutinePlanPayload(
  rawJson: string,
): RoutineImportParseResult {
  const parsed = parseJson(rawJson);

  if (!parsed) {
    return { ok: false, errors: [{ code: 'invalidJson', path: '' }] };
  }

  const rootError = findRootError(parsed.value);

  if (rootError) {
    return { ok: false, errors: [rootError] };
  }

  const payload = parsed.value as UnknownRecord & { routines: unknown[] };
  const errors: RoutineImportError[] = [];
  const areaName = readOptionalText(payload.area, () =>
    errors.push({ code: 'invalidArea', path: 'area' }),
  );
  const routines = payload.routines.flatMap(
    (entry, index) => readRoutine(entry, `routines[${index}]`, errors) ?? [],
  );

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, plan: { areaName, routines } };
}

export interface RoutineImportPreviewItem {
  routine: ImportedRoutine;
  areaId: string | null;
  unresolvedAreaName: string | null;
  existingCategoryTagId: string | null;
  createsCategory: boolean;
  isDuplicate: boolean;
}

export function getImportCategoryKey(name: string): string {
  return name.normalize('NFC').trim().toLocaleUpperCase();
}

export function findImportCategoryTag(
  categoryTags: readonly CategoryTag[],
  name: string,
  areaId: string | null,
): CategoryTag | null {
  const key = getImportCategoryKey(name);
  const matches = categoryTags.filter(
    (tag) =>
      tag.deletedAt === null &&
      !tag.useOwnName &&
      getImportCategoryKey(tag.name) === key,
  );

  return (
    matches.find((tag) => (tag.areaId ?? null) === areaId) ??
    matches.find((tag) => !tag.areaId) ??
    null
  );
}

export function findAreaByName(
  areas: readonly Area[],
  name: string,
  builtinNames: readonly AreaNameLookup[],
): Area | null {
  const key = getAreaNameKey(name);

  return (
    areas.find((area) =>
      [
        area.builtinKey ?? '',
        ...builtinNames.map((names) => getAreaName(area, names)),
      ].some((candidate) => getAreaNameKey(candidate) === key),
    ) ?? null
  );
}

export function resolveImportArea({
  areas,
  builtinNames,
  destinationAreaId,
  name,
}: {
  areas: readonly Area[];
  builtinNames: readonly AreaNameLookup[];
  destinationAreaId: string | null;
  name: string | null;
}): { areaId: string | null; unresolvedAreaName: string | null } {
  const enabledAreas = getEnabledAreas(areas);
  const named = name ? findAreaByName(enabledAreas, name, builtinNames) : null;

  return {
    areaId:
      named?.id ??
      resolveMemberArea(enabledAreas, destinationAreaId)?.id ??
      null,
    unresolvedAreaName: name && !named ? name : null,
  };
}

export function previewRoutinePlanImport({
  areas,
  builtinNames,
  categoryTags,
  destinationAreaId,
  plan,
  recurrences,
}: {
  areas: readonly Area[];
  builtinNames: readonly AreaNameLookup[];
  categoryTags: readonly CategoryTag[];
  destinationAreaId: string | null;
  plan: RoutinePlanImport;
  recurrences: readonly Recurrence[];
}): RoutineImportPreviewItem[] {
  return plan.routines.map((routine) => {
    const { areaId, unresolvedAreaName } = resolveImportArea({
      areas,
      builtinNames,
      destinationAreaId,
      name: routine.areaName ?? plan.areaName,
    });
    const existingCategory = routine.category
      ? findImportCategoryTag(categoryTags, routine.category.name, areaId)
      : null;
    const nameKey = getAreaNameKey(routine.name);

    return {
      routine,
      areaId,
      unresolvedAreaName,
      existingCategoryTagId: existingCategory?.id ?? null,
      createsCategory: routine.category !== null && existingCategory === null,
      isDuplicate: recurrences.some(
        (recurrence) =>
          recurrence.deletedAt === null &&
          (recurrence.areaId ?? null) === areaId &&
          getAreaNameKey(recurrence.text) === nameKey,
      ),
    };
  });
}
