import { expect, test, type Locator, type Page } from '@playwright/test';
import { enterLocalMode, labels } from './helpers';

const recurringLabels = {
  activities: /^(activities|atividades)$/i,
  execute: /^(execute|executar)$/i,
  performance: /^(performance|desempenho)$/i,
  history: /^(view history|ver histórico): /i,
  addFirstChild: /no subtasks|sem subtarefas/i,
  applyForward: /only from now on|somente daqui em diante/i,
  chooseDate: /^(choose another date|escolher outra data)$/i,
  dayView: /^(day view|visão do dia)$/i,
  nextDay: /^(next day|próximo dia)$/i,
  newActivity:
    /^(new activity|nova atividade|start by creating a recurring activity|comece criando uma atividade recorrente)$/i,
  nameLabel: /^(activity name|nome da atividade)$/i,
  noData: /^(no data|sem dados)$/i,
  previousDay: /^(previous day|dia anterior)$/i,
  save: /^(save|salvar)$/i,
  today: /^(today|hoje)$/i,
};

function answerButton(
  scope: Locator,
  status: 'done' | 'not_done',
  name: string,
) {
  const label = status === 'done' ? '(Done|Feito)' : '(Not done|Não feito)';

  return scope.getByRole('button', {
    name: new RegExp(`^${label}: ${name}$`, 'i'),
  });
}

async function showView(page: Page, view: RegExp) {
  await page.getByRole('button', { name: view }).click();
}

async function chooseAction(page: Page, action: RegExp, name: string) {
  const option = new RegExp(`^${action.source}$`, 'i');

  await showView(page, recurringLabels.activities);
  await page
    .getByRole('button', {
      name: new RegExp(`^(more actions|mais ações): ${name}$`, 'i'),
    })
    .click();
  await page
    .getByRole('menuitem', { name: option })
    .or(page.getByRole('dialog').getByRole('button', { name: option }))
    .click();
}

async function openRecurring(page: Page) {
  await enterLocalMode(page);
  await page.getByRole('link', { name: labels.recurringLink }).click();
  await page.waitForURL('**/recurring');
}

async function createDailyActivity(page: Page, name: string) {
  await page.getByRole('button', { name: recurringLabels.newActivity }).click();

  const dialog = page.getByRole('dialog');

  await dialog.getByLabel(recurringLabels.nameLabel).fill(name);
  await dialog.getByRole('button', { name: recurringLabels.save }).click();
  await expect(dialog).toBeHidden();
}

