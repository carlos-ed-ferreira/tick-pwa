import {
  DAYS_IN_WEEK,
  getDateWeekday,
  getWeekDates,
  getWeekStart,
} from './calendar-date';
import {
  getContentAt,
  getLatestPlan,
  getPlanAt,
  isCalendarDate,
  toDayNumber,
} from './recurrence';
import { getTimingSortKey } from './recurrence-plan';
import { getItemMeasure, getQuantityOutcome } from './recurrence-quantity';
import type {
  FlexibleRecurrencePlan,
  LocalDateString,
  Recurrence,
  RecurrenceAdjustment,
  RecurrenceAlternative,
  RecurrenceContent,
  RecurrenceMeasure,
  RecurrenceQuantity,
  RecurrenceResponse,
  RecurrenceResponseStatus,
  RecurrenceTiming,
} from './types';

export type FlexibleOccurrenceState =
  | 'done'
  | 'partial'
  | 'not_done'
  | 'skipped'
  | 'pending'
  | 'scheduled'
  | 'open'
  | 'missed'
  | 'optional'
  | 'available';

export interface FlexibleWeekProgress {
  weekStart: LocalDateString;
  weekEnd: LocalDateString;
  target: number;
  done: number;
  partial: number;
  isMet: boolean;
  isReachable: boolean;
}

export interface FlexibleOccurrence {
  id: string;
  recurrence: Recurrence;
  plan: FlexibleRecurrencePlan;
  date: LocalDateString;
  plannedDate: LocalDateString;
  movedFrom: LocalDateString | null;
  adjustment: RecurrenceAdjustment | null;
  alternative: RecurrenceAlternative | null;
  suggestedAlternativeId: string | null;
  content: RecurrenceContent;
  timing: RecurrenceTiming;
  state: FlexibleOccurrenceState;
  response: RecurrenceResponse | null;
  childStatuses: Record<string, RecurrenceResponseStatus>;
  childQuantities: Record<string, RecurrenceQuantity>;
  week: FlexibleWeekProgress;
}

export type FlexibleMoveError = 'invalid_date' | 'past' | 'paused' | 'occupied';

interface FlexibleRecurrenceData {
  adjustments: readonly RecurrenceAdjustment[];
  recurrence: Recurrence;
  responses: readonly RecurrenceResponse[];
}

interface OccurrenceClaim {
  adjustment: RecurrenceAdjustment | null;
  plannedDate: LocalDateString;
}

export function isDailyPlan(plan: FlexibleRecurrencePlan): boolean {
  return plan.timesPerWeek === DAYS_IN_WEEK;
}

export function isPlannedDate(
  recurrence: Recurrence,
  date: LocalDateString,
): boolean {
  const plan = getPlanAt(recurrence.schedule, date);

  return (
    plan !== null &&
    (isDailyPlan(plan) || plan.preferredWeekdays.includes(getDateWeekday(date)))
  );
}

function getOwnAdjustments({
  adjustments,
  recurrence,
}: Pick<
  FlexibleRecurrenceData,
  'adjustments' | 'recurrence'
>): RecurrenceAdjustment[] {
  return adjustments
    .filter(
      (adjustment) =>
        adjustment.recurrenceId === recurrence.id &&
        adjustment.deletedAt === null,
    )
    .sort((left, right) => left.plannedDate.localeCompare(right.plannedDate));
}

function getRootResponses({
  recurrence,
  responses,
}: Pick<FlexibleRecurrenceData, 'recurrence' | 'responses'>) {
  return responses.filter(
    (response) =>
      response.recurrenceId === recurrence.id &&
      response.itemId === null &&
      response.deletedAt === null,
  );
}

function collectMoves(
  recurrence: Recurrence,
  adjustments: readonly RecurrenceAdjustment[],
): Map<LocalDateString, LocalDateString> {
  const moves = new Map<LocalDateString, LocalDateString>();

  for (const { movedTo, plannedDate } of adjustments) {
    if (
      movedTo &&
      movedTo !== plannedDate &&
      getPlanAt(recurrence.schedule, movedTo)
    ) {
      moves.set(plannedDate, movedTo);
    }
  }

  return moves;
}

function findCollidingMove(
  moves: ReadonlyMap<LocalDateString, LocalDateString>,
  staysOnDate: (date: LocalDateString) => boolean,
): LocalDateString | null {
  const occupiedDates = new Set<LocalDateString>();

  for (const [plannedDate, target] of moves) {
    if (occupiedDates.has(target) || staysOnDate(target)) {
      return plannedDate;
    }

    occupiedDates.add(target);
  }

  return null;
}

