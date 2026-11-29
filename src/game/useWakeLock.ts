import { useEffect } from 'react';

/**
 * Keeps the screen from dimming or locking while `active` is true, using the
 * browser's Screen Wake Lock API.
 *
 * - Browsers drop the lock by themselves whenever the tab is hidden (switching
 *   apps, screen off), so it is requested again when the tab comes back.
 * - If a request is refused (some browsers want a tap first, battery saver may
 *   say no), it is retried on the next tap.
 * - Unsupported browsers and insecure (plain http) pages do nothing.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return;
    }

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    let requesting = false;

    const acquire = async () => {
      if (cancelled || requesting) return;
      if (document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;
      requesting = true;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) {
          lock.release().catch(() => {});
          return;
        }
        sentinel = lock;
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null;
        });
      } catch {
        // Refused (needs a tap, battery saver, ...): retried on the next tap.
      } finally {
        requesting = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
    };

    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('pointerdown', acquire);
    void acquire();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('pointerdown', acquire);
      if (sentinel) {
        sentinel.release().catch(() => {});
        sentinel = null;
      }
    };
  }, [active]);
}
