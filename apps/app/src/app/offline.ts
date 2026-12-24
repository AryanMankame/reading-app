/** The app without a connection, new versions, and installing it. */
import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

interface State {
  /** All files are on the device. */
  ready: boolean;
  /** A new version is downloaded and waits. */
  update: boolean;
  installable: boolean;
}

let state: State = { ready: false, update: false, installable: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};

let waiting: ServiceWorker | null = null;
let install: InstallPrompt | null = null;

export async function startOffline(): Promise<void> {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // shown as a button in the library instead
    install = e as InstallPrompt;
    set({ installable: true });
  });
  window.addEventListener('appinstalled', () => set({ installable: false }));
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  // The first worker takes over a page that already runs its version: no reload then.
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (controlled) location.reload();
    controlled = true;
  });
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    const watch = (worker: ServiceWorker | null) => {
      const look = () => {
        if (worker?.state !== 'installed' && worker?.state !== 'activated') return;
        if (reg.waiting && navigator.serviceWorker.controller) {
          waiting = reg.waiting;
          set({ update: true });
        }
      };
      worker?.addEventListener('statechange', look);
      look();
    };
    watch(reg.waiting ?? reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    // An installed app can stay open for weeks: look for news when it is shown.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
    });
    await navigator.serviceWorker.ready;
    set({ ready: true });
  } catch (err) {
    console.warn('offline use is not available', err);
  }
}

/** Switch to the new version; the page reloads by itself. */
export function applyUpdate(): void {
  waiting?.postMessage('update');
}

export async function installApp(): Promise<void> {
  await install?.prompt();
  install = null;
  set({ installable: false });
}

export function useOffline(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
