'use client';

import { Copy, Plug, RefreshCw, Unplug } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ConfirmationDialog,
  Dialog,
  FormField,
  ModalActionButton,
  Text,
  Tooltip,
  filledControlNeutralClassName,
  filledRoundControlClassName,
  toast,
} from '@/components/ui';
import {
  listConnectedApps,
  revokeConnectedApp,
  type ConnectedApp,
} from '@/lib/supabase/connected-apps';
import { useAppContext } from '@/providers';

type AppsState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; apps: ConnectedApp[] };

function useConnectedApps() {
  const [state, setState] = useState<AppsState>({ status: 'loading' });
  const load = useCallback(
    () =>
      listConnectedApps().then(
        (apps) => setState({ status: 'ready', apps }),
        () => setState({ status: 'failed' }),
      ),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return { load, state };
}

function ConnectedAppRow({
  app,
  onRevoke,
}: {
  app: ConnectedApp;
  onRevoke: () => void;
}) {
  const { dictionary, locale } = useAppContext();
  const labels = dictionary.connections;
  const grantedAt = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
        new Date(app.grantedAt),
      ),
    [app.grantedAt, locale],
  );

  return (
    <li className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <Tooltip className="max-w-full" content={app.name} whenTruncated>
          <p className="truncate text-sm font-medium" tabIndex={0}>
            {app.name}
          </p>
        </Tooltip>
        <p className="text-xs text-muted">
          {labels.connectedAt.replace('{date}', grantedAt)}
        </p>
      </div>
      <ModalActionButton
        aria-label={labels.revokeApp.replace('{app}', () => app.name)}
        onClick={onRevoke}
      >
        <Unplug aria-hidden="true" className="size-3.5" />
        {labels.revoke}
      </ModalActionButton>
    </li>
  );
}

function ConnectedAppsList({
  state,
  onRetry,
  onRevoke,
}: {
  state: AppsState;
  onRetry: () => void;
  onRevoke: (app: ConnectedApp) => void;
}) {
  const labels = useAppContext().dictionary.connections;

  if (state.status === 'failed') {
    return (
      <div className="flex items-center justify-between gap-3" role="alert">
        <Text tone="muted">{labels.listFailed}</Text>
        <ModalActionButton onClick={onRetry}>
          <RefreshCw aria-hidden="true" className="size-3.5" />
          {labels.retry}
        </ModalActionButton>
      </div>
    );
  }

  if (state.status === 'loading' || state.apps.length === 0) {
    return (
      <Text role="status" tone="muted">
        {state.status === 'loading' ? labels.loading : labels.empty}
      </Text>
    );
  }

  return (
    <ul className="grid grid-cols-1 gap-3">
      {state.apps.map((app) => (
        <ConnectedAppRow
          key={app.clientId}
          app={app}
          onRevoke={() => onRevoke(app)}
        />
      ))}
    </ul>
  );
}

function ServerAddress() {
  const labels = useAppContext().dictionary.connections;
  const address = `${window.location.origin}/api/mcp`;

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      toast.success(labels.copied);
    } catch {
      toast.error(labels.copyFailed);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-3">
      <Text leading="relaxed" tone="muted">
        {labels.instructions}
      </Text>
      <FormField
        readOnly
        label={labels.serverAddress}
        value={address}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="flex justify-end">
        <ModalActionButton tone="accent" onClick={copyAddress}>
          <Copy aria-hidden="true" className="size-3.5" />
          {labels.copy}
        </ModalActionButton>
      </div>
    </div>
  );
}

function ConnectedAppsContent() {
  const { dictionary } = useAppContext();
  const labels = dictionary.connections;
  const { load, state } = useConnectedApps();
  const [revoking, setRevoking] = useState<ConnectedApp | null>(null);

  async function revoke(app: ConnectedApp) {
    setRevoking(null);

    try {
      await revokeConnectedApp(app.clientId);
      toast.success(labels.revoked);
      await load();
    } catch {
      toast.error(labels.revokeFailed);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 p-4 sm:p-5">
      <ServerAddress />
      <section className="grid grid-cols-1 gap-3">
        <h3 className="text-sm font-semibold">{labels.listTitle}</h3>
        <ConnectedAppsList
          state={state}
          onRetry={() => void load()}
          onRevoke={setRevoking}
        />
      </section>
      <ConfirmationDialog
        cancelLabel={dictionary.actions.cancel}
        confirmLabel={labels.revoke}
        description={labels.revokeDescription}
        open={revoking !== null}
        title={labels.revokeTitle}
        onClose={() => setRevoking(null)}
        onConfirm={() => {
          if (revoking) void revoke(revoking);
        }}
      />
    </div>
  );
}

export function ConnectedAppsButton() {
  const { dictionary } = useAppContext();
  const [isOpen, setIsOpen] = useState(false);
  const label = dictionary.connections.title;

  return (
    <>
      <Tooltip content={label}>
        <button
          aria-haspopup="dialog"
          aria-label={label}
          className={`${filledRoundControlClassName} ${filledControlNeutralClassName}`}
          type="button"
          onClick={() => setIsOpen(true)}
        >
          <Plug aria-hidden="true" className="size-4 text-[#f0c38e]" />
        </button>
      </Tooltip>
      <Dialog
        closeLabel={dictionary.connections.close}
        open={isOpen}
        size="sheet"
        title={label}
        onClose={() => setIsOpen(false)}
      >
        <ConnectedAppsContent />
      </Dialog>
    </>
  );
}
