import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

export function navigate(url: string) {
  window.history.pushState(null, '', url);

  for (const listener of listeners) {
    listener();
  }
}

function useSearch(): string {
  return useSyncExternalStore(subscribe, () => window.location.search);
}

export const navigationMock = {
  usePathname: () => window.location.pathname,
  useRouter: () => ({ push: navigate, replace: navigate }),
  useSearchParams: () => new URLSearchParams(useSearch()),
};
