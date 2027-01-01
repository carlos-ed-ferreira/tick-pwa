import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isTransportUnavailableError } from '@/lib/supabase/transport-errors';

const MCP_PATH = '/api/mcp';

interface AccessTokenClaims {
  client_id?: unknown;
  exp?: unknown;
  scope?: unknown;
}

export interface McpEndpoint {
  authorizationServer: string;
  resource: string;
  resourceMetadataUrl: string;
}

export function createTokenClient(token: string): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
      },
      global: {
        fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
        headers: { Authorization: `Bearer ${token}` },
      },
    },
  );
}

function getPublicOrigin(request: Request): string {
  const url = new URL(request.url);
  const host =
    request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const protocol =
    request.headers.get('x-forwarded-proto')?.split(',')[0].trim() ??
    url.protocol.replace(':', '');

  return host ? `${protocol}://${host}` : url.origin;
}

export function describeMcpEndpoint(request: Request): McpEndpoint {
  const origin = getPublicOrigin(request);
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(
    /\/+$/u,
    '',
  );

  return {
    authorizationServer: `${supabaseUrl}/auth/v1`,
    resource: `${origin}${MCP_PATH}`,
    resourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource${MCP_PATH}`,
  };
}

function readClaims(token: string): AccessTokenClaims {
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    );

    return typeof claims === 'object' && claims !== null ? claims : {};
  } catch {
    return {};
  }
}

function rejectToken(message: string): never {
  throw new OAuthError(OAuthErrorCode.InvalidToken, message);
}

async function readTokenUser(client: SupabaseClient, token: string) {
  const { data, error } = await client.auth.getUser(token);

  if (
    error &&
    (isTransportUnavailableError(error) || (error.status ?? 0) >= 500)
  ) {
    throw new OAuthError(
      OAuthErrorCode.ServerError,
      'Authentication is temporarily unavailable.',
    );
  }

  return data.user ?? rejectToken('The access token is invalid or expired.');
}

async function requireAppAccess(
  client: SupabaseClient,
  email: string | undefined,
): Promise<void> {
  const { data, error } = await client
    .from('account_access')
    .select('active')
    .eq('email', email?.trim().toLowerCase() ?? '')
    .maybeSingle();

  if (error) {
    throw new OAuthError(
      OAuthErrorCode.ServerError,
      'Account access could not be verified.',
    );
  }

  if ((data as { active?: boolean } | null)?.active !== true) {
    rejectToken('This account does not have access to Tick.');
  }
}

export async function verifyAccessToken(token: string): Promise<AuthInfo> {
  const client = createTokenClient(token);
  const user = await readTokenUser(client, token);
  const { client_id: clientId, exp, scope } = readClaims(token);

  if (typeof clientId !== 'string' || !clientId || typeof exp !== 'number') {
    rejectToken('Connect through the Tick authorization page.');
  }

  await requireAppAccess(client, user.email);

  return {
    clientId,
    expiresAt: exp,
    extra: { userId: user.id },
    scopes: typeof scope === 'string' ? scope.split(' ').filter(Boolean) : [],
    token,
  };
}

export const tokenVerifier: OAuthTokenVerifier = { verifyAccessToken };
