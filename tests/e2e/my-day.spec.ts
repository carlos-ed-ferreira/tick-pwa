import { expect, test, type Page } from '@playwright/test';
import { enterLocalMode } from './helpers';

const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const viewports = [
  { height: 720, width: 1280 },
  { height: 768, width: 1366 },
  { height: 900, width: 1440 },
  { height: 1080, width: 1920 },
];

function getDate(offset: number): Date {
  const date = new Date();

  date.setDate(date.getDate() + offset);

  return date;
}

function toKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function toInput(date: Date): string {
  const [year, month, day] = toKey(date).split('-');

  return `${month}/${day}/${year}`;
}

function createTasks() {
  return {
    days: [
      {
        date: toKey(getDate(0)),
        items: [
          {
            area: 'Work',
            children: [{ text: 'Attach budget' }],
            text: 'Review the commercial proposal with the board before the closing meeting of the quarter',
            time: '09:30',
          },
          { area: 'Personal', text: 'Buy groceries', time: '17:30' },
          { text: 'Call the bank' },
        ],
      },
      {
        date: toKey(getDate(1)),
        items: [{ area: 'Work', text: 'Send invoice' }],
      },
    ],
  };
}

function createPlan() {
  const preferredDays = [weekdays[getDate(0).getDay()]];

  return {
    area: 'Personal',
    routines: [
      {
        alternatives: [
          { name: 'Run', quantity: 30, unit: 'min' },
          {
            components: [{ name: 'Warm up', quantity: 2, unit: 'laps' }],
            name: 'Walk',
            quantity: 20,
            unit: 'min',
          },
        ],
        name: 'Workout',
        timesPerWeek: 7,
        when: { period: 'evening' },
      },
      {
        name: 'Study',
        preferredDays,
        timesPerWeek: 1,
      },
    ],
    type: 'tick.routine-plan',
    version: 1,
  };
}

async function submitJson(page: Page, payload: unknown, action: string) {
  const dialog = page.getByRole('dialog');

  await dialog.getByRole('textbox').first().fill(JSON.stringify(payload));
  await dialog.getByRole('button', { exact: true, name: action }).click();
  await expect(dialog).toHaveCount(0);
}

function area(page: Page, name: string) {
  return page
    .getByRole('group', { exact: true, name: 'Area' })
    .getByRole('button', { exact: true, name });
}

function view(page: Page, name: 'Calendar' | 'Day') {
  return page
    .getByRole('group', { name: 'My day view' })
    .getByRole('button', { name });
}

function task(page: Page, text: string) {
  return page
    .getByTestId('task-list-surface')
    .locator('[data-checklist-input="true"]')
    .filter({ hasText: text });
}

async function importPlan(page: Page) {
  await page.goto('/recurring');
  await page.getByRole('button', { name: 'Import plan' }).click();
  await submitJson(page, createPlan(), 'Import plan');
}

async function prepare(page: Page) {
  await enterLocalMode(page);
  await view(page, 'Calendar').click();
  await page.getByRole('button', { name: 'Import JSON' }).click();
  await submitJson(page, createTasks(), 'Import');
  await importPlan(page);
  await page.goto('/calendar?view=day');
  await expect(task(page, 'Buy groceries')).toBeVisible();
}

function routine(page: Page, name: string) {
  return page
    .getByTestId('day-aside')
    .getByRole('group', { exact: true, name });
}

async function chooseRoutineAction(page: Page, name: string, action: string) {
  await page
    .getByTestId('day-aside')
    .getByRole('button', { name: `More actions: ${name}` })
    .click();
  await page.getByRole('menuitem', { name: action }).click();
}

