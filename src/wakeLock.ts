// Keeps a phone's screen awake while `active` is true (a game is on screen), so it does not dim and lock mid-hand.
// The browser releases the lock whenever the tab is hidden, so it is asked for again when the tab comes back.
import { useEffect } from 'react';

type Sentinel = { release: () => Promise<void> };

export function useWakeLock(active: boolean) {
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
    if (!active || !wl) return; // not supported (or not wanted): nothing to do
    let lock: Sentinel | null = null;
    let stopped = false;
    const acquire = async () => {
      if (stopped || document.visibilityState !== 'visible' || lock) return;
      try {
        const l = await wl.request('screen');
        if (stopped) { void l.release().catch(() => {}); return; }
        lock = l;
        (l as unknown as EventTarget).addEventListener?.('release', () => { if (lock === l) lock = null; });
      } catch {
        // refused (low battery, power saving, ...): the game works the same without it
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void acquire(); };
    document.addEventListener('visibilitychange', onVisible);
    void acquire();
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
      lock = null;
    };
  }, [active]);
}
