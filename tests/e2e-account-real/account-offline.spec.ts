import { expect, test, type Page, type BrowserContext } from '@playwright/test';
import { firstChecklistInput, labels } from '../e2e/helpers';

function emptyDay(day: number, retry: number): string {
  return `2026-11-${String(day + retry * 10).padStart(2, '0')}`;
}

async function signIn(page: Page, day: string) {
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Email').fill('dev@email.com');
  await page.getByLabel('Password').fill('12341234');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForURL('**/calendar**');
  await page.goto(`http://127.0.0.1:3102/calendar?day=${day}`);
  await expect(
    page.getByRole('button', { name: labels.backToCalendar }),
  ).toBeVisible();
}

async function addTask(page: Page, title: string) {
  await page.getByRole('button', { name: labels.checklistEmpty }).click();
  await firstChecklistInput(page).fill(title);
  await firstChecklistInput(page).press('Enter');
}

function waitForMutation(
  page: Page,
  entityType: string,
  expected: Record<string, string> = {},
) {
  return page.waitForResponse((response) => {
    const request = response.request();
    if (
      !response.url().endsWith('/rpc/apply_account_operation_batch') ||
      request.method() !== 'POST' ||
      response.status() !== 200
    )
      return false;
    const body = request.postDataJSON() as {
      p_mutations: Array<{
        entity_type: string;
        payload: Record<string, unknown>;
      }>;
    };
    return body.p_mutations.some(
      (mutation) =>
        mutation.entity_type === entityType &&
        Object.entries(expected).every(
          ([key, value]) => mutation.payload[key] === value,
        ),
    );
  });
}

async function resumeAndConfirmMutation(
  context: BrowserContext,
  page: Page,
  entityType: string,
  expected: Record<string, string>,
) {
  const acknowledged = waitForMutation(page, entityType, expected);
  await context.setOffline(false);
  await acknowledged;
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve, reject) => {
            const open = indexedDB.open('tick');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const database = open.result;
              const count = database
                .transaction('syncOutbox', 'readonly')
                .objectStore('syncOutbox')
                .count();
              count.onerror = () => {
                database.close();
                reject(count.error);
              };
              count.onsuccess = () => {
                database.close();
                resolve(count.result);
              };
            };
          }),
      ),
    )
    .toBe(0);
  await expect(
    page.getByRole('status').filter({ hasText: /^Synced$/ }),
  ).toBeVisible();
}