test('answers a daily activity and keeps it after a reload', async ({
  page,
}) => {
  await openRecurring(page);
  await createDailyActivity(page, 'Stretch');

  const day = page.getByRole('region', { name: recurringLabels.dayView });
  const performance = page.getByRole('region', {
    name: recurringLabels.performance,
  });
  const noData = performance
    .getByRole('img', { name: recurringLabels.noData })
    .first();

  await showView(page, recurringLabels.performance);
  await expect(noData).toBeVisible();
  await showView(page, recurringLabels.execute);

  const done = answerButton(day, 'done', 'Stretch');

  await done.click();
  await expect(done).toHaveAttribute('aria-pressed', 'true');
  await showView(page, recurringLabels.performance);
  await expect(performance.getByText('100%').first()).toBeVisible();

  await page.reload();
  await expect(performance.getByText('100%').first()).toBeVisible();
  await showView(page, recurringLabels.execute);
  await expect(answerButton(day, 'done', 'Stretch')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await answerButton(day, 'done', 'Stretch').click();
  await showView(page, recurringLabels.performance);
  await expect(noData).toBeVisible();
});

test('records a partial amount and keeps it after a reload', async ({
  page,
}) => {
  await openRecurring(page);
  await page.getByRole('button', { name: recurringLabels.newActivity }).click();

  const editor = page.getByRole('dialog');

  await editor.getByLabel(recurringLabels.nameLabel).fill('Read');
  await editor
    .getByRole('button', { name: /^(measure an amount|medir quantidade)$/i })
    .first()
    .click();
  await editor.getByLabel(/^(minimum target|meta mínima)$/i).fill('20');
  await editor.getByLabel(/^(unit|unidade)$/i).fill('pages');
  await editor.getByRole('button', { name: recurringLabels.save }).click();
  await expect(editor).toBeHidden();

  const day = page.getByRole('region', { name: recurringLabels.dayView });
  const record = day.getByRole('button', {
    name: /^(record amount|registrar quantidade):/i,
  });

  await record.click();

  const amount = page.getByRole('dialog');

  await amount.getByLabel(/^(amount done|quantidade realizada)$/i).fill('10');
  await amount.getByRole('button', { name: recurringLabels.save }).click();
  await expect(day.getByText('10 / 20 pages')).toBeVisible();

  await page.reload();
  await expect(day.getByText('10 / 20 pages')).toBeVisible();
  await expect(
    day.getByRole('progressbar', { name: /^(progress|progresso): Read$/i }),
  ).toHaveAttribute('aria-valuenow', '50');
});

test('separates quantitative progress from recurrence names and categories on touch', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'covers the touch composition');
  await openRecurring(page);
  const activities = [
    { name: 'Walking', target: '3', unit: 'km', category: true },
    {
      name: 'Read a chapter and write a short summary',
      target: '20',
      unit: 'pages with annotations',
      category: false,
    },
  ];
  for (const [index, activity] of activities.entries()) {
    if (index > 0) await showView(page, recurringLabels.activities);
    await page
      .getByRole('button', { name: recurringLabels.newActivity })
      .click();
    const editor = page.getByRole('dialog');
    await editor.getByLabel(recurringLabels.nameLabel).fill(activity.name);
    await editor
      .getByRole('button', { name: /^(measure an amount|medir quantidade)$/i })
      .first()
      .click();
    await editor
      .getByLabel(/^(minimum target|meta mínima)$/i)
      .fill(activity.target);
    await editor.getByLabel(/^(unit|unidade)$/i).fill(activity.unit);
    if (activity.category) {
      await editor
        .getByRole('button', {
          name: /^(assign category|atribuir categoria)$/i,
        })
        .click();
      await page
        .locator('.modal-panel--flat')
        .getByRole('button', { name: /^(health|saúde)$/i })
        .click();
    }
    await editor.getByRole('button', { name: recurringLabels.save }).click();
    await expect(editor).toBeHidden();
  }
  await showView(page, recurringLabels.execute);
  const day = page.getByRole('region', { name: recurringLabels.dayView });
  const walking = day.getByRole('group', { name: 'Walking', exact: true });
  for (const [index, activity] of activities.entries()) {
    const row = day.getByRole('group', { name: activity.name, exact: true });
    await row
      .getByRole('button', { name: /^(record amount|registrar quantidade):/i })
      .click();
    const quantity = page.getByRole('dialog');
    await quantity
      .getByLabel(/^(amount done|quantidade realizada)$/i)
      .fill(index === 0 ? '2.4' : '10');
    await quantity.getByRole('button', { name: recurringLabels.save }).click();
    await expect(row.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      index === 0 ? '80' : '50',
    );
  }

  for (const width of [320, 360, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 915 });
    for (const activity of activities) {
      const row = day.getByRole('group', { name: activity.name, exact: true });
      const title = await row
        .getByText(activity.name, { exact: true })
        .boundingBox();
      const bar = await row.getByRole('progressbar').boundingBox();
      const record = await row
        .getByRole('button', {
          name: /^(record amount|registrar quantidade):/i,
        })
        .boundingBox();
      expect(title).not.toBeNull();
      expect(bar).not.toBeNull();
      expect(record).not.toBeNull();
      expect(bar!.width).toBeGreaterThan(24);
      expect(bar!.y).toBeGreaterThanOrEqual(title!.y + title!.height);
      expect(bar!.x + bar!.width + 8).toBeLessThanOrEqual(record!.x);
      if (activity.category) {
        const badge = await row.getByText(/^(health|saúde)$/i).boundingBox();
        expect(title!.height).toBeLessThanOrEqual(24);
        expect(title!.x + title!.width).toBeLessThanOrEqual(badge!.x);
        expect(badge!.y + badge!.height).toBeLessThanOrEqual(bar!.y);
      }
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await walking
    .getByRole('button', { name: /^(record amount|registrar quantidade):/i })
    .click();
  await expect(
    page
      .getByRole('dialog')
      .getByLabel(/^(amount done|quantidade realizada)$/i),
  ).toHaveValue('2.4');
});

