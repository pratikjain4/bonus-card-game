import { useLayoutEffect, useState } from 'react';

interface CountUpProps {
  value: number;
  /** While true, the number counts up from 0 to `value`. */
  active: boolean;
  duration?: number;
}

/** Shows `value`; when `active` turns on it counts up from 0 (ease-out). */
export function CountUp({ value, active, duration = 1400 }: CountUpProps) {
  const [shown, setShown] = useState(value);

  useLayoutEffect(() => {
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!active || reduce || value <= 0) {
      setShown(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    setShown(0); // before the browser paints, so the final number never flashes first
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(value * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, value, duration]);

  return <>{shown}</>;
}