test.describe('my day', () => {
  test.skip(({ isMobile }) => isMobile, 'covers the desktop composition');

  test.beforeEach(async ({ page }) => {
    await prepare(page);
  });

  test('filters by area, creates in it and keeps the selected date', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Next day' }).click();
    const title = await page.getByRole('heading', { level: 2 }).innerText();

    await area(page, 'Work').click();
    await expect(task(page, 'Send invoice')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(title);

    await page.getByRole('button', { exact: true, name: 'Add task' }).click();
    const draft = page
      .getByTestId('task-list-surface')
      .locator('[data-checklist-input="true"]')
      .last();

    await expect(draft).toHaveValue('');
    await expect(draft).toBeFocused();
    await page.keyboard.type('Plan sprint');
    await page.keyboard.press('Tab');
    await area(page, 'Personal').click();
    await expect(task(page, 'Plan sprint')).toHaveCount(0);
    await area(page, 'All').click();
    await expect(task(page, 'Plan sprint')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(title);
  });

  test('changes the area of one task and of a selection', async ({ page }) => {
    await page
      .getByRole('button', { exact: true, name: 'Area: Personal' })
      .click();
    await page.getByRole('menuitemradio', { name: 'Studies' }).click();
    await expect(
      page.getByRole('button', { exact: true, name: 'Area: Studies' }),
    ).toBeVisible();

    for (const text of ['Buy groceries', 'Call the bank']) {
      const row = page
        .locator('[data-tree-row]')
        .filter({ has: page.locator('textarea', { hasText: text }) });

      await row.hover();
      await row.getByLabel('Select task').click();
    }

    await page.getByRole('button', { name: /^Area of the selected/ }).click();
    await page.getByRole('menuitemradio', { name: 'Work' }).click();
    await area(page, 'Work').click();
    await expect(task(page, 'Buy groceries')).toBeVisible();
    await expect(task(page, 'Call the bank')).toBeVisible();
  });

  test('previews days and updates the month when a task is completed', async ({
    page,
  }) => {
    await view(page, 'Calendar').click();
    const today = page.locator('.calendar-day-cell[aria-pressed="true"]');
    const fullWidth = (await today.boundingBox())!.width;

    await today.click();
    const preview = page.getByTestId('day-preview');

    await expect(preview).toContainText('0 of 4 completed');
    await expect(preview).toContainText('Workout');
    await preview.getByRole('checkbox', { name: /Buy groceries/ }).click();
    await expect(preview).toContainText('1 of 4 completed');
    await expect(today).toContainText('1/4');

    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect
      .poll(async () => (await today.boundingBox())!.width)
      .toBeCloseTo(fullWidth, 0);

    await today.dblclick();
    await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
    await expect(
      page
        .locator('[data-tree-row]')
        .filter({
          has: page.locator('textarea', { hasText: 'Buy groceries' }),
        })
        .getByRole('checkbox')
        .first(),
    ).toBeChecked();
  });

  test('swaps and moves only one occurrence and survives a reload', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Swap activity: Workout' }).click();
    await page.getByRole('menuitemradio', { name: /Walk/ }).click();
    await expect(routine(page, 'Workout')).toContainText('Walk');

    await chooseRoutineAction(page, 'Study', 'Move to another day');
    const dialog = page.getByRole('dialog');

    await dialog
      .getByRole('textbox', { exact: true, name: 'Day' })
      .fill(toInput(getDate(1)));
    await dialog.getByRole('button', { name: 'Save just this once' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(routine(page, 'Study')).toHaveCount(0);
    await page.reload();
    await expect(routine(page, 'Workout')).toContainText('Walk');
    await expect(routine(page, 'Study')).toHaveCount(0);

    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(routine(page, 'Workout')).toContainText('Run');
    await expect(routine(page, 'Study')).toHaveCount(1);
  });

  test('records an amount in my day and reads it in recurring', async ({
    page,
  }) => {
    await routine(page, 'Workout')
      .getByRole('button', { name: /^Complete/ })
      .click();
    await expect(page.getByTestId('day-aside')).toContainText('30 / 30 min');
    await page.goto('/recurring');
    await expect(page.getByRole('main')).toContainText('30 / 30 min');
    await page.goto('/recurring?view=performance');
    await page.getByRole('button', { name: /Workout/ }).click();
    await expect(page.getByRole('region', { name: 'This week' })).toContainText(
      'Run',
    );
  });

  test('keeps working offline and after reloading without a connection', async ({
    context,
    page,
  }) => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await area(page, 'Personal').click();
    await routine(page, 'Study')
      .getByRole('button', { name: /^Complete/ })
      .click();
    await page.getByRole('button', { name: 'Next day' }).click();
    await page.getByRole('button', { name: 'Go to today' }).click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(area(page, 'Personal')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      routine(page, 'Study').getByRole('button', { name: /^Undo record/ }),
    ).toBeVisible();
  });

  test('fits every supported desktop size and gives the width back', async ({
    page,
  }) => {
    const surface = page.getByTestId('task-list-surface');

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await view(page, 'Day').click();
      await expect(page.getByTestId('day-aside')).toBeVisible();
      const narrow = (await surface.boundingBox())!.width;

      await page.getByRole('button', { name: 'Collapse routines' }).click();
      await expect
        .poll(async () => (await surface.boundingBox())!.width)
        .toBeGreaterThan(narrow + 200);
      await page.getByRole('button', { name: 'Show routines' }).click();

      await view(page, 'Calendar').click();
      const preview = page.getByTestId('day-preview');

      if ((await preview.count()) === 0) {
        await page.locator('.calendar-day-cell[aria-pressed="true"]').click();
      }

      await expect(preview).toBeVisible();
      expect(
        await page.evaluate(() => {
          const { clientHeight, clientWidth, scrollHeight, scrollWidth } =
            document.documentElement;

          return {
            horizontal: scrollWidth > clientWidth,
            vertical: scrollHeight > clientHeight,
          };
        }),
      ).toEqual({ horizontal: false, vertical: false });
    }
  });
});