test('keeps the performance history in the address', async ({ page }) => {
  await openRecurring(page);
  await createDailyActivity(page, 'Stretch');
  await showView(page, recurringLabels.performance);

  const performance = page.getByRole('region', {
    name: recurringLabels.performance,
  });

  await performance
    .getByRole('button', { name: /^(last 7 days|últimos 7 dias)$/i })
    .click();
  await performance
    .getByRole('button', { name: recurringLabels.history })
    .click();
  await expect(page).toHaveURL(/view=performance&activity=/);
  await expect(
    performance.getByRole('heading', { name: /^(history|histórico)$/i }),
  ).toBeVisible();
  await expect(
    performance.getByRole('heading', { name: 'Stretch' }),
  ).toBeVisible();

  await page.reload();
  await expect(
    performance.getByRole('heading', { name: /^(history|histórico)$/i }),
  ).toBeVisible();

  await page.goBack();
  await expect(
    performance.getByRole('button', { name: recurringLabels.history }),
  ).toBeVisible();
  await expect(page).toHaveURL(/view=performance$/);

  await performance
    .getByRole('button', { name: recurringLabels.history })
    .click();
  await performance.getByRole('button', { name: /^(back|voltar)$/i }).click();
  await expect(
    performance.getByRole('button', { name: recurringLabels.history }),
  ).toBeVisible();
});

test('navigates by day and applies a picked date at once', async ({ page }) => {
  await openRecurring(page);
  await createDailyActivity(page, 'Stretch');

  const day = page.getByRole('region', { name: recurringLabels.dayView });
  const dateLabel = day.locator('p[aria-live="polite"]');
  const todayLabel = await dateLabel.innerText();

  await day.getByRole('button', { name: recurringLabels.previousDay }).click();
  await expect(dateLabel).not.toHaveText(todayLabel);

  await day.getByRole('button', { name: recurringLabels.chooseDate }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: recurringLabels.today })
    .click();
  await expect(dateLabel).toHaveText(todayLabel);

  await day.getByRole('button', { name: recurringLabels.nextDay }).click();
  await expect(answerButton(day, 'done', 'Stretch')).toBeDisabled();
  await day.getByRole('button', { name: recurringLabels.chooseDate }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: recurringLabels.today })
    .click();

  await day.getByRole('button', { name: recurringLabels.chooseDate }).click();

  const picker = page.getByRole('dialog');
  const selectedDay = await picker
    .getByRole('button', { pressed: true })
    .innerText();
  const targetDay = selectedDay === '15' ? '16' : '15';
  const targetDayButton = picker
    .getByRole('button', { pressed: false })
    .filter({ hasText: new RegExp(`^${targetDay}$`) });

  await targetDayButton.first().click();
  await expect(picker).toBeHidden();
  await expect(dateLabel).toContainText(targetDay);
});

test('asks how to apply a content change after answers exist', async ({
  page,
}) => {
  await openRecurring(page);
  await createDailyActivity(page, 'Stretch');

  const day = page.getByRole('region', { name: recurringLabels.dayView });

  await answerButton(day, 'done', 'Stretch').click();
  await expect(answerButton(day, 'done', 'Stretch')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await chooseAction(page, /(edit activity|editar atividade)/, 'Stretch');

  const editor = page.getByRole('dialog');

  await editor.getByLabel(recurringLabels.nameLabel).fill('Long stretch');
  await editor.getByRole('button', { name: recurringLabels.save }).click();
  await page
    .getByRole('button', { name: recurringLabels.applyForward })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();

  await showView(page, recurringLabels.execute);
  await expect(answerButton(day, 'done', 'Stretch')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await day.getByRole('button', { name: recurringLabels.nextDay }).click();
  await expect(answerButton(day, 'done', 'Long stretch')).toBeVisible();
});

test('pauses, reactivates and deletes an activity', async ({ page }) => {
  await openRecurring(page);
  await createDailyActivity(page, 'Stretch');

  const day = page.getByRole('region', { name: recurringLabels.dayView });

  await chooseAction(page, /(pause|pausar)/, 'Stretch');
  await showView(page, recurringLabels.execute);
  await expect(answerButton(day, 'done', 'Stretch')).toBeHidden();

  await chooseAction(page, /(reactivate|reativar)/, 'Stretch');
  await showView(page, recurringLabels.execute);
  await expect(answerButton(day, 'done', 'Stretch')).toBeVisible();

  await chooseAction(page, /(delete activity|excluir atividade)/, 'Stretch');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(delete|excluir)$/i })
    .click();

  await expect(
    page.getByRole('button', {
      name: /start by creating a recurring activity|comece criando uma atividade recorrente/i,
    }),
  ).toBeVisible();
  await expect(page.getByText('Stretch')).toHaveCount(0);
});

