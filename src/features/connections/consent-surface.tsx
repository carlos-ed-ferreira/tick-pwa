'use client';

import { Check, Cloud, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ActionButton, Text } from '@/components/ui';
import { AuthGate } from '@/features/auth/auth-gate';
import { AuthShell } from '@/features/auth/auth-shell';
import {
  decideAppAuthorization,
  readAppAuthorization,
  type AppAuthorization,
} from '@/lib/supabase/connected-apps';
import { useAppContext } from '@/providers';

type Consent = Extract<AppAuthorization, { kind: 'consent' }>;

type ConsentState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; consent: Consent };

function leaveTo(url: string) {
  window.location.assign(url);
}

function useAppAuthorization(authorizationId: string): ConsentState {
  const [state, setState] = useState<ConsentState>({ status: 'loading' });
  const requestRef = useRef<Promise<AppAuthorization> | null>(null);

  useEffect(() => {
    let isActive = true;

    requestRef.current ??= readAppAuthorization(authorizationId);
    requestRef.current.then(
      (authorization) => {
        if (!isActive) return;

        if (authorization.kind === 'redirect') {
          leaveTo(authorization.url);
        } else {
          setState({ status: 'ready', consent: authorization });
        }
      },
      () => {
        if (isActive) setState({ status: 'failed' });
      },
    );

    return () => {
      isActive = false;
    };
  }, [authorizationId]);

  return state;
}

function ConsentFailure() {
  const { dictionary } = useAppContext();

  return (
    <AuthShell
      badge={dictionary.connections.title}
      showAccessNotice={false}
      subtitle={dictionary.connections.failedDescription}
      title={dictionary.connections.failedTitle}
    >
      <ActionButton
        icon={<RefreshCw className="size-4" />}
        label={dictionary.connections.openTick}
        tone="primary"
        onClick={() => leaveTo('/')}
      />
    </AuthShell>
  );
}

function SignInRequired() {
  const { dictionary, openAuthEntry } = useAppContext();

  return (
    <AuthShell
      badge={dictionary.auth.localModeBadge}
      subtitle={dictionary.connections.signInDescription}
      title={dictionary.connections.signInTitle}
    >
      <ActionButton
        icon={<Cloud className="size-4" />}
        label={dictionary.auth.signInWithPassword}
        tone="primary"
        onClick={openAuthEntry}
      />
    </AuthShell>
  );
}

function ConsentDecision({
  authorizationId,
  consent: { clientName, destination },
}: {
  authorizationId: string;
  consent: Consent;
}) {
  const { authUser, dictionary } = useAppContext();
  const [isDeciding, setIsDeciding] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const labels = dictionary.connections;

  async function decide(decision: 'approve' | 'deny') {
    setIsDeciding(true);
    setHasFailed(false);

    try {
      leaveTo(await decideAppAuthorization(authorizationId, decision));
    } catch {
      setHasFailed(true);
      setIsDeciding(false);
    }
  }

  return (
    <AuthShell
      badge={labels.title}
      isLocked={isDeciding}
      showAccessNotice={false}
      subtitle={labels.consentDescription}
      title={labels.consentTitle.replace('{app}', () => clientName)}
    >
      <dl className="grid gap-3 text-sm">
        <div>
          <dt className="text-muted">{labels.account}</dt>
          <dd className="break-all">{authUser?.email}</dd>
        </div>
        <div>
          <dt className="text-muted">{labels.destination}</dt>
          <dd className="break-all">{destination}</dd>
        </div>
      </dl>
      <ul className="grid list-disc gap-1 pl-5 text-sm leading-6">
        <li>{labels.canRead}</li>
        <li>{labels.canWrite}</li>
        <li>{labels.canDelete}</li>
      </ul>
      <Text as="p" size="sm" tone="muted">
        {labels.consentWarning}
      </Text>
      {hasFailed ? (
        <p role="alert" className="text-sm text-rose-200">
          {labels.decisionFailed}
        </p>
      ) : null}
      <div className="grid gap-3">
        <ActionButton
          disabled={isDeciding}
          icon={<Check className="size-4" />}
          label={labels.approve}
          tone="primary"
          onClick={() => decide('approve')}
        />
        <ActionButton
          disabled={isDeciding}
          icon={<X className="size-4" />}
          label={labels.deny}
          tone="secondary"
          onClick={() => decide('deny')}
        />
      </div>
    </AuthShell>
  );
}

function AccountConsent({ authorizationId }: { authorizationId: string }) {
  const { dictionary } = useAppContext();
  const state = useAppAuthorization(authorizationId);

  if (state.status === 'failed') {
    return <ConsentFailure />;
  }

  if (state.status === 'loading') {
    return (
      <main className="app-safe-padding flex min-h-dvh items-center justify-center bg-background text-foreground">
        <Text role="status" tone="muted">
          {dictionary.connections.loading}
        </Text>
      </main>
    );
  }

  return (
    <ConsentDecision
      authorizationId={authorizationId}
      consent={state.consent}
    />
  );
}

function ConsentContent({
  authorizationId,
}: {
  authorizationId: string | null;
}) {
  const { authMode, scope } = useAppContext();

  if (!authorizationId) {
    return <ConsentFailure />;
  }

  return authMode === 'authenticated' ? (
    <AccountConsent
      key={`${scope?.id}:${authorizationId}`}
      authorizationId={authorizationId}
    />
  ) : (
    <SignInRequired />
  );
}

export function ConsentSurface({
  authorizationId,
}: {
  authorizationId: string | null;
}) {
  return (
    <AuthGate>
      <ConsentContent authorizationId={authorizationId} />
    </AuthGate>
  );
}
