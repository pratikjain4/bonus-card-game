// "Install app": the browser's install prompt is caught as early as possible (it fires once, soon after the page loads)
// so the menu can offer it later. iPhones have no prompt: there the menu explains Share > Add to Home Screen.
import { useEffect, useState } from 'react';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true);

const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

/** Call once at start-up. */
export function initPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own button instead of the browser's mini-bar
    deferred = e as InstallEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
}

export type InstallState = 'hidden' | 'prompt' | 'ios';

/** What the menu should show: nothing (already installed / not possible), a real install button, or the iPhone instructions. */
export function useInstall(): { state: InstallState; install: () => Promise<void> } {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  const state: InstallState = isStandalone() ? 'hidden' : deferred ? 'prompt' : isIos() ? 'ios' : 'hidden';
  const install = async () => {
    if (!deferred) return;
    const ev = deferred;
    deferred = null;
    notify();
    await ev.prompt();
    await ev.userChoice.catch(() => {});
  };
  return { state, install };
}