test('adds a subtask that is answered on its own', async ({ page }) => {
  await openRecurring(page);
  await page.getByRole('button', { name: recurringLabels.newActivity }).click();

  const dialog = page.getByRole('dialog');

  await dialog.getByLabel(recurringLabels.nameLabel).fill('Routine');
  await dialog
    .getByRole('button', { name: recurringLabels.addFirstChild })
    .click();
  await dialog.locator('[data-recurrence-child-input="true"]').fill('Warm up');
  await dialog.getByRole('button', { name: recurringLabels.save }).click();
  await expect(dialog).toBeHidden();

  const day = page.getByRole('region', { name: recurringLabels.dayView });
  const childDone = answerButton(day, 'done', 'Warm up');

  await childDone.click();
  await expect(childDone).toHaveAttribute('aria-pressed', 'true');
  await expect(answerButton(day, 'done', 'Routine')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await showView(page, recurringLabels.performance);
  await expect(
    page
      .getByRole('region', { name: recurringLabels.performance })
      .getByRole('img', { name: recurringLabels.noData })
      .first(),
  ).toBeVisible();
});

test('keeps the actions inside the card with a long activity name', async ({
  page,
}) => {
  const longName = 'Routine with a very long name '.repeat(6).trim();

  await openRecurring(page);
  await createDailyActivity(page, longName);

  const hasOverflow = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );

  const answer = answerButton(
    page.getByRole('region', { name: recurringLabels.dayView }),
    'not_done',
    longName,
  );
  const row = answer.locator('xpath=ancestor::*[@data-tree-row][1]');
  const answerBox = await answer.boundingBox();
  const rowBox = await row.boundingBox();

  expect(answerBox!.x + answerBox!.width).toBeLessThanOrEqual(
    rowBox!.x + rowBox!.width,
  );
  expect(await hasOverflow()).toBe(false);

  await showView(page, recurringLabels.activities);

  const overview = page.getByRole('region', {
    name: recurringLabels.activities,
  });
  const card = overview.getByRole('listitem');
  const menu = card.getByRole('button', {
    name: /^(more actions|mais ações): /i,
  });

  await expect(menu).toBeVisible();

  const cardBox = await card.boundingBox();
  const menuBox = await menu.boundingBox();

  expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(
    cardBox!.x + cardBox!.width,
  );
  expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  expect(await hasOverflow()).toBe(false);
});

test('manages categories from the editor without losing the draft', async ({
  page,
}) => {
  await openRecurring(page);
  await page.getByRole('button', { name: recurringLabels.newActivity }).click();

  const editor = page.getByRole('dialog');

  await editor.getByLabel(recurringLabels.nameLabel).fill('Draft name');
  await editor.getByRole('button', { name: labels.categories }).click();
  await expect(page.getByRole('dialog')).toHaveCount(2);
  await page
    .getByRole('dialog')
    .last()
    .getByRole('button', { name: /^(cancel|cancelar)$/i })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(editor.getByLabel(recurringLabels.nameLabel)).toHaveValue(
    'Draft name',
  );
});

test('shares the container and row look of the daily tasks', async ({
  page,
}) => {
  const readStyles = () =>
    page.evaluate(() => {
      const pick = (element: Element | null) => {
        const styles = getComputedStyle(element!);

        return {
          backgroundColor: styles.backgroundColor,
          borderRadius: styles.borderRadius,
          borderWidth: styles.borderWidth,
          boxShadow: styles.boxShadow,
          padding: styles.padding,
        };
      };

      return {
        container: pick(
          document.querySelector('[data-testid="task-list-surface"]'),
        ),
        rowRadius: getComputedStyle(document.querySelector('[data-tree-row]')!)
          .borderRadius,
      };
    });

  await openRecurring(page);
  await createDailyActivity(page, 'Stretch');
  await expect(page.locator('[data-tree-row]').first()).toBeVisible();

  const recurring = await readStyles();

  await page.goto('/calendar?day=2026-05-23');
  await page.getByRole('button', { name: labels.checklistEmpty }).click();
  await expect(page.locator('[data-tree-row]').first()).toBeVisible();

  expect(await readStyles()).toEqual(recurring);
  expect(recurring.container.borderWidth).toBe('0px');
  expect(recurring.container.boxShadow).not.toContain('inset');
});