function resolveMoves(
  recurrence: Recurrence,
  adjustments: readonly RecurrenceAdjustment[],
): Map<LocalDateString, LocalDateString> {
  const moves = collectMoves(recurrence, adjustments);
  const anchoredDates = new Set(
    adjustments
      .filter((adjustment) => adjustment.extra || adjustment.movedTo)
      .map((adjustment) => adjustment.plannedDate),
  );
  const staysOnDate = (date: LocalDateString) =>
    !moves.has(date) &&
    (anchoredDates.has(date) || isPlannedDate(recurrence, date));
  let colliding = findCollidingMove(moves, staysOnDate);

  while (colliding) {
    moves.delete(colliding);
    colliding = findCollidingMove(moves, staysOnDate);
  }

  return moves;
}

function findAdjustment(
  adjustments: readonly RecurrenceAdjustment[],
  plannedDate: LocalDateString,
): RecurrenceAdjustment | null {
  return adjustments.find((entry) => entry.plannedDate === plannedDate) ?? null;
}

function isAnchored(adjustment: RecurrenceAdjustment | null): boolean {
  return Boolean(adjustment?.extra || adjustment?.movedTo);
}

function findClaim(
  recurrence: Recurrence,
  adjustments: readonly RecurrenceAdjustment[],
  date: LocalDateString,
): OccurrenceClaim | null {
  const moves = resolveMoves(recurrence, adjustments);
  const movedFrom = [...moves].find(([, target]) => target === date)?.[0];
  const plannedDate = movedFrom ?? date;
  const adjustment = findAdjustment(adjustments, plannedDate);

  if (movedFrom) {
    return { adjustment, plannedDate };
  }

  const stays =
    !moves.has(date) &&
    (isAnchored(adjustment) || isPlannedDate(recurrence, date));

  return stays && getPlanAt(recurrence.schedule, date)
    ? { adjustment, plannedDate }
    : null;
}

export function getSuggestedAlternative(
  plan: FlexibleRecurrencePlan,
  plannedDate: LocalDateString,
): RecurrenceAlternative | null {
  if (plan.alternatives.length === 0 || plan.alternativeOrder === 'first') {
    return plan.alternatives[0] ?? null;
  }

  const weekdays = isDailyPlan(plan)
    ? [0, 1, 2, 3, 4, 5, 6]
    : [...plan.preferredWeekdays].sort();
  const daysPerWeek = Math.max(weekdays.length, 1);
  const position = Math.max(weekdays.indexOf(getDateWeekday(plannedDate)), 0);
  const weekNumber = Math.floor(
    toDayNumber(getWeekStart(plannedDate)) / DAYS_IN_WEEK,
  );
  const count = plan.alternatives.length;
  const index = (weekNumber * daysPerWeek + position) % count;

  return plan.alternatives[(index + count) % count];
}

function isExecuted(response: RecurrenceResponse): boolean {
  return response.status === 'done';
}

function isPartial(response: RecurrenceResponse): boolean {
  return Boolean(
    response.quantity && getQuantityOutcome(response.quantity) === 'partial',
  );
}

export function getFlexibleWeekProgress({
  date,
  recurrence,
  responses,
  today,
}: Omit<FlexibleRecurrenceData, 'adjustments'> & {
  date: LocalDateString;
  today: LocalDateString;
}): FlexibleWeekProgress {
  const dates = getWeekDates(date);
  const weekResponses = new Map(
    getRootResponses({ recurrence, responses })
      .filter((response) => dates.includes(response.date))
      .map((response) => [response.date, response]),
  );
  const recorded = [...weekResponses.values()];
  const target = getPlanAt(recurrence.schedule, date)?.timesPerWeek ?? 0;
  const done = recorded.filter(isExecuted).length;
  const remaining = dates.filter(
    (day) =>
      day >= today &&
      !weekResponses.has(day) &&
      getPlanAt(recurrence.schedule, day) !== null,
  ).length;

  return {
    weekStart: dates[0],
    weekEnd: dates[DAYS_IN_WEEK - 1],
    target,
    done,
    partial: recorded.filter(isPartial).length,
    isMet: target > 0 && done >= target,
    isReachable: done + remaining >= target,
  };
}

function getRecordedState(
  response: RecurrenceResponse,
): FlexibleOccurrenceState {
  return isPartial(response) ? 'partial' : response.status;
}

