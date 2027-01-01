import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { firstChecklistInput, labels } from './helpers';

const remoteResponseDelayMs = 2_500;
const userId = '00000000-0000-4000-8000-000000000001';
const accessToken =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoyMDAwMDAwMDAwLCJzdWIiOiIwMDAwMDAwMC0wMDAwLTQwMDAtODAwMC0wMDAwMDAwMDAwMDEiLCJlbWFpbCI6ImRldkBlbWFpbC5jb20iLCJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.signature';

async function fulfillJson(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    body: JSON.stringify(body),
    contentType: 'application/json',
    status,
  });
}

async function mockDelayedSupabase(page: Page) {
  let isRemoteOffline = false;
  let revision = 0;

  await page.route('http://127.0.0.1:54321/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (isRemoteOffline) {
      await route.abort('internetdisconnected');
      return;
    }

    if (
      url.pathname === '/auth/v1/token' &&
      url.searchParams.get('grant_type') === 'password'
    ) {
      await fulfillJson(route, {
        access_token: accessToken,
        expires_in: 3600,
        refresh_token: 'refresh-token',
        token_type: 'bearer',
        user: {
          id: userId,
          aud: 'authenticated',
          role: 'authenticated',
          email: 'dev@email.com',
          app_metadata: {},
          user_metadata: {},
          created_at: '2026-06-19T12:00:00.000Z',
        },
      });
      return;
    }

    if (url.pathname.includes('/account_access')) {
      await fulfillJson(route, { active: true });
      return;
    }

    if (url.pathname.includes('/profiles')) {
      await fulfillJson(route, {});
      return;
    }

    if (url.pathname.endsWith('/rpc/apply_account_operation_batch')) {
      const payload = request.postDataJSON() as {
        p_mutations: Array<{
          entity_type: string;
          payload: { id: string };
        }>;
        p_operation_id: string;
      };
      await new Promise((resolve) =>
        setTimeout(resolve, remoteResponseDelayMs),
      );
      revision += 1;
      await fulfillJson(route, {
        operationId: payload.p_operation_id,
        mutations: payload.p_mutations.map((mutation) => ({
          entityType: mutation.entity_type,
          id: mutation.payload.id,
          revision,
        })),
      });
      return;
    }

    if (request.method() === 'GET') {
      await fulfillJson(route, []);
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, remoteResponseDelayMs));
    revision += 1;
    await fulfillJson(route, { revision });
  });

  return {
    setRemoteOffline(nextOffline: boolean) {
      isRemoteOffline = nextOffline;
    },
  };
}

async function signIn(page: Page) {
  await page.goto('/');

  await page.getByLabel('Email').fill('dev@email.com');
  await page.getByLabel('Password').fill('12341234');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForURL('**/calendar**');
}

test('keeps authenticated checklist interactions responsive while Supabase is delayed', async ({
  page,
}) => {
  await mockDelayedSupabase(page);
  await signIn(page);
  await page.goto('/calendar?day=2026-05-21');

  await expect(
    page.getByRole('button', { name: labels.backToCalendar }),
  ).toBeVisible();
  await page.getByRole('button', { name: labels.checklistEmpty }).click();

  const itemInput = firstChecklistInput(page);
  await itemInput.fill('Authenticated delayed item');
  await itemInput.press('Enter');

  await expect(page.getByRole('status')).toHaveText('Syncing');
  await expect(page.locator('[data-checklist-input="true"]')).toHaveCount(2);
  await expect(
    page.locator('[data-checklist-input="true"]').nth(1),
  ).toBeFocused();

  const firstCheckbox = page.getByRole('checkbox').first();
  await firstCheckbox.click();
  await expect(firstCheckbox).toBeChecked();
  await expect(page.getByRole('status')).toHaveText('Synced', {
    timeout: 15_000,
  });
});

test('automatically retries a durable account operation after reconnect', async ({
  context,
  page,
}) => {
  const remote = await mockDelayedSupabase(page);
  await signIn(page);
  await page.goto('/calendar?day=2026-05-22');
  await expect(
    page.getByRole('button', { name: labels.backToCalendar }),
  ).toBeVisible();

  remote.setRemoteOffline(true);
  await context.setOffline(true);
  await page.getByRole('button', { name: labels.checklistEmpty }).click();
  await firstChecklistInput(page).fill('Reconnect automatically');
  await firstChecklistInput(page).press('Enter');
  await expect(
    page.getByRole('button', { name: /saved locally, waiting to send/i }),
  ).toBeVisible();

  remote.setRemoteOffline(false);
  await context.setOffline(false);
  await expect(page.getByRole('status')).toHaveText('Synced', {
    timeout: 15_000,
  });
});

async function mockConnections(page: Page) {
  const clientName =
    'An assistant with a remarkably long application name for a small screen';
  await mockDelayedSupabase(page);
  await page.route(
    'http://127.0.0.1:54321/auth/v1/oauth/authorizations/**',
    (route) =>
      fulfillJson(route, {
        authorization_id: 'request',
        client: { id: 'client', name: clientName },
        redirect_uri: 'https://assistant.example/callback',
        scope: 'email',
        user: { email: 'dev@email.com', id: userId },
      }),
  );
  await page.route(
    'http://127.0.0.1:54321/auth/v1/user/oauth/grants**',
    (route) =>
      fulfillJson(route, [
        {
          client: { id: 'client', name: clientName },
          granted_at: '2026-12-16T12:00:00.000Z',
          scopes: ['email'],
        },
      ]),
  );

  return clientName;
}

async function expectUsableLayout(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    violations.filter(({ impact }) =>
      ['serious', 'critical'].includes(impact ?? ''),
    ),
  ).toEqual([]);
}

test('asks for consent and manages connected applications without overflow', async ({
  page,
}, testInfo) => {
  const clientName = await mockConnections(page);
  const width = page.viewportSize()?.width ?? 0;
  if (width < 640) await page.setViewportSize({ height: 800, width: 320 });

  await page.goto('/oauth/consent?authorization_id=request');
  await page.getByLabel('Email').fill('dev@email.com');
  await page.getByLabel('Password').fill('12341234');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await expect(
    page.getByRole('heading', { name: `Connect ${clientName} to Tick?` }),
  ).toBeVisible();
  await expect(page.getByText('assistant.example')).toBeVisible();
  await expectUsableLayout(page);
  await page.screenshot({
    fullPage: true,
    path: testInfo.outputPath('consent.png'),
  });

  await page.goto('/goals');
  await page.getByRole('button', { name: 'Connected apps' }).click();
  await expect(page.getByText(clientName)).toBeVisible();
  const dialogBox = await page.getByRole('dialog').boundingBox();
  for (const name of ['Copy address', `Disconnect ${clientName}`]) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect((box?.x ?? Infinity) + (box?.width ?? 0)).toBeLessThanOrEqual(
      (dialogBox?.x ?? 0) + (dialogBox?.width ?? 0),
    );
  }
  await expectUsableLayout(page);
  await page.screenshot({ path: testInfo.outputPath('connected-apps.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Connected apps' }),
  ).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('header.png') });
});
