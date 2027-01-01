import {
  createMcpHandler,
  requireBearerAuth,
  type AuthInfo,
} from '@modelcontextprotocol/server';
import { createUserScope } from '@/lib/domain';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import {
  createTokenClient,
  describeMcpEndpoint,
  tokenVerifier,
} from './authentication';
import { createTickMcpServer } from './server';
import { createSupabaseAccountStore } from './supabase-account-store';

const MAX_REQUEST_BYTES = 1_000_000;

function createAccountServer(authInfo: AuthInfo | undefined) {
  const userId = authInfo?.extra?.userId;

  if (!authInfo || typeof userId !== 'string') {
    throw new Error('MCP requests require an authenticated account.');
  }

  return createTickMcpServer(
    createSupabaseAccountStore(
      createTokenClient(authInfo.token),
      createUserScope(userId),
    ),
  );
}

const mcpHandler = createMcpHandler(
  ({ authInfo }) => createAccountServer(authInfo),
  { maxRequestBodySize: MAX_REQUEST_BYTES, responseMode: 'json' },
);

function createUnavailableResponse(): Response {
  return Response.json(
    { error: 'mcp_unavailable' },
    { headers: { 'Cache-Control': 'no-store' }, status: 503 },
  );
}

export async function handleMcpRequest(request: Request): Promise<Response> {
  if (!isSupabaseConfigured()) {
    return createUnavailableResponse();
  }

  const { resourceMetadataUrl } = describeMcpEndpoint(request);
  const authInfo = await requireBearerAuth({
    resourceMetadataUrl,
    verifier: tokenVerifier,
  })(request);

  return authInfo instanceof Response
    ? authInfo
    : mcpHandler.fetch(request, { authInfo });
}

export function handleResourceMetadataRequest(request: Request): Response {
  if (!isSupabaseConfigured()) {
    return createUnavailableResponse();
  }

  const { authorizationServer, resource } = describeMcpEndpoint(request);

  return Response.json(
    {
      authorization_servers: [authorizationServer],
      bearer_methods_supported: ['header'],
      resource,
      resource_name: 'Tick',
      scopes_supported: ['email'],
    },
    {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    },
  );
}