function getUnrecordedState({
  claim,
  date,
  today,
  week,
}: {
  claim: OccurrenceClaim | null;
  date: LocalDateString;
  today: LocalDateString;
  week: FlexibleWeekProgress;
}): FlexibleOccurrenceState {
  if (claim?.adjustment?.skipped) {
    return 'skipped';
  }

  if (week.isMet) {
    return 'optional';
  }

  if (!claim) {
    return 'available';
  }

  if (date >= today) {
    return date === today ? 'pending' : 'scheduled';
  }

  return week.isReachable ? 'open' : 'missed';
}

function buildContent(
  recurrence: Recurrence,
  plannedDate: LocalDateString,
  alternative: RecurrenceAlternative | null,
): RecurrenceContent {
  const content = getContentAt(recurrence, plannedDate);

  return alternative
    ? {
        ...content,
        children: alternative.children,
        measure: alternative.measure,
      }
    : content;
}

function collectChildAnswers(
  { recurrence, responses }: FlexibleRecurrenceData,
  date: LocalDateString,
  content: RecurrenceContent,
): Pick<FlexibleOccurrence, 'childQuantities' | 'childStatuses'> {
  const childIds = new Set(content.children.map((child) => child.id));
  const childStatuses: Record<string, RecurrenceResponseStatus> = {};
  const childQuantities: Record<string, RecurrenceQuantity> = {};

  for (const response of responses) {
    if (
      response.recurrenceId === recurrence.id &&
      response.date === date &&
      response.deletedAt === null &&
      response.itemId !== null &&
      childIds.has(response.itemId)
    ) {
      childStatuses[response.itemId] = response.status;

      if (response.quantity) {
        childQuantities[response.itemId] = response.quantity;
      }
    }
  }

  return { childQuantities, childStatuses };
}

function chooseAlternative(
  plan: FlexibleRecurrencePlan,
  claim: OccurrenceClaim,
  response: RecurrenceResponse | null,
): {
  alternative: RecurrenceAlternative | null;
  suggested: RecurrenceAlternative | null;
} {
  const suggested = getSuggestedAlternative(plan, claim.plannedDate);

  if (response?.execution) {
    return { alternative: response.execution.alternative, suggested };
  }

  const chosen = plan.alternatives.find(
    (entry) => entry.id === claim.adjustment?.alternativeId,
  );

  return { alternative: chosen ?? suggested, suggested };
}

function findRootResponse(
  data: FlexibleRecurrenceData,
  date: LocalDateString,
): RecurrenceResponse | null {
  return getRootResponses(data).find((entry) => entry.date === date) ?? null;
}

function getPlannedDate(
  date: LocalDateString,
  claim: { plannedDate: LocalDateString } | null,
  response: RecurrenceResponse | null,
): LocalDateString {
  return response?.execution?.plannedDate ?? claim?.plannedDate ?? date;
}

function findOccurrencePlan(
  { schedule }: Recurrence,
  dates: readonly LocalDateString[],
  response: RecurrenceResponse | null,
): FlexibleRecurrencePlan | null {
  for (const date of dates) {
    const plan = getPlanAt(schedule, date);

    if (plan) {
      return plan;
    }
  }

  return response ? getLatestPlan(schedule) : null;
}

function getOccurrenceTiming(
  plan: FlexibleRecurrencePlan,
  adjustment: RecurrenceAdjustment | null,
  response: RecurrenceResponse | null,
): RecurrenceTiming {
  return response?.execution?.timing ?? adjustment?.timing ?? plan.timing;
}

export function describeFlexibleOccurrence({
  date,
  today,
  ...data
}: FlexibleRecurrenceData & {
  date: LocalDateString;
  today: LocalDateString;
}): (FlexibleOccurrence & { isClaimed: boolean }) | null {
  const { recurrence } = data;
  const adjustments = getOwnAdjustments(data);
  const response = findRootResponse(data, date);
  const claim = findClaim(recurrence, adjustments, date);
  const plannedDate = getPlannedDate(date, claim, response);
  const plan = findOccurrencePlan(recurrence, [plannedDate, date], response);

  if (!plan) {
    return null;
  }

  const adjustment = findAdjustment(adjustments, plannedDate);
  const { alternative, suggested } = chooseAlternative(
    plan,
    { adjustment, plannedDate },
    response,
  );
  const content = buildContent(recurrence, plannedDate, alternative);
  const week = getFlexibleWeekProgress({ ...data, date, today });

  return {
    id: `${recurrence.id}:${plannedDate}`,
    recurrence,
    plan,
    date,
    plannedDate,
    movedFrom: plannedDate === date ? null : plannedDate,
    adjustment,
    alternative,
    suggestedAlternativeId: suggested?.id ?? null,
    content,
    timing: getOccurrenceTiming(plan, adjustment, response),
    state: response
      ? getRecordedState(response)
      : getUnrecordedState({ claim, date, today, week }),
    response,
    ...collectChildAnswers(data, date, content),
    week,
    isClaimed: claim !== null,
  };
}

