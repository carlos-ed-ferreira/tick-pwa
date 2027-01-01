import { afterEach, describe, expect, it, vi } from 'vitest';

const originalReuse = process.env.TICK_E2E_REUSE_SERVER;
const originalCi = process.env.CI;

async function loadWebServer() {
  vi.resetModules();
  const config = (await import('../../playwright.config')).default;

  return config.webServer as { reuseExistingServer: boolean };
}

describe('end-to-end server policy', { timeout: 30_000 }, () => {
  afterEach(() => {
    if (originalReuse === undefined) {
      delete process.env.TICK_E2E_REUSE_SERVER;
    } else {
      process.env.TICK_E2E_REUSE_SERVER = originalReuse;
    }

    if (originalCi === undefined) {
      delete process.env.CI;
    } else {
      process.env.CI = originalCi;
    }
  });

  it('rebuilds the application by default so the gate matches the source', async () => {
    delete process.env.TICK_E2E_REUSE_SERVER;
    delete process.env.CI;

    await expect(loadWebServer()).resolves.toMatchObject({
      reuseExistingServer: false,
    });
  });

  it('reuses a running server only when explicitly requested', async () => {
    process.env.TICK_E2E_REUSE_SERVER = '1';
    delete process.env.CI;

    await expect(loadWebServer()).resolves.toMatchObject({
      reuseExistingServer: true,
    });
  });

  it.each([
    '../../playwright.config',
    '../../playwright.account.config',
    '../../playwright.account-real.config',
  ])(
    'repeats a failed test once in the CI and never locally: %s',
    async (path) => {
      vi.stubEnv('TICK_ISOLATED_ACCOUNT_TEST', '1');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:56321');
      process.env.CI = 'true';
      vi.resetModules();
      const ci = (await import(path)).default;

      expect(ci.retries).toBe(1);
      expect(JSON.stringify(ci.reporter)).toContain('github');

      delete process.env.CI;
      vi.resetModules();
      const local = (await import(path)).default;

      expect(local.retries).toBe(0);
      expect(local.reporter).toBe('list');
      vi.unstubAllEnvs();
    },
  );
});
