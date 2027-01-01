import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useAppContext } from '@/providers/app-provider';

const signInWithOAuth = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({
  deleteLocalPreference: vi.fn(),
  getLocalPreference: vi.fn().mockResolvedValue(null),
  getOrCreateInstallationId: vi.fn(),
  setLocalPreference: vi.fn(),
}));

vi.mock('@/lib/environment', () => ({
  shouldUseCloudSync: vi.fn(() => false),
}));

vi.mock('@/lib/supabase', () => ({
  AccountRefreshCoordinator: class {
    refresh = vi.fn();
  },
  getInitialAuthUser: vi.fn().mockResolvedValue(null),
  getSupabaseBrowserClient: () => ({ auth: { signInWithOAuth } }),
  refreshAccountCache: vi.fn(),
}));

function SignInProbe() {
  const { authMode, signInWithGoogle } = useAppContext();

  return (
    <button type="button" onClick={signInWithGoogle}>
      {authMode}
    </button>
  );
}

beforeEach(() => {
  signInWithOAuth.mockReset().mockResolvedValue({ error: null });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('Google sign-in redirect', () => {
  it.each([
    ['/oauth/consent?authorization_id=request', true],
    ['/calendar?day=2026-12-16', false],
  ])('returns to the right place from %s', async (path, keepsPath) => {
    window.history.replaceState(null, '', path);
    render(
      <AppProvider initialLocale="en">
        <SignInProbe />
      </AppProvider>,
    );
    await waitFor(() =>
      expect(screen.getByRole('button')).not.toHaveTextContent('loading'),
    );
    await act(async () => screen.getByRole('button').click());

    expect(signInWithOAuth).toHaveBeenCalledWith({
      options: {
        redirectTo: `${window.location.origin}${keepsPath ? path : ''}`,
      },
      provider: 'google',
    });
  });
});