function compareOccurrences(
  left: FlexibleOccurrence,
  right: FlexibleOccurrence,
): number {
  return (
    getTimingSortKey(left.timing).localeCompare(
      getTimingSortKey(right.timing),
    ) ||
    left.recurrence.createdAt.localeCompare(right.recurrence.createdAt) ||
    left.recurrence.id.localeCompare(right.recurrence.id)
  );
}

function isFlexibleOnDate(
  recurrence: Recurrence,
  responses: readonly RecurrenceResponse[],
  date: LocalDateString,
): boolean {
  return (
    getPlanAt(recurrence.schedule, date) !== null ||
    getRootResponses({ recurrence, responses }).some(
      (response) => response.date === date && Boolean(response.execution),
    )
  );
}

export function getFlexibleOccurrencesForDate({
  adjustments,
  date,
  includeAvailable = false,
  recurrences,
  responses,
  today,
}: {
  adjustments: readonly RecurrenceAdjustment[];
  date: LocalDateString;
  includeAvailable?: boolean;
  recurrences: readonly Recurrence[];
  responses: readonly RecurrenceResponse[];
  today: LocalDateString;
}): FlexibleOccurrence[] {
  return recurrences
    .filter(
      (recurrence) =>
        recurrence.deletedAt === null &&
        isFlexibleOnDate(recurrence, responses, date),
    )
    .flatMap((recurrence): FlexibleOccurrence[] => {
      const described = describeFlexibleOccurrence({
        adjustments,
        date,
        recurrence,
        responses,
        today,
      });

      if (!described) {
        return [];
      }

      const { isClaimed, ...occurrence } = described;
      const isListed =
        isClaimed ||
        occurrence.response !== null ||
        (includeAvailable && date <= today && occurrence.state === 'available');

      return isListed ? [occurrence] : [];
    })
    .sort(compareOccurrences);
}

export function validateFlexibleMove({
  adjustments,
  occurrence,
  responses,
  targetDate,
  today,
}: {
  adjustments: readonly RecurrenceAdjustment[];
  occurrence: Pick<FlexibleOccurrence, 'date' | 'recurrence'>;
  responses: readonly RecurrenceResponse[];
  targetDate: LocalDateString;
  today: LocalDateString;
}): FlexibleMoveError | null {
  if (!isCalendarDate(targetDate)) {
    return 'invalid_date';
  }

  if (targetDate === occurrence.date) {
    return null;
  }

  if (targetDate < today) {
    return 'past';
  }

  if (!getPlanAt(occurrence.recurrence.schedule, targetDate)) {
    return 'paused';
  }

  const isOccupied =
    getFlexibleOccurrencesForDate({
      adjustments,
      date: targetDate,
      recurrences: [occurrence.recurrence],
      responses,
      today,
    }).length > 0;

  return isOccupied ? 'occupied' : null;
}

export function getFlexibleItemMeasure(
  content: RecurrenceContent,
  itemId: string | null,
): RecurrenceMeasure | null {
  return itemId === null
    ? (content.measure ?? null)
    : getItemMeasure(content, itemId);
}

export interface FlexibleOccurrenceGroup {
  name: string;
  occurrences: FlexibleOccurrence[];
}

export function groupFlexibleOccurrences(
  occurrences: readonly FlexibleOccurrence[],
): { groups: FlexibleOccurrenceGroup[]; single: FlexibleOccurrence[] } {
  const groups = new Map<string, FlexibleOccurrence[]>();
  const single: FlexibleOccurrence[] = [];

  for (const occurrence of occurrences) {
    const { groupName } = occurrence.plan;

    if (groupName) {
      groups.set(groupName, [...(groups.get(groupName) ?? []), occurrence]);
    } else {
      single.push(occurrence);
    }
  }

  return {
    groups: [...groups].map(([name, entries]) => ({
      name,
      occurrences: entries,
    })),
    single,
  };
}
