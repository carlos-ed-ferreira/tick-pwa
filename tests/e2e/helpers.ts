import { expect, type Locator, type Page } from '@playwright/test';

export const labels = {
  calendarLink: /^my day$|^meu dia$/i,
  recurringLink: /^recurring$|^recorrentes$/i,
  goalStepEmpty:
    /start this goal by adding a step|comece esta meta adicionando uma etapa/i,
  createGoal: /^new goal$|^nova meta$/i,
  goalsLink: /^goals$|^metas$/i,
  localModeBadge: /local mode|modo local/i,
  localModeButton:
    /use without an account|usar sem conta|use local mode|usar em modo local/i,
  checklistEmpty: /start this day with a task|comece este dia com uma tarefa/i,
  backToCalendar: /^back$|^voltar$|^calendar$|^calendário$/i,
  configureTaskPreferences:
    /configure task preferences|configurar preferências das tarefas/i,
  enableIgnoredState: /^(ignored state|estado ignorado): (enabled|ativado)$/i,
  closeDialog: /^cancel$|^cancelar$/i,
  markingLevelsThree: /^(marking levels|níveis de marcação): 3$/i,
  markingLevelTwoOfThree: /^level 2 of 3$|^nível 2 de 3$/i,
  openMonthView: /open month view|abrir visão de mês/i,
  calendarOptions: /calendar options|opções do calendário/i,
  rowExtraOptions: /extra options|opções extras/i,
  bulkCreate: /create in bulk|criar em lote/i,
  moreOptions: /more options|mais opções/i,
  categories: /^categories$|^categorias$/i,
};

export async function openMonthGrid(page: Page, isMobile: boolean) {
  if (!isMobile) {
    if (new URL(page.url()).searchParams.get('view') === 'day')
      await page
        .getByRole('button', { name: /^calendar$|^calendário$/i })
        .click();
    return;
  }

  await page.getByRole('button', { name: labels.openMonthView }).tap();
  await expect(page.locator('.calendar-day-cell').first()).toBeVisible();
}

export async function openCalendarBulkCreate(page: Page, isMobile: boolean) {
  if (isMobile) {
    await page.getByRole('button', { name: labels.calendarOptions }).tap();
    await page.getByRole('button', { name: labels.bulkCreate }).tap();
    return;
  }

  await openMonthGrid(page, false);
  await page.getByRole('button', { name: labels.bulkCreate }).click();
}

export async function openCategoryManager(page: Page, isMobile: boolean) {
  const categoriesButton = page.getByRole('button', {
    name: labels.categories,
  });

  if (isMobile) {
    await categoriesButton.tap();
    return;
  }

  await categoriesButton.click();
}

export async function openGoalDetailActions(page: Page, isMobile: boolean) {
  if (!isMobile) {
    return;
  }

  await page.getByRole('button', { name: labels.moreOptions }).last().tap();
  await expect(
    page.getByRole('dialog', { name: labels.moreOptions }),
  ).toBeVisible();
}

export async function enterLocalMode(page: Page) {
  await page.goto('/');
  const localModeBadge = page.getByText(labels.localModeBadge).first();
  const localModeButton = page.getByText(labels.localModeButton).first();

  await Promise.race([
    localModeBadge.waitFor({ state: 'visible' }),
    localModeButton.waitFor({ state: 'visible' }),
  ]);

  if (await localModeButton.isVisible()) {
    await localModeButton.click();
  }

  await page.waitForURL('**/calendar**');
  await expect(localModeBadge).toBeVisible();
}

export function firstChecklistInput(parent: Page | Locator) {
  return parent.locator('[data-checklist-input="true"]').first();
}

export function firstGoalStepInput(parent: Page | Locator) {
  return parent.locator('[data-goal-step-input="true"]').first();
}
