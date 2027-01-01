export function normalizeGoalTitle(title: string): string {
  return title.normalize('NFC').trim().toLocaleUpperCase();
}
