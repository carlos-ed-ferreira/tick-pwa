import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientInformationMixed,
  type OAuthClientProvider,
  type OAuthTokens,
} from '@modelcontextprotocol/client';
import { expect, test, type Page } from '@playwright/test';

const origin = 'http://127.0.0.1:3102';
const callbackUrl = 'http://127.0.0.1:3199/callback';
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
const clientName = 'Tick rehearsal';

class MemoryProvider implements OAuthClientProvider {
  authorizationUrl: URL | null = null;
  savedTokens: OAuthTokens | undefined;
  private information: OAuthClientInformationMixed | undefined;
  private verifier = '';
  readonly clientMetadata = {
    client_name: clientName,
    grant_types: ['authorization_code', 'refresh_token'],
    redirect_uris: [callbackUrl],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
  readonly redirectUrl = callbackUrl;

  clientInformation() {
    return this.information;
  }
  saveClientInformation(information: OAuthClientInformationMixed) {
    this.information = information;
  }
  tokens() {
    return this.savedTokens;
  }
  saveTokens(tokens: OAuthTokens) {
    this.savedTokens = tokens;
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  saveCodeVerifier(verifier: string) {
    this.verifier = verifier;
  }
  codeVerifier() {
    return this.verifier;
  }
}

function createTransport(authProvider: MemoryProvider) {
  return new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), {
    authProvider,
  });
}

async function authorize(page: Page, provider: MemoryProvider) {
  const transport = createTransport(provider);

  await expect(
    new Client({ name: clientName, version: '1.0.0' }).connect(transport),
  ).rejects.toBeInstanceOf(UnauthorizedError);

  await page.route(`${callbackUrl}**`, (route) =>
    route.fulfill({ body: 'connected', contentType: 'text/plain' }),
  );
  await page.goto(String(provider.authorizationUrl));
  await page.getByLabel('Email').fill('dev@email.com');
  await page.getByLabel('Password').fill('12341234');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await expect(
    page.getByRole('heading', { name: `Connect ${clientName} to Tick?` }),
  ).toBeVisible();
  await expect(page.getByText('127.0.0.1:3199')).toBeVisible();
  await page.getByRole('button', { name: 'Allow access' }).click();
  await page.waitForURL(`${callbackUrl}**`);

  const code = new URL(page.url()).searchParams.get('code');
  expect(code).toBeTruthy();
  await transport.finishAuth(code ?? '');
}

function requestTable(path: string, method: string) {
  return (token: string) =>
    fetch(`${supabaseUrl}/rest/v1/${path}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      method,
    });
}

test('connects an application, edits data and revokes its access', async ({
  page,
}, { retry }) => {
  const date = `2026-10-${String(5 + retry).padStart(2, '0')}`;
  const title = `Created by an assistant ${retry}`;
  const provider = new MemoryProvider();
  await authorize(page, provider);

  const client = new Client({ name: clientName, version: '1.0.0' });
  await client.connect(createTransport(provider));
  const call = async (name: string, input: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: input });
    const [{ text }] = result.content as { text: string }[];
    expect(result.isError, text).toBeFalsy();
    return JSON.parse(text);
  };

  const created = await call('create_tasks', {
    date,
    tasks: [{ text: title, children: [{ text: 'Nested step' }] }],
  });
  const { id } = created.days[0].tasks[0];
  await call('update_tasks', { tasks: [{ id, status: 'done' }] });

  await page.goto(`${origin}/calendar?day=${date}`);
  await expect(page.getByText(title).first()).toBeVisible();

  const accessToken = provider.savedTokens?.access_token ?? '';
  await requestTable(`checklist_items?id=eq.${id}`, 'DELETE')(accessToken);
  await call('delete_tasks', { ids: [id] });
  const rows = await (
    await requestTable(
      `checklist_items?id=eq.${id}&select=deleted_at`,
      'GET',
    )(accessToken)
  ).json();
  expect(rows).toEqual([{ deleted_at: expect.any(String) }]);

  const sessionToken = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) =>
      name.endsWith('-auth-token'),
    );
    return JSON.parse(localStorage.getItem(key ?? '') ?? '{}').access_token;
  });
  const callWith = (token: string) =>
    fetch(`${origin}/api/mcp`, {
      body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'tools/list' }),
      headers: {
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    });
  expect(sessionToken).toBeTruthy();
  expect((await callWith(sessionToken)).status).toBe(401);
  expect((await callWith(accessToken)).status).toBe(200);

  await page.getByRole('button', { name: 'Connected apps' }).click();
  await page.getByRole('button', { name: `Disconnect ${clientName}` }).click();
  await page
    .getByRole('button', { exact: true, name: 'Disconnect' })
    .last()
    .click();
  await expect(page.getByText('No connected apps.')).toBeVisible();
  expect((await callWith(accessToken)).status).toBe(401);
});
