import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectedAppsButton } from '@/features/connections/connected-apps';
import { ConsentSurface } from '@/features/connections/consent-surface';
import { enDictionary } from '@/lib/i18n/dictionaries/en';

const mocks = vi.hoisted(() => ({
  context: {} as Record<string, unknown>,
  client: vi.fn(),
  oauth: {
    approveAuthorization: vi.fn(),
    denyAuthorization: vi.fn(),
    getAuthorizationDetails: vi.fn(),
    listGrants: vi.fn(),
    revokeGrant: vi.fn(),
  },
}));

vi.mock('next/image', () => ({ default: () => <span /> }));
vi.mock('@/components/app', () => ({ LanguageSwitcher: () => null }));
vi.mock('@/providers', () => ({ useAppContext: () => mocks.context }));
vi.mock('@/lib/supabase/client', () => ({
  getSupabaseBrowserClient: mocks.client,
}));

const labels = enDictionary.connections;
const assign = vi.fn();
const openAuthEntry = vi.fn();
const details = {
  authorization_id: 'request',
  client: { id: 'client', name: 'Claude' },
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  scope: 'email',
};
const grant = {
  client: { id: 'client', name: 'Claude' },
  granted_at: '2026-12-16T12:00:00Z',
  scopes: ['email'],
};

beforeEach(() => {
  vi.stubGlobal('location', {
    assign,
    origin: 'https://tick.example',
  });
  mocks.client.mockReturnValue({ auth: { oauth: mocks.oauth } });
  mocks.context = {
    authMode: 'authenticated',
    authUser: { email: 'person@example.test' },
    dictionary: enDictionary,
    isReady: true,
    locale: 'en',
    openAuthEntry,
    scope: { id: 'user:1', kind: 'user', ownerId: '1' },
  };
  mocks.oauth.getAuthorizationDetails.mockResolvedValue({
    data: details,
    error: null,
  });
  mocks.oauth.listGrants.mockResolvedValue({ data: [grant], error: null });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('ConsentSurface', () => {
  it('identifies the application, account and destination before approval', async () => {
    mocks.oauth.approveAuthorization.mockResolvedValue({
      data: { redirect_url: 'https://claude.ai/callback?code=1' },
      error: null,
    });
    render(<ConsentSurface authorizationId="request" />);

    await screen.findByRole('heading', { name: 'Connect Claude to Tick?' });
    expect(screen.getByText('claude.ai')).toBeVisible();
    expect(screen.getByText('person@example.test')).toBeVisible();
    expect(mocks.oauth.approveAuthorization).not.toHaveBeenCalled();

    press(labels.approve);
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://claude.ai/callback?code=1'),
    );
  });

  it('returns a denial to the application', async () => {
    mocks.oauth.denyAuthorization.mockResolvedValue({
      data: { redirect_url: 'https://claude.ai/callback?error=access_denied' },
      error: null,
    });
    render(<ConsentSurface authorizationId="request" />);
    await screen.findByText('claude.ai');
    press(labels.deny);

    await waitFor(() => expect(assign).toHaveBeenCalledOnce());
    expect(mocks.oauth.approveAuthorization).not.toHaveBeenCalled();
  });

  it('allows another attempt when the decision fails', async () => {
    mocks.oauth.approveAuthorization.mockResolvedValue({
      data: null,
      error: new Error('offline'),
    });
    render(<ConsentSurface authorizationId="request" />);
    await screen.findByText('claude.ai');
    press(labels.approve);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      labels.decisionFailed,
    );
    expect(screen.getByRole('button', { name: labels.approve })).toBeEnabled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('continues directly when the application is already authorized', async () => {
    mocks.oauth.getAuthorizationDetails.mockResolvedValue({
      data: { redirect_url: 'http://127.0.0.1:4000/callback?code=1' },
      error: null,
    });
    render(<ConsentSurface authorizationId="request" />);

    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'http://127.0.0.1:4000/callback?code=1',
      ),
    );
  });

  it.each(['javascript:alert(1)', 'data:text/html,x'])(
    'refuses the unsafe destination %s',
    async (url) => {
      mocks.oauth.getAuthorizationDetails.mockResolvedValue({
        data: { redirect_url: url },
        error: null,
      });
      render(<ConsentSurface authorizationId="request" />);

      await screen.findByRole('heading', { name: labels.failedTitle });
      expect(assign).not.toHaveBeenCalled();
    },
  );

  it('explains expired and missing requests', async () => {
    mocks.oauth.getAuthorizationDetails.mockResolvedValue({
      data: null,
      error: new Error('expired'),
    });
    const { unmount } = render(<ConsentSurface authorizationId="request" />);
    await screen.findByRole('heading', { name: labels.failedTitle });
    unmount();

    render(<ConsentSurface authorizationId={null} />);
    expect(
      screen.getByRole('heading', { name: labels.failedTitle }),
    ).toBeVisible();
    press(labels.openTick);
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('asks local mode to sign in without reading the request', () => {
    mocks.context = {
      ...mocks.context,
      authMode: 'guest',
      scope: { id: 'guest:1', kind: 'guest', ownerId: '1' },
    };
    render(<ConsentSurface authorizationId="request" />);
    press(enDictionary.auth.signInWithPassword);

    expect(openAuthEntry).toHaveBeenCalledOnce();
    expect(mocks.oauth.getAuthorizationDetails).not.toHaveBeenCalled();
  });
});

describe('ConnectedAppsButton', () => {
  it('copies the address and disconnects an application after confirmation', async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('denied'));
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    mocks.oauth.revokeGrant.mockResolvedValue({ data: {}, error: null });
    render(<ConnectedAppsButton />);
    press(labels.title);
    await screen.findByText('Claude');

    press(labels.copy);
    press(labels.copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText).toHaveBeenCalledWith('https://tick.example/api/mcp');

    press('Disconnect Claude');
    expect(mocks.oauth.revokeGrant).not.toHaveBeenCalled();
    mocks.oauth.listGrants.mockResolvedValue({ data: [], error: null });
    press(labels.revoke);

    await screen.findByText(labels.empty);
    expect(mocks.oauth.revokeGrant).toHaveBeenCalledWith({
      clientId: 'client',
    });
  });

  it('keeps the application listed when disconnecting fails', async () => {
    mocks.oauth.revokeGrant.mockResolvedValue({
      data: null,
      error: new Error('offline'),
    });
    render(<ConnectedAppsButton />);
    press(labels.title);
    await screen.findByText('Claude');
    press('Disconnect Claude');
    press(labels.revoke);

    await waitFor(() => expect(mocks.oauth.revokeGrant).toHaveBeenCalledOnce());
    expect(screen.getByText('Claude')).toBeVisible();
  });

  it('recovers from a failed listing', async () => {
    mocks.client.mockReturnValueOnce(null);
    render(<ConnectedAppsButton />);
    press(labels.title);
    await screen.findByText(labels.listFailed);
    press(labels.retry);

    expect(await screen.findByText('Claude')).toBeVisible();
  });
});