test('persists a pending account edit through full browser closure and offline reopening with a real API', async ({
  playwright,
}, testInfo) => {
  const day = emptyDay(4, testInfo.retry);
  const profile = testInfo.outputPath('persistent-profile');
  const options = { locale: 'en-US', headless: true };
  let context = await playwright.chromium.launchPersistentContext(
    profile,
    options,
  );
  try {
    let page = context.pages()[0];
    await signIn(page, day);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect(
      page.getByRole('button', { name: labels.backToCalendar }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      )
      .toBe(true);
    await context.setOffline(true);
    await addTask(page, 'Durable real API task');
    await expect(
      page.getByRole('button', { name: /saved locally, waiting to send/i }),
    ).toBeVisible();
    await context.close();
    context = await playwright.chromium.launchPersistentContext(profile, {
      ...options,
      offline: true,
    });
    await context.setOffline(true);
    page = context.pages()[0];
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await page.goto(`http://127.0.0.1:3102/calendar?day=${day}`);
    await expect(firstChecklistInput(page)).toHaveValue(
      'Durable real API task',
    );
    await expect(
      page.getByRole('button', { name: /saved locally, waiting to send/i }),
    ).toBeVisible();
    const acknowledged = page.waitForResponse(
      (response) =>
        response.url().endsWith('/rpc/apply_account_operation_batch') &&
        response.request().method() === 'POST' &&
        response.status() === 200,
    );
    await context.setOffline(false);
    await acknowledged;
    await expect(page.getByRole('status')).toHaveText('Synced');
    const other = await playwright.chromium.launch();
    try {
      const observer = await other.newContext({ locale: 'en-US' });
      const remote = await observer.newPage();
      await signIn(remote, day);
      await expect(firstChecklistInput(remote)).toHaveValue(
        'Durable real API task',
      );
    } finally {
      await other.close();
    }
  } finally {
    await context.close();
  }
});

test('converges two independent account sessions after concurrent offline edits', async ({
  browser,
}, testInfo) => {
  const day = emptyDay(5, testInfo.retry);
  const first = await browser.newContext({ locale: 'en-US' });
  const second = await browser.newContext({ locale: 'en-US' });
  try {
    const left = await first.newPage();
    const right = await second.newPage();
    await signIn(left, day);
    await addTask(left, 'Shared real API task');
    await expect(left.getByRole('status')).toHaveText('Synced');
    await signIn(right, day);
    await expect(firstChecklistInput(right)).toHaveValue(
      'Shared real API task',
    );
    await right.route('**/rpc/apply_account_operation_batch', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    await Promise.all([first.setOffline(true), second.setOffline(true)]);
    await firstChecklistInput(left).fill('First device edit');
    await firstChecklistInput(left).press('Tab');
    await firstChecklistInput(right).fill('Second device edit');
    await firstChecklistInput(right).press('Tab');
    await Promise.all([
      expect(
        left.getByRole('button', { name: /saved locally, waiting to send/i }),
      ).toBeVisible(),
      expect(
        right.getByRole('button', { name: /saved locally, waiting to send/i }),
      ).toBeVisible(),
    ]);
    await resumeAndConfirmMutation(first, left, 'checklistItem', {
      text: 'First device edit',
    });
    await resumeAndConfirmMutation(second, right, 'checklistItem', {
      text: 'Second device edit',
    });
    await left.getByRole('button', { name: /synced/i }).click();
    await expect(firstChecklistInput(left)).toHaveValue('Second device edit');
    await expect(firstChecklistInput(right)).toHaveValue('Second device edit');
  } finally {
    await first.close();
    await second.close();
  }
});

test('converges the same recurring answer given offline by two sessions', async ({
  browser,
}) => {
  const first = await browser.newContext({ locale: 'en-US' });
  const second = await browser.newContext({ locale: 'en-US' });
  const activity = `Shared recurring ${Date.now()}`;
  const doneName = `Done: ${activity}`;
  const notDoneName = `Not done: ${activity}`;

  try {
    const left = await first.newPage();
    const right = await second.newPage();

    await signIn(left, '2026-11-05');
    await left.goto('http://127.0.0.1:3102/recurring');
    await left
      .getByRole('button', {
        name: /^(new activity|start by creating a recurring activity)$/i,
      })
      .click();
    await left.getByRole('dialog').getByLabel('Activity name').fill(activity);
    await left
      .getByRole('dialog')
      .getByRole('button', { name: 'Save' })
      .click();
    await expect(
      left.getByRole('button', { name: doneName, exact: true }),
    ).toBeVisible();
    await expect(left.getByRole('status')).toHaveText('Synced');

    await signIn(right, '2026-11-05');
    await right.goto('http://127.0.0.1:3102/recurring');
    await expect(
      right.getByRole('button', { name: doneName, exact: true }),
    ).toBeVisible();

    await Promise.all([first.setOffline(true), second.setOffline(true)]);
    await left.getByRole('button', { name: doneName, exact: true }).click();
    await right.getByRole('button', { name: notDoneName, exact: true }).click();

    await Promise.all([
      expect(
        left.getByRole('button', { name: /saved locally, waiting to send/i }),
      ).toBeVisible(),
      expect(
        right.getByRole('button', { name: /saved locally, waiting to send/i }),
      ).toBeVisible(),
    ]);
    await resumeAndConfirmMutation(first, left, 'recurrenceResponse', {
      status: 'done',
    });
    await resumeAndConfirmMutation(second, right, 'recurrenceResponse', {
      status: 'not_done',
    });
    await left.getByRole('button', { name: /synced/i }).click();

    for (const page of [left, right]) {
      await expect(
        page.getByRole('button', { name: notDoneName, exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(
        page.getByRole('button', { name: doneName, exact: true }),
      ).toHaveAttribute('aria-pressed', 'false');
    }
  } finally {
    await first.close();
    await second.close();
  }
});

test('converges areas and an adjusted flexible routine between two sessions', async ({
  browser,
}) => {
  const first = await browser.newContext({ locale: 'en-US' });
  const second = await browser.newContext({ locale: 'en-US' });
  const suffix = Date.now();
  const areaName = `Volunteering ${suffix}`;
  const routineName = `Workout ${suffix}`;
  const taskName = `Plan event ${suffix}`;
  const myDay = 'http://127.0.0.1:3102/calendar?view=day';
  const area = (page: Page) =>
    page
      .getByRole('group', { exact: true, name: 'Area' })
      .getByRole('button', { exact: true, name: areaName });
  const synced = (page: Page) =>
    page.getByRole('status').filter({ hasText: /^Synced$/ });
  const routine = (page: Page) =>
    page
      .getByTestId('day-aside')
      .getByRole('group', { exact: true, name: routineName });

  try {
    const left = await first.newPage();
    const right = await second.newPage();

    await signIn(left, '2026-11-06');
    await left.goto(myDay);
    await left.getByRole('button', { name: 'Set up areas' }).click();
    await left.getByRole('textbox', { name: 'New area' }).fill(areaName);
    await left.getByRole('button', { name: 'Add area' }).click();
    await expect(
      left.getByRole('textbox', { name: `Name of area ${areaName}` }),
    ).toBeVisible();
    await left.keyboard.press('Escape');
    await area(left).click();
    const taskSaved = waitForMutation(left, 'checklistItem', {
      text: taskName,
    });

    await addTask(left, taskName);
    await taskSaved;

    await left.goto('http://127.0.0.1:3102/recurring?view=activities');
    await left.getByRole('button', { name: 'Import plan' }).click();
    const dialog = left.getByRole('dialog');

    await dialog.getByRole('textbox', { name: 'Plan JSON' }).fill(
      JSON.stringify({
        area: areaName,
        routines: [
          {
            alternatives: [{ name: 'Run' }, { name: 'Walk' }],
            name: routineName,
            timesPerWeek: 7,
          },
        ],
        type: 'tick.routine-plan',
        version: 1,
      }),
    );
    const routineSaved = waitForMutation(left, 'recurrence', {
      text: routineName,
    });

    await dialog.getByRole('button', { name: 'Import plan' }).click();
    await expect(dialog).toHaveCount(0);
    await routineSaved;
    await expect(synced(left)).toBeVisible();

    await signIn(right, '2026-11-06');
    await right.goto(myDay);
    await area(right).click();
    await expect(firstChecklistInput(right)).toHaveValue(taskName);
    await expect(routine(right)).toContainText('Run');

    await left.goto(myDay);
    await expect(routine(left)).toContainText('Run');
    await Promise.all([first.setOffline(true), second.setOffline(true)]);
    await left
      .getByRole('button', { name: `Swap activity: ${routineName}` })
      .click();
    await left.getByRole('menuitemradio', { name: /Walk/ }).click();
    await expect(routine(left)).toContainText('Walk');
    await resumeAndConfirmMutation(first, left, 'recurrenceAdjustment', {});

    const reopened = right.waitForEvent('load');

    await second.setOffline(false);
    await reopened;
    await expect(routine(right)).toContainText('Walk');
    const recordSaved = waitForMutation(right, 'recurrenceResponse', {
      status: 'done',
    });

    await routine(right)
      .getByRole('button', { name: /^Complete/ })
      .click();
    await recordSaved;
    await expect(synced(right)).toBeVisible();
    await left.reload();
    await expect(
      routine(left).getByRole('button', { name: /^Undo record/ }),
    ).toBeVisible();
    await left.getByRole('button', { name: 'Next day' }).click();
    await expect(routine(left)).toContainText('Run');
  } finally {
    await first.close();
    await second.close();
  }
});