test('keeps the day header inside the list container', async ({
  page,
  isMobile,
}) => {
  await openRecurring(page);
  await createDailyActivity(page, 'Stretch');

  const day = page.getByRole('region', { name: recurringLabels.dayView });
  const box = await day.locator('p[aria-live="polite"]').boundingBox();
  const surface = await day.getByTestId('task-list-surface').boundingBox();
  const viewport = page.viewportSize();

  expect(box!.y).toBeGreaterThan(surface!.y);

  if (isMobile) {
    expect(
      Math.abs(box!.x + box!.width / 2 - viewport!.width / 2),
    ).toBeLessThanOrEqual(4);
  }

  const heightOf = async (control: Locator) => {
    const measured = await control.boundingBox();

    return measured!.height;
  };
  const button = (name: RegExp) => page.getByRole('button', { name });
  const viewTabs = page.getByRole('group', {
    name: /^(recurring view|visualização de recorrentes)$/i,
  });

  expect(
    await Promise.all(
      [
        viewTabs,
        button(recurringLabels.previousDay),
        button(recurringLabels.nextDay),
        button(recurringLabels.chooseDate),
      ].map(heightOf),
    ),
  ).toEqual([36, 36, 36, 36]);

  if (!isMobile) {
    const tabs = await page
      .getByRole('button', { name: recurringLabels.execute })
      .boundingBox();
    const picker = await page
      .getByRole('button', { name: recurringLabels.chooseDate })
      .boundingBox();
    const middle = (item: typeof box) => item!.y + item!.height / 2;

    const previous = await page
      .getByRole('button', { name: recurringLabels.previousDay })
      .boundingBox();

    expect(tabs!.y + tabs!.height).toBeLessThan(surface!.y);
    expect(previous!.x - surface!.x).toBeLessThanOrEqual(24);
    expect(Math.abs(middle(picker) - middle(box))).toBeLessThanOrEqual(4);
    expect(
      surface!.x + surface!.width - (picker!.x + picker!.width),
    ).toBeLessThanOrEqual(24);
  }

  await showView(page, recurringLabels.activities);

  expect(
    await Promise.all(
      [
        viewTabs,
        button(labels.categories),
        button(recurringLabels.newActivity),
      ].map(heightOf),
    ),
  ).toEqual([36, 36, 36]);
});

test('starts the content at the same distance as the goals', async ({
  isMobile,
  page,
}) => {
  test.skip(!isMobile, 'the desktop composition follows my day');
  await enterLocalMode(page);
  await page.getByRole('link', { name: labels.goalsLink }).click();
  await page.waitForURL('**/goals');

  const goalsTabs = await page
    .getByRole('button', { name: /^(active|ativas)$/i })
    .locator('..')
    .boundingBox();

  await page.getByRole('link', { name: labels.recurringLink }).click();
  await page.waitForURL('**/recurring');
  await createDailyActivity(page, 'Stretch');

  const recurringTabs = await page
    .getByRole('group', {
      name: /^(recurring view|visualização de recorrentes)$/i,
    })
    .boundingBox();

  expect(recurringTabs!.y).toBe(goalsTabs!.y);
});

test('keeps the view and area controls where my day shows them', async ({
  isMobile,
  page,
}) => {
  test.skip(isMobile, 'the view switch belongs to the desktop composition');
  await enterLocalMode(page);

  const readPositions = async (viewName: RegExp) => {
    const view = await page
      .getByRole('group', { name: viewName })
      .boundingBox();
    const area = await page
      .getByRole('group', { name: /^(area|área)$/i })
      .boundingBox();

    return { area, viewY: view!.y };
  };
  const myDay = await readPositions(/^(my day view|visualização de meu dia)$/i);

  await page.getByRole('link', { name: labels.recurringLink }).click();
  await page.waitForURL('**/recurring');
  await createDailyActivity(page, 'Stretch');

  expect(
    await readPositions(/^(recurring view|visualização de recorrentes)$/i),
  ).toEqual(myDay);
});
