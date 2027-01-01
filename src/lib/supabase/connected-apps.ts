import { getSupabaseBrowserClient } from './client';

const blockedRedirectProtocols = new Set([
  'about:',
  'blob:',
  'data:',
  'file:',
  'javascript:',
  'vbscript:',
]);

export interface ConnectedApp {
  clientId: string;
  grantedAt: string;
  name: string;
}

export type AppAuthorization =
  | { kind: 'consent'; clientName: string; destination: string }
  | { kind: 'redirect'; url: string };

function getOAuthApi() {
  const client = getSupabaseBrowserClient();

  if (!client) {
    throw new Error('Supabase is not configured for connected applications.');
  }

  return client.auth.oauth;
}

function requireSafeRedirect(value: string): string {
  if (blockedRedirectProtocols.has(new URL(value).protocol)) {
    throw new Error('The application requested an unsafe redirect.');
  }

  return value;
}

function describeDestination(value: string): string {
  const { host, protocol } = new URL(requireSafeRedirect(value));

  return host || protocol;
}

export async function readAppAuthorization(
  authorizationId: string,
): Promise<AppAuthorization> {
  const { data, error } =
    await getOAuthApi().getAuthorizationDetails(authorizationId);

  if (error) throw error;

  return 'redirect_url' in data
    ? { kind: 'redirect', url: requireSafeRedirect(data.redirect_url) }
    : {
        kind: 'consent',
        clientName: data.client.name,
        destination: describeDestination(data.redirect_uri),
      };
}

export async function decideAppAuthorization(
  authorizationId: string,
  decision: 'approve' | 'deny',
): Promise<string> {
  const api = getOAuthApi();
  const options = { skipBrowserRedirect: true };
  const { data, error } =
    decision === 'approve'
      ? await api.approveAuthorization(authorizationId, options)
      : await api.denyAuthorization(authorizationId, options);

  if (error) throw error;

  return requireSafeRedirect(data.redirect_url);
}

export async function listConnectedApps(): Promise<ConnectedApp[]> {
  const { data, error } = await getOAuthApi().listGrants();

  if (error) throw error;

  return data.map(({ client, granted_at: grantedAt }) => ({
    clientId: client.id,
    grantedAt,
    name: client.name,
  }));
}

export async function revokeConnectedApp(clientId: string): Promise<void> {
  const { error } = await getOAuthApi().revokeGrant({ clientId });

  if (error) throw error;
}
