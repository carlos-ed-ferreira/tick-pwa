import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleMcpRequest,
  handleResourceMetadataRequest,
} from '@/lib/mcp/handler';

const supabaseMocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getUser: vi.fn(),
  isSupabaseConfigured: vi.fn(() => true),
  maybeSingle: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: supabaseMocks.createClient,
}));

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseBrowserClient: vi.fn(() => null),
  isSupabaseConfigured: supabaseMocks.isSupabaseConfigured,
}));

const endpoint = 'https://tick.example/api/mcp';
const validClaims = { client_id: 'client-1', exp: 4_000_000_000 };

function createToken(claims: unknown): string {
  return `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
}

function createRequest(token?: string, method = 'tools/list'): Request {
  return new Request(endpoint, {
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params: {} }),
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    method: 'POST',
  });
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://supabase.example/');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
  supabaseMocks.isSupabaseConfigured.mockReturnValue(true);
  supabaseMocks.getUser.mockResolvedValue({
    data: { user: { email: 'Person@Example.test', id: 'user-1' } },
    error: null,
  });
  supabaseMocks.maybeSingle.mockResolvedValue({
    data: { active: true },
    error: null,
  });
  supabaseMocks.createClient.mockImplementation(() => ({
    auth: { getUser: supabaseMocks.getUser },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: supabaseMocks.maybeSingle }),
      }),
    }),
  }));
});

describe('MCP authentication', () => {
  it('points unauthenticated clients to the resource metadata', async () => {
    const response = await handleMcpRequest(createRequest());

    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain(
      'resource_metadata="https://tick.example/.well-known/oauth-protected-resource/api/mcp"',
    );
    expect(supabaseMocks.getUser).not.toHaveBeenCalled();
  });

  it('lists tools for an authorized application using its own token', async () => {
    const token = createToken(validClaims);
    const response = await handleMcpRequest(createRequest(token));

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('create_tasks');
    expect(supabaseMocks.createClient).toHaveBeenCalledWith(
      'https://supabase.example/',
      'anon',
      expect.objectContaining({
        global: expect.objectContaining({
          headers: { Authorization: `Bearer ${token}` },
        }),
      }),
    );
  });

  it.each([
    ['browser session', createToken({ exp: 4_000_000_000 })],
    ['missing expiration', createToken({ client_id: 'client-1' })],
    ['expired token', createToken({ client_id: 'client-1', exp: 1 })],
    ['malformed token', 'not-a-token'],
    ['non-object claims', createToken(null)],
  ])('rejects a %s', async (_, token) => {
    expect((await handleMcpRequest(createRequest(token))).status).toBe(401);
  });

  it('rejects a token that Supabase does not recognize', async () => {
    supabaseMocks.getUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'invalid JWT', status: 403 },
    });

    const response = await handleMcpRequest(
      createRequest(createToken(validClaims)),
    );
    expect(response.status).toBe(401);
  });

  it.each([null, { active: false }])(
    'rejects an account without access: %j',
    async (data) => {
      supabaseMocks.maybeSingle.mockResolvedValue({ data, error: null });

      const response = await handleMcpRequest(
        createRequest(createToken(validClaims)),
      );
      expect(response.status).toBe(401);
    },
  );

  it('reports outages without asking the client to sign in again', async () => {
    supabaseMocks.maybeSingle.mockResolvedValue({
      data: null,
      error: { message: 'down' },
    });
    const request = () => createRequest(createToken(validClaims));
    expect((await handleMcpRequest(request())).status).toBe(500);

    supabaseMocks.getUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'fetch failed', status: 0 },
    });
    expect((await handleMcpRequest(request())).status).toBe(500);
  });

  it('stays closed when Supabase is not configured', async () => {
    supabaseMocks.isSupabaseConfigured.mockReturnValue(false);

    expect((await handleMcpRequest(createRequest())).status).toBe(503);
    expect(handleResourceMetadataRequest(new Request(endpoint)).status).toBe(
      503,
    );
  });
});

describe('MCP resource metadata', () => {
  it('describes the public endpoint behind the proxy', async () => {
    const response = handleResourceMetadataRequest(
      new Request('http://internal:3000/.well-known/oauth-protected-resource', {
        headers: {
          'x-forwarded-host': 'tick.example',
          'x-forwarded-proto': 'https',
        },
      }),
    );

    await expect(response.json()).resolves.toMatchObject({
      authorization_servers: ['https://supabase.example/auth/v1'],
      resource: endpoint,
    });
  });
});
